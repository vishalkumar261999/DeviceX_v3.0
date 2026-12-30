import com.devicex.app.core.*;
import java.io.*; import java.net.*; import java.nio.file.*; import java.util.*; import java.util.concurrent.*; import java.util.function.*;
/** Runs the real app core against the real control logic (dxsim) over TCP. */
public class SimTest {
    static final List<Map<String,Object>> ev = new CopyOnWriteArrayList<>(); static final Map<String,Map<String,Object>> last = new ConcurrentHashMap<>();
    static final Map<String,byte[]> store = new ConcurrentHashMap<>(); static final List<String> sim = new CopyOnWriteArrayList<>(); static BufferedWriter ctl; static AppCore app; static int pass, fail; static String simPath;
    static class Tcp implements Transport { Socket s = new Socket(); public void open() throws IOException { s.connect(new InetSocketAddress("127.0.0.1", 7777), 2000); s.setTcpNoDelay(true);} public InputStream in() throws IOException { return s.getInputStream(); } public OutputStream out() throws IOException { return s.getOutputStream(); } public void close() { try { s.close(); } catch (IOException e) {} } }
    static void ctl(String s) throws IOException { ctl.write(s + "\n"); ctl.flush(); }
    static boolean until(int ms, BooleanSupplier c) throws Exception { long e = System.currentTimeMillis() + ms; while (System.currentTimeMillis() < e) { if (c.getAsBoolean()) return true; Thread.sleep(5); } return c.getAsBoolean(); }
    static void ok(String n, boolean c) { if (c) pass++; else fail++; System.out.println((c ? "PASS  " : "FAIL  ") + n); }
    static Object g(String t, String k) { Map<String,Object> m = last.get(t); return m == null ? null : m.get(k); }
    static int mask() { Object o = g("relay", "mask"); return o == null ? -1 : (Integer) o; }
    static boolean st(String s) { return s.equals(g("state", "st")); }
    static void call(String m, Object... kv) { app.call(m, Json.write(Json.o(kv))); }
    static boolean cmd(String name, boolean good) throws Exception { return until(2500, () -> { for (Map<String,Object> e : ev) if ("cmd".equals(e.get("_")) && name.equals(e.get("name")) && good == (Boolean) e.get("ok")) return true; return false; }); }
    static boolean event(int id, int ms) throws Exception { return until(ms, () -> { for (Map<String,Object> e : ev) if ("event".equals(e.get("_")) && e.get("id").equals(id) && !(Boolean) e.get("old")) return true; return false; }); }
    static boolean relay(String s) { for (String l : sim) if (l.contains(s)) return true; return false; }
    static long at(String s) { for (String l : sim) if (l.contains(s)) return Long.parseLong(l.split(" ")[1]); return -1; }
    static void clear() { ev.clear(); sim.clear(); }
    static Runnable holder(int id, int hid, long ms) { return () -> { long e = System.currentTimeMillis() + ms; while (System.currentTimeMillis() < e) { call("hold", "id", id, "hid", hid); try { Thread.sleep(150); } catch (InterruptedException x) {} } }; }
    static double t(String k) { return ((Number) last.get("telem").get(k)).doubleValue(); }
    static void calStep(int op) throws Exception { call("cal", "op", op); Thread.sleep(200); until(5000, () -> last.get("cal") != null && g("cal", "capturing").equals(0)); }
    static void pose(int r, int p) throws Exception { ctl("pose " + r + " " + p); Thread.sleep(1800); }

    public static void main(String[] a) throws Exception {
        simPath = a[0]; Process p = new ProcessBuilder(a[0], "7777").redirectErrorStream(true).start(); ctl = new BufferedWriter(new OutputStreamWriter(p.getOutputStream()));
        BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream())); final PrintWriter lg = new PrintWriter(new FileWriter("sim.log"), true);
        new Thread(() -> { try { String l; while ((l = r.readLine()) != null) { sim.add(l); lg.println(l); } } catch (IOException e) {} }).start(); until(3000, () -> relay("READY"));
        ok("Relays: all outputs stay HIGH (OFF) at start", !relay("LOW(ON)"));
        app = new AppCore((t, d) -> { Map<String,Object> m = new LinkedHashMap<>(d); m.put("_", t); last.put(t, m); if (!t.equals("telem")) ev.add(m); }, null,
            new DeviceLink.Keys() { public byte[] get(String u) { return store.get(u); } public void put(String u, byte[] k) { store.put(u, k); } public void remove(String u) { store.remove(u); } }, x -> new Tcp());

        call("connect", "addr", "sim", "name", "x"); ok("Login: asks for password when none is saved", until(3000, () -> last.containsKey("needPassword")) && !st("CONNECTED"));
        call("connect", "addr", "sim", "name", "x", "pw", "wrongpass"); ok("Login: wrong password is refused", until(4000, () -> st("AUTH_FAILED")));
        call("connect", "addr", "sim", "name", "x", "pw", "DeviceX@101"); ok("Login: correct password is accepted", until(4000, () -> st("CONNECTED")));
        clear(); call("cmd", "id", Ids.C_FOG_ON); ok("Safety: relays blocked until default password is changed", cmd("FOG_ON", false) && !relay("LOW(ON)"));
        call("setPassword", "pw", "MyBike#2026"); ok("Login: password change", until(3000, () -> Boolean.FALSE.equals(g("relay", "mustPw"))));

        for (int i = 0; i < 11; i++) { if (i >= 2 && i <= 4) continue; clear(); final int b = 1 << i, id = 1 + 2 * i; String on = Ids.commandName(id), n = on.replace("_ON", "");
            call("cmd", "id", id); boolean x = cmd(on, true) && until(500, () -> (mask() & b) != 0) && relay(n + " D"); call("cmd", "id", id + 1); boolean y = until(1000, () -> (mask() & b) == 0) && relay("HIGH(OFF)"); ok("Relay: " + on + " / OFF switches only its own pin", x && y && sim.stream().filter(l -> l.startsWith("RELAY")).allMatch(l -> l.contains(" " + n + " "))); }

        clear(); call("hold", "id", Ids.C_IGN_ON, "hid", 1); ok("Starter: refused when not armed", until(1000, () -> last.containsKey("holdFail")) && !relay("IGN"));
        call("cmd", "id", Ids.C_ARM_START); until(1000, () -> Boolean.TRUE.equals(g("relay", "armed")));
        clear(); Thread h = new Thread(holder(Ids.C_IGN_ON, 2, 900)); h.start(); boolean s1 = until(500, () -> relay("IGN D12 LOW")); h.join(); boolean still = (mask() & 4) != 0; call("cmd", "id", Ids.C_IGN_OFF); ok("Starter: ON while held, OFF on release", s1 && still && until(500, () -> relay("IGN D12 HIGH")));
        Thread.sleep(1100); clear(); call("hold", "id", Ids.C_IGN_ON, "hid", 3); until(500, () -> relay("IGN D12 LOW")); until(1500, () -> relay("IGN D12 HIGH")); long d = at("IGN D12 HIGH") - at("IGN D12 LOW"); ok("Starter: app freezes while pressed, released after " + d + " ms (limit 500)", d > 300 && d <= 560);
        Thread.sleep(1100); clear(); h = new Thread(holder(Ids.C_IGN_ON, 4, 4500)); h.start(); until(4500, () -> relay("IGN D12 HIGH")); d = at("IGN D12 HIGH") - at("IGN D12 LOW"); h.join(); ok("Starter: held too long, released after " + d + " ms (limit 3000), no restart", d >= 2950 && d <= 3060 && sim.stream().filter(l -> l.contains("IGN D12 LOW")).count() == 1);
        Thread.sleep(200); clear(); call("cmd", "id", Ids.C_ARM_START); Thread.sleep(1000); call("hold", "id", Ids.C_IGN_ON, "hid", 5); until(500, () -> relay("IGN D12 LOW")); ctl("drop"); ok("Starter: released at once when Bluetooth closes", until(300, () -> relay("IGN D12 HIGH")));
        ok("Link: reconnects and logs in by itself", until(8000, () -> st("CONNECTED"))); Thread.sleep(300); ok("Link: no relay turns on after reconnect", mask() == 0 && sim.stream().filter(l -> l.contains("LOW(ON)")).count() == 1);

        clear(); call("hold", "id", Ids.C_HORN_PRESS, "hid", 9); until(500, () -> relay("HORN_POS D27 LOW")); long gap = at("HORN_POS D27 LOW") - at("HORN_GND D33 LOW"); call("cmd", "id", Ids.C_HORN_RELEASE); until(500, () -> relay("HORN_GND D33 HIGH")); long gap2 = at("HORN_GND D33 HIGH") - at("HORN_POS D27 HIGH"); ok("Horn: GND then +12V (" + gap + " ms), release +12V then GND (" + gap2 + " ms)", gap >= 18 && gap <= 50 && gap2 >= 18 && gap2 <= 50);

        clear(); call("cmd", "id", Ids.C_QUICK_START); ok("Quick Start: closes Main and Kill/Wake, never the starter", cmd("QUICK_START", true) && until(500, () -> mask() == 3) && !relay("IGN"));
        clear(); call("cmd", "id", Ids.C_FOG_ON); until(1000, () -> (mask() & 32) != 0); ctl("drop"); until(8000, () -> st("DISCONNECTED")); boolean kept = !relay("FOG D16 HIGH"); until(8000, () -> st("CONNECTED")); ok("Link loss: Main, Kill and lights keep their state", kept && until(1000, () -> mask() == 35));
        clear(); call("cmd", "id", Ids.C_LOCK); ok("Lock: turns all relays off", until(1500, () -> mask() == 0 && Boolean.TRUE.equals(g("relay", "locked")))); call("cmd", "id", Ids.C_MAIN_ON); ok("Lock: relays refused while locked", cmd("MAIN_ON", false)); call("cmd", "id", Ids.C_UNLOCK); ok("Unlock: turns nothing on", until(1500, () -> Boolean.FALSE.equals(g("relay", "locked"))) && mask() == 0);

        for (int m = Ids.C_MODE_12A; m <= Ids.C_MODE_FJ_CUSTOM; m++) call("cmd", "id", m); ok("Modes: undefined modes are refused, not guessed", cmd("MODE_12A", false) && cmd("MODE_FJ_CUSTOM", false) && mask() == 0); Thread.sleep(1000);
        clear(); call("pattern", "hz", 4, "dur", 1000, "delay", 500, "mask", 12); Thread.sleep(1450); long c = sim.stream().filter(l -> l.contains("L_IND D23 LOW")).count(); call("cmd", "id", Ids.C_L_IND_ON); boolean cf = cmd("L_IND_ON", false); call("cmd", "id", Ids.C_CUSTOM_STOP); ok("Pattern: 4 Hz for 1 s gives " + c + " flashes, output is reserved, stop works", c == 4 && cf && until(1000, () -> mask() == 0));
        clear(); call("pattern", "hz", 9, "dur", 1000, "delay", 500, "mask", 12); ok("Pattern: 9 Hz is refused (relay limit 5 Hz)", cmd("CUSTOM_START", false));

        clear(); ctl("mute 1"); call("cmd", "id", Ids.C_HB_ON); Thread.sleep(800); ctl("mute 0"); boolean lo = cmd("HB_ON", true); ok("Protocol: lost ACK is repeated but relay switches only once", lo && sim.stream().filter(l -> l.contains("HB D5")).count() == 1);
        call("diag"); ok("Protocol: controller counted the duplicates", until(1500, () -> last.get("diag") != null && ((Number) g("diag", "dupes")).intValue() > 0)); call("cmd", "id", Ids.C_HB_OFF); until(1000, () -> mask() == 0);
        clear(); long crc = ((Number) g("link", "crc")).longValue(); ctl("corrupt 6"); for (int i = 0; i < 4; i++) { call("cmd", "id", Ids.C_FOG_ON); Thread.sleep(150); call("cmd", "id", Ids.C_FOG_OFF); Thread.sleep(150); } ok("Protocol: damaged frames are found and recovered", until(2500, () -> ((Number) g("link", "crc")).longValue() > crc) && until(2000, () -> mask() == 0) && st("CONNECTED"));
        clear(); for (int i = 0; i < 80; i++) call("cmd", "id", Ids.C_FOG_ON); Thread.sleep(200); call("cmd", "id", Ids.C_FOG_OFF); ok("Protocol: 80 fast commands, final state is correct", until(4000, () -> mask() == 0) && st("CONNECTED"));

        ok("Telemetry: marked 'calibration needed' at first", last.get("telem").get("valid").equals(3)); int n0 = (Integer) last.get("telem").get("n"); Thread.sleep(3000); int n1 = (Integer) last.get("telem").get("n"); ok("Telemetry: " + (n1 - n0) + " packets in 3 s (target 12)", Math.abs(n1 - n0 - 12) <= 1);
        ctl("mount 90"); Thread.sleep(500); call("cal", "op", 0); Thread.sleep(200); clear(); call("cal", "op", 7); ok("Calibration: cannot save before all steps", cmd("CAL", false));
        calStep(1); pose(0, -10); calStep(2); pose(0, 10); calStep(3); pose(-20, 0); calStep(4); pose(20, 0); calStep(5); call("cal", "op", 6); boolean cr = until(2000, () -> Boolean.TRUE.equals(g("cal", "ready"))); ok("Calibration: five positions, sensor turned 90 deg, quality " + g("cal", "quality") + "%", cr); call("cal", "op", 7); ok("Calibration: saved", until(2000, () -> Boolean.TRUE.equals(g("cal", "saved"))));
        int[][] ps = {{0,0},{15,0},{-25,0},{0,12},{0,-8},{20,10}}; double worst = 0; for (int[] q : ps) { pose(q[0], q[1]); Thread.sleep(1500); worst = Math.max(worst, Math.max(Math.abs(t("roll") - q[0]), Math.abs(t("pitch") - q[1]))); } ok(String.format("Angles: worst error %.2f deg in 6 simulated positions", worst), worst < 1); ok("Telemetry: now marked valid", last.get("telem").get("valid").equals(0));
        pose(0, 0); clear(); ctl("accel -0.8 0 0"); ok("Event: hard braking", event(Ids.V_BRAKE, 2000)); ctl("accel 0 0 0"); clear(); ctl("accel 0 5 0"); ok("Event: impact", event(Ids.V_IMPACT, 1500)); ctl("accel 0 0 0"); Thread.sleep(2500); clear(); ctl("pose 80 0"); ok("Event: fall", event(Ids.V_FALL, 6000));
        call("cmd", "id", Ids.C_ARM_START); Thread.sleep(200); clear(); last.remove("holdFail"); call("hold", "id", Ids.C_IGN_ON, "hid", 20); ok("Starter: refused when the bike has fallen", until(1000, () -> last.containsKey("holdFail")) && !relay("IGN")); pose(0, 0);
        clear(); ctl("imu fail"); boolean sf = event(Ids.V_SENSOR_FAIL, 1500); call("cmd", "id", Ids.C_FOG_ON); ok("Sensor: failure is reported and relays still work", sf && until(1000, () -> mask() == 32) && until(1000, () -> last.get("telem").get("valid").equals(4))); ctl("imu ok"); ok("Sensor: recovers", event(Ids.V_SENSOR_OK, 2000)); call("cmd", "id", Ids.C_FOG_OFF); until(1000, () -> mask() == 0);

        clear(); ctl("mute 1"); ok("Link: silent controller is noticed", until(5000, () -> st("DISCONNECTED"))); ctl("mute 0"); ok("Link: recovers after silence", until(12000, () -> st("CONNECTED")));
        byte[] fw = Files.readAllBytes(Paths.get(a[1])); byte[] bad = fw.clone(); bad[fw.length - 9] ^= 1; clear(); app.firmwareChosen(bad); ok("Update: damaged file is refused by the app", "failed".equals(g("ota", "phase")));
        call("cmd", "id", Ids.C_MAIN_ON); until(1000, () -> mask() == 1); app.firmwareChosen(fw); call("otaStart"); ok("Update: refused while Main relay is on", until(3000, () -> "failed".equals(g("ota", "phase")))); call("cmd", "id", Ids.C_MAIN_OFF); until(1500, () -> mask() == 0);
        clear(); call("otaStart"); until(5000, () -> "transfer".equals(g("ota", "phase")) && (Integer) g("ota", "pct") > 1); ctl("drop"); ok("Update: broken transfer keeps the old firmware", until(3000, () -> "failed".equals(g("ota", "phase"))) && until(12000, () -> st("CONNECTED")));
        clear(); long t0 = System.currentTimeMillis(); call("otaStart"); until(5000, () -> st("UPDATING") && "transfer".equals(g("ota", "phase"))); call("cmd", "id", Ids.C_FOG_ON); boolean bl = cmd("FOG_ON", false); ok("Update: relay commands are blocked", bl && !relay("LOW(ON)")); ok("Update: restart, login and confirmation (" + fw.length / 1024 + " KB)", until(180000, () -> "done".equals(g("ota", "phase")) || "failed".equals(g("ota", "phase"))) && "done".equals(g("ota", "phase"))); System.out.println("      update took " + (System.currentTimeMillis() - t0) / 1000 + " s over TCP; " + g("ota", "text"));
        call("logout"); ok("Logout: saved login is deleted", until(2000, () -> st("NO_DEVICE") && store.isEmpty()));
        ctl("quit"); System.out.println("\n" + pass + " passed, " + fail + " failed"); System.exit(fail > 0 ? 1 : 0);
    }
}
