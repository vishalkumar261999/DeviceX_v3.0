import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";

/*
 * Showroom-grade procedural Three.js PBR Bajaj Pulsar NS400Z.
 * Features RoomEnvironment IBL reflections, RectAreaLight softboxes,
 * lofted compound-curved fuel tank & fairing geometry, procedural
 * CanvasTextures (tire tread, carbon weave, perforated rotors, turntable dial),
 * live relay lighting (DRLs, projector HB, fog pods, indicators, twin-blade tail),
 * smooth damped camera presets, and software-WebGL protection.
 */

const DEG = Math.PI / 180;
const _tmpVec = new THREE.Vector3();

const PRESETS = {
  hero:  { label: "3/4 Front", yaw: 0.68,  pitch: 0.21, dist: 2.82 },
  side:  { label: "Side",      yaw: 0.0,   pitch: 0.09, dist: 2.86 },
  front: { label: "Front",     yaw: 1.57,  pitch: 0.14, dist: 2.48 },
  rear:  { label: "Rear",      yaw: -1.57, pitch: 0.19, dist: 2.58 },
  top:   { label: "Top",       yaw: 0.45,  pitch: 1.04, dist: 3.15 }
};

const isSoftwareGl = (() => {
  try {
    const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch (_e) {
    return true;
  }
})();

const state = {
  ready: false,
  failed: false,
  canvas: null,
  renderer: null,
  scene: null,
  camera: null,
  bikeGroup: null,
  shadowMesh: null,
  hudText: null,
  dockBtns: [],
  targetRoll: 0,
  targetPitch: 0,
  curRoll: 0,
  curPitch: 0,
  orbitYaw: PRESETS.hero.yaw,
  orbitPitch: PRESETS.hero.pitch,
  orbitDist: PRESETS.hero.dist,
  goalYaw: PRESETS.hero.yaw,
  goalPitch: PRESETS.hero.pitch,
  goalDist: PRESETS.hero.dist,
  presetActive: false,
  activePreset: "hero",
  relayMask: 0,
  lights: {},
  dragging: false,
  lastX: 0,
  lastY: 0,
  lastTime: 0,
  rafId: 0
};

/* ---------- Procedural CanvasTexture Generators ---------- */
function makeCarbonTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#161a20";
  g.fillRect(0, 0, 128, 128);
  const step = 16;
  for (let y = 0; y < 128; y += step) {
    for (let x = 0; x < 128; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      const gr = g.createLinearGradient(x, y, x + step, y + step);
      if (alt) {
        gr.addColorStop(0, "#242a34");
        gr.addColorStop(0.5, "#14181e");
        gr.addColorStop(1, "#2a313c");
      } else {
        gr.addColorStop(0, "#12161b");
        gr.addColorStop(0.5, "#252b35");
        gr.addColorStop(1, "#12161b");
      }
      g.fillStyle = gr;
      g.fillRect(x, y, step, step);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.anisotropy = maxAniso;
  return t;
}

function makeTireTreadTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#888888";
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = "#1a1a1a";
  g.lineWidth = 6;
  g.lineCap = "round";
  // Angled sportbike rain siping grooves
  for (let i = -2; i < 10; i++) {
    const x = i * 32;
    g.beginPath();
    g.moveTo(x, 60);
    g.quadraticCurveTo(x + 14, 34, x + 28, 18);
    g.stroke();

    g.beginPath();
    g.moveTo(x + 16, 68);
    g.quadraticCurveTo(x + 30, 94, x + 44, 110);
    g.stroke();
  }
  // Subtle center crown channel
  g.lineWidth = 2;
  g.strokeStyle = "#555555";
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(256, 64);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  t.anisotropy = maxAniso;
  return t;
}

function makeBrushedMetalBump(maxAniso) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 256, 64);
  for (let y = 0; y < 64; y++) {
    const shade = 112 + Math.floor(Math.sin(y * 1.7) * 14 + ((y * 37) % 19));
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.fillRect(0, y, 256, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  return t;
}

function makeRadiatorTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#0e1217";
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 6) {
    g.fillStyle = "#2b3542";
    g.fillRect(0, y, 128, 2);
    g.fillStyle = "#161c24";
    g.fillRect(0, y + 2, 128, 2);
  }
  for (let x = 16; x < 128; x += 28) {
    g.fillStyle = "#1f2732";
    g.fillRect(x, 0, 2, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  return t;
}

function makeRotorTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Outer brushed stainless braking band
  const ring = g.createRadialGradient(cx, cy, 130, cx, cy, 248);
  ring.addColorStop(0, "#7c8999");
  ring.addColorStop(0.28, "#bac6d4");
  ring.addColorStop(0.65, "#9aa8b8");
  ring.addColorStop(1, "#cfd8e3");
  g.fillStyle = ring;
  g.beginPath();
  g.arc(cx, cy, 246, 0, Math.PI * 2);
  g.arc(cx, cy, 168, 0, Math.PI * 2, true);
  g.fill("evenodd");

  // Fine concentric lathe brushing marks
  g.strokeStyle = "rgba(40,50,62,0.18)";
  g.lineWidth = 1.5;
  for (let r = 176; r < 240; r += 8) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Drilled ventilation cooling holes
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const rr = 186 + k * 21;
      const aa = a + k * 0.095;
      g.beginPath();
      g.arc(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr, 6.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalCompositeOperation = "source-over";

  // Dark gunmetal inner spider carrier with 6 cutouts
  g.fillStyle = "#222933";
  g.beginPath();
  g.arc(cx, cy, 170, 0, Math.PI * 2);
  g.arc(cx, cy, 78, 0, Math.PI * 2, true);
  g.fill("evenodd");

  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.save();
    g.translate(cx, cy);
    g.rotate(a);
    g.beginPath();
    g.ellipse(122, 0, 26, 20, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.globalCompositeOperation = "source-over";

  // Floating rotor bobbins
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.fillStyle = "#94a3b8";
    g.beginPath();
    g.arc(cx + Math.cos(a) * 169, cy + Math.sin(a) * 169, 8.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1c222b";
    g.beginPath();
    g.arc(cx + Math.cos(a) * 169, cy + Math.sin(a) * 169, 4.2, 0, Math.PI * 2);
    g.fill();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

function makeTurntableTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d");
  const cx = 512, cy = 512;

  const base = g.createRadialGradient(cx, cy, 40, cx, cy, 500);
  base.addColorStop(0, "#1c2430");
  base.addColorStop(0.6, "#141a22");
  base.addColorStop(1, "#0e131a");
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 1024);

  // Subtle concentric rings
  for (const [r, col, w] of [[476, "rgba(148,163,184,0.28)", 3], [430, "rgba(56,189,248,0.24)", 2], [320, "rgba(148,163,184,0.10)", 1.5], [190, "rgba(148,163,184,0.08)", 1]]) {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Degree compass ticks
  for (let d = 0; d < 360; d += 5) {
    const a = (d * Math.PI) / 180;
    const major = d % 30 === 0;
    const med = d % 15 === 0;
    const r0 = major ? 434 : med ? 444 : 452;
    const r1 = 464;
    g.strokeStyle = major ? "rgba(56,189,248,0.52)" : "rgba(148,163,184,0.22)";
    g.lineWidth = major ? 2.5 : 1.2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.stroke();
  }

  // Subtle centerline axes
  g.strokeStyle = "rgba(148,163,184,0.08)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(96, cy);
  g.lineTo(928, cy);
  g.moveTo(cx, 96);
  g.lineTo(cx, 928);
  g.stroke();

  // Subtle forward arrow marker at +X
  g.fillStyle = "rgba(56,189,248,0.5)";
  g.beginPath();
  g.moveTo(926, cy);
  g.lineTo(902, cy - 10);
  g.lineTo(902, cy + 10);
  g.closePath();
  g.fill();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

/* ---------- Sculpted Geometry Helpers ---------- */
function makeCurvedShape(buildFn, depth, bevel, mat, zCenter = true) {
  const s = new THREE.Shape();
  buildFn(s);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 4,
    curveSegments: 16
  });
  if (zCenter) geo.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeTube(points, radius, mat, tubularSegs = 20, radialSegs = 10) {
  const vecs = points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function buildCylinderBetween(a, b, rTop, rBot, mat, segs = 16) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

/**
 * Parametric lofted NS400Z fuel tank with sculpted compound curves,
 * rounded top dome, muscular upper shoulders, and knee grip indentations.
 */
function buildLoftedTank(mat) {
  // Stations along X from rear seat junction (-0.19) to steering neck (+0.43)
  const stations = [
    { x: -0.19, yBot: 0.72, yTop: 0.82, wBot: 0.085, wMid: 0.115, wTop: 0.085 },
    { x: -0.11, yBot: 0.70, yTop: 0.87, wBot: 0.105, wMid: 0.132, wTop: 0.102 },
    { x: -0.02, yBot: 0.69, yTop: 0.96, wBot: 0.125, wMid: 0.165, wTop: 0.125 },
    { x:  0.09, yBot: 0.69, yTop: 1.03, wBot: 0.145, wMid: 0.212, wTop: 0.150 },
    { x:  0.20, yBot: 0.70, yTop: 1.045,wBot: 0.155, wMid: 0.228, wTop: 0.158 },
    { x:  0.31, yBot: 0.73, yTop: 1.005,wBot: 0.148, wMid: 0.208, wTop: 0.138 },
    { x:  0.39, yBot: 0.78, yTop: 0.935,wBot: 0.122, wMid: 0.158, wTop: 0.095 },
    { x:  0.44, yBot: 0.82, yTop: 0.885,wBot: 0.085, wMid: 0.102, wTop: 0.055 }
  ];

  const ringSegs = 28;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Build smooth closed cross-section ring at each station
  const sampled = [];
  for (let i = 0; i < stations.length; i++) sampled.push(stations[i]);
  const curveRows = 22;
  const lerpProp = (k, t) => {
    const f = t * (sampled.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(sampled.length - 1, i0 + 1);
    const u = f - i0;
    const s = u * u * (3 - 2 * u);
    return sampled[i0][k] + (sampled[i1][k] - sampled[i0][k]) * s;
  };

  for (let r = 0; r <= curveRows; r++) {
    const t = r / curveRows;
    const x = lerpProp("x", t);
    const yBot = lerpProp("yBot", t);
    const yTop = lerpProp("yTop", t);
    const wBot = lerpProp("wBot", t);
    const wMid = lerpProp("wMid", t);
    const wTop = lerpProp("wTop", t);
    const yMid = (yBot + yTop) * 0.52;
    const hHalf = (yTop - yBot) * 0.5;

    for (let c = 0; c <= ringSegs; c++) {
      const a = (c / ringSegs) * Math.PI * 2; // 0 = top, PI = bottom
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);

      // Blend horizontal width smoothly between top crown, muscular shoulder, and lower tuck
      const w = cosA > 0
        ? wTop * Math.pow(cosA, 1.35) + wMid * (1 - Math.pow(cosA, 1.35))
        : wBot * Math.pow(-cosA, 1.4) + wMid * (1 - Math.pow(-cosA, 1.4));

      // Subtle knee-grip sculpt along lower sides toward the rear
      const kneeIndent = (t < 0.5 && cosA < 0.2 && cosA > -0.65)
        ? 0.022 * (1 - t * 2) * Math.pow(Math.abs(sinA), 1.5)
        : 0;

      // Slight crisp crease line along shoulder
      const crease = Math.exp(-Math.pow((cosA - 0.35) * 6, 2)) * 0.012;
      const z = sinA * Math.max(0.02, w - kneeIndent + crease);
      const y = yMid + cosA * hHalf;
      positions.push(x, y, z);
      uvs.push(t, c / ringSegs);
    }
  }

  const stride = ringSegs + 1;
  for (let r = 0; r < curveRows; r++) {
    for (let c = 0; c < ringSegs; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      indices.push(a, e, b, b, e, d);
    }
  }

  // Cap front & rear centers
  const backCenterIdx = positions.length / 3;
  positions.push(stations[0].x, (stations[0].yBot + stations[0].yTop) * 0.5, 0);
  uvs.push(0, 0.5);
  for (let c = 0; c < ringSegs; c++) indices.push(backCenterIdx, c + 1, c);

  const frontStart = curveRows * stride;
  const frontCenterIdx = positions.length / 3;
  const last = stations[stations.length - 1];
  positions.push(last.x, (last.yBot + last.yTop) * 0.5, 0);
  uvs.push(1, 0.5);
  for (let c = 0; c < ringSegs; c++) indices.push(frontCenterIdx, frontStart + c, frontStart + c + 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildWheel(x, radius, halfWidth, mats, isFront, rotorTex) {
  const g = new THREE.Group();
  g.position.set(x, radius, 0);

  // Sport tire profile via smooth LatheGeometry
  const rimR = radius * 0.68;
  const tirePts = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI - Math.PI / 2;
    const yOff = Math.sin(t) * halfWidth;
    const r = rimR + (radius - rimR) * Math.pow(Math.cos(t), 0.54);
    tirePts.push(new THREE.Vector2(r, yOff));
  }
  const tireGeo = new THREE.LatheGeometry(tirePts, 48);
  tireGeo.rotateX(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tire);
  tire.castShadow = true;
  tire.receiveShadow = true;
  g.add(tire);

  // Gloss dark alloy rim barrel + recessed bead seat
  const barrelGeo = new THREE.CylinderGeometry(rimR, rimR, halfWidth * 1.44, 40, 1, true);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.alloy);
  barrel.material.side = THREE.DoubleSide;
  g.add(barrel);

  // Brushed outer rim lip + subtle NS-style crimson accent pinstripe arcs
  for (const s of [-1, 1]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.992, 0.0085, 10, 48), mats.alloyLip);
    lip.position.z = s * halfWidth * 0.71;
    g.add(lip);

    // Three sleek red pinstripe arcs around each rim side
    for (let k = 0; k < 3; k++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.995, 0.0038, 6, 18, Math.PI * 0.36), mats.rimStripe);
      arc.position.z = s * halfWidth * 0.745;
      arc.rotation.z = k * ((Math.PI * 2) / 3) + 0.15;
      g.add(arc);
    }
  }

  // Central machined hub
  const hubGeo = new THREE.CylinderGeometry(0.058, 0.058, halfWidth * 1.72, 24);
  hubGeo.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(hubGeo, mats.darkMetal));

  // 5 sculpted split Y-spokes
  for (let i = 0; i < 5; i++) {
    const baseA = (i / 5) * Math.PI * 2;
    for (const s of [-1, 1]) {
      const a0 = baseA + s * 0.11;
      const aMid = baseA + s * 0.16;
      const a1 = baseA + s * 0.25;
      g.add(buildCylinderBetween(
        [Math.cos(a0) * 0.052, Math.sin(a0) * 0.052, 0],
        [Math.cos(aMid) * (rimR * 0.48), Math.sin(aMid) * (rimR * 0.48), 0],
        0.011, 0.016, mats.alloy, 10
      ));
      g.add(buildCylinderBetween(
        [Math.cos(aMid) * (rimR * 0.48), Math.sin(aMid) * (rimR * 0.48), 0],
        [Math.cos(a1) * (rimR * 0.97), Math.sin(a1) * (rimR * 0.97), 0],
        0.009, 0.012, mats.alloy, 10
      ));
    }
  }

  // Perforated floating brake disc (procedural alpha texture!)
  const discR = isFront ? radius * 0.515 : radius * 0.415;
  const side = 1; // right side (+Z)
  const rotorMat = new THREE.MeshStandardMaterial({
    map: rotorTex,
    transparent: true,
    alphaTest: 0.25,
    metalness: 0.88,
    roughness: 0.26,
    side: THREE.DoubleSide
  });
  const rotorMesh = new THREE.Mesh(new THREE.PlaneGeometry(discR * 2, discR * 2), rotorMat);
  rotorMesh.position.z = side * (halfWidth * 0.85 + 0.01);
  g.add(rotorMesh);

  // Inner ABS tone ring
  const absRing = new THREE.Mesh(new THREE.RingGeometry(discR * 0.34, discR * 0.43, 32), mats.steel);
  absRing.position.z = side * (halfWidth * 0.85 + 0.014);
  absRing.material.side = THREE.DoubleSide;
  g.add(absRing);

  // Radial brake caliper (gold/bronze anodized accent)
  const cal = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.056, 0.044), mats.darkMetal);
  cal.position.set(isFront ? -discR * 0.68 : discR * 0.52, isFront ? discR * 0.48 : discR * 0.52, side * (halfWidth * 0.85 + 0.02));
  cal.rotation.z = isFront ? -0.58 : 0.45;
  g.add(cal);

  // Rear left drive sprocket (-Z)
  if (!isFront) {
    const sprGeo = new THREE.RingGeometry(0.068, 0.118, 28);
    const spr = new THREE.Mesh(sprGeo, mats.steel);
    spr.position.z = -(halfWidth * 0.85 + 0.012);
    spr.material.side = THREE.DoubleSide;
    g.add(spr);
    const sprHub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.014, 16).rotateX(Math.PI / 2), mats.darkMetal);
    sprHub.position.z = -(halfWidth * 0.85 + 0.012);
    g.add(sprHub);
  }

  return g;
}

function buildBeamCone(len, radius, color, opacity) {
  const geo = new THREE.ConeGeometry(radius, len, 32, 1, true);
  geo.translate(0, -len / 2, 0);
  geo.rotateZ(Math.PI / 2); // Apex at origin, opens forward along +X
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  return mesh;
}

function buildMotorcycle(maxAniso) {
  const bike = new THREE.Group();
  const lights = { drlL: [], drlR: [], hb: [], fog: [], indL: [], indR: [], tail: [], spot: null };

  const carbonTex = makeCarbonTexture(maxAniso);
  const treadTex = makeTireTreadTexture(maxAniso);
  const brushedBump = makeBrushedMetalBump(maxAniso);
  const radiatorTex = makeRadiatorTexture(maxAniso);
  const rotorTex = makeRotorTexture(maxAniso);

  const mats = {
    // Primary metallic graphite clearcoat paint
    paint: new THREE.MeshPhysicalMaterial({
      color: 0x333f4d,
      metalness: 0.72,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08
    }),
    // Deep satin graphite secondary fairing
    paintDark: new THREE.MeshPhysicalMaterial({
      color: 0x1b222b,
      metalness: 0.48,
      roughness: 0.42,
      clearcoat: 0.55,
      clearcoatRoughness: 0.25
    }),
    carbon: makeMat({
      map: carbonTex,
      metalness: 0.28,
      roughness: 0.36
    }),
    trim: makeMat({ color: 0x161b22, metalness: 0.14, roughness: 0.78 }),
    tire: makeMat({
      color: 0x191e24,
      bumpMap: treadTex,
      bumpScale: 0.009,
      metalness: 0.04,
      roughness: 0.88
    }),
    alloy: makeMat({ color: 0x1b222b, metalness: 0.82, roughness: 0.26 }),
    alloyLip: makeMat({ color: 0x8fa0b2, metalness: 0.92, roughness: 0.18 }),
    rimStripe: makeMat({ color: 0xe11d48, metalness: 0.35, roughness: 0.35 }),
    goldFork: new THREE.MeshPhysicalMaterial({
      color: 0xd4b064,
      metalness: 0.94,
      roughness: 0.2,
      bumpMap: brushedBump,
      bumpScale: 0.0012,
      clearcoat: 0.35
    }),
    chrome: makeMat({ color: 0xe2e8f0, metalness: 0.98, roughness: 0.12 }),
    steel: makeMat({ color: 0xaab7c4, metalness: 0.9, roughness: 0.24 }),
    frame: makeMat({ color: 0x2a3441, metalness: 0.78, roughness: 0.32 }),
    darkMetal: makeMat({ color: 0x202730, metalness: 0.72, roughness: 0.38 }),
    engine: makeMat({ color: 0x252c35, metalness: 0.62, roughness: 0.46 }),
    bronze: makeMat({ color: 0x7c6a52, metalness: 0.78, roughness: 0.30 }),
    radiator: makeMat({ map: radiatorTex, metalness: 0.65, roughness: 0.45 }),
    seat: makeMat({ color: 0x1b1f26, metalness: 0.02, roughness: 0.95 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x0f1a26,
      metalness: 0.1,
      roughness: 0.06,
      transparent: true,
      opacity: 0.74,
      clearcoat: 1.0
    }),
    spring: makeMat({ color: 0xdc2626, metalness: 0.52, roughness: 0.28 }),
    chain: makeMat({ color: 0x9c824e, metalness: 0.85, roughness: 0.3 }),
    drlL: makeMat({ color: 0xe2e8f0, emissive: 0xffffff, emissiveIntensity: 0.08, roughness: 0.18 }),
    drlR: makeMat({ color: 0xe2e8f0, emissive: 0xffffff, emissiveIntensity: 0.08, roughness: 0.18 }),
    hb: makeMat({ color: 0xe0f2fe, emissive: 0x93c5fd, emissiveIntensity: 0.12, roughness: 0.1 }),
    fog: makeMat({ color: 0xcbd5e1, emissive: 0xf59e0b, emissiveIntensity: 0.0, roughness: 0.15 }),
    indL: makeMat({ color: 0x334155, emissive: 0x22c55e, emissiveIntensity: 0.0, roughness: 0.22 }),
    indR: makeMat({ color: 0x334155, emissive: 0x22c55e, emissiveIntensity: 0.0, roughness: 0.22 }),
    tail: makeMat({ color: 0x7f1d1d, emissive: 0xef4444, emissiveIntensity: 0.35, roughness: 0.2 })
  };

  // Wheels flush at y = 0
  bike.add(buildWheel(0.72, 0.315, 0.058, mats, true, rotorTex));
  bike.add(buildWheel(-0.71, 0.315, 0.088, mats, false, rotorTex));

  // Upside-Down Champagne-Gold Front Forks (24° factory rake)
  for (const s of [-1, 1]) {
    bike.add(buildCylinderBetween([0.72, 0.315, s * 0.105], [0.605, 0.565, s * 0.105], 0.022, 0.021, mats.chrome, 18));
    bike.add(buildCylinderBetween([0.605, 0.565, s * 0.105], [0.465, 0.905, s * 0.105], 0.029, 0.027, mats.goldFork, 20));
    // CNC fork cap
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.029, 0.018, 16), mats.steel);
    cap.position.set(0.465, 0.912, s * 0.105);
    cap.rotation.z = 0.41;
    bike.add(cap);
    // Lower axle bracket + amber side reflector
    const lug = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.072, 0.036), mats.darkMetal);
    lug.position.set(0.72, 0.315, s * 0.105);
    bike.add(lug);
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.058, 0.008), makeMat({ color: 0xea580c, roughness: 0.28 }));
    refl.position.set(0.675, 0.435, s * 0.132);
    refl.rotation.z = 0.41;
    bike.add(refl);
  }
  // Upper & lower triple clamps
  for (const [x, y] of [[0.47, 0.895], [0.54, 0.745]]) {
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.026, 0.258), mats.darkMetal);
    clamp.position.set(x, y, 0);
    clamp.rotation.z = 0.41;
    bike.add(clamp);
  }

  // Curved Front Fender hugging front tire
  const fender = makeCurvedShape(s => {
    s.moveTo(0.54, 0.56);
    s.quadraticCurveTo(0.72, 0.675, 0.94, 0.575);
    s.lineTo(0.905, 0.535);
    s.quadraticCurveTo(0.72, 0.63, 0.575, 0.525);
    s.closePath();
  }, 0.138, 0.013, mats.paint);
  bike.add(fender);

  // Rear Box-Section Swingarm + Hugger + Drive Chain
  for (const s of [-1, 1]) {
    bike.add(buildCylinderBetween([-0.71, 0.315, s * 0.122], [-0.18, 0.395, s * 0.108], 0.026, 0.032, mats.darkMetal, 8));
  }
  const hugger = makeCurvedShape(s => {
    s.moveTo(-0.42, 0.59);
    s.quadraticCurveTo(-0.56, 0.665, -0.71, 0.61);
    s.lineTo(-0.70, 0.57);
    s.quadraticCurveTo(-0.56, 0.625, -0.44, 0.555);
    s.closePath();
  }, 0.165, 0.008, mats.carbon);
  bike.add(hugger);

  // Drive chain runs (left side -Z)
  bike.add(buildCylinderBetween([-0.71, 0.422, -0.095], [-0.10, 0.398, -0.095], 0.008, 0.008, mats.chain, 6));
  bike.add(buildCylinderBetween([-0.71, 0.212, -0.095], [-0.10, 0.312, -0.095], 0.008, 0.008, mats.chain, 6));

  // Red helical rear monoshock coil
  const coilPts = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    const a = t * Math.PI * 11;
    coilPts.push([-0.21 - t * 0.19 + Math.cos(a) * 0.028, 0.63 - t * 0.23, Math.sin(a) * 0.028]);
  }
  bike.add(makeTube(coilPts, 0.0085, mats.spring, 48, 8));
  bike.add(buildCylinderBetween([-0.19, 0.65, 0], [-0.42, 0.38, 0], 0.014, 0.014, mats.chrome, 10));

  // Sculpted Steel Perimeter Frame (classic Pulsar NS dual-beam frame)
  for (const s of [-1, 1]) {
    bike.add(makeTube([
      [0.44, 0.815, s * 0.09],
      [0.32, 0.725, s * 0.148],
      [0.05, 0.575, s * 0.148],
      [-0.17, 0.41, s * 0.128]
    ], 0.024, mats.frame, 18, 10));
    bike.add(makeTube([
      [0.36, 0.63, s * 0.138],
      [0.07, 0.465, s * 0.142],
      [-0.16, 0.385, s * 0.122]
    ], 0.016, mats.frame, 14, 8));
    // Rear subframe + billet aluminum passenger footpeg stay
    bike.add(makeTube([
      [-0.13, 0.67, s * 0.105],
      [-0.44, 0.79, s * 0.095],
      [-0.80, 0.91, s * 0.068]
    ], 0.017, mats.darkMetal, 12, 8));
    bike.add(buildCylinderBetween([-0.24, 0.42, s * 0.132], [-0.39, 0.52, s * 0.175], 0.012, 0.014, mats.steel, 8));
    bike.add(buildCylinderBetween([-0.39, 0.52, s * 0.175], [-0.39, 0.52, s * 0.245], 0.0085, 0.0085, mats.steel, 8));
    // Rider rearset footpeg + heel guard
    bike.add(buildCylinderBetween([-0.14, 0.36, s * 0.145], [-0.14, 0.36, s * 0.235], 0.009, 0.009, mats.steel, 8));
  }

  // Sculpted Engine Block + Bronze Clutch/Stator Covers + Cooling Fins + Radiator
  const engine = makeCurvedShape(s => {
    s.moveTo(-0.15, 0.28);
    s.lineTo(0.24, 0.27);
    s.quadraticCurveTo(0.32, 0.39, 0.28, 0.54);
    s.lineTo(0.20, 0.65);
    s.lineTo(-0.04, 0.65);
    s.quadraticCurveTo(-0.17, 0.56, -0.18, 0.44);
    s.closePath();
  }, 0.235, 0.022, mats.engine);
  bike.add(engine);

  // Cylinder head cooling fin accent ribs
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.009, 0.26), mats.steel);
    fin.position.set(0.11, 0.52 + i * 0.028, 0);
    fin.rotation.z = -0.12;
    bike.add(fin);
  }

  // Machined bronze clutch & stator covers
  const coverGeo = new THREE.CylinderGeometry(0.088, 0.095, 0.044, 24).rotateX(Math.PI / 2);
  const clutch = new THREE.Mesh(coverGeo, mats.bronze);
  clutch.position.set(0.02, 0.365, 0.138);
  bike.add(clutch);
  const clutchRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.007, 8, 24), mats.darkMetal);
  clutchRing.position.set(0.02, 0.365, 0.16);
  bike.add(clutchRing);

  const stator = new THREE.Mesh(coverGeo, mats.bronze);
  stator.scale.set(0.84, 0.84, 0.88);
  stator.position.set(-0.02, 0.375, -0.134);
  bike.add(stator);

  // Liquid-cooled radiator with louver texture
  const radFrame = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.25, 0.305), mats.darkMetal);
  radFrame.position.set(0.36, 0.535, 0);
  radFrame.rotation.z = -0.32;
  const radCore = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.22), mats.radiator);
  radCore.position.set(0.028, 0, 0);
  radCore.rotation.y = Math.PI / 2;
  radFrame.add(radCore);
  bike.add(radFrame);

  // Carbon-weave belly pan spoiler
  const belly = makeCurvedShape(s => {
    s.moveTo(-0.20, 0.215);
    s.quadraticCurveTo(0.08, 0.185, 0.38, 0.275);
    s.lineTo(0.27, 0.355);
    s.quadraticCurveTo(0.05, 0.275, -0.16, 0.285);
    s.closePath();
  }, 0.255, 0.015, mats.carbon);
  bike.add(belly);

  // Stainless header pipe + compact underbelly exhaust muffler + brushed tip
  bike.add(makeTube([[0.28, 0.48, 0.0], [0.34, 0.30, 0.06], [0.16, 0.20, 0.085], [-0.22, 0.23, 0.095]], 0.021, mats.bronze, 20, 10));
  const muffler = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.088, 0.105), mats.carbon);
  muffler.position.set(-0.22, 0.245, 0.108);
  bike.add(muffler);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.033, 0.09, 18).rotateZ(Math.PI / 2), mats.chrome);
  tip.position.set(-0.405, 0.245, 0.108);
  bike.add(tip);

  // Lofted Compound-Curved Fuel Tank + Carbon Center Spine Pad
  bike.add(buildLoftedTank(mats.paint));
  const spinePad = makeCurvedShape(s => {
    s.moveTo(-0.14, 0.825);
    s.quadraticCurveTo(0.12, 1.075, 0.37, 0.945);
    s.lineTo(0.36, 0.925);
    s.quadraticCurveTo(0.12, 1.055, -0.13, 0.81);
    s.closePath();
  }, 0.062, 0.006, mats.carbon);
  bike.add(spinePad);

  // Sculpted Forward Tank Shrouds with Metallic Accent Crease
  for (const s of [-1, 1]) {
    const shroud = makeCurvedShape(sh => {
      sh.moveTo(0.14, 0.665);
      sh.quadraticCurveTo(0.34, 0.605, 0.56, 0.745);
      sh.lineTo(0.455, 0.895);
      sh.quadraticCurveTo(0.28, 0.90, 0.10, 0.775);
      sh.closePath();
    }, 0.038, 0.02, mats.paint);
    shroud.position.z = s * 0.165;
    shroud.rotation.y = s * -0.075;
    bike.add(shroud);

    const accent = makeCurvedShape(sh => {
      sh.moveTo(0.22, 0.695);
      sh.lineTo(0.515, 0.665);
      sh.lineTo(0.495, 0.735);
      sh.lineTo(0.24, 0.76);
      sh.closePath();
    }, 0.014, 0.004, mats.paintDark);
    accent.position.z = s * 0.194;
    accent.rotation.y = s * -0.075;
    bike.add(accent);

    // Subtle red speed-stripe accent echoing NS400Z livery
    const stripe = makeCurvedShape(sh => {
      sh.moveTo(0.26, 0.775);
      sh.lineTo(0.485, 0.765);
      sh.lineTo(0.47, 0.785);
      sh.lineTo(0.255, 0.798);
      sh.closePath();
    }, 0.008, 0.002, mats.rimStripe);
    stripe.position.z = s * 0.201;
    stripe.rotation.y = s * -0.075;
    bike.add(stripe);

    // Mid-frame side panel
    const midP = makeCurvedShape(sh => {
      sh.moveTo(-0.46, 0.685);
      sh.quadraticCurveTo(-0.24, 0.60, -0.06, 0.605);
      sh.lineTo(-0.04, 0.725);
      sh.quadraticCurveTo(-0.22, 0.765, -0.42, 0.795);
      sh.closePath();
    }, 0.032, 0.012, mats.trim);
    midP.position.z = s * 0.126;
    bike.add(midP);
  }

  // Sculpted Split Rider & Pillion Seat
  const riderSeat = makeCurvedShape(s => {
    s.moveTo(-0.42, 0.735);
    s.quadraticCurveTo(-0.24, 0.715, -0.08, 0.72);
    s.lineTo(-0.05, 0.785);
    s.quadraticCurveTo(-0.24, 0.775, -0.40, 0.818);
    s.closePath();
  }, 0.205, 0.022, mats.seat);
  bike.add(riderSeat);

  const pillionSeat = makeCurvedShape(s => {
    s.moveTo(-0.75, 0.895);
    s.quadraticCurveTo(-0.59, 0.835, -0.45, 0.81);
    s.lineTo(-0.44, 0.88);
    s.quadraticCurveTo(-0.59, 0.92, -0.71, 0.95);
    s.closePath();
  }, 0.165, 0.018, mats.seat);
  bike.add(pillionSeat);

  // Swept-Up Compact Tail Cowl + Split Aluminum Grab Rails + Twin-Blade LED Tail
  const tail = makeCurvedShape(s => {
    s.moveTo(-0.92, 0.91);
    s.quadraticCurveTo(-0.68, 0.775, -0.36, 0.735);
    s.lineTo(-0.44, 0.845);
    s.quadraticCurveTo(-0.68, 0.92, -0.90, 0.96);
    s.closePath();
  }, 0.15, 0.022, mats.paint);
  bike.add(tail);

  for (const s of [-1, 1]) {
    bike.add(makeTube([[-0.56, 0.875, s * 0.095], [-0.76, 0.955, s * 0.082], [-0.885, 0.965, s * 0.052]], 0.012, mats.darkMetal, 10, 6));
    // Pulsar signature twin-blade vertical LED tail light strips
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.068, 0.014), mats.tail);
    blade.position.set(-0.918, 0.928, s * 0.036);
    blade.rotation.set(0, 0, -0.35);
    bike.add(blade);
    lights.tail.push(mats.tail);
  }

  // Tail tidy fender + license plate
  bike.add(buildCylinderBetween([-0.82, 0.85, 0], [-0.99, 0.69, 0], 0.012, 0.016, mats.trim, 6));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.11, 0.145), mats.darkMetal);
  plate.position.set(-1.01, 0.64, 0);
  plate.rotation.z = -0.36;
  bike.add(plate);

  // Aggressive Sculpted NS400Z Headlight Mask + Recessed Housing + Flyscreen
  const cowl = makeCurvedShape(s => {
    s.moveTo(0.49, 0.775);
    s.quadraticCurveTo(0.60, 0.72, 0.70, 0.745);
    s.lineTo(0.765, 0.855);
    s.lineTo(0.695, 0.975);
    s.quadraticCurveTo(0.58, 0.985, 0.49, 0.92);
    s.closePath();
  }, 0.195, 0.026, mats.paintDark);
  bike.add(cowl);

  const visor = makeCurvedShape(s => {
    s.moveTo(0.51, 0.945);
    s.lineTo(0.68, 0.955);
    s.quadraticCurveTo(0.62, 1.085, 0.54, 1.115);
    s.lineTo(0.49, 1.03);
    s.closePath();
  }, 0.15, 0.012, mats.glass);
  bike.add(visor);

  // Instrument TFT dash screen behind flyscreen
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.068, 0.125), makeMat({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.35, roughness: 0.15 }));
  dash.position.set(0.535, 1.01, 0);
  dash.rotation.z = -0.6;
  bike.add(dash);

  // Central LED Projector Headlight + Metallic Bezel + Volumetric Beam Cone
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.008, 10, 28).rotateY(Math.PI / 2), mats.chrome);
  bezel.position.set(0.77, 0.858, 0);
  bike.add(bezel);

  const projector = new THREE.Mesh(new THREE.SphereGeometry(0.040, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.65).rotateZ(-Math.PI / 2), mats.hb);
  projector.position.set(0.758, 0.858, 0);
  bike.add(projector);
  lights.hb.push(mats.hb);

  const hbBeam = buildBeamCone(2.65, 0.64, 0x93c5fd, 0.22);
  hbBeam.position.set(0.775, 0.858, 0);
  hbBeam.rotation.z = -0.14;
  bike.add(hbBeam);
  lights.hbBeam = hbBeam;

  // Iconic Twin Lightning-Bolt LED DRL Strips
  for (const s of [-1, 1]) {
    const drlMat = s < 0 ? mats.drlL : mats.drlR;
    const bolt = makeTube([
      [0.715, 0.942, s * 0.105],
      [0.745, 0.922, s * 0.058],
      [0.738, 0.885, s * 0.095],
      [0.768, 0.805, s * 0.062]
    ], 0.0085, drlMat, 14, 8);
    bike.add(bolt);
    (s < 0 ? lights.drlL : lights.drlR).push(drlMat);
  }

  // Tapered Handlebars + Grips + Levers + Mirrors + Indicators + Crash Guard Fog Pods
  for (const s of [-1, 1]) {
    bike.add(makeTube([[0.46, 0.935, 0], [0.45, 0.985, s * 0.125], [0.40, 1.005, s * 0.34]], 0.0135, mats.darkMetal, 10, 8));
    bike.add(buildCylinderBetween([0.415, 0.999, s * 0.275], [0.388, 1.008, s * 0.405], 0.0175, 0.0175, mats.tire, 12));
    // Bar-end weight
    bike.add(buildCylinderBetween([0.388, 1.008, s * 0.405], [0.384, 1.009, s * 0.422], 0.014, 0.014, mats.steel, 12));
    // Brake / clutch lever
    bike.add(makeTube([[0.44, 0.998, s * 0.27], [0.47, 0.995, s * 0.33], [0.455, 0.992, s * 0.39]], 0.0045, mats.steel, 6, 6));
    // Mirror stalk + sharp sculpted aerodynamic housing
    bike.add(makeTube([[0.45, 0.995, s * 0.245], [0.48, 1.135, s * 0.305], [0.47, 1.175, s * 0.375]], 0.007, mats.darkMetal, 8, 6));
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.058, 0.12), mats.paintDark);
    mir.position.set(0.47, 1.185, s * 0.415);
    mir.rotation.set(0, s * 0.28, s * -0.1);
    bike.add(mir);

    // Slim LED turn indicators (front & rear)
    const indMat = s < 0 ? mats.indL : mats.indR;
    const fStalk = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.082), indMat);
    fStalk.position.set(0.60, 0.975, s * 0.185);
    bike.add(fStalk);
    const rStalk = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.075), indMat);
    rStalk.position.set(-0.93, 0.725, s * 0.135);
    bike.add(rStalk);
    (s < 0 ? lights.indL : lights.indR).push(indMat);

    // Steel crash guard hoop + finned auxiliary amber fog pod + volumetric beam
    bike.add(makeTube([
      [0.34, 0.575, s * 0.145],
      [0.325, 0.555, s * 0.29],
      [0.24, 0.43, s * 0.295],
      [0.20, 0.39, s * 0.145]
    ], 0.0115, mats.darkMetal, 14, 8));

    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.068, 18).rotateZ(Math.PI / 2), mats.darkMetal);
    pod.position.set(0.325, 0.498, s * 0.28);
    bike.add(pod);
    const podRim = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.004, 8, 20).rotateY(Math.PI / 2), mats.steel);
    podRim.position.set(0.358, 0.498, s * 0.28);
    bike.add(podRim);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.029, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6).rotateZ(-Math.PI / 2), mats.fog);
    lens.position.set(0.352, 0.498, s * 0.28);
    bike.add(lens);

    const fogBeam = buildBeamCone(2.25, 0.42, 0xfbbf24, 0.20);
    fogBeam.position.set(0.365, 0.498, s * 0.28);
    fogBeam.rotation.z = -0.18;
    bike.add(fogBeam);
    lights.fog.push(fogBeam);
  }
  lights.fogMat = mats.fog;

  // Dynamic headlight SpotLight illuminating turntable ahead
  const spot = new THREE.SpotLight(0xbae6fd, 0, 6.0, Math.PI / 5, 0.58, 1.4);
  spot.position.set(0.77, 0.858, 0);
  spot.target.position.set(3.4, 0, 0);
  bike.add(spot);
  bike.add(spot.target);
  lights.spot = spot;

  return { bike, lights };
}

function buildShowroomFloor(scene, maxAniso) {
  const dialTex = makeTurntableTexture(maxAniso);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.48, 1.56, 0.055, 72),
    new THREE.MeshStandardMaterial({
      color: 0x111720,
      metalness: 0.42,
      roughness: 0.52
    })
  );
  plinth.position.y = -0.0285;
  plinth.receiveShadow = true;
  scene.add(plinth);

  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(1.47, 72).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: dialTex,
      metalness: 0.25,
      roughness: 0.56,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    })
  );
  dial.position.y = 0.001;
  dial.receiveShadow = true;
  scene.add(dial);

  // Subtle brushed aluminum outer turntable bevel ring
  const trimRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.485, 0.011, 10, 72).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.88, roughness: 0.28 })
  );
  trimRing.position.y = -0.001;
  scene.add(trimRing);

  // Soft radial contact shadow plane directly beneath both tires
  const sc = document.createElement("canvas");
  sc.width = sc.height = 256;
  const g = sc.getContext("2d");
  const grad = g.createRadialGradient(128, 128, 14, 128, 128, 122);
  grad.addColorStop(0, "rgba(0,0,0,0.82)");
  grad.addColorStop(0.5, "rgba(0,0,0,0.34)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(sc);
  const shMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 0.92),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  shMesh.rotation.x = -Math.PI / 2;
  shMesh.position.y = 0.003;
  scene.add(shMesh);

  return shMesh;
}

function makeMat(opts) {
  return new THREE.MeshStandardMaterial(opts);
}

function wrapCanvasAndUI(canvas) {
  if (canvas.parentElement && canvas.parentElement.classList.contains("bike3d-wrap")) {
    return;
  }
  const wrap = document.createElement("div");
  wrap.className = "bike3d-wrap";
  canvas.parentNode.insertBefore(wrap, canvas);
  wrap.appendChild(canvas);

  const hud = document.createElement("div");
  hud.className = "bike3d-hud";
  hud.innerHTML = `<b>Pulsar NS400Z</b><span id="bike3dAngles">Roll 0.0° · Pitch 0.0°</span>`;
  wrap.appendChild(hud);
  state.hudText = hud.querySelector("#bike3dAngles");

  const hint = document.createElement("div");
  hint.className = "bike3d-hint";
  hint.textContent = "Drag to orbit · Scroll to zoom · Double-click to reset";
  wrap.appendChild(hint);

  const dock = document.createElement("div");
  dock.className = "bike3d-dock";
  state.dockBtns = [];
  for (const [key, cfg] of Object.entries(PRESETS)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = cfg.label;
    btn.dataset.preset = key;
    if (key === state.activePreset) btn.classList.add("on");
    btn.onclick = () => applyPreset(key);
    dock.appendChild(btn);
    state.dockBtns.push(btn);
  }
  wrap.appendChild(dock);
}

function applyPreset(key) {
  const p = PRESETS[key];
  if (!p) return;
  state.goalYaw = p.yaw;
  state.goalPitch = p.pitch;
  state.goalDist = p.dist;
  state.presetActive = true;
  state.activePreset = key;
  for (const b of state.dockBtns) b.classList.toggle("on", b.dataset.preset === key);
}

function init(canvas) {
  if (state.failed) return false;
  if (state.ready && state.canvas === canvas) return true;

  try {
    wrapCanvasAndUI(canvas);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: "high-performance"
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x10161e, 0.085);

    // Zero-dependency procedural studio environment map for crisp metallic & clearcoat reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.95;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.05, 30);

    // Studio three-point lighting + cool/warm contrast
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x111827, 0.9));

    const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
    key.position.set(3.4, 4.8, 3.2);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 14;
      key.shadow.camera.left = -2.2;
      key.shadow.camera.right = 2.2;
      key.shadow.camera.top = 2.2;
      key.shadow.camera.bottom = -2.2;
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.02;
    }
    scene.add(key);

    const fill = new THREE.DirectionalLight(0x93c5fd, 1.0);
    fill.position.set(-3.4, 2.2, 2.5);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0x38bdf8, 1.65);
    rim.position.set(-2.4, 2.9, -3.4);
    scene.add(rim);

    // Studio softbox highlights on hardware GPUs
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const topBox = new THREE.RectAreaLight(0xeef6ff, 2.4, 3.8, 1.4);
      topBox.position.set(0, 3.2, 0.4);
      topBox.lookAt(0, 0.6, 0);
      scene.add(topBox);

      const sideBox = new THREE.RectAreaLight(0xdbeafe, 1.6, 2.4, 0.8);
      sideBox.position.set(1.2, 1.5, 2.8);
      sideBox.lookAt(0, 0.65, 0);
      scene.add(sideBox);
    }

    const shadowMesh = buildShowroomFloor(scene, maxAniso);
    const { bike, lights } = buildMotorcycle(maxAniso);
    scene.add(bike);

    // Smooth interactive orbit controls
    canvas.addEventListener("pointerdown", e => {
      state.dragging = true;
      state.presetActive = false;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (_err) {}
    });
    canvas.addEventListener("pointermove", e => {
      if (!state.dragging) return;
      const dx = e.clientX - state.lastX;
      const dy = e.clientY - state.lastY;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      state.orbitYaw -= dx * 0.0085;
      state.orbitPitch = Math.max(0.04, Math.min(1.18, state.orbitPitch + dy * 0.0065));
      for (const b of state.dockBtns) b.classList.remove("on");
    });
    const endDrag = () => { state.dragging = false; };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("wheel", e => {
      e.preventDefault();
      state.presetActive = false;
      state.orbitDist = Math.max(1.75, Math.min(4.8, state.orbitDist + e.deltaY * 0.002));
    }, { passive: false });
    canvas.addEventListener("dblclick", () => applyPreset("hero"));
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); state.failed = true; });
    canvas.addEventListener("webglcontextrestored", () => { state.failed = false; state.ready = false; init(canvas); });

    state.canvas = canvas;
    state.renderer = renderer;
    state.scene = scene;
    state.camera = camera;
    state.bikeGroup = bike;
    state.shadowMesh = shadowMesh;
    state.lights = lights;
    state.ready = true;
    state.lastTime = performance.now();

    if (!isSoftwareGl && typeof renderer.compile === "function") {
      renderer.compile(scene, camera);
    }

    startLoop();
    return true;
  } catch (err) {
    console.warn("Three.js showroom fallback active:", err);
    state.failed = true;
    return false;
  }
}

function updateLights(nowMs) {
  const m = state.relayMask | 0;
  const on = b => (m & (1 << b)) !== 0;
  const blink = Math.floor(nowMs / 375) % 2 === 0;
  const L = state.lights;
  if (!L || !L.drlL) return;

  const mainOn = on(0) && on(1);
  const fogOn = on(5);
  const hbOn = on(6);
  const ldOn = on(7);
  const rdOn = on(8);
  const liOn = on(9);
  const riOn = on(10);

  for (const mat of L.drlL) mat.emissiveIntensity = ldOn ? 3.0 : 0.1;
  for (const mat of L.drlR) mat.emissiveIntensity = rdOn ? 3.0 : 0.1;
  for (const mat of L.hb) mat.emissiveIntensity = hbOn ? 3.8 : 0.12;
  if (L.hbBeam) L.hbBeam.visible = hbOn;
  if (L.spot) L.spot.intensity = hbOn ? 7.5 : 0;

  if (L.fogMat) L.fogMat.emissiveIntensity = fogOn ? 3.0 : 0.0;
  for (const cone of L.fog) cone.visible = fogOn;

  for (const mat of L.indL) mat.emissiveIntensity = (liOn && blink) ? 3.2 : 0.0;
  for (const mat of L.indR) mat.emissiveIntensity = (riOn && blink) ? 3.2 : 0.0;
  for (const mat of L.tail) mat.emissiveIntensity = mainOn ? 2.6 : 0.32;
}

function resizeIfNeeded() {
  const cv = state.canvas;
  if (!cv || !state.renderer) return false;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return false;
  const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (cv.width !== tw || cv.height !== th) {
    state.renderer.setSize(w, h, false);
    state.camera.aspect = w / h;
    state.camera.updateProjectionMatrix();
  }
  return true;
}

function afterDraw(cb) {
  try {
    const gl = state.renderer.getContext();
    if (gl && gl.fenceSync) {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) state.rafId = window.setTimeout(poll, 5);
        else { gl.deleteSync(sync); state.rafId = window.setTimeout(cb, 80); }
      };
      state.rafId = window.setTimeout(poll, 5);
      return;
    }
  } catch (_e) {}
  state.rafId = window.setTimeout(cb, 80);
}

function startLoop() {
  if (state.rafId) return;
  const tick = () => {
    if (!state.ready || state.failed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastTime) / 1000));
    state.lastTime = now;

    if (resizeIfNeeded()) {
      if (typeof S !== "undefined") {
        if (S.relay && typeof S.relay.mask === "number") state.relayMask = S.relay.mask;
        if (S.telem) {
          state.targetRoll = Number(S.telem.roll) || 0;
          state.targetPitch = Number(S.telem.pitch) || 0;
        }
      }

      // Smooth frame-rate independent damping for live IMU lean & pitch
      state.curRoll = THREE.MathUtils.damp(state.curRoll, state.targetRoll, 8, dt);
      state.curPitch = THREE.MathUtils.damp(state.curPitch, state.targetPitch, 8, dt);
      state.bikeGroup.rotation.x = state.curRoll * DEG;
      state.bikeGroup.rotation.z = -state.curPitch * DEG;

      // Ground contact shadow shifts subtly with roll
      state.shadowMesh.position.z = Math.sin(state.curRoll * DEG) * 0.22;

      // Smooth camera preset transitions
      if (state.presetActive) {
        state.orbitYaw = THREE.MathUtils.damp(state.orbitYaw, state.goalYaw, 7, dt);
        state.orbitPitch = THREE.MathUtils.damp(state.orbitPitch, state.goalPitch, 7, dt);
        state.orbitDist = THREE.MathUtils.damp(state.orbitDist, state.goalDist, 7, dt);
        if (
          Math.abs(state.orbitYaw - state.goalYaw) < 0.003 &&
          Math.abs(state.orbitPitch - state.goalPitch) < 0.003 &&
          Math.abs(state.orbitDist - state.goalDist) < 0.005
        ) {
          state.presetActive = false;
        }
      }

      const r = state.orbitDist;
      const cp = Math.cos(state.orbitPitch);
      _tmpVec.set(
        Math.cos(state.orbitYaw) * cp * r,
        0.58 + Math.sin(state.orbitPitch) * r,
        Math.sin(state.orbitYaw) * cp * r
      );
      state.camera.position.copy(_tmpVec);
      state.camera.lookAt(0, 0.56, 0);

      if (state.hudText) {
        state.hudText.textContent = `Roll ${state.curRoll.toFixed(1)}° · Pitch ${state.curPitch.toFixed(1)}°`;
      }

      updateLights(now);
      state.renderer.render(state.scene, state.camera);
    }

    if (isSoftwareGl) afterDraw(tick);
    else state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

const ThreeBike3D = {
  draw(cv, rollDeg, pitchDeg, _yawDeg, _dim, lightMask) {
    if (!cv) return;
    state.targetRoll = Number(rollDeg) || 0;
    state.targetPitch = Number(pitchDeg) || 0;
    state.relayMask = Number(lightMask) || 0;
    init(cv);
  }
};

window.__dxBike3DImpl = ThreeBike3D;

function ensureBoot() {
  const cv = document.getElementById("bike");
  if (!cv) return;
  const ride = document.getElementById("ride");
  if (ride && ride.classList.contains("on")) {
    const mask = (typeof S !== "undefined" && S.relay) ? S.relay.mask : 0;
    const r = (typeof S !== "undefined" && S.telem) ? S.telem.roll : 0;
    const p = (typeof S !== "undefined" && S.telem) ? S.telem.pitch : 0;
    ThreeBike3D.draw(cv, r, p, 0, false, mask);
  }
}

document.addEventListener("click", () => setTimeout(ensureBoot, 30));
setTimeout(ensureBoot, 90);
