import com.devicex.app.core.*;
import java.util.*;

public final class RideXUnitTest {
    private static void assertTrue(boolean cond, String msg) {
        if (!cond) throw new AssertionError("FAILED: " + msg);
    }

    public static void main(String[] args) {
        // 1. Test Protocol IDs (GPIO25 for IGN, active-LOW relay count = 11)
        assertTrue(Ids.RELAYS == 11, "Expected 11 relays");
        assertTrue(Ids.VERSION == 2, "Expected protocol version 2");
        assertTrue(Ids.T_CAN_BATCH == 121, "Expected T_CAN_BATCH == 121");
        assertTrue(Ids.T_SEC_STATUS == 124, "Expected T_SEC_STATUS == 124");

        // 2. Test CanDecoder (Motorola Big-Endian unsigned 16-bit)
        CanDecoder.SignalDef rpmDef = new CanDecoder.SignalDef();
        rpmDef.name = "RPM"; rpmDef.canId = 0x110; rpmDef.startByte = 0; rpmDef.startBit = 7;
        rpmDef.bitLength = 16; rpmDef.bigEndian = true; rpmDef.signed = false; rpmDef.scale = 1.0;
        byte[] d1 = new byte[]{0x07, (byte) 0xD0, 0, 0, 0, 0, 0, 0}; // 0x07D0 = 2000
        assertTrue(Math.abs(CanDecoder.decode(rpmDef, d1) - 2000.0) < 0.01, "Motorola 16-bit decode failed");

        // 3. Test CanDecoder (Intel Little-Endian signed 8-bit with scale & offset)
        CanDecoder.SignalDef tempDef = new CanDecoder.SignalDef();
        tempDef.name = "Temp"; tempDef.canId = 0x330; tempDef.startByte = 0; tempDef.startBit = 0;
        tempDef.bitLength = 8; tempDef.bigEndian = false; tempDef.signed = true; tempDef.scale = 1.0; tempDef.offset = -10.0;
        byte[] d2 = new byte[]{(byte) 0xFB, 0, 0, 0, 0, 0, 0, 0}; // -5 - 10 = -15
        assertTrue(Math.abs(CanDecoder.decode(tempDef, d2) - (-15.0)) < 0.01, "Intel signed 8-bit decode failed");

        // 4. Test CanAnalyzer (intervals, bit-changes, counter hypothesis)
        CanAnalyzer analyzer = new CanAnalyzer();
        for (int i = 0; i < 10; i++) {
            analyzer.feed(1000L + i * 20L, 0x220, false, 8, new byte[]{(byte) i, 0x55, 0, 0, 0, 0, 0, 0});
        }
        List<Map<String, Object>> sum = analyzer.summaryList();
        assertTrue(sum.size() == 1, "Expected 1 CAN ID in summary");
        assertTrue(((Number) sum.get(0).get("count")).longValue() == 10L, "Expected count 10");
        assertTrue(((Number) sum.get(0).get("counterByte")).intValue() == 0, "Expected counter hypothesis on byte 0");

        // 5. Test AppCore + SimEngine offline simulation
        final List<String> events = new ArrayList<String>();
        AppCore core = new AppCore(
            new DeviceLink.Listener() {
                public void on(String type, Map<String, Object> data) { events.add(type); }
            },
            new AppCore.Platform() {
                public String pref(String k) { return null; }
                public void setPref(String k, String v) {}
                public void bluetooth(String a) {}
                public void pickFirmware() {}
                public void vibrate(int ms) {}
                public void share(String t, String x) {}
                public String info() { return "2.0.0"; }
                public void keepScreen(boolean on) {}
            },
            new DeviceLink.Keys() {
                public byte[] get(String u) { return null; }
                public void put(String u, byte[] k) {}
                public void remove(String u) {}
            },
            new DeviceLink.Maker() { public Transport make(String a) { return null; } }
        );
        core.call("simStart", "{}");
        try { Thread.sleep(350); } catch (InterruptedException ignored) {}
        core.call("simStop", "{}");
        assertTrue(events.contains("state"), "SimEngine did not emit state");
        assertTrue(events.contains("canFrames"), "SimEngine did not emit simulated CAN frames");

        System.out.println("ALL RIDEX UNIT TESTS PASSED!");
    }
}
