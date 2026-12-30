package com.devicex.app.core;

import java.io.IOException;
import java.io.InputStream;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Connection, login, reliable commands, telemetry and firmware transfer. Everything runs on one worker thread. */
public final class DeviceLink {
    public enum State { NO_DEVICE, DEVICE_FOUND, CONNECTING, AUTHENTICATING, CONNECTED, AUTH_FAILED, DISCONNECTED, UPDATING }
    public interface Listener { void on(String type, Map<String, Object> data); }
    public interface CanSink { void onCanBatch(List<Map<String, Object>> frames); }
    public interface Keys { byte[] get(String uid); void put(String uid, byte[] key); void remove(String uid); }
    public interface Maker { Transport make(String address); }

    private CanSink canSink;
    public void setCanSink(CanSink s) { this.canSink = s; }

    private static final int[] BACKOFF = {1000, 2000, 4000, 8000, 15000, 30000};
    private static final int WINDOW = 4, CONNECT_TIMEOUT = 15000, OTA_CHUNK = 480, OTA_WINDOW = 8;
    private final Listener out; private final Keys keys; private final Maker maker;
    private final LinkedBlockingQueue<Runnable> tasks = new LinkedBlockingQueue<Runnable>();
    private final SecureRandom rnd = new SecureRandom();
    private final Frames.Parser parser = new Frames.Parser();

    private State state = State.NO_DEVICE; private String note = "";
    private String address, devName = "", uidHex = "", fw = ""; private byte[] uid, key, sess, nc, ns; private String password; private boolean freshKey;
    private Transport tr; private int gen; private boolean want; private int tries; private long nextTry, openAt, stepAt, lastRx, lastHb, upSince; private int step, helloTries, devIndex;
    private int seq = rnd.nextInt(65536); private boolean loggedIn;
    private long tx, retries, failed, reconnects, rttSum; private int rttN; private long rtt = -1, lastStats; private String lastCmd = "-", lastErr = "-";

    private static final class Pending { int seq, type, tries, timeout, max; byte[] p; String key, name; long at; Runnable ok; }
    private final ArrayDeque<Pending> queue = new ArrayDeque<Pending>(); private final List<Pending> flying = new ArrayList<Pending>();
    private final int[] holdSeq = new int[32]; private int holdAt;

    private OtaPackage ota; private int otaPhase, otaAcked, otaSent; private long otaAt, otaRewind; private String otaTarget;   // 1 begin, 2 data, 3 end, 4 restart, 5 confirm

    public DeviceLink(Listener l, Keys k, Maker m) {
        out = l; keys = k; maker = m; Arrays.fill(holdSeq, -1);
        Thread t = new Thread(new Runnable() { public void run() { loop(); } }, "dx-link"); t.setDaemon(true); t.start();
    }
    public void post(Runnable r) { tasks.add(r); }
    private static long now() { return System.nanoTime() / 1000000; }
    private void loop() {
        while (true) {
            try {
                Runnable r = tasks.poll(20, TimeUnit.MILLISECONDS);
                while (r != null) { r.run(); r = tasks.poll(); }
                tick();
            } catch (InterruptedException e) { return; }
            catch (RuntimeException e) { lastErr = "App error: " + e; out.on("toast", Json.o("text", lastErr, "bad", true)); }
        }
    }

    // ---------- public actions (any thread) ----------
    public void found() { post(new Runnable() { public void run() { if (state == State.NO_DEVICE) set(State.DEVICE_FOUND, ""); } }); }
    public void connect(final String addr, final String name, final String pw) {
        post(new Runnable() { public void run() {
            want = false; drop("");
            address = addr; devName = name == null ? "" : name; password = pw == null || pw.isEmpty() ? null : pw; want = true; tries = 0; start();
        } });
    }
    public void disconnect() { post(new Runnable() { public void run() { want = false; cancelOta("Update cancelled"); drop(""); set(address == null ? State.NO_DEVICE : State.DISCONNECTED, ""); } }); }
    public void logout() {
        post(new Runnable() { public void run() {
            if (loggedIn) raw(Ids.T_LOGOUT, ++seq & 0xFFFF, new byte[0]);
            if (!uidHex.isEmpty()) keys.remove(uidHex);
            password = null; key = null; want = false; drop(""); address = null; uidHex = ""; devName = ""; set(State.NO_DEVICE, "Logged out");
        } });
    }
    public void retryNow() { post(new Runnable() { public void run() { if (want && tr == null) { tries = 0; nextTry = 0; } } }); }
    public void command(final int id, final byte[] args) {
        post(new Runnable() { public void run() {
            boolean plain = id <= Ids.C_R_IND_OFF; String k = plain ? "r" + (id - 1) / 2 : id == Ids.C_HORN_RELEASE ? "horn" : id == Ids.C_LOCK || id == Ids.C_UNLOCK ? "lock" : null;
            lastCmd = Ids.commandName(id); request(Ids.T_CMD, new Frames.Out().u8(id).raw(args).get(), k, lastCmd, 350, 5, null);
        } });
    }
    /** One "still pressed" message. The UI repeats it while the finger is down; it is never re-sent by itself. */
    public void hold(final int id, final int holdId) {
        post(new Runnable() { public void run() {
            if (!loggedIn) return;
            lastCmd = Ids.commandName(id);
            int s = ++seq & 0xFFFF; holdSeq[holdAt++ & 31] = s; raw(Ids.T_CMD, s, new byte[]{(byte) id, (byte) holdId});
        } });
    }
    public void releaseAll() { post(new Runnable() { public void run() { if (loggedIn && ota == null) { sendOff(Ids.C_IGN_OFF); sendOff(Ids.C_HORN_RELEASE); sendOff(Ids.C_HORN_POS_OFF); sendOff(Ids.C_HORN_GND_OFF); } } }); }
    private void sendOff(int id) { request(Ids.T_CMD, new byte[]{(byte) id}, id == Ids.C_HORN_RELEASE ? "horn" : "r" + (id - 1) / 2, Ids.commandName(id), 350, 5, null); }
    public void simple(final int type, final byte[] p, final String name) { post(new Runnable() { public void run() { request(type, p, null, name, 600, 4, null); } }); }
    public void diag() { post(new Runnable() { public void run() { if (loggedIn) raw(Ids.T_GET_DIAG, ++seq & 0xFFFF, new byte[0]); } }); }
    public void setPassword(final String pw) {
        post(new Runnable() { public void run() {
            if (!loggedIn) return;
            if (pw == null || pw.length() < 8) { toast("Use at least 8 characters", true); return; }
            final byte[] nk = Crypto.passwordKey(pw, uid);
            // The sequence number is part of the encryption, so it is fixed before the request is queued.
            int s = ++seq & 0xFFFF; byte[] sq = {(byte) s, (byte) (s >> 8)}, mask = Crypto.hmac(sess, Crypto.ascii("DXP"), sq), enc = new byte[32];
            for (int i = 0; i < 32; i++) enc[i] = (byte) (nk[i] ^ mask[i]);
            Pending q = make(Ids.T_SET_PASSWORD, new Frames.Out().raw(enc).raw(Crypto.hmac(sess, Crypto.ascii("DXM"), sq, enc)).get(), null, "SET_PASSWORD", 1500, 4,
                new Runnable() { public void run() { key = nk; keys.put(uidHex, nk); toast("Password changed", false); } });
            q.seq = s; queue.add(q); pump();
        } });
    }
    public void startOta(final OtaPackage p) {
        post(new Runnable() { public void run() {
            if (!loggedIn) { otaMsg("failed", 0, "Connect to the controller first"); return; }
            if (ota != null) return;
            ota = p; otaTarget = p.version(); otaPhase = 1; otaAcked = otaSent = 0; otaAt = now(); set(State.UPDATING, ""); otaMsg("prepare", 0, "Preparing controller");
            request(Ids.T_OTA_BEGIN, p.head(), null, "OTA_BEGIN", 4000, 3, new Runnable() { public void run() { otaPhase = 2; otaAt = now(); otaMsg("transfer", 0, "Sending firmware"); } });
        } });
    }
    public void abortOta() { post(new Runnable() { public void run() { if (ota != null && otaPhase < 3) { request(Ids.T_OTA_ABORT, new byte[0], null, "OTA_ABORT", 600, 3, null); cancelOta("Update cancelled"); if (loggedIn) set(State.CONNECTED, ""); } } }); }

    // ---------- link ----------
    private void set(State s, String n) { state = s; note = n; emitState(); }
    private void emitState() {
        out.on("state", Json.o("st", state.name(), "note", note, "name", devName, "addr", address, "uid", uidHex, "fw", fw, "slot", devIndex, "auth", loggedIn, "want", want,
            "retry", want && tr == null ? Math.max(0, nextTry - now()) : 0));
    }
    private void toast(String t, boolean bad) { out.on("toast", Json.o("text", t, "bad", bad)); }
    private void start() {
        final Transport t; final int g = ++gen; parser.reset(); loggedIn = false; step = 0; openAt = now();
        t = tr = maker.make(address); set(ota != null ? State.UPDATING : State.CONNECTING, tries > 0 ? "Attempt " + (tries + 1) : "");
        Thread th = new Thread(new Runnable() { public void run() {
            String err = "Link closed";
            try {
                t.open(); final InputStream in = t.in();
                post(new Runnable() { public void run() { if (g == gen) opened(); } });
                byte[] b = new byte[2048]; int n;
                while ((n = in.read(b)) >= 0) { final byte[] c = Arrays.copyOf(b, n); post(new Runnable() { public void run() { if (g == gen) parser.feed(c, c.length, sink); } }); }
            } catch (IOException e) { err = e.getMessage() == null ? "Connection failed" : e.getMessage(); }
            catch (SecurityException e) { err = "Bluetooth permission is missing"; }
            t.close(); final String m = err;
            post(new Runnable() { public void run() { if (g == gen) { drop(m); lost(m); } } });
        } }, "dx-read"); th.setDaemon(true); th.start();
    }
    private void opened() { step = 1; helloTries = 0; lastRx = now(); set(ota != null ? State.UPDATING : State.AUTHENTICATING, ""); hello(); }
    private void hello() { nc = new byte[16]; rnd.nextBytes(nc); stepAt = now(); helloTries++; raw(Ids.T_HELLO, ++seq & 0xFFFF, new Frames.Out().u8(Ids.VERSION).raw(nc).str("1.01.0").get()); }
    private void drop(String why) {
        gen++; if (tr != null) { final Transport t = tr; tr = null; new Thread(new Runnable() { public void run() { t.close(); } }).start(); }
        boolean was = loggedIn; loggedIn = false; step = 0; sess = null; queue.clear(); flying.clear();
        if (was) { if (!why.isEmpty()) lastErr = why; out.on("offline", Json.o("why", why)); }
    }
    private void lost(String why) {
        if (!want) { set(State.DISCONNECTED, why); return; }
        if (ota != null && otaPhase < 4) cancelOta("Connection lost during update. The old firmware is still active.");
        int d = ota != null ? 3000 : BACKOFF[Math.min(tries, BACKOFF.length - 1)]; tries++; nextTry = now() + d; reconnects++;
        set(ota != null ? State.UPDATING : State.DISCONNECTED, why);
    }
    private void raw(int type, int s, byte[] p) {
        if (tr == null) return;
        try { tr.out().write(Frames.build(type, s, p)); tr.out().flush(); tx++; } catch (IOException e) { String m = "Send failed"; drop(m); lost(m); }
    }
    private Pending make(int type, byte[] p, String k, String name, int timeout, int max, Runnable ok) { Pending q = new Pending(); q.type = type; q.p = p; q.key = k; q.name = name; q.timeout = timeout; q.max = max; q.ok = ok; q.seq = -1; return q; }
    private void request(int type, byte[] p, String k, String name, int timeout, int max, Runnable ok) {
        if (!loggedIn) { out.on("cmd", Json.o("name", name, "ok", false, "text", "Not connected")); return; }
        // A newer command for the same output replaces an older one that is still waiting.
        if (k != null) { prune(queue.iterator(), k); prune(flying.iterator(), k); }
        queue.add(make(type, p, k, name, timeout, max, ok)); pump();
    }
    private static void prune(Iterator<Pending> it, String k) { while (it.hasNext()) if (k.equals(it.next().key)) it.remove(); }
    private void pump() { while (loggedIn && flying.size() < WINDOW && !queue.isEmpty()) { Pending q = queue.poll(); if (q.seq < 0) q.seq = ++seq & 0xFFFF; q.at = now(); q.tries = 1; flying.add(q); raw(q.type, q.seq, q.p); } }

    private void tick() {
        long t = now();
        if (ota != null && otaPhase == 4 && t - otaAt > 180000) { cancelOta("The controller did not come back after the update"); set(State.DISCONNECTED, ""); }
        if (tr == null) { if (want && t >= nextTry && (state == State.DISCONNECTED || state == State.UPDATING)) start(); return; }
        if (step == 0) { if (t - openAt > CONNECT_TIMEOUT) { drop("Connection timeout"); lost("Connection timeout"); } return; }
        if (step < 3) {
            if (t - stepAt > 1500 && step != 9) { if (helloTries >= 5) { drop("No answer from controller"); lost("No answer from controller"); } else { step = 1; hello(); } }
            return;
        }
        if (step == 9) return;                                  // waiting for the user to type the password
        if (t - lastRx > 3500) { drop("Heartbeat lost"); lost("Heartbeat lost"); return; }
        if (t - lastHb >= 1000) { lastHb = t; raw(Ids.T_HEARTBEAT, ++seq & 0xFFFF, new Frames.Out().u32(t).get()); }
        for (Pending q : new ArrayList<Pending>(flying)) if (t - q.at > q.timeout && flying.contains(q)) {
            if (q.tries >= q.max) { flying.remove(q); failed++; lastErr = q.name + ": no answer"; result(q.name, false, "No answer from controller"); if (q.type >= Ids.T_OTA_BEGIN && ota != null) { cancelOta("No answer from controller"); set(State.CONNECTED, ""); } }
            else { q.tries++; q.at = t; retries++; raw(q.type, q.seq, q.p); }   // same sequence number, so the controller cannot run it twice
        }
        pump(); if (ota != null) otaTick(t);
        if (t - lastStats > 1000) { lastStats = t; stats(); }
    }
    private void stats() {
        long tot = tx + retries;
        out.on("link", Json.o("rx", parser.good, "tx", tx, "crc", parser.crcErrors, "retries", retries, "failed", failed, "loss", tot == 0 ? 0 : Math.round(1000.0 * retries / tot) / 10.0, "rtt", rtt,
            "reconnects", reconnects, "up", upSince == 0 ? 0 : (now() - upSince) / 1000, "lastCmd", lastCmd, "lastErr", lastErr, "wait", queue.size() + flying.size()));
    }
    private void result(String name, boolean ok, String text) { out.on("cmd", Json.o("name", name, "ok", ok, "text", text)); }

    // ---------- incoming ----------
    private final Frames.Sink sink = new Frames.Sink() { public void frame(int type, int s, Frames.In r) { lastRx = now(); try { handle(type, r); } catch (IndexOutOfBoundsException e) { lastErr = "Short packet type " + type; } } };
    private void handle(int type, Frames.In r) {
        switch (type) {
            case Ids.T_HELLO_ACK: {
                if (step != 1) return;
                r.u8(); ns = r.raw(16); uid = r.raw(6); uidHex = Crypto.hex(uid); fw = OtaPackage.version(r.u8(), r.u8(), r.u8()); r.u8(); devIndex = r.u8(); r.u8(); devName = r.str();
                freshKey = password != null; key = freshKey ? Crypto.passwordKey(password, uid) : keys.get(uidHex);
                if (key == null) { step = 9; set(State.AUTHENTICATING, "Password needed"); out.on("needPassword", Json.o("name", devName, "uid", uidHex, "addr", address)); return; }
                step = 2; stepAt = now(); raw(Ids.T_AUTH, ++seq & 0xFFFF, mac("DXC")); return;
            }
            case Ids.T_AUTH_OK: {
                if (step != 2) return;
                if (!Arrays.equals(r.raw(32), mac("DXS"))) { want = false; drop(""); set(State.AUTH_FAILED, "Controller identity check failed"); return; }
                sess = mac("DXK"); step = 3; loggedIn = true; tries = 0; upSince = lastHb = now(); if (freshKey) keys.put(uidHex, key); password = null;
                if (ota != null) { otaPhase = 5; otaAt = now(); otaMsg("confirm", 100, "Controller is back, checking the new firmware"); set(State.UPDATING, ""); } else set(State.CONNECTED, "");
                simple(Ids.T_GET_LOG, new byte[0], "GET_LOG"); diag(); return;
            }
            case Ids.T_AUTH_FAIL: {
                int left = r.u8(), wait = r.u16(); want = false; password = null; if (!freshKey) keys.remove(uidHex); drop("");
                if (ota != null) cancelOta("Login failed after update");
                set(State.AUTH_FAILED, wait > 0 ? "Too many wrong tries. Wait " + wait + " s" : "Wrong password. " + left + " tries left"); return;
            }
            case Ids.T_ACK: case Ids.T_NACK: {
                int s = r.u16(), rt = r.u8(), code = r.u8(); boolean ok = type == Ids.T_ACK;
                for (Pending q : flying) if (q.seq == s && q.type == rt) {
                    flying.remove(q); if (q.tries == 1) sample(now() - q.at);
                    String text = ok ? "" : Ids.errorText(code);
                    if (!ok) lastErr = q.name + ": " + text;
                    result(q.name, ok, text);
                    if (ok && q.ok != null) q.ok.run();
                    if (!ok && ota != null && rt >= Ids.T_OTA_BEGIN && rt <= Ids.T_OTA_END) { cancelOta(text); set(State.CONNECTED, ""); }
                    pump(); return;
                }
                if (!ok && rt == Ids.T_CMD) for (int h : holdSeq) if (h == s) { lastErr = lastCmd + ": " + Ids.errorText(code); out.on("holdFail", Json.o("text", Ids.errorText(code), "code", code)); return; }
                return;
            }
            case Ids.T_HEARTBEAT_ACK: { long sent = r.u32(); sample((now() & 0xFFFFFFFFL) - sent); return; }
            case Ids.T_RELAY_STATE: { int m = r.u16(), f = r.u8(); out.on("relay", Json.o("mask", m, "armed", (f & 1) != 0, "locked", (f & 2) != 0, "pat", (f & 4) != 0, "ota", (f & 8) != 0, "mustPw", (f & 16) != 0, "hazard", (f & 32) != 0, "patMask", r.u8(), "armLeft", r.u8())); return; }
            case Ids.T_CAN_BATCH: {
                int batchSeq = r.u16(); int count = r.u8();
                List<Map<String, Object>> list = new ArrayList<Map<String, Object>>(count);
                for (int i = 0; i < count; i++) {
                    long ts = r.u32(); long cid = r.u32(); int fl = r.u8(); int dlc = r.u8();
                    byte[] raw = r.raw(8);
                    StringBuilder hex = new StringBuilder();
                    for (int j = 0; j < dlc && j < 8; j++) {
                        if (j > 0) hex.append(' ');
                        hex.append(String.format("%02X", raw[j] & 0xFF));
                    }
                    Map<String, Object> fm = Json.o("ts", ts, "id", cid, "hexId", String.format("0x%03X", cid),
                        "ext", (fl & 1) != 0, "rtr", (fl & 2) != 0, "dlc", dlc, "hex", hex.toString(), "seq", batchSeq, "sim", false);
                    fm.put("raw", raw);
                    list.add(fm);
                }
                if (canSink != null) canSink.onCanBatch(list);
                return;
            }
            case Ids.T_CAN_STATS: {
                int[] brs = {125000, 250000, 500000, 1000000};
                int st = r.u8(); int brIdx = r.u8(); int lo = r.u8(); int autoD = r.u8();
                out.on("canStats", Json.o("state", st, "bitrate", brIdx < brs.length ? brs[brIdx] : 500000,
                    "listenOnly", lo == 1, "autoDetect", autoD == 255 ? -1 : autoD,
                    "rxFrames", r.u32(), "rxExt", r.u32(), "rxErr", r.u32(), "txErr", r.u32(),
                    "busErr", r.u32(), "arbLost", r.u32(), "dropped", r.u32(), "sim", false));
                return;
            }
            case Ids.T_SEC_STATUS: {
                out.on("sec", Json.o("locked", r.u8() == 1, "prot", r.u8(), "alarm", r.u8(),
                    "refValid", r.u8() == 1, "hornVerified", r.u8() == 1,
                    "refRoll", r.s16() / 100.0, "refPitch", r.s16() / 100.0, "relAngle", r.s16() / 100.0,
                    "alarmCount", r.u32(), "lastAlarmMs", r.u32(), "sim", false));
                return;
            }
            case Ids.T_SEC_CONFIG: {
                out.on("secConfig", Json.o("tiltDeg", r.u16() / 10.0, "debounceMs", r.u16(),
                    "pulseMs", r.u16(), "cooldownMs", r.u16(), "maxRepeats", r.u8(), "hornVerified", r.u8() == 1));
                return;
            }
            case Ids.T_TELEMETRY: {
                if (r.u8() != 1) return;
                out.on("telem", Json.o("n", r.u16(), "ms", r.u32(), "valid", r.u8(), "flags", r.u16(), "roll", r.s16() / 100.0, "pitch", r.s16() / 100.0, "total", r.s16() / 100.0,
                    "ax", r.s16() / 1000.0, "ay", r.s16() / 1000.0, "az", r.s16() / 1000.0, "gx", r.s16() / 10.0, "gy", r.s16() / 10.0, "gz", r.s16() / 10.0,
                    "lon", r.s16() / 1000.0, "lat", r.s16() / 1000.0, "vib", r.s16() / 1000.0, "temp", r.s16() / 100.0, "peak", r.s16() / 1000.0)); return;
            }
            case Ids.T_EVENT: {
                boolean old = r.u8() == 1; int id = r.u8(); int boot = r.u16(); long ms = r.u32(); int arg = r.u16();
                out.on("event", Json.o("old", old, "id", id, "text", Ids.eventText(id), "boot", boot, "ms", ms, "arg", arg));
                if (!old && id == Ids.V_OTA_CONFIRMED && ota != null) { ota = null; otaMsg("done", 100, "Firmware " + fw + " is installed and confirmed"); set(State.CONNECTED, ""); }
                return;
            }
            case Ids.T_CONFIG: out.on("config", Json.o("telemHz", r.u8(), "ignMax", r.u16(), "hornMax", r.u16(), "hornGap", r.u8(), "linkPolicy", r.u8(), "fallDeg", r.u8(), "impact", r.u8() / 10.0, "brake", r.u8() / 100.0,
                "vib", r.u8() / 100.0, "tiltDeg", r.u8(), "patHz", r.u8(), "patDur", r.u16(), "patDelay", r.u16(), "patMask", r.u8(), "devIndex", r.u8(), "name", devName = r.str())); emitState(); return;
            case Ids.T_CAL_STATUS: out.on("cal", Json.o("active", r.u8() == 1, "mask", r.u8(), "capturing", r.u8(), "progress", r.u8(), "error", calErr(r.u8()), "ready", r.u8() == 1, "quality", r.u8(), "saved", r.u8() == 1)); return;
            case Ids.T_DIAG: {
                Map<String, Object> m = Json.o("up", r.u32(), "fw", OtaPackage.version(r.u8(), r.u8(), r.u8()), "reset", r.u8(), "rx", r.u32(), "crc", r.u32(), "overflow", r.u32(), "dropped", r.u32(), "dupes", r.u32(), "nacks", r.u32(), "heap", r.u32(),
                    "conns", r.u32(), "boots", r.u32(), "i2c", r.u8(), "addr", r.u8(), "who", r.u8(), "imu", r.u8(), "board", r.u8(), "lastCmd", Ids.commandName(r.u8()), "lastErr", r.u8(), "pending", r.u8());
                List<Object> c = new ArrayList<Object>(); for (int i = 0; i < Ids.RELAYS; i++) c.add(r.u32()); m.put("cycles", c); out.on("diag", m); return;
            }
            case Ids.T_OTA_ACK: { int st = r.u8(); long pos = r.u32(); int e = r.u8(); otaAck(st, (int) pos, e); return; }
            default:
        }
    }
    private static String calErr(int c) { return c == 0 ? "" : Ids.errorText(c); }
    private void sample(long ms) { if (ms < 0 || ms > 60000) return; rtt = rtt < 0 ? ms : (rtt * 7 + ms) / 8; }
    private byte[] mac(String tag) { return Crypto.hmac(key, Crypto.ascii(tag), nc, ns, uid); }

    // ---------- firmware transfer ----------
    private void otaMsg(String phase, int pct, String text) { out.on("ota", Json.o("phase", phase, "pct", pct, "text", text)); }
    private void cancelOta(String why) { if (ota == null) return; ota = null; otaPhase = 0; lastErr = why; otaMsg("failed", 0, why); }
    private void otaAck(int st, int pos, int err) {
        if (ota == null) return; long t = now();
        if (st == 2) { cancelOta(err == 0 ? "Update cancelled" : Ids.errorText(err)); set(State.CONNECTED, ""); return; }
        if (st == 3) { otaPhase = 4; otaAt = t; otaMsg("restart", 100, "Written and checked. Controller is restarting"); return; }
        if (otaPhase != 2) return;
        if (pos > otaAcked) { int a = (int) (100L * otaAcked / ota.imageLen), b = (int) (100L * pos / ota.imageLen); otaAcked = pos; otaAt = t; if (a != b) otaMsg("transfer", b, "Sending firmware"); }
        if (st == 1 && t - otaRewind > 300) { otaRewind = t; otaSent = pos; otaAcked = pos; }
    }
    private void otaTick(long t) {
        if (otaPhase == 2) {
            if (t - otaAt > 1200 && otaSent > otaAcked && t - otaRewind > 1200) { otaRewind = t; otaSent = otaAcked; retries++; }
            if (t - otaAt > 12000) { cancelOta("Transfer stopped"); set(State.CONNECTED, ""); return; }
            while (ota != null && tr != null && otaSent < ota.imageLen && otaSent - otaAcked < OTA_WINDOW * OTA_CHUNK) {
                int n = Math.min(OTA_CHUNK, ota.imageLen - otaSent); raw(Ids.T_OTA_DATA, ++seq & 0xFFFF, new Frames.Out().u32(otaSent).raw(ota.file, ota.imageAt + otaSent, n).get()); otaSent += n;
            }
            if (ota != null && otaAcked >= ota.imageLen) { otaPhase = 3; otaMsg("verify", 100, "Controller is checking the firmware"); request(Ids.T_OTA_END, new byte[0], null, "OTA_END", 5000, 3, null); }
        } else if (otaPhase == 5 && t - otaAt > 15000) { cancelOta("The new firmware was not confirmed. The controller may have gone back to the old version " + fw); set(State.CONNECTED, ""); }
    }
}
