"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const call = (m, a) => { try { return DXNative.call(m, JSON.stringify(a || {})); } catch (e) { console.error(m, e); return ""; } };
const C = IDS.C, RL = IDS.R;
const bit = n => 1 << RL.findIndex(r => r[0] === n);
const load = (k, d) => { try { const v = call("get", { k }); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const save = (k, v) => call("set", { k, v: JSON.stringify(v) });

const S = {
  st: { st: "NO_DEVICE", auth: false, sim: false },
  relay: { mask: 0, armed: false, locked: false, hazard: false, pat: false, armLeft: 0 },
  telem: null, telemAt: 0, cfg: null, diag: null, link: {}, cal: null,
  sec: { locked: false, prot: 0, alarm: 0, refValid: false, hornVerified: false, refRoll: 0, refPitch: 0, relAngle: 0, alarmCount: 0 },
  secCfg: { tiltDeg: 5.0, debounceMs: 400, pulseMs: 300, cooldownMs: 10000, maxRepeats: 3, hornVerified: false },
  canStats: { state: 0, bitrate: 500000, listenOnly: true, autoDetect: -1, rxFrames: 0, rxExt: 0, rxErr: 0, txErr: 0, busErr: 0, arbLost: 0, dropped: 0 },
  canFrames: [], canPaused: false, canFreeze: null, canAutoScroll: true,
  canFilterId: "", canFilterType: "all", canFilterData: "",
  canSelectedId: null, canSelectedByte: 0, canByteHist: [],
  decoders: load("decoders", []), decodedVals: {}, decodedHist: {},
  replay: { active: false, sessionId: 0 },
  tab: "home", log: [], acks: [], hist: [], yaw: -58, vr: 0, vp: 0,
  theme: load("theme", "dark"),
  pat: load("pat", { hz: 4, dur: 1000, delay: 3000, mask: 3 }),
  recPaused: false
};

if (S.theme === "light") document.body.classList.add("light");

const TABS = [
  ["home", "Home"], ["ride", "Ride"], ["lights", "Lights"], ["security", "Security"],
  ["can", "CAN Explorer"], ["rec", "Recordings"], ["sig", "Signal Lab"],
  ["lab", "Eng Lab"], ["diag", "Diagnostics"], ["set", "Settings"]
];

const PROFILES = [
  ["MODE_12A", "Day Mode", "DRLs ON"],
  ["MODE_12B", "Night Mode", "DRLs + Fog"],
  ["MODE_5", "Parked Mode", "DRLs + Hazard"],
  ["MODE_34", "Rain Mode", "DRLs + Fog"],
  ["MODE_SYNC", "Night-Rain", "DRLs + Fog + HB"],
  ["MODE_ALTER", "Highway", "DRLs + High Beam"]
];

const CONDITIONS = [
  "Ignition OFF", "Ignition ON", "Engine starting", "Engine idling", "Engine revving",
  "Headlight OFF", "Headlight ON", "Indicator LEFT", "Indicator RIGHT", "Hazard ON",
  "Fog light ON", "High beam ON", "Motorcycle moving"
];

const CALS = [
  ["Upright", "Put the bike straight up on level ground using a paddock stand or helper."],
  ["Nose down", "Raise the rear wheel or face downhill (>= 5 deg)."],
  ["Nose up", "Raise the front wheel or face uphill (>= 5 deg)."],
  ["Lean left", "Lean bike left (>= 10 deg, side stand is fine)."],
  ["Lean right", "Lean bike right (>= 10 deg) with a helper holding it."]
];

const VALID = ["Sensor OK", "No sensor", "Data stale", "Calibrate first", "Sensor failed"];
const CAN_STATES = ["STOPPED", "RUNNING (LISTEN-ONLY)", "BUS-OFF", "RECOVERING", "AUTO-DETECTING"];

const lamp = (r, label, cls = "") => `<button class="lamp ${cls}" data-relay="${r}"><span>${label}</span><span class="badge">OFF</span></button>`;
const num = (k, label, unit) => `<div class="num"><span>${label}</span><b><em style="font-style:normal" data-t="${k}">--</em><u>${unit}</u></b></div>`;

$("#app").innerHTML = `
<header>
  <div class="brand">
    <div class="logo-mark">DX</div>
    <button class="dev" id="devbtn">
      <b id="hname">DeviceX RideX v2.0</b>
      <small><i class="dot" id="hdot"></i><span id="hst">Disconnected</span></small>
    </button>
  </div>
  <div class="hdr-actions">
    <span class="mode-pill" id="modePill">OFFLINE</span>
    <button class="btn sm accent" id="hact">Connect</button>
  </div>
</header>
<main>
  <!-- 1. HOME -->
  <section id="home" class="on">
    <div class="card wide">
      <h2>Bajaj Pulsar NS400Z Cockpit <span id="homeSub">Awaiting controller</span></h2>
      <div id="nsSvgWrap"></div>
      <div class="g4" id="statusStrip"></div>
    </div>
    <div class="card">
      <h2>Quick Controls</h2>
      <div class="g2">
        ${lamp("MAIN", "Main Power")}${lamp("SW", "Kill / Wake")}
        <button class="btn accent" id="quick">Quick Start</button>
        <button class="btn" id="lockBtn">Lock Bike</button>
        <button class="btn" id="hazardBtn">Hazard</button>
        <button class="btn warn" id="allOffHome">All Off</button>
      </div>
      <div class="g2" style="margin-top:4px">
        <button class="hold start" id="ign"><span>START</span><small id="ignNote">Tap to arm</small></button>
        <button class="hold horn" data-hold="HORN_PRESS" data-off="HORN_RELEASE"><span>HORN</span><small>Hold to sound</small></button>
      </div>
    </div>
    <div class="card">
      <h2>Vehicle Telemetry <span>Verified CAN Signals Only</span></h2>
      <div class="g2" id="canCockpit"></div>
      <p class="note">Unverified CAN parameters display "Signal not identified" and never show fabricated values.</p>
    </div>
    <div class="card wide">
      <h2>Recent Events</h2>
      <div class="scroll" id="homeEvents"></div>
    </div>
  </section>

  <!-- 2. RIDE -->
  <section id="ride">
    <div class="card">
      <h2>3D Orientation <span id="imuSt">--</span></h2>
      <canvas id="bike"></canvas>
      <div class="g3">${num("roll", "Roll", "°")}${num("pitch", "Pitch", "°")}${num("total", "Total", "°")}</div>
    </div>
    <div class="card">
      <h2>Dynamics & IMU</h2>
      <div class="g2">${num("lon", "Accel Lon", "g")}${num("lat", "Accel Lat", "g")}${num("vib", "Vibration", "g")}${num("temp", "IMU Temp", "°C")}</div>
      <canvas class="graph" id="g1"></canvas>
    </div>
    <div class="card wide">
      <h2>Decoded CAN Signals <span id="rideCanMode">No live decoded signals</span></h2>
      <div class="g3" id="rideDecoded"></div>
    </div>
  </section>

  <!-- 3. LIGHTS -->
  <section id="lights">
    <div class="card">
      <h2>Relay Control Centre (11 Channels) <span>Active-LOW</span></h2>
      <div class="g2">
        ${lamp("MAIN", "MAIN (GPIO13)")}${lamp("SW", "KILL / WAKE (GPIO14)")}
        ${lamp("FOG", "FOG LIGHTS (GPIO16)", "amber")}${lamp("HB", "HIGH BEAM (GPIO5)")}
        ${lamp("L_DRL", "DRL LEFT (GPIO19)")}${lamp("R_DRL", "DRL RIGHT (GPIO4)")}
        ${lamp("L_IND", "LEFT IND (GPIO23)", "green")}${lamp("R_IND", "RIGHT IND (GPIO26)", "green")}
      </div>
      <div class="row">
        <button class="btn" id="hazardBtn2">Toggle Hazard</button>
        <button class="btn warn" id="allOffLights">All Relays Off</button>
      </div>
    </div>
    <div class="card">
      <h2>Lighting Profiles</h2>
      <div class="g2" id="profileBtns">
        ${PROFILES.map(p => `<button class="btn" data-mode="${p[0]}">${p[1]}<br><small style="color:var(--muted);font-weight:400">${p[2]}</small></button>`).join("")}
      </div>
      <h2>Custom Pattern <span id="patSt">Stopped</span></h2>
      <div class="chips" id="patCh">${["L_DRL","R_DRL","L_IND","R_IND","FOG","HB"].map((x,i)=>`<button data-b="${i}">${x}</button>`).join("")}</div>
      <div class="g3">
        <label class="field">Hz (1-5)<input id="pHz" type="number" min="1" max="5" value="${S.pat.hz}"></label>
        <label class="field">Dur ms<input id="pDur" type="number" min="100" max="10000" value="${S.pat.dur}"></label>
        <label class="field">Delay ms<input id="pDelay" type="number" min="0" max="20000" value="${S.pat.delay}"></label>
      </div>
      <div class="row"><button class="btn go" id="patGo">Start Pattern</button><button class="btn" id="patStop">Stop</button></div>
    </div>
  </section>

  <!-- 4. SECURITY -->
  <section id="security">
    <div class="card">
      <h2>Motorcycle Security Centre <span id="secProtBadge">UNLOCKED</span></h2>
      <div class="kv" id="secKv"></div>
      <div class="row">
        <button class="btn warn" id="secLock">LOCK MOTORCYCLE</button>
        <button class="btn go" id="secUnlock">UNLOCK</button>
        <button class="btn" id="secAck">Acknowledge Alarm</button>
      </div>
      <p class="note">Operates independently on ESP32 even when Bluetooth is disconnected. Lock state & parked reference are persisted in NVS across power loss. Note: A 5° tilt detector does not detect flat-bed lifting without inclination.</p>
    </div>
    <div class="card">
      <h2>Security Thresholds & Horn Safety</h2>
      <div class="g2">
        <label class="field">Tilt Threshold (°)<input id="scTilt" type="number" step="0.5" min="2" max="45" value="5.0"></label>
        <label class="field">Debounce (ms)<input id="scDeb" type="number" min="100" max="5000" value="400"></label>
        <label class="field">Horn Pulse (ms)<input id="scPulse" type="number" min="100" max="2000" value="300"></label>
        <label class="field">Cooldown (ms)<input id="scCool" type="number" min="2000" max="30000" value="10000"></label>
        <label class="field">Max Repeats<input id="scRep" type="number" min="0" max="10" value="3"></label>
        <label class="field">Horn Circuit Verified<select id="scHorn"><option value="0">NO (Silent Alarm Only)</option><option value="1">YES (Bench Tested)</option></select></label>
      </div>
      <button class="btn accent" id="scSave">Save Security Config</button>
    </div>
  </section>

  <!-- 5. CAN EXPLORER -->
  <section id="can">
    <div class="card wide">
      <h2>CAN Bus Explorer <span id="canBanner">LISTEN-ONLY SAFE MODE</span></h2>
      <div class="row">
        <select id="canBr" class="btn sm">
          <option value="0">125 kbit/s</option><option value="1">250 kbit/s</option>
          <option value="2" selected>500 kbit/s</option><option value="3">1 Mbit/s</option>
        </select>
        <button class="btn sm go" id="canStartBtn">Start Listen-Only</button>
        <button class="btn sm warn" id="canStopBtn">Stop</button>
        <button class="btn sm accent" id="canAutoBtn">Auto-Detect Bitrate</button>
        <button class="btn sm" id="canPauseBtn">Pause View</button>
        <button class="btn sm" id="canClearBtn">Clear</button>
      </div>
      <div class="g4" id="canStatsGrid"></div>
      <div class="g3">
        <label class="field">Search / Filter ID (hex)<input id="fId" placeholder="e.g. 110 or 0x110"></label>
        <label class="field">Frame Type<select id="fType"><option value="all">All (STD + EXT)</option><option value="std">Standard (11-bit)</option><option value="ext">Extended (29-bit)</option></select></label>
        <label class="field">Filter Data Hex<input id="fData" placeholder="e.g. A5"></label>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Time (ms)</th><th>CAN ID</th><th>Type</th><th>DLC</th><th>Data Bytes (Hex)</th><th>Mode</th></tr></thead>
          <tbody id="canTbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 6. RECORDINGS -->
  <section id="rec">
    <div class="card">
      <h2>SQLite CAN Recorder <span id="recStateBadge">IDLE</span></h2>
      <label class="field">Session Name<input id="recName" placeholder="NS400Z Capture"></label>
      <label class="field">Operating Condition Label<select id="recCond">${CONDITIONS.map(c=>`<option>${c}</option>`).join("")}</select></label>
      <label class="field">Notes<input id="recNotes" placeholder="Optional observations"></label>
      <div class="row">
        <button class="btn go" id="recStartBtn">Start Recording</button>
        <button class="btn" id="recPauseBtn" disabled>Pause</button>
        <button class="btn warn" id="recStopBtn" disabled>Stop</button>
      </div>
      <div class="kv" id="recStatsKv"></div>
    </div>
    <div class="card">
      <h2>Saved Sessions & Replay <span id="replayBadge"></span></h2>
      <div class="row">
        <button class="btn sm" id="recRefresh">Refresh</button>
        <button class="btn sm warn" id="replayStopBtn" style="display:none">Stop Replay</button>
      </div>
      <div class="scroll" id="recList" style="max-height:300px"></div>
    </div>
  </section>

  <!-- 7. SIGNAL ANALYSIS -->
  <section id="sig">
    <div class="card wide">
      <h2>CAN ID Statistics & Reverse-Engineering Lab <button class="btn sm" id="sigRefresh">Refresh Analysis</button></h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>CAN ID</th><th>Type</th><th>Count</th><th>FPS</th><th>Min/Avg/Max (ms)</th><th>DLC</th><th>Last Hex</th><th>Hypothesis</th></tr></thead>
          <tbody id="sigIdTbody"></tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <h2>Byte & Bit Matrix <span id="sigSelLabel">Select a CAN ID above</span></h2>
      <div class="byte-grid" id="byteGrid"></div>
      <canvas class="graph" id="sigGraph"></canvas>
    </div>
    <div class="card">
      <h2>Custom Signal Decoder</h2>
      <div class="g2">
        <label class="field">Signal Name<input id="decName" placeholder="e.g. Engine RPM"></label>
        <label class="field">CAN ID (hex)<input id="decId" placeholder="0x110"></label>
        <label class="field">Start Byte (0-7)<input id="decSb" type="number" min="0" max="7" value="0"></label>
        <label class="field">Start Bit (0-7)<input id="decSbit" type="number" min="0" max="7" value="0"></label>
        <label class="field">Bit Length (1-32)<input id="decLen" type="number" min="1" max="32" value="16"></label>
        <label class="field">Endianness<select id="decEnd"><option value="big">Motorola (Big-Endian)</option><option value="little">Intel (Little-Endian)</option></select></label>
        <label class="field">Scale<input id="decScale" type="number" step="0.01" value="1"></label>
        <label class="field">Offset<input id="decOff" type="number" step="0.1" value="0"></label>
        <label class="field">Unit<input id="decUnit" placeholder="rpm / km/h / °C"></label>
        <label class="field">Signed<select id="decSign"><option value="0">Unsigned</option><option value="1">Signed</option></select></label>
      </div>
      <div class="row">
        <button class="btn accent sm" id="decAdd">Add Decoder</button>
        <button class="btn sm" id="decExport">Export JSON</button>
        <button class="btn sm" id="decImport">Import JSON</button>
      </div>
      <div class="scroll" id="decList"></div>
    </div>
  </section>

  <!-- 8. ENGINEERING LAB -->
  <section id="lab">
    <div class="card"><h2>ESP32 & Firmware</h2><div class="kv" id="labEsp"></div></div>
    <div class="card"><h2>IMU Diagnostics</h2><div class="kv" id="labImu"></div></div>
    <div class="card"><h2>CAN Controller Diagnostics</h2><div class="kv" id="labCan"></div></div>
    <div class="card"><h2>Relay Cycles & BT Link</h2><div class="kv" id="labLink"></div></div>
    <div class="card wide">
      <h2>Technical Log Viewer <button class="btn sm" id="logExport">Share Log</button></h2>
      <div class="scroll" id="labLog"></div>
    </div>
  </section>

  <!-- 9. DIAGNOSTICS -->
  <section id="diag">
    <div class="card">
      <h2>IMU 5-Position Calibration <span id="calSaved">--</span></h2>
      <div id="calDots" class="chips"></div>
      <div id="calNow"></div>
      <button class="btn warn sm" id="calReset">Reset Calibration</button>
    </div>
    <div class="card">
      <h2>Horn Circuit Individual Test</h2>
      <p class="note">Bench-test HORN GND (GPIO33) and HORN +12V (GPIO27) individually with a dummy load before enabling autonomous alarm.</p>
      <div class="g2">
        <button class="hold horn" data-hold="HORN_GND_ON" data-off="HORN_GND_OFF">Hold HORN GND</button>
        <button class="hold horn" data-hold="HORN_POS_ON" data-off="HORN_POS_OFF">Hold HORN +12V</button>
      </div>
    </div>
    <div class="card wide"><h2>Command ACKs / NACKs</h2><div class="scroll" id="dAck"></div></div>
  </section>

  <!-- 10. SETTINGS -->
  <section id="set">
    <div class="card">
      <h2>Offline Simulation Mode</h2>
      <p class="note">Test the entire ecosystem without a motorcycle connected. All simulated data is visibly labelled SIMULATED and never mixed with real recordings.</p>
      <div class="row">
        <button class="btn accent" id="simStartBtn">Start Simulation Mode</button>
        <button class="btn warn" id="simStopBtn">Stop Simulation</button>
      </div>
      <div class="g2">
        <button class="btn sm" id="simTilt0">Tilt 0° (Level)</button>
        <button class="btn sm warn" id="simTilt8">Inject 8° Tilt</button>
        <button class="btn sm" id="simImuOk">IMU Healthy</button>
        <button class="btn sm warn" id="simImuFail">Inject IMU Fault</button>
      </div>
    </div>
    <div class="card">
      <h2>Bluetooth & Device</h2>
      <div class="kv" id="sDev"></div>
      <div class="row">
        <button class="btn go" id="sChoose">Choose Device</button>
        <button class="btn" id="sConn">Disconnect</button>
        <button class="btn" id="sName">Rename</button>
        <button class="btn" id="sPw">Change Password</button>
        <button class="btn warn" id="sOut">Logout</button>
      </div>
    </div>
    <div class="card">
      <h2>Appearance & OTA Update</h2>
      <div class="row">
        <button class="btn sm" id="thDark">Dark Graphite</button>
        <button class="btn sm" id="thLight">Light Theme</button>
      </div>
      <p class="note" id="oText">Select a signed .bin firmware package for OTA.</p>
      <div class="row">
        <button class="btn sm" id="oPick">Choose Firmware</button>
        <button class="btn sm go" id="oGo" disabled>Install OTA</button>
      </div>
    </div>
  </section>
</main>
<nav>${TABS.map(t => `<button data-tab="${t[0]}">${t[1]}</button>`).join("")}</nav>
`;

/* ---------- helpers ---------- */
let toastT;
function toast(t, bad) { const e = $("#toast"); e.textContent = t; e.className = "on" + (bad ? " bad" : ""); clearTimeout(toastT); toastT = setTimeout(() => e.className = "", bad ? 3800 : 2200); }
function sheet(html, after) { const s = $("#sheet"); s.innerHTML = `<div>${html}</div>`; s.hidden = false; $$("[data-x]", s).forEach(b => b.onclick = closeSheet); after && after(s); }
function closeSheet() { $("#sheet").hidden = true; $("#sheet").innerHTML = ""; }
$("#sheet").addEventListener("click", e => { if (e.target.id === "sheet") closeSheet(); });
function ask(title, text, yes, fn, warn) { sheet(`<h3>${title}</h3><p class="note">${text}</p><div class="row"><button class="btn" data-x>Cancel</button><button class="btn ${warn ? "warn" : "go"}" id="yes">${yes}</button></div>`, s => $("#yes", s).onclick = () => { closeSheet(); fn(); }); }
function input(title, note, type, yes, fn, val = "") { sheet(`<h3>${title}</h3><label class="field">${note}<input id="inp" type="${type}" value="${esc(val)}"></label><div class="row"><button class="btn" data-x>Cancel</button><button class="btn go" id="yes">${yes}</button></div>`, s => { const i = $("#inp", s); i.focus(); $("#yes", s).onclick = () => { if (!i.value) return; closeSheet(); fn(i.value); }; }); }
const online = () => S.st.auth && (S.st.st === "CONNECTED" || S.st.sim);
const cmd = n => { if (!online()) return toast("Connect or start Simulation Mode first", true); call("cmd", { id: C[n] }); };
const kv = o => o.map(([a, b]) => `<span>${esc(a)}</span><b>${esc(b)}</b>`).join("");

function tab(t) {
  S.tab = t;
  $$("main>section").forEach(s => s.classList.toggle("on", s.id === t));
  $$("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  if (t === "lab" || t === "diag") call("diag");
  if (t === "rec") refreshSessions();
  if (t === "sig") refreshAnalysis();
  render();
}
$$("nav button").forEach(b => b.onclick = () => tab(b.dataset.tab));
tab("home");

/* ---------- decode engine (JS mirror for live UI) ---------- */
function decodeSignal(def, bytes) {
  if (!bytes || bytes.length < 8) return null;
  let raw = 0;
  const len = Math.max(1, Math.min(32, def.bitLength | 0));
  if (def.bigEndian) {
    let cb = def.startByte | 0, cbit = def.startBit | 0;
    for (let i = 0; i < len; i++) {
      raw = (raw * 2) + ((bytes[cb] >> cbit) & 1);
      if (--cbit < 0) { cbit = 7; cb++; }
    }
  } else {
    const bp0 = (def.startByte | 0) * 8 + (def.startBit | 0);
    for (let i = 0; i < len; i++) {
      const bp = bp0 + i;
      raw += (((bytes[bp >> 3] >> (bp & 7)) & 1) * Math.pow(2, i));
    }
  }
  if (def.signed && len < 32 && (raw & (1 << (len - 1)))) raw -= Math.pow(2, len);
  return raw * (def.scale || 1) + (def.offset || 0);
}

/* ---------- UI bindings ---------- */
$$(".lamp").forEach(b => b.onclick = () => {
  const r = b.dataset.relay;
  const isOn = (S.relay.mask & bit(r)) !== 0;
  cmd(r + (isOn ? "_OFF" : "_ON"));
});
$("#quick").onclick = () => cmd("QUICK_START");
$("#lockBtn").onclick = () => S.sec.locked ? cmd("UNLOCK") : ask("Lock Motorcycle", "Capture current orientation as parked reference and arm 5° tilt alarm?", "Lock", () => cmd("LOCK"), true);
$("#hazardBtn").onclick = $("#hazardBtn2").onclick = () => cmd(S.relay.hazard ? "HAZARD_OFF" : "HAZARD_ON");
$("#allOffHome").onclick = $("#allOffLights").onclick = () => cmd("ALL_OFF");
$("#secLock").onclick = () => ask("Lock Motorcycle", "ESP32 will verify IMU health and save current roll/pitch as parked reference.", "Lock", () => cmd("LOCK"), true);
$("#secUnlock").onclick = () => cmd("UNLOCK");
$("#secAck").onclick = () => cmd("SEC_ALARM_ACK");

$("#scSave").onclick = () => {
  call("secConfig", {
    tiltDeg: parseFloat($("#scTilt").value) || 5.0,
    debounceMs: parseInt($("#scDeb").value) || 400,
    pulseMs: parseInt($("#scPulse").value) || 300,
    cooldownMs: parseInt($("#scCool").value) || 10000,
    maxRepeats: parseInt($("#scRep").value) || 3,
    hornVerified: $("#scHorn").value === "1"
  });
  toast("Security config sent");
};

// Arm + Hold Start / Hold Horn
$("#ign").onclick = () => {
  if (!online()) return toast("Connect first", true);
  if (!S.relay.armed) ask("Arm Starter", "Confirm motorcycle is in Neutral before arming starter.", "Arm", () => cmd("ARM_START"), true);
};
let holdTimer = null;
$$(".hold").forEach(b => {
  const onCmd = b.dataset.hold || "IGN_ON", offCmd = b.dataset.off || "IGN_OFF";
  const start = e => {
    e.preventDefault();
    if (!online()) return;
    if (b.id === "ign" && !S.relay.armed) return;
    b.classList.add("on");
    call("hold", { id: C[onCmd], hid: 1 });
    clearInterval(holdTimer);
    holdTimer = setInterval(() => call("hold", { id: C[onCmd], hid: 1 }), 180);
  };
  const stop = () => {
    if (!b.classList.contains("on")) return;
    b.classList.remove("on");
    clearInterval(holdTimer);
    cmd(offCmd);
  };
  b.addEventListener("pointerdown", start);
  b.addEventListener("pointerup", stop);
  b.addEventListener("pointercancel", stop);
});

$$("#profileBtns button").forEach(b => b.onclick = () => cmd(b.dataset.mode));
$$("#patCh button").forEach(b => {
  const idx = parseInt(b.dataset.b);
  if (S.pat.mask & (1 << idx)) b.classList.add("on");
  b.onclick = () => { S.pat.mask ^= (1 << idx); b.classList.toggle("on"); save("pat", S.pat); };
});
$("#patGo").onclick = () => call("pattern", { hz: parseInt($("#pHz").value) || 4, dur: parseInt($("#pDur").value) || 1000, delay: parseInt($("#pDelay").value) || 3000, mask: S.pat.mask || 3 });
$("#patStop").onclick = () => cmd("CUSTOM_STOP");

// CAN Explorer controls
$("#canStartBtn").onclick = () => call("canStart", { br: parseInt($("#canBr").value) });
$("#canStopBtn").onclick = () => call("canStop", {});
$("#canBr").onchange = () => call("canBitrate", { br: parseInt($("#canBr").value) });
$("#canAutoBtn").onclick = () => { call("canAutoDetect", {}); toast("Auto-detecting bitrate (listen-only)..."); };
$("#canPauseBtn").onclick = () => { S.canPaused = !S.canPaused; $("#canPauseBtn").textContent = S.canPaused ? "Resume View" : "Pause View"; };
$("#canClearBtn").onclick = () => { S.canFrames = []; call("canClearStats", {}); renderCanTable(); };
$("#fId").oninput = () => { S.canFilterId = $("#fId").value.trim().toLowerCase().replace(/^0x/, ""); renderCanTable(); };
$("#fType").onchange = () => { S.canFilterType = $("#fType").value; renderCanTable(); };
$("#fData").oninput = () => { S.canFilterData = $("#fData").value.trim().toUpperCase(); renderCanTable(); };

// Recordings
$("#recStartBtn").onclick = () => {
  const res = call("recStart", { name: $("#recName").value || "NS400Z Capture", condition: $("#recCond").value, notes: $("#recNotes").value, bitrate: S.canStats.bitrate });
  if (res) { S.recPaused = false; toast("Recording started"); updateRecStats(); refreshSessions(); }
};
$("#recPauseBtn").onclick = () => { S.recPaused = !S.recPaused; call("recPause", { paused: S.recPaused }); $("#recPauseBtn").textContent = S.recPaused ? "Resume" : "Pause"; updateRecStats(); };
$("#recStopBtn").onclick = () => { call("recStop", {}); toast("Recording saved"); updateRecStats(); refreshSessions(); };
$("#recRefresh").onclick = refreshSessions;
$("#replayStopBtn").onclick = () => { call("replayStop", {}); S.replay.active = false; render(); };

function updateRecStats() {
  const st = JSON.parse(call("recStats", {}) || "{}");
  $("#recStartBtn").disabled = !!st.recording;
  $("#recPauseBtn").disabled = !st.recording;
  $("#recStopBtn").disabled = !st.recording;
  $("#recStateBadge").textContent = st.recording ? (st.paused ? "PAUSED" : `RECORDING (${st.sourceMode})`) : "IDLE";
  $("#recStatsKv").innerHTML = kv([
    ["Frames Recorded", st.frameCount || 0],
    ["Dropped Frames", st.droppedFrames || 0],
    ["Duration", ((st.durationMs || 0) / 1000).toFixed(1) + " s"],
    ["DB Size", ((st.dbBytes || 0) / 1024).toFixed(1) + " KB"],
    ["Free Storage", ((st.freeBytes || 0) / (1024 * 1024)).toFixed(0) + " MB"]
  ]);
}

function refreshSessions() {
  updateRecStats();
  const data = JSON.parse(call("recSessions", {}) || "{\"sessions\":[]}");
  $("#recList").innerHTML = (data.sessions || []).map(s => `
    <div class="log-row" style="flex-direction:column;align-items:stretch">
      <div class="row" style="justify-content:space-between">
        <b>${esc(s.name)} <span class="mode-pill ${s.sourceMode === "SIMULATED" ? "sim" : "live"}">${esc(s.sourceMode)}</span></b>
        <span>${s.frameCount} frames</span>
      </div>
      <small style="color:var(--muted)">${esc(s.condition)} | ${s.bitrate / 1000} kbps</small>
      <div class="row">
        <button class="btn sm accent" onclick="startReplay(${s.id})">Replay</button>
        <button class="btn sm" onclick="exportSess(${s.id},'csv')">CSV</button>
        <button class="btn sm" onclick="exportSess(${s.id},'json')">JSON</button>
        <button class="btn sm" onclick="exportSess(${s.id},'bin')">BIN</button>
        <button class="btn sm warn" onclick="delSess(${s.id})">Delete</button>
      </div>
    </div>`).join("") || `<p class="note">No recordings yet.</p>`;
}
window.startReplay = id => { call("replayStart", { sessionId: id }); tab("can"); };
window.exportSess = (id, fmt) => call("recExport", { sessionId: id, format: fmt });
window.delSess = id => { call("recDelete", { sessionId: id }); refreshSessions(); };

// Signal Analysis & Custom Decoders
$("#sigRefresh").onclick = refreshAnalysis;
function refreshAnalysis() {
  const res = JSON.parse(call("canSummary", {}) || "{\"ids\":[]}");
  const ids = res.ids || [];
  $("#sigIdTbody").innerHTML = ids.map(it => `
    <tr class="${S.canSelectedId === it.id ? "sel" : ""}" onclick="selectCanId(${it.id})">
      <td>${esc(it.hexId)}</td><td>${it.ext ? "EXT" : "STD"}</td><td>${it.count}</td><td>${it.fps}</td>
      <td>${it.minInt}/${it.avgInt}/${it.maxInt}</td><td>${it.dlc}${it.dlcVar ? "*" : ""}</td><td>${esc(it.hex)}</td>
      <td>${it.counterByte >= 0 ? `Counter hypothesis (B${it.counterByte})` : "Unknown (Low)"}</td>
    </tr>`).join("") || `<tr><td colspan="8" style="text-align:center;color:var(--muted)">No CAN IDs observed yet</td></tr>`;
  renderDecoders();
}
window.selectCanId = id => { S.canSelectedId = id; S.canByteHist = []; $("#sigSelLabel").textContent = "0x" + id.toString(16).toUpperCase().padStart(3, "0"); refreshAnalysis(); renderByteGrid(); };
function renderByteGrid() {
  const res = JSON.parse(call("canSummary", {}) || "{\"ids\":[]}");
  const it = (res.ids || []).find(x => x.id === S.canSelectedId);
  if (!it) { $("#byteGrid").innerHTML = ""; return; }
  const bytes = it.hex ? it.hex.split(" ").map(h => parseInt(h, 16)) : [];
  $("#byteGrid").innerHTML = Array.from({ length: 8 }, (_, i) => {
    const v = bytes[i] ?? 0, chg = (it.chgBytes >> i) & 1;
    const bin = v.toString(2).padStart(8, "0");
    return `<div class="byte-cell ${chg ? "chg" : ""} ${S.canSelectedByte === i ? "sel" : ""}" onclick="S.canSelectedByte=${i};S.canByteHist=[];renderByteGrid()">
      <b>B${i}</b> 0x${v.toString(16).toUpperCase().padStart(2, "0")} (${v})<br><small>${bin}</small><br><small style="color:var(--muted)">${it.minB[i]}..${it.maxB[i]}</small>
    </div>`;
  }).join("");
}

$("#decAdd").onclick = () => {
  const id = parseInt($("#decId").value.replace(/^0x/i, ""), 16);
  if (isNaN(id)) return toast("Invalid CAN ID", true);
  S.decoders.push({
    name: $("#decName").value || "Signal",
    canId: id,
    startByte: parseInt($("#decSb").value) || 0,
    startBit: parseInt($("#decSbit").value) || 0,
    bitLength: parseInt($("#decLen").value) || 16,
    bigEndian: $("#decEnd").value === "big",
    scale: parseFloat($("#decScale").value) || 1,
    offset: parseFloat($("#decOff").value) || 0,
    unit: $("#decUnit").value || "",
    signed: $("#decSign").value === "1"
  });
  save("decoders", S.decoders);
  renderDecoders();
  toast("Decoder added");
};
$("#decExport").onclick = () => call("share", { title: "DeviceX CAN Decoders", text: JSON.stringify(S.decoders, null, 2) });
$("#decImport").onclick = () => input("Import Decoders JSON", "Paste JSON array", "text", "Import", txt => {
  try { S.decoders = JSON.parse(txt); save("decoders", S.decoders); renderDecoders(); toast("Imported"); }
  catch (e) { toast("Invalid JSON", true); }
});
function renderDecoders() {
  $("#decList").innerHTML = S.decoders.map((d, i) => `
    <div class="log-row">
      <span><b>${esc(d.name)}</b> (0x${d.canId.toString(16).toUpperCase()} B${d.startByte}:${d.startBit} ${d.bitLength}b)</span>
      <button class="btn sm warn" onclick="S.decoders.splice(${i},1);save('decoders',S.decoders);renderDecoders()">Del</button>
    </div>`).join("") || `<p class="note">No custom decoders defined.</p>`;
}

// Simulation & Settings
$("#simStartBtn").onclick = () => { call("simStart", {}); toast("SIMULATED MODE active"); };
$("#simStopBtn").onclick = () => { call("simStop", {}); toast("Simulation stopped"); };
$("#simTilt0").onclick = () => call("simTilt", { roll: 0, pitch: 0 });
$("#simTilt8").onclick = () => call("simTilt", { roll: 8.5, pitch: 1.2 });
$("#simImuOk").onclick = () => call("simImu", { ok: true });
$("#simImuFail").onclick = () => call("simImu", { ok: false });

$("#thDark").onclick = () => { document.body.classList.remove("light"); save("theme", "dark"); };
$("#thLight").onclick = () => { document.body.classList.add("light"); save("theme", "light"); };
$("#oPick").onclick = () => call("otaPick", {});
$("#oGo").onclick = () => call("otaStart", {});
$("#logExport").onclick = () => call("share", { title: "DeviceX RideX Log", text: S.log.map(e => `${e.ms} ${e.text}`).join("\n") });
$("#calReset").onclick = () => call("cal", { op: 8 });
$("#sConn").onclick = () => call("disconnect", {});
$("#sOut").onclick = () => call("logout", {});
$("#sName").onclick = () => input("Rename Device", "New Bluetooth name", "text", "Save", v => call("setName", { name: v }), S.st.name || "");
$("#sPw").onclick = () => input("Change Password", "Minimum 8 characters", "password", "Save", v => call("setPassword", { pw: v }));
$("#sChoose").onclick = $("#devbtn").onclick = $("#hact").onclick = () => {
  if (online() && !S.st.sim) { call("disconnect", {}); return; }
  sheet(`<h3>Bluetooth Devices</h3><div id="btList" class="scroll"><p class="note">Scanning paired devices…</p></div><div class="row"><button class="btn sm" id="btScan">Scan</button><button class="btn sm" data-x>Close</button></div>`, s => {
    $("#btScan", s).onclick = () => call("bt", { do: "scan" });
    call("bt", { do: "paired" });
  });
};

/* ---------- event stream from Java/C++ ---------- */
window.DX = {
  on(msg) {
    const { t, d } = msg;
    if (t === "state") { S.st = d; render(); }
    else if (t === "relay") { S.relay = d; render(); }
    else if (t === "telem") { S.telem = d; S.telemAt = Date.now(); S.hist.push(d); if (S.hist.length > 120) S.hist.shift(); renderRide(); }
    else if (t === "sec") { S.sec = d; renderSecurity(); render(); }
    else if (t === "secConfig") { S.secCfg = d; $("#scTilt").value = d.tiltDeg; $("#scDeb").value = d.debounceMs; $("#scPulse").value = d.pulseMs; $("#scCool").value = d.cooldownMs; $("#scRep").value = d.maxRepeats; $("#scHorn").value = d.hornVerified ? "1" : "0"; }
    else if (t === "canStats") { S.canStats = d; renderCanStats(); }
    else if (t === "canFrames") { onCanFrames(d.mode, d.frames || []); }
    else if (t === "replayState") { S.replay = d; $("#replayStopBtn").style.display = d.active ? "inline-block" : "none"; $("#replayBadge").textContent = d.active ? `REPLAYING #${d.sessionId}` : ""; render(); }
    else if (t === "diag") { S.diag = d; renderLab(); }
    else if (t === "link") { S.link = d; renderLab(); }
    else if (t === "cal") { S.cal = d; renderCal(); }
    else if (t === "event") { S.log.unshift(d); if (S.log.length > 80) S.log.pop(); renderEvents(); }
    else if (t === "cmd") { S.acks.unshift(d); if (S.acks.length > 40) S.acks.pop(); renderAcks(); if (!d.ok && d.text) toast(d.text, true); }
    else if (t === "toast") { toast(d.text, d.bad); }
    else if (t === "found") {
      const l = $("#btList");
      if (l) {
        if (l.querySelector("p")) l.innerHTML = "";
        if (!l.querySelector(`[data-a="${d.addr}"]`)) {
          const b = document.createElement("button");
          b.className = "btn sm"; b.dataset.a = d.addr;
          b.textContent = `${d.name || "Unknown"} (${d.addr})`;
          b.onclick = () => { closeSheet(); call("connect", { addr: d.addr, name: d.name || d.addr, pw: "" }); };
          l.appendChild(b);
        }
      }
    }
    else if (t === "needPassword") { input("Enter Controller Password", d.name, "password", "Login", pw => call("connect", { addr: d.addr, name: d.name, pw })); }
    else if (t === "ota") { $("#oText").textContent = d.text; }
    else if (t === "otaFile") { $("#oGo").disabled = false; $("#oText").textContent = `Ready: ${d.version} (${d.size} B)`; }
  }
};

function onCanFrames(mode, frames) {
  for (const f of frames) {
    if (f.b) {
      for (const dec of S.decoders) {
        if (dec.canId === f.id) {
          const val = decodeSignal(dec, f.b);
          if (val !== null) S.decodedVals[dec.name] = { val, unit: dec.unit, mode };
        }
      }
      if (f.id === S.canSelectedId) {
        S.canByteHist.push(f.b[S.canSelectedByte] || 0);
        if (S.canByteHist.length > 100) S.canByteHist.shift();
        if (S.tab === "sig") { renderByteGrid(); drawSigGraph(); }
      }
    }
    if (!S.canPaused) {
      S.canFrames.unshift(f);
      if (S.canFrames.length > 250) S.canFrames.pop();
    }
  }
  if (S.tab === "can") renderCanTable();
  if (S.tab === "home") renderCanCockpit();
  if (S.tab === "ride") renderRideDecoded();
  if (S.tab === "rec") updateRecStats();
}

function renderCanTable() {
  const rows = S.canFrames.filter(f => {
    if (S.canFilterType === "std" && f.ext) return false;
    if (S.canFilterType === "ext" && !f.ext) return false;
    if (S.canFilterId && !f.hexId.toLowerCase().includes(S.canFilterId)) return false;
    if (S.canFilterData && !f.hex.includes(S.canFilterData)) return false;
    return true;
  }).slice(0, 80);
  $("#canTbody").innerHTML = rows.map(f => `
    <tr onclick="S.canSelectedId=${f.id};tab('sig')">
      <td>${f.ts}</td><td>${esc(f.hexId)}</td><td>${f.ext ? "EXT" : "STD"}</td><td>${f.dlc}</td><td>${esc(f.hex)}</td><td>${esc(f.mode)}</td>
    </tr>`).join("") || `<tr><td colspan="6" style="text-align:center;color:var(--muted)">No CAN frames received</td></tr>`;
}

function renderCanStats() {
  const s = S.canStats;
  $("#canBanner").textContent = `${CAN_STATES[s.state] || "UNKNOWN"} • ${s.bitrate / 1000} kbps`;
  $("#canStatsGrid").innerHTML = [
    ["RX Frames", s.rxFrames], ["Extended", s.rxExt],
    ["RX/TX Err", `${s.rxErr}/${s.txErr}`], ["Dropped", s.dropped]
  ].map(([k, v]) => `<div class="num"><span>${k}</span><b>${v}</b></div>`).join("");
}

function renderCanCockpit() {
  const keys = ["Speed", "RPM", "Engine Temp", "Fuel"];
  $("#canCockpit").innerHTML = keys.map(k => {
    const match = Object.keys(S.decodedVals).find(n => n.toLowerCase().includes(k.toLowerCase()));
    if (match) {
      const v = S.decodedVals[match];
      return `<div class="num"><span>${esc(k)} (${esc(v.mode)})</span><b>${v.val.toFixed(1)}<u>${esc(v.unit)}</u></b></div>`;
    }
    return `<div class="num unavail"><span>${k}</span><b>Signal not identified</b></div>`;
  }).join("");
}

function renderRideDecoded() {
  const entries = Object.entries(S.decodedVals);
  $("#rideCanMode").textContent = entries.length ? `${entries.length} decoded signals` : "No custom decoders matching traffic";
  $("#rideDecoded").innerHTML = entries.map(([n, v]) => `<div class="num"><span>${esc(n)} (${esc(v.mode)})</span><b>${v.val.toFixed(2)}<u>${esc(v.unit)}</u></b></div>`).join("");
}

function renderSecurity() {
  const s = S.sec;
  const protNames = ["UNLOCKED", "ACTIVE (5° TILT)", "DEGRADED (NO IMU)"];
  $("#secProtBadge").textContent = protNames[s.prot] || "UNLOCKED";
  $("#secKv").innerHTML = kv([
    ["Lock State", s.locked ? "LOCKED" : "UNLOCKED"],
    ["Protection", protNames[s.prot] || "UNLOCKED"],
    ["Parked Reference", s.refValid ? `Roll ${s.refRoll.toFixed(1)}° / Pitch ${s.refPitch.toFixed(1)}°` : "None"],
    ["Relative Tilt", `${s.relAngle.toFixed(2)}°`],
    ["Alarm State", s.alarm === 1 ? "TRIGGERED (PULSING)" : s.alarm === 2 ? "COOLDOWN" : "IDLE"],
    ["Alarm Count", s.alarmCount],
    ["Horn Circuit", s.hornVerified ? "VERIFIED" : "UNVERIFIED (Silent)"]
  ]);
}

function renderRide() {
  const t = S.telem;
  if (!t) return;
  $("#imuSt").textContent = VALID[t.valid] || "Unknown";
  const setT = (k, v) => { const el = $(`[data-t="${k}"]`); if (el) el.textContent = v; };
  setT("roll", t.roll.toFixed(1)); setT("pitch", t.pitch.toFixed(1)); setT("total", t.total.toFixed(1));
  setT("lon", t.lon.toFixed(2)); setT("lat", t.lat.toFixed(2)); setT("vib", t.vib.toFixed(2)); setT("temp", t.temp.toFixed(1));
  if (S.tab === "ride" && window.Bike3D) {
    const c = $("#bike");
    Bike3D.draw(c, t.roll, t.pitch, S.yaw, false, S.relay.mask);
    drawRollPitchGraph();
  }
}

function drawRollPitchGraph() {
  const c = $("#g1"); if (!c || !c.clientWidth) return;
  c.width = c.clientWidth; c.height = c.clientHeight;
  const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height);
  if (S.hist.length < 2) return;
  const drawLine = (fn, col) => {
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
    S.hist.forEach((p, i) => {
      const x = (i / (S.hist.length - 1)) * c.width;
      const y = c.height / 2 - (fn(p) / 60) * (c.height / 2);
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    });
    g.stroke();
  };
  drawLine(p => p.roll, "#38bdf8");
  drawLine(p => p.pitch, "#f59e0b");
}

function drawSigGraph() {
  const c = $("#sigGraph"); if (!c || !c.clientWidth) return;
  c.width = c.clientWidth; c.height = c.clientHeight;
  const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height);
  if (S.canByteHist.length < 2) return;
  g.strokeStyle = "#22c55e"; g.lineWidth = 2; g.beginPath();
  S.canByteHist.forEach((v, i) => {
    const x = (i / (S.canByteHist.length - 1)) * c.width;
    const y = c.height - (v / 255) * (c.height - 12) - 6;
    i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
  });
  g.stroke();
}

function renderLab() {
  const d = S.diag || {}, l = S.link || {}, s = S.canStats;
  $("#labEsp").innerHTML = kv([["Firmware", d.fw || S.st.fw || "--"], ["App Version", call("info", {}) || "2.0.0"], ["Uptime", d.up ? Math.round(d.up / 1000) + " s" : "--"], ["Free Heap", d.heap ? (d.heap / 1024).toFixed(1) + " KB" : "--"], ["Boots", d.boots ?? "--"]]);
  $("#labImu").innerHTML = kv([["I2C Status", d.i2c ? "Connected" : "Offline"], ["I2C Address", d.addr ? "0x" + d.addr.toString(16) : "--"], ["WHO_AM_I", d.who ? "0x" + d.who.toString(16) : "--"], ["Validity", S.telem ? VALID[S.telem.valid] : "--"]]);
  $("#labCan").innerHTML = kv([["State", CAN_STATES[s.state] || "--"], ["Bitrate", (s.bitrate / 1000) + " kbps"], ["Listen-Only", s.listenOnly ? "YES" : "NO"], ["RX Frames", s.rxFrames], ["Bus Errors", s.busErr]]);
  $("#labLink").innerHTML = kv([["BT RX/TX", `${l.rx || 0}/${l.tx || 0}`], ["CRC Errors", l.crc || 0], ["RTT", (l.rtt >= 0 ? l.rtt + " ms" : "--")], ["Last Cmd", d.lastCmd || l.lastCmd || "--"]]);
  $("#labLog").innerHTML = S.log.map(e => `<div class="log-row"><span>${e.ms}ms</span><b>${esc(e.text)}</b></div>`).join("");
}

function renderCal() {
  const c = S.cal; if (!c) return;
  $("#calSaved").textContent = c.saved ? "Calibrated" : "Not calibrated";
  $("#calDots").innerHTML = CALS.map((x, i) => `<button class="${(c.mask & (1 << (i + 1))) ? "on" : ""}" onclick="call('cal',{op:${i + 1}})">${x[0]}</button>`).join("");
  $("#calNow").innerHTML = `<div class="row"><button class="btn sm go" onclick="call('cal',{op:0})">Start</button><button class="btn sm accent" onclick="call('cal',{op:6})">Calculate</button><button class="btn sm go" onclick="call('cal',{op:7})">Save</button></div><p class="note">${esc(c.error || `Progress: ${c.progress}% Quality: ${c.quality}%`)}</p>`;
}

function renderEvents() {
  $("#homeEvents").innerHTML = S.log.slice(0, 8).map(e => `<div class="log-row"><span>${esc(e.text)}</span><small>${e.ms}ms</small></div>`).join("") || `<p class="note">No events yet.</p>`;
}
function renderAcks() {
  $("#dAck").innerHTML = S.acks.slice(0, 15).map(a => `<div class="log-row"><span>${esc(a.name)}</span><b>${a.ok ? "OK" : esc(a.text)}</b></div>`).join("");
}

function render() {
  const sim = !!S.st.sim, rep = !!S.replay.active;
  const pill = $("#modePill");
  pill.textContent = rep ? "REPLAY" : sim ? "SIMULATED" : online() ? "LIVE" : "OFFLINE";
  pill.className = "mode-pill " + (rep ? "replay" : sim ? "sim" : online() ? "live" : "");
  $("#hname").textContent = S.st.name || "DeviceX RideX v2.0";
  $("#hst").textContent = sim ? "SIMULATED ESP32" : (S.st.st || "DISCONNECTED");
  $("#hdot").className = "dot " + (online() ? "ok" : (S.st.st === "CONNECTING" ? "warn" : "bad"));
  $("#hact").textContent = online() && !sim ? "Disconnect" : "Connect";

  $("#nsSvgWrap").innerHTML = NS400Z.render(S.relay.mask, S.sec.locked);
  const imuStr = S.telem ? VALID[S.telem.valid] : "Offline";
  $("#statusStrip").innerHTML = [
    ["Bluetooth", sim ? "SIMULATED" : (S.st.auth ? "Authenticated" : S.st.st)],
    ["CAN Bus", CAN_STATES[S.canStats.state] || "STOPPED"],
    ["IMU", imuStr],
    ["Security", S.sec.locked ? (S.sec.prot === 1 ? "LOCKED" : "DEGRADED") : "UNLOCKED"]
  ].map(([k, v]) => `<div class="num"><span>${k}</span><b style="font-size:12px">${esc(v)}</b></div>`).join("");

  $$(".lamp").forEach(b => {
    const isOn = (S.relay.mask & bit(b.dataset.relay)) !== 0;
    b.classList.toggle("on", isOn);
    b.querySelector(".badge").textContent = isOn ? "ON" : "OFF";
  });
  $("#ign").classList.toggle("armed", !!S.relay.armed);
  $("#ignNote").textContent = S.relay.armed ? `Armed (${S.relay.armLeft}s)` : "Tap to arm";
  $("#lockBtn").textContent = S.sec.locked ? "Unlock Bike" : "Lock Bike";
  $("#sDev").innerHTML = kv([["Name", S.st.name || "--"], ["Address", S.st.addr || "--"], ["Firmware", S.st.fw || "--"]]);
  renderCanCockpit();
  renderSecurity();
}

render();
