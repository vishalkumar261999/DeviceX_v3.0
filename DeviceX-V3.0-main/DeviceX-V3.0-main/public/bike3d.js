"use strict";
/*
 * Bike3D facade: routes immediately to the Three.js WebGL Bajaj Pulsar NS400Z
 * renderer (bike3d-three.js) once loaded, with a clean Canvas2D fallback if
 * WebGL is unavailable.
 */
const Bike3D = (() => {
  function drawFallback(cv, rollDeg, pitchDeg, yawDeg, dim, lightMask) {
    const d = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) {
      cv.width = Math.round(W * d);
      cv.height = Math.round(H * d);
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, W, H);

    // Subtle studio floor arc
    g.strokeStyle = "rgba(148,163,184,0.2)";
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(W / 2, H * 0.72, Math.min(W * 0.34, 150), 22, 0, 0, Math.PI * 2);
    g.stroke();

    // Draw clean silhouette tilted by live roll angle
    g.save();
    g.translate(W / 2, H * 0.62);
    g.rotate(((rollDeg || 0) * Math.PI) / 180);
    g.translate(-W / 2, -H * 0.62);
    g.globalAlpha = dim ? 0.45 : 1;

    if (!drawFallback._img) {
      drawFallback._img = new Image();
      drawFallback._img.src = "/images/ns400z_front.jpg";
    }
    const img = drawFallback._img;
    if (img.complete && img.naturalWidth) {
      const targetH = H * 0.78;
      const targetW = targetH * (img.naturalWidth / img.naturalHeight);
      g.drawImage(img, (W - targetW) / 2, (H - targetH) / 2, targetW, targetH);
    }
    g.restore();

    if (lightMask & (1 << 6)) {
      const gr = g.createRadialGradient(W / 2, H * 0.42, 2, W / 2, H * 0.42, 56);
      gr.addColorStop(0, "rgba(186,230,253,0.75)");
      gr.addColorStop(1, "rgba(56,189,248,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(W / 2, H * 0.42, 56, 0, Math.PI * 2);
      g.fill();
    }
  }

  return {
    draw(cv, rollDeg, pitchDeg, yawDeg, dim, lightMask) {
      const impl = window.__dxBike3DImpl;
      if (impl && typeof impl.draw === "function") {
        return impl.draw(cv, rollDeg, pitchDeg, yawDeg, dim, lightMask);
      }
      return drawFallback(cv, rollDeg, pitchDeg, yawDeg, dim, lightMask);
    }
  };
})();

window.Bike3D = Bike3D;
