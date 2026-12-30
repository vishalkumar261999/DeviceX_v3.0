import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, "DeviceX_RideX_v2.0", "android", "app", "src", "main", "assets");
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const app = express();

// Serve index.html from the original Android WebView assets with the browser bridge injected.
function serveIndex(_req, res) {
  const indexPath = path.join(ASSETS_DIR, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");

  const metaTags = [
    '<meta name="description" content="Bajaj Pulsar NS400Z electronics cockpit featuring 11-channel relay control, tilt security, 3D IMU telemetry, listen-only CAN Bus Explorer, signal analysis, custom decoders, and offline simulation mode.">',
    '<meta property="og:title" content="DeviceX RideX v2.0">',
    '<meta property="og:description" content="Bajaj Pulsar NS400Z electronics cockpit featuring 11-channel relay control, tilt security, 3D IMU telemetry, listen-only CAN Bus Explorer, signal analysis, custom decoders, and offline simulation mode.">'
  ].join("\n  ");

  const importMap = `<script type="importmap">
  {
    "imports": {
      "three": "/vendor/three/three.module.js",
      "three/addons/": "/vendor/three-jsm/"
    }
  }
  </script>`;

  html = html.replace('<meta name="theme-color" content="#0b0e13">', `<meta name="theme-color" content="#0b0e13">\n  ${metaTags}`);
  html = html.replace('<link rel="stylesheet" href="style.css">', `<link rel="stylesheet" href="style.css">\n  <link rel="stylesheet" href="bike-theme.css">\n  ${importMap}`);
  html = html.replace('<script src="app.js"></script>', '<script src="dx-bridge.js"></script>\n  <script src="app.js"></script>\n  <script type="module" src="bike3d-three.js"></script>');

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}

app.get("/", serveIndex);
app.get("/index.html", serveIndex);

// Serve Three.js build and addons locally (no CDN dependency), then browser overrides, then original assets.
app.use("/vendor/three", express.static(path.join(__dirname, "node_modules", "three", "build"), { index: false }));
app.use("/vendor/three-jsm", express.static(path.join(__dirname, "node_modules", "three", "examples", "jsm"), { index: false }));
app.use(express.static(PUBLIC_DIR, { index: false }));
app.use(express.static(ASSETS_DIR, { index: false }));

app.get("*", (_req, res) => serveIndex(_req, res));

app.listen(PORT, HOST, () => {
  console.log(`DeviceX RideX v2.0 running at http://${HOST}:${PORT}`);
});
