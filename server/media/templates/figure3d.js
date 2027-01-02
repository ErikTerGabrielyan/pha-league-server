// A player with no face, posed and in the team's real kit: what a graphic shows for someone whose own avatar hasn't been
// captured in uniform yet (see docs/MEDIA.md, "Players in uniform"). Drawn here pixel by pixel on a plain canvas, so it
// needs no graphics card and works for any team with a kit picture, or in the team's colors without one.
//   await figure3d({ kit: "../assets/jerseys/phoenix_home_kit.png", primary: "#7700FF", gk: false, toRight: false })  ->  data URL
window.figure3d = (() => {
  const RAD = Math.PI / 180;
  const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
  const app = (m, v) => [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]);
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const rot = ([x, y, z]) => {
    const [a, b, c] = [x * RAD, y * RAD, z * RAD], S = Math.sin, C = Math.cos;
    return mul(mul([C(b), 0, S(b), 0, 1, 0, -S(b), 0, C(b)], [1, 0, 0, 0, C(a), -S(a), 0, S(a), C(a)]), [C(c), -S(c), 0, S(c), C(c), 0, 0, 0, 1]);
  };
  // Degrees per joint, for someone running toward the viewer's left (toRight mirrors it). +x is the viewer's right, +y up, +z toward the viewer.
  // A hanging limb swings forward with a negative x.
  const POSES = {
run: { lean: [7, -36, -4], waist: [2, 12, 2], head: [-4, 10, 2], armA: [-42, 0, -6], foreA: [-44, 0, 0], armB: [34, 0, 16], foreB: [-92, 0, 0], legA: [-46, 0, -2], shinA: [44, 0, 0], legB: [36, 0, 8], shinB: [66, 0, 0], ball: true },
    keeper: { lean: [7, 12, 0], waist: [5, -4, 0], head: [-8, -6, 0], armA: [-48, 0, -30], foreA: [-72, 0, 0], armB: [-48, 0, 30], foreB: [-72, 0, 0], legA: [-28, 0, -17], shinA: [38, 0, 6], legB: [-28, 0, 17], shinB: [38, 0, -6], ball: false },
  };
  const hex = (h) => { const n = parseInt(String(h || "#555").replace("#", ""), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const SKIN = [128, 133, 142], SHOE = [244, 244, 242], BALL = [255, 224, 10];

  async function kitPixels(src) {
    if (!src) return null;
    const img = new Image();
    img.src = src;
    try {
      await img.decode();
      const c = document.createElement("canvas");
      [c.width, c.height] = [512, 292];
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(img, 0, 0, 512, 292);
      return x.getImageData(0, 0, 512, 292).data;
    } catch { return null; }
  }

  function build(pose, flip, gk) {
    const P = { ...pose }, m = ([x, y, z]) => (flip ? [x, -y, -z] : [x, y, z]);
    const parts = [];
    const box = (kind, R, at, half, r, side = 0) => parts.push({ kind, R, at, half, r, side, reach: Math.hypot(...half) });
    // A limb hangs from its joint: the part's middle is half its length below it.
    const hang = (kind, R, joint, half, r, side) => { box(kind, R, add(joint, app(R, [0, -half[1], 0])), half, r, side); return add(joint, app(R, [0, -2 * half[1] + 0.1, 0])); };
    const root = rot(m(P.lean)), hip = [0, 0, 0];
    box("hips", root, add(hip, app(root, [0, 0.2, 0])), [1, 0.24, 0.5], 0.07);
    const chest = mul(root, rot(m(P.waist))), waist = add(hip, app(root, [0, 0.36, 0]));
    box("chest", chest, add(waist, app(chest, [0, 0.82, 0])), [1, 0.84, 0.5], 0.07);
    const head = mul(chest, rot(m(P.head)));
    box("skin", head, add(add(waist, app(chest, [0, 1.62, 0])), app(head, [0, 0.62, 0])), [0.61, 0.61, 0.61], 0.34);
    for (const k of ["A", "B"]) {
      const side = (k === "A" ? -1 : 1) * (flip ? -1 : 1);
      const up = mul(chest, rot(m(P[`arm${k}`]))), elbow = hang("sleeve", up, add(waist, app(chest, [side * 1.48, 1.5, 0])), [0.47, 0.62, 0.47], 0.07, side);
      const low = mul(up, rot(m(P[`fore${k}`]))), hand = hang("skin", low, elbow, [0.45, 0.6, 0.45], 0.08, side);
      if (k === "A" && P.ball && !gk) parts.push({ kind: "ball", at: add(hand, app(low, [0, -0.62, 0.12])), rad: 0.66, reach: 0.66 });
      const th = mul(root, rot(m(P[`leg${k}`]))), knee = hang("shorts", th, add(hip, app(root, [side * 0.5, 0.06, 0])), [0.49, 0.66, 0.49], 0.07, side);
      const sh = mul(th, rot(m(P[`shin${k}`]))), ankle = hang("skin", sh, knee, [0.47, 0.62, 0.47], 0.07, side);
      box("shoe", sh, add(ankle, app(sh, [0, -0.06, 0.07])), [0.5, 0.17, 0.56], 0.08, side);
    }
    return parts;
  }

  // How far a point is from a part, with its rounded edges.
  function dist(p, x, y, z) {
    const dx = x - p.at[0], dy = y - p.at[1], dz = z - p.at[2];
    if (p.rad) return Math.sqrt(dx * dx + dy * dy + dz * dz) - p.rad;
    const R = p.R, h = p.half, r = p.r;
    const qx = Math.abs(R[0] * dx + R[3] * dy + R[6] * dz) - h[0] + r, qy = Math.abs(R[1] * dx + R[4] * dy + R[7] * dz) - h[1] + r, qz = Math.abs(R[2] * dx + R[5] * dy + R[8] * dz) - h[2] + r;
    const ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0, az = qz > 0 ? qz : 0;
    return Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, qy, qz), 0) - r;
  }

  async function figure3d({ kit = null, primary = "#555555", gk = false, toRight = false, height = 1150 } = {}) {
    const px = await kitPixels(kit), plain = hex(primary);
    const at = (x, y) => { const i = (Math.max(0, Math.min(291, y | 0)) * 512 + Math.max(0, Math.min(511, x | 0))) * 4; return px[i + 3] > 200 ? [px[i], px[i + 1], px[i + 2]] : null; };
    // The sleeves lie at an angle in the kit picture. u runs across the arm, v down it, both in studs.
    const sleeve = (u, v, side) => {
      const X = Math.min(112 * u, 124 - 60 * v) + 60 * v, Y = 60 - 60 * Math.min(u, (124 - 60 * v) / 112) + 112 * v;
      return at(side < 0 ? X : 511 - X, Y);
    };
    // Shorts go with the top of the sleeve, the way the arena dresses players.
    let shorts = plain;
    if (px) {
      const s = [];
      for (let u = 0.15; u < 0.8; u += 0.08) for (let v = 0.08; v < 0.35; v += 0.05) { const c = sleeve(u, v, -1); if (c) s.push(c); }
      if (s.length) shorts = [0, 1, 2].map((k) => s.map((c) => c[k]).sort((a, b) => a - b)[s.length >> 1]);
    }
    const color = (p, l, n) => {
      if (p.kind === "ball") return BALL;
      if (p.kind === "shoe") return SHOE;
      if (p.kind === "skin") return SKIN;
      if (p.kind === "shorts") return l[1] > -p.half[1] + 0.22 ? shorts : SKIN;
      if (!px) return p.kind === "sleeve" && l[1] < -0.05 ? SKIN : plain;
      if (p.kind === "sleeve") {
        const v = p.half[1] - l[1], front = Math.abs(n[2]) > 0.6;
        return sleeve(front ? l[0] / 0.94 + 0.5 : 0.25, Math.max(0.03, v), p.side) || SKIN;
      }
      // The jersey hangs over both halves of the body, two studs down from the shoulders.
      const down = p.kind === "chest" ? p.half[1] - l[1] : 1.62 + p.half[1] - l[1];
      const y = 38 + Math.min(1, down / 2.06) * 250;
      if (n[2] > 0.6) return at(256 + l[0] * 126, y) || SKIN;
      if (n[1] > 0.6 && p.kind === "chest") return Math.hypot(l[0], l[2]) < 0.5 ? SKIN : at(l[0] < 0 ? 140 : 371, 42) || plain;
      return at(l[0] < 0 ? 131 : 380, Math.max(y, 42)) || plain;
    };
    const parts = build(POSES[gk ? "keeper" : "run"], toRight, gk);
    const key = norm([toRight ? 0.55 : -0.55, 0.9, 1]), rim = norm([toRight ? -0.9 : 0.9, 0.35, -0.5]);
    // Looking from a little below the chest, from far enough away that hands and feet keep their size.
    const eye = [0, -0.1, 17], H = height, W = Math.round(height * 1.2), span = 7.6;
    const c = document.createElement("canvas");
    [c.width, c.height] = [W, H];
    const ctx = c.getContext("2d"), out = ctx.createImageData(W, H), o = out.data;
    const near = (from, d, wide = 0) => parts.filter((p) => {
      const v = [p.at[0] - from[0], p.at[1] - from[1], p.at[2] - from[2]], t = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
      return v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - t * t < (p.reach + wide) ** 2 && t > -p.reach;
    });
    const look = (i, j) => norm([(i / W - 0.5) * span * (W / H) - eye[0], (0.5 - j / H) * span - 0.1 - eye[1], -eye[2]]);
    let [x0, y0, x1, y1] = [W, H, 0, 0];
    // In blocks of pixels, so the parts a block can't see are left out once instead of for every pixel.
    const B = 16;
    for (let bj = 0; bj < H; bj += B) for (let bi = 0; bi < W; bi += B) {
      const list = near(eye, look(bi + B / 2, bj + B / 2), (B * span) / H);
      if (!list.length) continue;
      for (let j = bj; j < Math.min(H, bj + B); j++) for (let i = bi; i < Math.min(W, bi + B); i++) paint(i, j, list);
    }
    function paint(i, j, list) {
      const d = look(i, j), [d0, d1, d2] = d;
      let t = 11, hit = null;
      for (let s = 0; s < 70 && t < 23; s++) {
        let best = 1e9, who = null;
        for (const p of list) { const q = dist(p, eye[0] + d0 * t, eye[1] + d1 * t, eye[2] + d2 * t); if (q < best) { best = q; who = p; } }
        if (best < 0.002) { hit = who; break; }
        t += best;
      }
      if (!hit) return;
      const q = [eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t], e = 0.003;
      const n = norm([dist(hit, q[0] + e, q[1], q[2]) - dist(hit, q[0] - e, q[1], q[2]), dist(hit, q[0], q[1] + e, q[2]) - dist(hit, q[0], q[1] - e, q[2]), dist(hit, q[0], q[1], q[2] + e) - dist(hit, q[0], q[1], q[2] - e)]);
      let col = BALL;
      if (!hit.rad) {
        const R = hit.R, v = [q[0] - hit.at[0], q[1] - hit.at[1], q[2] - hit.at[2]];
        const back = (w) => [R[0] * w[0] + R[3] * w[1] + R[6] * w[2], R[1] * w[0] + R[4] * w[1] + R[7] * w[2], R[2] * w[0] + R[5] * w[1] + R[8] * w[2]];
        col = color(hit, back(v), back(n));
      }
      // Soft shadow of the other parts.
      let lit = 1;
      const facing = n[0] * key[0] + n[1] * key[1] + n[2] * key[2];
      if (facing > 0) {
        const from = add(q, n.map((x) => x * 0.02)), others = near(from, key).filter((p) => p !== hit);
        for (let s = 0.05; others.length && s < 4;) {
          let best = 1e9;
          for (const p of others) best = Math.min(best, dist(p, from[0] + key[0] * s, from[1] + key[1] * s, from[2] + key[2] * s));
          lit = Math.min(lit, 0.35 + 5 * best / s);
          if (best < 0.004) { lit = 0; break; }
          s += Math.max(0.03, best);
        }
      }
      const edge = Math.max(0, n[0] * rim[0] + n[1] * rim[1] + n[2] * rim[2]);
      const light = 0.6 + 0.12 * n[1] + 0.52 * Math.max(0, facing) * Math.max(0, Math.min(1, lit)) + 0.22 * edge;
      const half = norm([key[0] - d[0], key[1] - d[1], key[2] - d[2]]);
      const shine = Math.pow(Math.max(0, n[0] * half[0] + n[1] * half[1] + n[2] * half[2]), hit.rad ? 50 : 24) * (hit.rad ? 90 : 12) * Math.max(0, Math.min(1, lit));
      const k = (j * W + i) * 4;
      for (let b = 0; b < 3; b++) o[k + b] = Math.min(255, col[b] * light + shine);
      o[k + 3] = 255;
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
    }
    ctx.putImageData(out, 0, 0);
    // Half size smooths the edges.
    const s = document.createElement("canvas");
    [s.width, s.height] = [Math.ceil((x1 - x0 + 1) / 2), Math.ceil((y1 - y0 + 1) / 2)];
    const g = s.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, s.width, s.height);
    return s.toDataURL("image/png");
  }
  return figure3d;
})();
