"use strict";
/* NS400Z-inspired layered SVG motorcycle visualization with interactive lighting state */
const NS400Z = {
  render(mask, locked) {
    const on = b => (mask & (1 << b)) !== 0;
    const ld = on(7), rd = on(8), li = on(9), ri = on(10), fog = on(5), hb = on(6);
    const mainOn = on(0) && on(1);
    return `
<svg class="ns400z-svg" viewBox="0 0 640 240" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Bajaj Pulsar NS400Z Visualization">
  <defs>
    <linearGradient id="bodyGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2b333e"/><stop offset="100%" stop-color="#141920"/>
    </linearGradient>
    <linearGradient id="tankGrad" x1="0" y1="0" x2="1" y2="0.8">
      <stop offset="0%" stop-color="#394452"/><stop offset="100%" stop-color="#1e252e"/>
    </linearGradient>
    <linearGradient id="hbCone" x1="0" y1="0.5" x2="1" y2="0.5">
      <stop offset="0%" stop-color="rgba(96,185,255,0.65)"/><stop offset="100%" stop-color="rgba(96,185,255,0)"/>
    </linearGradient>
    <linearGradient id="fogCone" x1="0" y1="0.5" x2="1" y2="0.5">
      <stop offset="0%" stop-color="rgba(255,180,50,0.6)"/><stop offset="100%" stop-color="rgba(255,180,50,0)"/>
    </linearGradient>
  </defs>

  <!-- Ground shadow -->
  <ellipse cx="260" cy="212" rx="185" ry="10" fill="rgba(0,0,0,0.45)"/>

  <!-- Light cones (when active) -->
  ${hb ? `<polygon points="402,92 630,45 630,138" fill="url(#hbCone)"/>` : ""}
  ${fog ? `<polygon points="384,126 590,115 590,175" fill="url(#fogCone)"/>` : ""}

  <!-- Rear Wheel -->
  <g transform="translate(125,165)">
    <circle r="44" fill="#101318" stroke="#2c3542" stroke-width="6"/>
    <circle r="32" fill="none" stroke="#475569" stroke-width="2.5" stroke-dasharray="14 6"/>
    <circle r="11" fill="#1e2631" stroke="#64748b" stroke-width="2"/>
  </g>

  <!-- Front Wheel -->
  <g transform="translate(395,165)">
    <circle r="44" fill="#101318" stroke="#2c3542" stroke-width="6"/>
    <circle r="32" fill="none" stroke="#475569" stroke-width="2.5" stroke-dasharray="14 6"/>
    <circle r="13" fill="#1e2631" stroke="#94a3b8" stroke-width="2"/>
  </g>

  <!-- Swingarm & Rear Shock -->
  <path d="M125 165 L215 150 L225 138 L135 154 Z" fill="#29323d" stroke="#475569" stroke-width="1.2"/>
  <line x1="175" y1="145" x2="210" y2="112" stroke="#f59e0b" stroke-width="4" stroke-linecap="round"/>

  <!-- Engine & Perimeter Frame -->
  <path d="M210 154 L288 158 L302 120 L250 96 L205 118 Z" fill="#171c24" stroke="#3b4758" stroke-width="1.5"/>
  <path d="M225 115 L312 88 L335 104 L285 148" fill="none" stroke="#475569" stroke-width="4" stroke-linejoin="round"/>
  <!-- Belly pan -->
  <path d="M228 160 L306 164 L322 148 L244 146 Z" fill="url(#bodyGrad)" stroke="#3b4758" stroke-width="1.2"/>

  <!-- USD Front Forks (Champagne Gold) -->
  <line x1="336" y1="70" x2="395" y2="165" stroke="#d4a359" stroke-width="7" stroke-linecap="round"/>
  <line x1="340" y1="76" x2="365" y2="116" stroke="#e2b878" stroke-width="9" stroke-linecap="round"/>

  <!-- Muscular Tank & Shrouds -->
  <path d="M218 98 C235 66, 295 62, 336 86 L320 116 L245 116 Z" fill="url(#tankGrad)" stroke="#526175" stroke-width="1.4"/>
  <path d="M286 96 L334 94 L322 128 L280 120 Z" fill="#252e3a" stroke="#64748b" stroke-width="1.2"/>
  <path d="M238 82 L292 78" stroke="${mainOn ? '#38bdf8' : '#475569'}" stroke-width="2" stroke-linecap="round"/>

  <!-- Split Seat & Tail Section -->
  <path d="M126 88 L220 96 L210 112 L138 106 Z" fill="#181d24" stroke="#334155" stroke-width="1.2"/>
  <path d="M110 86 L160 88 L150 98 L104 94 Z" fill="#262f3b" stroke="#475569" stroke-width="1.2"/>

  <!-- Headlight Cowl & Projector -->
  <path d="M336 74 L388 80 L402 98 L374 114 L344 104 Z" fill="url(#bodyGrad)" stroke="#526175" stroke-width="1.4"/>
  <!-- DRL (Lightning shape) -->
  <path d="M362 84 L386 88 L378 97" fill="none" stroke="${(ld || rd) ? '#f8fafc' : '#475569'}" stroke-width="${(ld || rd) ? '3.5' : '2'}" stroke-linecap="round"/>
  <!-- High Beam Projector -->
  <circle cx="388" cy="98" r="7" fill="${hb ? '#60a5fa' : '#1e293b'}" stroke="#64748b" stroke-width="1.5"/>
  <!-- Fog Light Pod on Crash Guard -->
  <circle cx="366" cy="126" r="6" fill="${fog ? '#fbbf24' : '#1e293b'}" stroke="#64748b" stroke-width="1.5"/>
  <!-- Side Indicator -->
  <ellipse cx="352" cy="86" rx="5" ry="3" fill="${(li || ri) ? '#22c55e' : '#334155'}"/>

  <!-- FRONT VIEW MINI WIDGET (Right side of SVG) -->
  <g transform="translate(535, 118)">
    <rect x="-65" y="-85" width="130" height="170" rx="14" fill="rgba(18,22,29,0.85)" stroke="#2b3544" stroke-width="1.2"/>
    <text x="0" y="-66" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="sans-serif" letter-spacing="1.2">FRONT LIGHTS</text>
    <!-- Front Cowl -->
    <path d="M-28 -32 L0 -46 L28 -32 L22 10 L0 22 L-22 10 Z" fill="#1e2530" stroke="#475569" stroke-width="1.5"/>
    <!-- Left & Right DRL -->
    <path d="M-24 -26 L-12 -14 L-18 -2" fill="none" stroke="${ld ? '#ffffff' : '#475569'}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M24 -26 L12 -14 L18 -2" fill="none" stroke="${rd ? '#ffffff' : '#475569'}" stroke-width="3.5" stroke-linecap="round"/>
    <!-- Center High Beam -->
    <circle cx="0" cy="-10" r="9" fill="${hb ? '#60a5fa' : '#0f172a'}" stroke="#64748b" stroke-width="1.5"/>
    <!-- Left & Right Indicators -->
    <polygon points="-44,-22 -30,-25 -30,-17" fill="${li ? '#22c55e' : '#334155'}"/>
    <polygon points="44,-22 30,-25 30,-17" fill="${ri ? '#22c55e' : '#334155'}"/>
    <!-- Fog Lights -->
    <circle cx="-28" cy="36" r="8" fill="${fog ? '#fbbf24' : '#0f172a'}" stroke="#64748b" stroke-width="1.5"/>
    <circle cx="28" cy="36" r="8" fill="${fog ? '#fbbf24' : '#0f172a'}" stroke="#64748b" stroke-width="1.5"/>
    <!-- Labels -->
    <text x="-30" y="64" text-anchor="middle" fill="${ld ? '#f8fafc' : '#64748b'}" font-size="9">L-DRL</text>
    <text x="0" y="64" text-anchor="middle" fill="${hb ? '#60a5fa' : '#64748b'}" font-size="9">HB</text>
    <text x="30" y="64" text-anchor="middle" fill="${rd ? '#f8fafc' : '#64748b'}" font-size="9">R-DRL</text>
  </g>

  ${locked ? `<g transform="translate(36, 26)"><rect width="92" height="24" rx="6" fill="rgba(239,68,68,0.18)" stroke="#ef4444"/><text x="46" y="16" text-anchor="middle" fill="#fca5a5" font-size="11" font-weight="bold">LOCKED</text></g>` : ""}
</svg>`;
  }
};
