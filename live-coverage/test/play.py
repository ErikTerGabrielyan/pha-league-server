"""Writes play.json, a made-up goal for arena.luau to act out: python3 play.py. Movement, facing, cameras, jumps and the ball are all in it."""
import json, math
ROSTER = [["GoatedErik", 26400141, "H", 0], ["Tvnnerr", 41779642, "H", 0], ["girattiina", 7491239, "H", 0], ["nubiwrldTV", 66981851, "H", 0], ["buklau_01", 35864161, "H", 1],
          ["bobe_rt", 49952478, "A", 0], ["scodeur", 67934072, "A", 0], ["nihaIszn", 548569464, "A", 0], ["cchoate01", 54195285, "A", 0], ["beiromat", 117651147, "A", 1]]
# seconds, x, z
PATH = {1: [(0, 72, 128), (2, 96, 122), (4, 128, 112), (5.2, 150, 106), (5.9, 160, 110), (6.5, 168, 102), (7.2, 171, 100), (8.4, 176, 92), (10, 166, 78), (12, 150, 70)],
        2: [(0, 104, 52), (1.5, 118, 44), (3, 140, 36), (4.6, 164, 46), (5.6, 174, 52), (7.5, 180, 64), (9.5, 172, 76), (12, 156, 72)],
        3: [(0, 88, 148), (1, 92, 146), (3, 116, 150), (5, 146, 152), (7, 164, 144), (9, 168, 112), (12, 154, 80)],
        4: [(0, 66, 84), (3, 96, 82), (6, 124, 86), (8, 140, 88), (12, 152, 66)],
        5: [(0, 6, 94), (6, 8, 95), (12, 9, 94)],
        6: [(0, 98, 118), (2, 112, 112), (4, 140, 106), (5.2, 160, 102), (5.9, 169, 107), (6.6, 178, 101), (8, 184, 104), (12, 188, 110)],
        7: [(0, 116, 60), (1.6, 130, 52), (3.2, 152, 44), (4.8, 172, 54), (6.4, 182, 62), (8, 190, 70), (12, 194, 80)],
        8: [(0, 112, 142), (3, 138, 138), (5, 164, 134), (7, 184, 126), (9, 190, 120), (12, 192, 118)],
        9: [(0, 138, 92), (3, 166, 92), (5, 190, 92), (6.6, 202, 95), (8, 206, 96), (12, 206, 98)],
        10: [(0, 233, 94), (4, 233, 88), (5.4, 232, 92), (6.5, 232, 96), (7.2, 235, 89), (9, 236, 88), (12, 234, 92)]}
JUMPS = {1: [6.2, 8.3, 9.0, 9.7, 10.4], 2: [8.6, 9.3], 3: [8.8, 9.5], 4: [8.7], 6: [6.32], 10: [6.9]}  # when they jump
HELD = [(0, 1.3, 3), (2.25, 4.5, 2), (5.2, 6.42, 1)]  # from, to, who
GOAL = 7.25
RATE = 50
smooth = lambda u: max(0, min(1, u)) ** 2 * (3 - 2 * max(0, min(1, u)))

def place(i, t):
    k = PATH[i]
    for n in range(len(k) - 1):
        if t <= k[n + 1][0]:
            a, b, c, d = k[max(0, n - 1)], k[n], k[n + 1], k[min(len(k) - 1, n + 2)]
            h = c[0] - b[0]; u = (t - b[0]) / h; out = []
            for j in (1, 2):
                m0, m1 = (c[j] - a[j]) / (c[0] - a[0]) * h, (d[j] - b[j]) / (d[0] - b[0]) * h
                out.append((2*u**3 - 3*u*u + 1) * b[j] + (u**3 - 2*u*u + u) * m0 + (3*u*u - 2*u**3) * c[j] + (u**3 - u*u) * m1)
            return out
    return list(k[-1][1:])
def height(i, t):
    for j in JUMPS.get(i, []):
        if j < t < j + .51: return 3 + 50 * (t - j) - 98.1 * (t - j) ** 2
    return 3
def toward(a, b): return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1]))
def turn(a, b, u):
    return a + ((b - a + 180) % 360 - 180) * u
def view(i, t):
    """Where a player's camera points: yaw, pitch."""
    me = place(i, t); x, z = place(i, t + .2); move = toward(me, (x, z)); goal = (240, 93) if i <= 5 else (0, 94)
    ball = ball_flat(t)
    if i == 1:  # runs up the middle, checks the passer, catches, looks off to the far post, then shoots near post
        v = move
        v = turn(v, toward(me, place(2, t)), smooth((t - 3.3) / .5) * (1 - smooth((t - 5.3) / .35)))
        v = turn(v, toward(me, (240, 104)), smooth((t - 5.3) / .35))
        v = turn(v, toward(me, (240, 86.5)), smooth((t - 6.02) / .25))
        v = turn(v, toward(me, place(2, t)), smooth((t - 8.1) / .7))
        return v, -12 + 24 * smooth((t - 5.9) / .4) * (1 - smooth((t - 7.3) / .6))
    if i in (6, 7, 8, 9): return turn(move, toward(me, ball), .9), -14  # defenders face the ball and backpedal
    if i in (5, 10): return toward(me, ball) if t < GOAL or i == 5 else turn(-90, 90, smooth((t - GOAL - .5) / .5)), -8
    return turn(move, toward(me, ball), .55), -13
def facing(i, t):
    return view(i, t)[0] if i != 1 or t > 4.6 else turn(toward(place(1, t), place(1, t + .2)), view(1, t)[0], .35)
def hand(i, t):
    """The held ball: out to the right, going up behind the head before a throw."""
    (x, z), y, a = place(i, t), height(i, t), math.radians(facing(i, t))
    end = next(h[1] for h in HELD if h[2] == i); w = smooth((t - end + .32) / .2); go = smooth((t - end + .07) / .07)
    fwd, side, up = 2.3 * (1 - w) + (-.6) * w + 2.4 * go, 1.5, .6 * (1 - w) + 4.1 * w
    return [x + math.sin(a) * fwd - math.cos(a) * side, z + math.cos(a) * fwd + math.sin(a) * side, y + up]
def fly(t, t0, t1, A, B, g):
    T, u = t1 - t0, t - t0; v = [(B[0] - A[0]) / T, (B[1] - A[1]) / T, (B[2] - A[2]) / T + g * T / 2]
    return [A[0] + v[0] * u, A[1] + v[1] * u, A[2] + v[2] * u - g * u * u / 2], [v[0], v[1], v[2] - g * u]
def ball_flat(t):
    for a, b, p in HELD:
        if a <= t <= b: return place(p, t)
    return ball(t)[0][:2]
def ball(t):
    for a, b, p in HELD:
        if a <= t <= b:
            q, n = hand(p, min(b, t)), hand(p, max(a, min(b, t) - .02)); return q, [(q[j] - n[j]) / .02 for j in range(3)], p
    for (a, b, p), (c, d, q) in zip(HELD, HELD[1:]):
        if b < t < c: return (*fly(t, b, c, hand(p, b), hand(q, c), 70), 0)
    A = hand(1, HELD[-1][1])
    if t <= GOAL: return (*fly(t, HELD[-1][1], GOAL, A, (240, 86.5, 11.2), 70), 0)
    u = t - GOAL; back = min(1, u / .13)  # into the net, then down and bouncing
    y, v = 11.2, 0; n = 0; vy = -14
    while n < u:
        vy -= 70 * .01; y += vy * .01
        if y < 1: y, vy = 1, -vy * .5
        n += .01
    return [240 + 12 * back - min(5, max(0, u - .13) * 5), 86.5 - 2 * back + min(3, u) * .6, y], [90 * (1 - back) - (5 if .13 < u < 1.1 else 0), -.5, vy], 0
frames = []
for n in range(int(11.6 * RATE)):
    t = n / RATE; people = []
    for i in range(1, 11):
        (x, z), y, (cy, cp) = place(i, t), height(i, t), view(i, t); a, p = math.radians(cy), math.radians(cp); far = 12.5
        people.append([x, z, y, facing(i, t), (cy + 180) % 360 - 180, cp, -math.sin(a) * math.cos(p) * far - math.cos(a) * 1.75, -math.cos(a) * math.cos(p) * far + math.sin(a) * 1.75, 2 - math.sin(p) * far, 70])
    b, v, h = ball(t)
    frames.append([t, h, b, v, [[round(q, 3) for q in p] for p in people]])
a = place(1, JUMPS[1][0])
json.dump({"Home": "Toronto Wizards", "Away": "Philadelphia Phantoms", "score": [4, 5], "roster": ROSTER, "goal": {"t": GOAL, "p": 1, "a": 2, "pts": 3, "dist": round(math.hypot(240 - a[0], 94 - a[1]))}, "frames": frames}, open("play.json", "w"))
