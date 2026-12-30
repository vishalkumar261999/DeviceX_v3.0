"use strict";
/*
 * Photorealistic Bajaj Pulsar NS400Z studio showcase with live interactive
 * lighting overlays driven by the ESP32/simulator relay mask and lock state.
 */
const NS400Z = {
  render(mask, locked) {
    const on = b => (mask & (1 << b)) !== 0;
    const ld = on(7), rd = on(8), li = on(9), ri = on(10), fog = on(5), hb = on(6);
    const mainOn = on(0) && on(1);

    return `
<div class="ns-stage">
  <div class="ns-panel ns-side-panel">
    <div class="ns-media-frame">
      <img
        class="ns-photo"
        src="/images/ns400z_side.jpg"
        alt="Bajaj Pulsar NS400Z side profile"
        referrerpolicy="no-referrer"
      />
      <svg class="ns-overlay" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nsHbBeam" x1="0" y1="0.5" x2="1" y2="0.5">
            <stop offset="0%" stop-color="rgba(186,230,253,0.72)"/>
            <stop offset="35%" stop-color="rgba(96,165,250,0.34)"/>
            <stop offset="100%" stop-color="rgba(56,189,248,0)"/>
          </linearGradient>
          <linearGradient id="nsFogBeam" x1="0" y1="0.5" x2="1" y2="0.5">
            <stop offset="0%" stop-color="rgba(253,224,71,0.68)"/>
            <stop offset="40%" stop-color="rgba(245,158,11,0.32)"/>
            <stop offset="100%" stop-color="rgba(245,158,11,0)"/>
          </linearGradient>
          <radialGradient id="nsWhiteGlow">
            <stop offset="0%" stop-color="rgba(255,255,255,0.95)"/>
            <stop offset="40%" stop-color="rgba(186,230,253,0.55)"/>
            <stop offset="100%" stop-color="rgba(56,189,248,0)"/>
          </radialGradient>
          <radialGradient id="nsAmberGlow">
            <stop offset="0%" stop-color="rgba(254,240,138,0.95)"/>
            <stop offset="45%" stop-color="rgba(245,158,11,0.55)"/>
            <stop offset="100%" stop-color="rgba(245,158,11,0)"/>
          </radialGradient>
          <radialGradient id="nsIndGlow">
            <stop offset="0%" stop-color="rgba(134,239,172,0.98)"/>
            <stop offset="45%" stop-color="rgba(34,197,94,0.6)"/>
            <stop offset="100%" stop-color="rgba(34,197,94,0)"/>
          </radialGradient>
          <radialGradient id="nsTailGlow">
            <stop offset="0%" stop-color="rgba(255,110,130,0.92)"/>
            <stop offset="50%" stop-color="rgba(239,68,68,0.45)"/>
            <stop offset="100%" stop-color="rgba(239,68,68,0)"/>
          </radialGradient>
        </defs>

        ${hb ? `
          <polygon points="1182,272 1600,152 1600,470 1188,334" fill="url(#nsHbBeam)"/>
          <circle cx="1182" cy="300" r="46" fill="url(#nsWhiteGlow)"/>
        ` : ""}

        ${fog ? `
          <polygon points="1054,434 1598,392 1598,640 1054,474" fill="url(#nsFogBeam)"/>
          <circle cx="1050" cy="454" r="34" fill="url(#nsAmberGlow)"/>
        ` : ""}

        ${(ld || rd) ? `
          <path d="M1146,238 Q1172,268 1184,316" fill="none" stroke="rgba(248,250,252,0.92)" stroke-width="5" stroke-linecap="round"/>
          <circle cx="1170" cy="278" r="28" fill="url(#nsWhiteGlow)" opacity="0.65"/>
        ` : ""}

        ${mainOn ? `
          <ellipse cx="326" cy="266" rx="34" ry="18" fill="url(#nsTailGlow)"/>
        ` : ""}

        ${(li || ri) ? `
          <g class="dx-blink">
            <circle cx="1146" cy="316" r="24" fill="url(#nsIndGlow)"/>
            <circle cx="256" cy="348" r="22" fill="url(#nsIndGlow)"/>
          </g>
        ` : ""}
      </svg>
    </div>
    ${locked ? `<div class="ns-badge-lock">LOCKED</div>` : ""}
    <div class="ns-bike-caption">Pulsar NS400Z${mainOn ? " · Ignition On" : ""}</div>
  </div>

  <div class="ns-panel ns-front-panel">
    <div class="ns-front-title">Front Lights</div>
    <div class="ns-media-frame">
      <img
        class="ns-photo"
        src="/images/ns400z_front.jpg"
        alt="Bajaj Pulsar NS400Z front view"
        referrerpolicy="no-referrer"
      />
      <svg class="ns-overlay" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id="nfHb">
            <stop offset="0%" stop-color="rgba(255,255,255,1)"/>
            <stop offset="35%" stop-color="rgba(147,197,253,0.72)"/>
            <stop offset="100%" stop-color="rgba(56,189,248,0)"/>
          </radialGradient>
          <radialGradient id="nfFog">
            <stop offset="0%" stop-color="rgba(254,249,195,0.98)"/>
            <stop offset="40%" stop-color="rgba(245,158,11,0.68)"/>
            <stop offset="100%" stop-color="rgba(245,158,11,0)"/>
          </radialGradient>
          <radialGradient id="nfInd">
            <stop offset="0%" stop-color="rgba(187,247,208,1)"/>
            <stop offset="45%" stop-color="rgba(34,197,94,0.72)"/>
            <stop offset="100%" stop-color="rgba(34,197,94,0)"/>
          </radialGradient>
          <filter id="nfGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.6" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>

        ${ld ? `
          <g filter="url(#nfGlow)">
            <polyline points="124,140 137,146 130,154 139,179" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        ` : ""}
        ${rd ? `
          <g filter="url(#nfGlow)">
            <polyline points="176,140 163,146 170,154 161,179" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        ` : ""}

        ${hb ? `
          <circle cx="150" cy="166" r="28" fill="url(#nfHb)"/>
          <circle cx="150" cy="166" r="7" fill="#ffffff"/>
        ` : ""}

        ${li ? `
          <g class="dx-blink">
            <ellipse cx="105" cy="113" rx="16" ry="10" fill="url(#nfInd)"/>
            <rect x="96" y="111" width="16" height="4" rx="2" fill="#86efac"/>
          </g>
        ` : ""}
        ${ri ? `
          <g class="dx-blink">
            <ellipse cx="195" cy="113" rx="16" ry="10" fill="url(#nfInd)"/>
            <rect x="188" y="111" width="16" height="4" rx="2" fill="#86efac"/>
          </g>
        ` : ""}

        ${fog ? `
          <circle cx="94" cy="240" r="22" fill="url(#nfFog)"/>
          <circle cx="206" cy="240" r="22" fill="url(#nfFog)"/>
          <circle cx="94" cy="240" r="5" fill="#fef08a"/>
          <circle cx="206" cy="240" r="5" fill="#fef08a"/>
        ` : ""}
      </svg>
    </div>
    <div class="ns-front-labels">
      <span class="${ld ? "on-drl" : ""}">L-DRL</span>
      <span class="${hb ? "on-hb" : ""}">HB</span>
      <span class="${fog ? "on-fog" : ""}">FOG</span>
      <span class="${rd ? "on-drl" : ""}">R-DRL</span>
    </div>
  </div>
</div>`;
  }
};
