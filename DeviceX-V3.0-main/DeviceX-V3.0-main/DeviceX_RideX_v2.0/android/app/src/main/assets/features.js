/* DeviceX RideX feature upgrades
   1. Pinned bike visual on Home that tilts with roll/pitch (uses assets/bike-side.png when present)
   2. Engine update card on Home built from decoded CAN signals
   3. Custom light modes builder on the Lights tab
   4. Tab bar drag-to-slide on the bottom navigation */
(function () {
  const q = s => document.querySelector(s);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- 1. Pinned bike visual + tilt rotation ---------- */
  let pngReady = false;
  function setupHero() {
    const hero = q("#home > .card.wide");
    const wrap = q("#nsSvgWrap");
    if (!hero || !wrap || hero.dataset.up) return;
    hero.dataset.up = "1";
    hero.classList.add("hero-sticky");

    const probe = new Image();
    probe.onload = () => {
      const img = document.createElement("img");
      img.id = "heroPng";
      img.className = "hero-png";
      img.alt = "Motorcycle";
      img.src = "assets/bike-side.png";
      wrap.before(img);
      hero.classList.add("hero-has-png");
      pngReady = true;
    };
    probe.src = "assets/bike-side.png";
  }

  function tiltLoop() {
    if (typeof S === "undefined") return;
    const t = S.telem;
    const fresh = t && Date.now() - S.telemAt < 2000;
    const roll = fresh && typeof t.roll === "number" ? t.roll : 0;
    const pitch = fresh && typeof t.pitch === "number" ? t.pitch : 0;
    const el = pngReady ? q("#heroPng") : q("#nsSvgWrap svg");
    if (!el) return;
    el.style.transform = `rotate(${roll.toFixed(1)}deg) translateY(${(pitch * 0.6).toFixed(1)}px)`;
  }

  /* ---------- 2. Engine update card (Home) ---------- */
  const ENGINE_FIELDS = [
    ["RPM", "Engine RPM", ""],
    ["Speed", "Speed", "km/h"],
    ["Engine Temp", "Engine Temp", "°C"],
    ["Fuel", "Fuel Level", "%"]
  ];

  function setupEngineCard() {
    const telemCard = q("#canCockpit") && q("#canCockpit").closest(".card");
    if (!telemCard || q("#engineCard")) return;
    const card = document.createElement("div");
    card.className = "card wide";
    card.id = "engineCard";
    card.innerHTML = `
      <h2>Engine Update <span id="engSt">Reading CAN…</span></h2>
      <div class="g4" id="engGrid"></div>
      <p class="note">Values come from your decoded CAN signals. Signals that are not decoded yet show "Signal not identified".</p>`;
    telemCard.after(card);
  }

  function renderEngine() {
    const grid = q("#engGrid");
    if (!grid || typeof S === "undefined") return;
    const vals = S.decodedVals || {};
    const names = Object.keys(vals);
    grid.innerHTML = ENGINE_FIELDS.map(([key, label, unit]) => {
      const match = names.find(n => n.toLowerCase().includes(key.toLowerCase()));
      const v = match ? vals[match] : null;
      const has = v && v.val !== null && v.val !== undefined;
      return `<div class="num"><span>${esc(label)}</span><b><em style="font-style:normal">${has ? esc(v.val) : "Signal not identified"}</em><u>${has ? esc(unit) : ""}</u></b></div>`;
    }).join("");
    q("#engSt").textContent = names.length ? `${names.length} decoded signals` : "No decoded signals yet";
  }

  /* ---------- 3. Custom light modes (Lights tab) ---------- */
  const RELAYS = [
    ["FOG", "Fog lights"], ["HB", "High beam"], ["L_DRL", "DRL left"], ["R_DRL", "DRL right"],
    ["L_IND", "Left indicator"], ["R_IND", "Right indicator"]
  ];
  let cmTimer = null;
  let cmStep = 0;

  const lampIsOn = r => {
    const b = q(`[data-relay="${r}"] .badge`);
    return !!b && b.textContent.trim().toUpperCase() === "ON";
  };
  const setRelay = (r, on) => {
    if (lampIsOn(r) !== on) { const b = q(`[data-relay="${r}"]`); if (b) b.click(); }
  };

  function stopCustom() {
    clearInterval(cmTimer);
    cmTimer = null;
    const off = q("#allOffLights");
    if (off) off.click();
  }

  function loadModes() { return typeof load === "function" ? load("customModes", []) : []; }
  function saveModes(list) { if (typeof save === "function") save("customModes", list); }

  function applyMode(m) {
    stopCustom();
    cmStep = 0;
    const tick = () => {
      const on = m.relays.filter((r, i) =>
        m.pattern === "steady" ? true :
        m.pattern === "blink" ? cmStep % 2 === 0 :
        (i + cmStep) % 2 === 0);
      m.relays.forEach(r => setRelay(r, on.includes(r)));
      cmStep++;
    };
    tick();
    if (m.pattern !== "steady") cmTimer = setInterval(tick, Math.max(150, m.ms || 500));
    if (typeof toast === "function") toast(`Running "${m.name}"`);
  }

  function renderModes() {
    const list = q("#cmList");
    if (!list) return;
    const modes = loadModes();
    q("#cmCount").textContent = `${modes.length} saved`;
    list.innerHTML = modes.map((m, i) => `
      <div class="cm-item">
        <div><b>${esc(m.name)}</b><small>${m.relays.length} channels · ${esc(m.pattern)}${m.pattern === "steady" ? "" : " · " + m.ms + " ms"}</small></div>
        <div class="row">
          <button class="btn sm go" data-cm-run="${i}">Run</button>
          <button class="btn sm warn" data-cm-del="${i}">Del</button>
        </div>
      </div>`).join("") || `<p class="note">No custom modes yet. Pick channels above and save one.</p>`;
  }

  function setupLightsBuilder() {
    const section = q("#lights");
    if (!section || q("#customModesCard")) return;
    const card = document.createElement("div");
    card.className = "card";
    card.id = "customModesCard";
    card.innerHTML = `
      <h2>Custom Light Modes <span id="cmCount">0 saved</span></h2>
      <label class="field">Mode name<input id="cmName" placeholder="e.g. City Night"></label>
      <div class="cm-relays">
        ${RELAYS.map(([k, l]) => `<label><input type="checkbox" data-cm-relay="${k}"> ${esc(l)}</label>`).join("")}
      </div>
      <label class="field">Pattern
        <select id="cmPat">
          <option value="steady">Steady</option>
          <option value="blink">Blink together</option>
          <option value="alt">Alternate</option>
        </select>
      </label>
      <label class="field">Interval (ms)<input id="cmMs" type="number" min="150" max="3000" step="50" value="500"></label>
      <div class="row">
        <button class="btn go" id="cmSave">Save mode</button>
        <button class="btn" id="cmClear">Clear form</button>
        <button class="btn warn" id="cmStop">Stop custom</button>
      </div>
      <div class="g2" id="cmList"></div>`;
    section.append(card);

    q("#cmSave").onclick = () => {
      const name = q("#cmName").value.trim();
      const relays = Array.from(document.querySelectorAll("[data-cm-relay]:checked")).map(c => c.dataset.cmRelay);
      if (!name) return typeof toast === "function" && toast("Give the mode a name", true);
      if (!relays.length) return typeof toast === "function" && toast("Pick at least one light", true);
      const ms = Math.min(3000, Math.max(150, parseInt(q("#cmMs").value, 10) || 500));
      const modes = loadModes();
      modes.push({ name, relays, pattern: q("#cmPat").value, ms });
      saveModes(modes);
      renderModes();
      q("#cmName").value = "";
    };
    q("#cmClear").onclick = () => {
      q("#cmName").value = "";
      document.querySelectorAll("[data-cm-relay]").forEach(c => c.checked = false);
      q("#cmPat").value = "steady";
      q("#cmMs").value = "500";
    };
    q("#cmStop").onclick = () => stopCustom();
    q("#cmList").onclick = e => {
      const run = e.target.closest("[data-cm-run]");
      const del = e.target.closest("[data-cm-del]");
      const modes = loadModes();
      if (run) applyMode(modes[+run.dataset.cmRun]);
      if (del) { modes.splice(+del.dataset.cmDel, 1); saveModes(modes); renderModes(); }
    };
    renderModes();
  }

  /* ---------- 4. Tab bar drag-to-slide ---------- */
  function setupNavDrag() {
    const nav = q("nav");
    if (!nav) return;
    let down = false, moved = false, startX = 0, startLeft = 0;
    nav.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch") return;
      down = true; moved = false; startX = e.clientX; startLeft = nav.scrollLeft;
    });
    window.addEventListener("pointermove", e => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      nav.scrollLeft = startLeft - dx;
    });
    window.addEventListener("pointerup", () => { down = false; });
    nav.addEventListener("click", e => {
      if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; }
    }, true);
    nav.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (b) b.scrollIntoView({ inline: "nearest", block: "nearest" });
    });
  }

  /* ---------- init ---------- */
  function init() {
    setupHero();
    setupEngineCard();
    setupLightsBuilder();
    setupNavDrag();
    setInterval(() => { tiltLoop(); renderEngine(); }, 100);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
