"use strict";
/* High-detail 3D Sci-Fi Sportbike renderer on 2D Canvas.
   API unchanged: Bike3D.draw(cv, rollDeg, pitchDeg, yawDeg, dim, light)
   Axes: x forward, y left, z up. */
const Bike3D = (() => {
  const faces = [];
  const edges = [];
  const quad = (c, ...p) => faces.push({ c, p });
  const edge = (c, a, b) => edges.push({ c, a, b });

  // Rounded lofted body shell from side profile (x,z)
  function body(c, pts, w, edgeRatio = 0.58, yo = 0, wire = false) {
    const n = pts.length;
    const cx = pts.reduce((a, p) => a + p[0], 0) / n;
    const cz = pts.reduce((a, p) => a + p[1], 0) / n;
    const inr = pts.map(p => [cx + (p[0] - cx) * 0.72, cz + (p[1] - cz) * 0.72]);
    const e = w * edgeRatio;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], A = inr[i], B = inr[(i + 1) % n];
      quad(c, [a[0], yo + e, a[1]], [b[0], yo + e, b[1]], [b[0], yo - e, b[1]], [a[0], yo - e, a[1]]);
      for (const s of [1, -1]) {
        quad(c, [a[0], yo + s * e, a[1]], [b[0], yo + s * e, b[1]], [B[0], yo + s * w, B[1]], [A[0], yo + s * w, A[1]]);
        if (wire) {
          edge("holo", [a[0], yo + s * e, a[1]], [b[0], yo + s * e, b[1]]);
          edge("holo", [A[0], yo + s * w, A[1]], [B[0], yo + s * w, B[1]]);
        }
      }
    }
    for (const s of [1, -1]) quad(c, ...inr.map(p => [p[0], yo + s * w, p[1]]));
  }

  function tube(c, a, b, r, N = 8) {
    const d = b.map((v, i) => v - a[i]);
    const l = Math.hypot(...d) || 1;
    const u = d.map(v => v / l);
    const h = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const n1 = cr(u, h), k = Math.hypot(...n1) || 1;
    const s = n1.map(v => v / k), t = cr(u, s);
    const at = (o, i) => {
      const g = (i / N) * 6.283185;
      return o.map((v, j) => v + r * (Math.cos(g) * s[j] + Math.sin(g) * t[j]));
    };
    for (let i = 0; i < N; i++) quad(c, at(a, i), at(a, i + 1), at(b, i + 1), at(b, i));
  }

  function wheel(x, R, w) {
    const N = 32;
    const P = (r, i, y) => [x + r * Math.cos((i / N) * 6.283185), y, R + r * Math.sin((i / N) * 6.283185)];
    for (let i = 0; i < N; i++) {
      // Rounded tire crown
      quad("tyre", P(R, i, w * 0.42), P(R, i + 1, w * 0.42), P(R, i + 1, -w * 0.42), P(R, i, -w * 0.42));
      for (const s of [1, -1]) {
        quad("tyre", P(R, i, s * w * 0.42), P(R, i + 1, s * w * 0.42), P(R * 0.89, i + 1, s * w * 0.88), P(R * 0.89, i, s * w * 0.88));
        quad("tyreSide", P(R * 0.89, i, s * w * 0.88), P(R * 0.89, i + 1, s * w * 0.88), P(R * 0.72, i + 1, s * w), P(R * 0.72, i, s * w));
        // Rim lip + glowing cyan pinstripe
        quad("rim", P(R * 0.72, i, s * w), P(R * 0.72, i + 1, s * w), P(R * 0.63, i + 1, s * w * 0.82), P(R * 0.63, i, s * w * 0.82));
        if (i % 2 === 0) edge("neon", P(R * 0.725, i, s * w * 1.01), P(R * 0.725, i + 1, s * w * 1.01));
      }
    }
    // 6 twin Y-spokes
    for (let k = 0; k < 6; k++) {
      const g = (k / 6) * 6.283185;
      const g1 = g + 0.14, g2 = g - 0.14;
      const mid = [x + R * 0.28 * Math.cos(g), 0, R + R * 0.28 * Math.sin(g)];
      tube("rim", [x, 0, R], mid, 0.017, 6);
      tube("rim", mid, [x + R * 0.65 * Math.cos(g1), 0, R + R * 0.65 * Math.sin(g1)], 0.013, 6);
      tube("rim", mid, [x + R * 0.65 * Math.cos(g2), 0, R + R * 0.65 * Math.sin(g2)], 0.013, 6);
    }
    // Hub
    tube("metal", [x, -w * 1.05, R], [x, w * 1.05, R], 0.048, 10);
    // Ventilated brake rotors
    const rd = x > 0 ? 0.48 : 0.41;
    const sides = x > 0 ? [1, -1] : [-1];
    for (const s of sides) {
      for (let i = 0; i < 18; i++) {
        const p = (r, j) => [x + r * Math.cos((j / 18) * 6.283185), s * (w + 0.014), R + r * Math.sin((j / 18) * 6.283185)];
        quad("disc", p(R * rd, i), p(R * rd, i + 1), p(R * (rd - 0.13), i + 1), p(R * (rd - 0.13), i));
      }
      // Radial caliper
      body("accent", [[x - 0.09, R + R * rd - 0.01], [x - 0.04, R + R * rd + 0.04], [x + 0.01, R + R * rd - 0.02], [x - 0.04, R + R * rd - 0.07]], 0.018, 0.85, s * (w + 0.026));
    }
  }

  // Wheels (front slightly narrower, rear fat sport tire)
  wheel(0.73, 0.315, 0.06);
  wheel(-0.71, 0.315, 0.096);

  // Upside-down anodized gold front forks & lower sliders
  for (const s of [1, -1]) {
    tube("metal", [0.73, s * 0.105, 0.315], [0.62, s * 0.105, 0.56], 0.021, 8);
    tube("gold", [0.62, s * 0.105, 0.56], [0.48, s * 0.105, 0.93], 0.029, 8);
    // Triple clamps
    tube("dark", [0.48, -0.11, 0.91], [0.48, 0.11, 0.91], 0.02, 6);
    tube("dark", [0.54, -0.11, 0.77], [0.54, 0.11, 0.77], 0.019, 6);
    // Rear sculpted swingarm
    tube("dark", [-0.71, s * 0.125, 0.315], [-0.17, s * 0.115, 0.41], 0.028, 6);
    tube("metal", [-0.62, s * 0.125, 0.37], [-0.22, s * 0.115, 0.46], 0.014, 6);
    // Trellis frame tubes (subtle sci-fi neon truss)
    tube("frame", [0.45, s * 0.11, 0.86], [0.06, s * 0.135, 0.72], 0.018, 6);
    tube("frame", [0.39, s * 0.11, 0.72], [-0.14, s * 0.125, 0.51], 0.016, 6);
    tube("frame", [0.06, s * 0.135, 0.72], [-0.14, s * 0.125, 0.51], 0.015, 6);
    // Rear subframe
    tube("dark", [-0.12, s * 0.10, 0.72], [-0.68, s * 0.075, 0.94], 0.015, 6);
    tube("dark", [-0.18, s * 0.10, 0.56], [-0.52, s * 0.08, 0.85], 0.013, 6);
    // Clip-on handlebars + grips + lever guards + mirrors
    tube("dark", [0.47, s * 0.105, 0.94], [0.39, s * 0.34, 0.97], 0.014, 6);
    tube("tyre", [0.41, s * 0.28, 0.965], [0.37, s * 0.41, 0.98], 0.021, 8);
    tube("metal", [0.56, s * 0.14, 0.96], [0.60, s * 0.30, 1.07], 0.009, 6);
    body("dark", [[0.62, 1.055], [0.58, 1.115], [0.56, 1.07]], 0.045, 0.7, s * 0.31);
    // Footpeg rearsets
    tube("metal", [-0.22, s * 0.16, 0.36], [-0.22, s * 0.24, 0.36], 0.01, 6);
  }
  // Rear monoshock
  tube("accent", [-0.14, 0, 0.64], [-0.42, 0, 0.43], 0.032, 8);

  // Core Engine Block & Belly Pan
  body("dark", [[0.32, 0.28], [0.36, 0.54], [0.18, 0.64], [-0.18, 0.57], [-0.24, 0.32], [0.02, 0.20]], 0.155, 0.68, 0, true);
  body("metal", [[0.22, 0.33], [0.24, 0.52], [0.02, 0.56], [-0.12, 0.48], [-0.10, 0.32]], 0.168, 0.85);
  // Belly pan (aggressive aero spoiler)
  body("shell2", [[0.46, 0.26], [0.34, 0.37], [-0.14, 0.27], [-0.22, 0.20], [0.10, 0.17], [0.40, 0.20]], 0.165, 0.76, 0, true);

  // Sculpted Fuel Tank
  body("paint", [[0.44, 0.80], [0.37, 0.99], [0.16, 1.06], [-0.04, 0.96], [-0.14, 0.82], [0.04, 0.68]], 0.165, 0.58, 0, true);
  body("shell2", [[0.28, 0.83], [0.22, 0.96], [0.05, 0.92], [0.02, 0.78]], 0.175, 0.86);

  // Aggressive Aero Side Fairings + Winglets
  body("paint", [[0.56, 0.54], [0.54, 0.81], [0.38, 0.85], [0.22, 0.58], [0.34, 0.38], [0.48, 0.42]], 0.18, 0.78, 0, true);
  for (const s of [1, -1]) {
    body("accent", [[0.58, 0.66], [0.44, 0.70], [0.42, 0.67], [0.56, 0.63]], 0.055, 0.9, s * 0.225);
  }

  // Split Seat (rider + passenger cowl)
  body("seat", [[-0.08, 0.79], [-0.12, 0.85], [-0.42, 0.84], [-0.46, 0.78]], 0.125, 0.72);
  body("paint", [[-0.39, 0.80], [-0.45, 0.94], [-0.88, 1.06], [-0.86, 0.95], [-0.56, 0.80]], 0.095, 0.64, 0, true);
  body("shell2", [[-0.44, 0.88], [-0.56, 0.98], [-0.78, 1.03], [-0.72, 0.96]], 0.098, 0.8);

  // Front Nose Cowling, Dual LED Headlights & Tinted Windscreen
  body("paint", [[0.69, 0.80], [0.64, 0.96], [0.46, 1.09], [0.42, 0.90], [0.52, 0.76]], 0.125, 0.62, 0, true);
  for (const s of [1, -1]) {
    body("lamp", [[0.70, 0.83], [0.68, 0.90], [0.62, 0.89], [0.62, 0.82]], 0.028, 0.9, s * 0.052);
  }
  body("glass", [[0.64, 0.96], [0.46, 1.19], [0.41, 1.12], [0.52, 0.95]], 0.09, 0.68);

  // Glowing Tail LED Strip
  body("tail", [[-0.89, 1.04], [-0.90, 0.99], [-0.84, 0.97], [-0.83, 1.02]], 0.068, 0.85);

  // Front Fender
  body("paint", [[0.97, 0.50], [0.89, 0.625], [0.71, 0.665], [0.60, 0.635], [0.71, 0.63], [0.88, 0.575]], 0.068, 0.68, 0, true);

  // Upswept Titanium Exhaust + Carbon End Cap
  tube("metal", [0.16, -0.15, 0.25], [-0.24, -0.165, 0.27], 0.026, 8);
  tube("metal", [-0.24, -0.165, 0.27], [-0.62, -0.175, 0.48], 0.044, 10);
  tube("dark", [-0.62, -0.175, 0.48], [-0.69, -0.175, 0.52], 0.046, 10);
  edge("neon", [-0.69, -0.175, 0.56], [-0.69, -0.175, 0.48]);

  const DARK_COL = {
    tyre: [22, 30, 40],
    tyreSide: [30, 40, 52],
    rim: [14, 168, 205],
    metal: [130, 154, 174],
    disc: [165, 185, 202],
    gold: [218, 168, 62],
    dark: [28, 38, 52],
    shell2: [16, 26, 40],
    frame: [0, 198, 232],
    seat: [26, 32, 42],
    paint: [16, 42, 68],
    accent: [0, 229, 255],
    lamp: [215, 248, 255],
    glass: [40, 145, 195],
    tail: [255, 42, 82]
  };
  const LIGHT_COL = {
    tyre: [40, 48, 58],
    tyreSide: [54, 64, 76],
    rim: [12, 118, 152],
    metal: [142, 160, 176],
    disc: [178, 192, 204],
    gold: [198, 150, 44],
    dark: [56, 70, 86],
    shell2: [28, 52, 74],
    frame: [8, 145, 178],
    seat: [48, 56, 68],
    paint: [18, 86, 128],
    accent: [2, 160, 196],
    lamp: [255, 255, 232],
    glass: [82, 142, 172],
    tail: [224, 34, 68]
  };

  const DEG = Math.PI / 180;
  return {
    draw(cv, rollDeg, pitchDeg, yawDeg, dim, light) {
      const d = Math.min(2, devicePixelRatio || 1);
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W) return;
      if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) {
        cv.width = Math.round(W * d);
        cv.height = Math.round(H * d);
      }
      const g = cv.getContext("2d");
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, W, H);

      const r = rollDeg * DEG, p = pitchDeg * DEG, y = yawDeg * DEG, e = 15 * DEG;
      const sc = Math.min(W / 2.25, H / 1.56), cam = 5.0;
      const sr = Math.sin(r), cr = Math.cos(r);
      const sp = Math.sin(p), cp = Math.cos(p);
      const sy = Math.sin(y), cy = Math.cos(y);
      const se = Math.sin(e), ce = Math.cos(e);

      const world = v => {
        const [a, b, c] = v;
        const b1 = b * cr - c * sr, c1 = b * sr + c * cr;
        return [a * cp - c1 * sp, b1, a * sp + c1 * cp];
      };
      const view = v => {
        const a = v[0] * cy - v[1] * sy, b = v[0] * sy + v[1] * cy, z = v[2] - 0.54;
        return [b, z * ce - a * se, a * ce + z * se];
      };
      const proj = v => {
        const k = (cam / (cam - v[2])) * sc;
        return [W / 2 + v[0] * k, H * 0.54 - v[1] * k];
      };

      const accent = light ? "#0284a8" : "#00e5ff";
      const gridCol = light ? "rgba(2,132,168,0.16)" : "rgba(0,229,255,0.14)";

      // Holographic floor radar grid
      g.lineWidth = 1;
      g.strokeStyle = gridCol;
      g.beginPath();
      for (let i = -4; i <= 4; i++) {
        for (const q of [
          [[i * 0.36, -1.44, 0], [i * 0.36, 1.44, 0]],
          [[-1.44, i * 0.36, 0], [1.44, i * 0.36, 0]]
        ]) {
          const a = proj(view(q[0])), b = proj(view(q[1]));
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
        }
      }
      g.stroke();

      // Concentric holographic telemetry rings on floor
      for (const [rad, alpha, dash] of [[0.92, 0.28, []], [1.26, 0.16, [5, 7]]]) {
        g.save();
        g.strokeStyle = accent;
        g.globalAlpha = alpha;
        g.lineWidth = rad < 1 ? 1.4 : 1;
        g.setLineDash(dash);
        g.beginPath();
        for (let i = 0; i <= 48; i++) {
          const th = (i / 48) * Math.PI * 2;
          const pt = proj(view([Math.cos(th) * rad, Math.sin(th) * rad, 0]));
          i ? g.lineTo(pt[0], pt[1]) : g.moveTo(pt[0], pt[1]);
        }
        g.stroke();
        g.restore();
      }

      // Dynamic ground shadow pool shifting subtly with roll
      const shPt = proj(view([0, Math.sin(r) * 0.22, 0.01]));
      const sh = g.createRadialGradient(shPt[0], shPt[1], 4, shPt[0], shPt[1], sc * 0.85);
      sh.addColorStop(0, light ? "rgba(8,36,56,0.22)" : "rgba(0,229,255,0.24)");
      sh.addColorStop(0.55, light ? "rgba(8,36,56,0.08)" : "rgba(0,110,165,0.09)");
      sh.addColorStop(1, "rgba(0,0,0,0)");
      g.save();
      g.translate(shPt[0], shPt[1]);
      g.scale(1, 0.36);
      g.fillStyle = sh;
      g.beginPath();
      g.arc(0, 0, sc * 0.85, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // 3D Roll arc indicator under rear axle
      g.save();
      g.strokeStyle = accent;
      g.globalAlpha = dim ? 0.14 : 0.35;
      g.lineWidth = 1.2;
      g.beginPath();
      for (let d = -45; d <= 45; d += 5) {
        const th = d * DEG;
        const pt = proj(view([0, Math.sin(th) * 0.95, 0.54 + Math.cos(th) * 0.95]));
        d === -45 ? g.moveTo(pt[0], pt[1]) : g.lineTo(pt[0], pt[1]);
      }
      g.stroke();
      g.restore();

      g.globalAlpha = dim ? 0.36 : 1;

      const COL = light ? LIGHT_COL : DARK_COL;
      const L1 = [0.35, 0.72, 0.58];   // Key light
      const L2 = [-0.6, -0.45, 0.35];  // Cool cyan rim light
      const out = [];

      for (const f of faces) {
        const v = f.p.map(q => view(world(q)));
        const a = v[0], b = v[1], c = v[2];
        let n = [
          (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
          (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        ];
        const l = Math.hypot(...n) || 1;
        if (n[2] < 0) n = n.map(x => -x);
        const nd1 = Math.max(0, (n[0] * L1[0] + n[1] * L1[1] + n[2] * L1[2]) / l);
        const nd2 = Math.max(0, (n[0] * L2[0] + n[1] * L2[1] + n[2] * L2[2]) / l);
        const spec = Math.pow(Math.max(0, n[2] / l), 14) * (f.c === "paint" || f.c === "glass" || f.c === "gold" ? 0.42 : 0.14);
        const base = COL[f.c];
        const emissive = f.c === "lamp" || f.c === "tail" || f.c === "accent";
        const s = emissive ? 1.05 : 0.38 + 0.78 * nd1 + 0.22 * nd2;
        const rimR = light ? 0 : nd2 * 12;
        const rimG = light ? 0 : nd2 * 48;
        const rimB = light ? 0 : nd2 * 64;
        out.push({
          z: v.reduce((t, q) => t + q[2], 0) / v.length,
          col: [
            Math.min(255, (base[0] * s + rimR + spec * 190) | 0),
            Math.min(255, (base[1] * s + rimG + spec * 235) | 0),
            Math.min(255, (base[2] * s + rimB + spec * 255) | 0)
          ],
          type: f.c,
          v
        });
      }

      out.sort((a, b) => a.z - b.z);
      g.lineJoin = "round";
      g.lineWidth = 0.75;
      for (const f of out) {
        g.fillStyle = `rgb(${f.col[0]},${f.col[1]},${f.col[2]})`;
        g.strokeStyle = f.type === "paint" || f.type === "shell2"
          ? (light ? "rgba(2,132,168,0.22)" : "rgba(0,229,255,0.26)")
          : g.fillStyle;
        g.beginPath();
        f.v.forEach((q, i) => {
          const t = proj(q);
          i ? g.lineTo(t[0], t[1]) : g.moveTo(t[0], t[1]);
        });
        g.closePath();
        g.fill();
        g.stroke();
      }

      // Crisp holographic neon trim edges
      g.lineWidth = 1.15;
      for (const ed of edges) {
        const a = proj(view(world(ed.a))), b = proj(view(world(ed.b)));
        g.strokeStyle = ed.c === "neon"
          ? (light ? "rgba(2,132,168,0.75)" : "rgba(0,229,255,0.88)")
          : (light ? "rgba(2,132,168,0.22)" : "rgba(0,229,255,0.30)");
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }

      // Headlight & Taillight emissive bloom halos
      if (!dim) {
        for (const [pt3, color, rad] of [
          [[0.71, 0, 0.86], light ? "rgba(2,132,168,0.25)" : "rgba(180,245,255,0.45)", 0.24],
          [[-0.90, 0, 1.01], "rgba(255,46,85,0.52)", 0.20]
        ]) {
          const pt = proj(view(world(pt3)));
          const rPx = rad * sc;
          const gr = g.createRadialGradient(pt[0], pt[1], 1, pt[0], pt[1], rPx);
          gr.addColorStop(0, color);
          gr.addColorStop(1, "rgba(0,0,0,0)");
          g.fillStyle = gr;
          g.beginPath();
          g.arc(pt[0], pt[1], rPx, 0, Math.PI * 2);
          g.fill();
        }
      }

      g.globalAlpha = 1;
    }
  };
})();
