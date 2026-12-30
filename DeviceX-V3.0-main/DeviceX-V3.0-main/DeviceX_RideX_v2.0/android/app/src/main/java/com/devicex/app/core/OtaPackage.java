package com.devicex.app.core;

import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;

/** A signed firmware file (.dxfw): "DXFW" | version(3) | hardware(1) | size(4) | sha256(32) | sigLen(1) | signature | image */
public final class OtaPackage {
    public final int major, minor, patch, hw; public final byte[] file; public final int headLen, imageAt, imageLen;
    public OtaPackage(byte[] f) {
        if (f.length < 100 || f[0] != 'D' || f[1] != 'X' || f[2] != 'F' || f[3] != 'W') throw new IllegalArgumentException("This is not a DeviceX update file (.dxfw)");
        file = f; major = f[4]; minor = f[5]; patch = f[6]; hw = f[7];
        Frames.In r = new Frames.In(Arrays.copyOfRange(f, 8, 12)); long size = r.u32();
        int sl = f[44] & 255; imageAt = 45 + sl; headLen = imageAt - 4; imageLen = f.length - imageAt;
        if (size != imageLen || size <= 0) throw new IllegalArgumentException("Update file is not complete");
        if (!Arrays.equals(Crypto.sha256(f, imageAt, imageLen), Arrays.copyOfRange(f, 12, 44))) throw new IllegalArgumentException("Update file is damaged");
        boolean ok;
        try {
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(OtaKey.PUBLIC)));
            s.update(Crypto.ascii("DXFW1")); s.update(f, 4, 40); ok = s.verify(f, 45, sl);
        } catch (Exception e) { ok = false; }
        if (!ok) throw new IllegalArgumentException("Update signature is not valid");
    }
    public byte[] head() { return Arrays.copyOfRange(file, 4, 4 + headLen); }
    public String version() { return version(major, minor, patch); }
    public static String version(int a, int b, int c) { return a + "." + (b < 10 ? "0" : "") + b + "." + c; }
    public static int[] parse(String v) { String[] p = v.trim().split("\\."); int[] r = new int[3]; for (int i = 0; i < 3 && i < p.length; i++) r[i] = Integer.parseInt(p[i]); return r; }
    public static int compare(int[] a, int[] b) { for (int i = 0; i < 3; i++) if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1; return 0; }
}
