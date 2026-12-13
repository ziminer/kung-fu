#!/usr/bin/env python3
"""Balance simulator for the Kung Fu turn rules (mirrors resolve() in index.html).

Each turn is a zero-sum game: the attacker picks high/mid/low, the defender picks a block or a
counter at one of the three levels. We solve that game for its equilibrium, then play whole matches
between scripted bots to see whether any one habit wins far too often.

  python3 tools/balance.py            analyse the rules as they are in the game
  python3 tools/balance.py --search   also try other damage values and rank them
"""
import random, sys, itertools, math

LV = ['high', 'mid', 'low']
DEF = [f'{k}-{l}' for k in ('block', 'counter') for l in LV]

CURRENT = dict(
    hp=100, hit=15, counter=20, miss=15,                 # miss: damage a wrong counter lets through
    take={'high': {'mid': 0.25, 'low': 1}, 'mid': {'high': 0.5, 'low': 0.5}, 'low': {'mid': 0.25, 'high': 1}},
)

def jsround(x):
    return math.floor(x + 0.5)

def outcome(R, atk, d):
    """(damage to defender, damage to attacker)"""
    kind, lvl = d.split('-')
    if kind == 'counter':
        return (0, R['counter']) if lvl == atk else (R['miss'], 0)
    if lvl == atk:
        return (0, R.get('parry', {}).get(lvl, 0))   # optional rule: an exact block hurts the attacker a little
    return (jsround(R['hit'] * R['take'][lvl][atk]), 0)

def matrix(R):
    """attacker's net HP swing for every (attack, defence) pair"""
    return [[outcome(R, a, d)[0] - outcome(R, a, d)[1] for d in DEF] for a in LV]

def solve(M, iters=60000):
    """equilibrium of a zero-sum game by fictitious play: (row mix, column mix, value)"""
    nr, nc = len(M), len(M[0])
    rc, cc = [0] * nr, [0] * nc
    rs, cs = [0.0] * nr, [0.0] * nc            # cumulative payoff of each pure reply
    for _ in range(iters):
        r = max(range(nr), key=lambda i: rs[i]); rc[r] += 1
        c = min(range(nc), key=lambda j: cs[j]); cc[c] += 1
        for j in range(nc): cs[j] += M[r][j]
        for i in range(nr): rs[i] += M[i][c]
    rm, cm = [x / iters for x in rc], [x / iters for x in cc]
    v = sum(rm[i] * cm[j] * M[i][j] for i in range(nr) for j in range(nc))
    return rm, cm, v

# ---------------------------------------------------------------- bots
# A bot is (attack(hist), defend(hist)); hist is what the opponent did when roles were the other way.
def pick(w, opts):
    return random.choices(opts, weights=w)[0]

def fixed(atk_w, def_w):
    return lambda R, h: pick(atk_w, LV), lambda R, h: pick(def_w, DEF)

def adaptive(eps=0.15):
    """reads the opponent: counts their past choices and plays the best reply, with some noise"""
    def att(R, h):
        if random.random() < eps: return random.choice(LV)
        seen = h['def']; n = sum(seen.values()) + len(DEF)
        M = matrix(R)
        return max(LV, key=lambda a: sum((seen[d] + 1) / n * M[LV.index(a)][DEF.index(d)] for d in DEF))
    def dfn(R, h):
        if random.random() < eps: return random.choice(DEF)
        seen = h['atk']; n = sum(seen.values()) + 3
        M = matrix(R)
        return min(DEF, key=lambda d: sum((seen[a] + 1) / n * M[LV.index(a)][DEF.index(d)] for a in LV))
    return att, dfn

def bots(R):
    rm, cm, _ = solve(matrix(R))
    return {
        'equilibrium': fixed(rm, cm),
        'random': fixed([1] * 3, [1] * 6),
        'turtle (block mid)': fixed([0, 1, 0], [0, 1, 0, 0, 0, 0]),
        'blocker (random blocks)': fixed([1] * 3, [1, 1, 1, 0, 0, 0]),
        'counter-gambler': fixed([1] * 3, [0, 0, 0, 1, 1, 1]),
        'mid spammer': fixed([0, 1, 0], [1] * 6),
        'high/low mixer': fixed([1, 0, 1], [1] * 6),
        'reader (adaptive)': adaptive(),
    }

def match(R, A, B, first):
    hp = [R['hp'], R['hp']]
    P = [A, B]
    hist = [{'atk': {a: 0 for a in LV}, 'def': {d: 0 for d in DEF}} for _ in range(2)]   # what each player has done
    att = first
    for _ in range(400):
        d = 1 - att
        a_move = P[att][0](R, hist[d]); d_move = P[d][1](R, hist[att])
        hist[att]['atk'][a_move] += 1; hist[d]['def'][d_move] += 1
        to_d, to_a = outcome(R, a_move, d_move)
        hp[d] -= to_d; hp[att] -= to_a
        if hp[d] <= 0: return att
        if hp[att] <= 0: return d
        att = d
    return 0 if hp[0] > hp[1] else 1

def winrate(R, A, B, n):
    w = 0
    for i in range(n):
        first = i % 2                                  # alternate who attacks first
        w += match(R, A, B, first) == 0
    return w / n

def first_mover(R, n=4000):
    b = bots(R)['equilibrium']
    return sum(match(R, b, b, 0) == 0 for _ in range(n)) / n

def report(R, n=1500):
    M = matrix(R)
    print('Attacker net HP swing per turn (rows: attack, cols: defence)')
    print(' ' * 6 + ''.join(f'{d:>13}' for d in DEF))
    for a, row in zip(LV, M): print(f'{a:>6}' + ''.join(f'{x:>13}' for x in row))
    rm, cm, v = solve(M)
    print('\nEquilibrium attack mix:  ' + ', '.join(f'{a} {p:.0%}' for a, p in zip(LV, rm)))
    print('Equilibrium defence mix: ' + ', '.join(f'{d} {p:.0%}' for d, p in zip(DEF, cm) if p > 0.005))
    print(f'Value: attacker gains {v:+.2f} HP per turn on average')
    # how much worse every pure defence does against the best attack reply, vs the equilibrium
    print('\nExploitability of each pure defence (attacker best reply, HP/turn):')
    for j, d in enumerate(DEF): print(f'  {d:>13}: {max(M[i][j] for i in range(3)):+}')
    print('Exploitability of each pure attack (defender best reply, HP/turn):')
    for i, a in enumerate(LV): print(f'  {a:>13}: {min(M[i]):+}')
    B = bots(R); names = list(B)
    print(f'\nWin rate of row bot vs column bot ({n} matches each, first attacker alternates)')
    print(' ' * 26 + ''.join(f'{k[:10]:>11}' for k in names) + '    avg')
    avgs = {}
    for x in names:
        row = [winrate(R, B[x], B[y], n) if x != y else 0.5 for y in names]
        avgs[x] = sum(row) / len(row)
        print(f'{x:>26}' + ''.join(f'{r:>11.0%}' for r in row) + f'{avgs[x]:>7.0%}')
    print(f'\nFirst attacker wins (equilibrium mirror): {first_mover(R):.0%}')
    d, a = best_reply_shares(R)
    print('How often each option is the best reply to a random read of the opponent:')
    print('  defence: ' + ', '.join(f'{x} {p:.0%}' for x, p in zip(DEF, d)))
    print('  attack:  ' + ', '.join(f'{x} {p:.0%}' for x, p in zip(LV, a)))
    print(f'Average match length (two readers): {match_length(R):.1f} turns')
    return avgs

def rules(hit, counter, miss, adj, opp, midb, hp=100):
    """adj: block leak from the neighbouring level, opp: from the opposite level, midb: mid block's leak"""
    return dict(hp=hp, hit=hit, counter=counter, miss=miss,
                take={'high': {'mid': adj, 'low': opp}, 'mid': {'high': midb, 'low': midb}, 'low': {'mid': adj, 'high': opp}})

PROPOSED = rules(hit=15, counter=20, miss=22, adj=0.5, opp=0.75, midb=0.5)

def dirichlet(k):
    g = [random.gammavariate(1, 1) for _ in range(k)]; s = sum(g); return [v / s for v in g]

def best_reply_shares(R, n=3000):
    """over many random reads of the opponent, how often each option is the best reply"""
    M = matrix(R); dsh = [0] * 6; ash = [0] * 3
    for _ in range(n):
        p = dirichlet(3); costs = [sum(p[i] * M[i][j] for i in range(3)) for j in range(6)]; dsh[costs.index(min(costs))] += 1
        q = dirichlet(6); gains = [sum(q[j] * M[i][j] for j in range(6)) for i in range(3)]; ash[gains.index(max(gains))] += 1
    return [x / n for x in dsh], [x / n for x in ash]

def match_length(R, n=2000):
    b = bots(R)['reader (adaptive)']; total = 0
    for i in range(n):
        hp, att, P = [R['hp']] * 2, i % 2, [b, b]
        hist = [{'atk': {a: 0 for a in LV}, 'def': {d: 0 for d in DEF}} for _ in range(2)]
        for t in range(1, 400):
            d = 1 - att; am = P[att][0](R, hist[d]); dm = P[d][1](R, hist[att])
            hist[att]['atk'][am] += 1; hist[d]['def'][dm] += 1
            x, y = outcome(R, am, dm); hp[d] -= x; hp[att] -= y
            if min(hp) <= 0: break
            att = d
        total += t
    return total / n

def score(R, n=300):
    """lower is better: how lopsided the bot field is, plus how dull the equilibrium is"""
    M = matrix(R); rm, cm, v = solve(M, 20000)
    B = bots(R); names = list(B)
    avgs = [sum(winrate(R, B[x], B[y], n) for y in names if y != x) / (len(names) - 1) for x in names]
    spread = max(avgs) - min(avgs)
    ent = -sum(p * math.log(p) for p in cm if p > 0) / math.log(6)   # 1 = every defence gets used
    used = sum(p > 0.05 for p in cm)
    return spread, ent, used, v, max(avgs), names[avgs.index(max(avgs))]

if __name__ == '__main__':
    random.seed(1)
    which = sys.argv[1:] or ['current', 'proposed']
    for name in which:
        R = {'current': CURRENT, 'proposed': PROPOSED}[name] if name in ('current', 'proposed') else rules(*map(float, name.split(',')))
        print(f'=== {name} ===')
        report(R, 800)
        print()
