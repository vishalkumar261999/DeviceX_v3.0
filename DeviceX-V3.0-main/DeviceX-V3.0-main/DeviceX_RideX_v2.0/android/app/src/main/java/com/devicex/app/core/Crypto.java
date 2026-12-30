package com.devicex.app.core;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class Crypto {
    private Crypto() {}
    public static byte[] hmac(byte[] key, byte[]... parts) {
        try {
            Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256"));
            for (byte[] p : parts) m.update(p);
            return m.doFinal();
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    public static byte[] sha256(byte[] d, int off, int len) {
        try { MessageDigest m = MessageDigest.getInstance("SHA-256"); m.update(d, off, len); return m.digest(); }
        catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    /** PBKDF2-HMAC-SHA256, 4096 rounds, salt = device UID. Same as the firmware. */
    public static byte[] passwordKey(String pw, byte[] uid) {
        try {
            Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(ascii(pw), "HmacSHA256"));
            m.update(uid); byte[] u = m.doFinal(new byte[]{0, 0, 0, 1}), k = u.clone();
            for (int r = 1; r < 4096; r++) { u = m.doFinal(u); for (int i = 0; i < 32; i++) k[i] ^= u[i]; }
            return k;
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    public static byte[] ascii(String s) { return s.getBytes(java.nio.charset.StandardCharsets.UTF_8); }
    public static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02X", x & 255)); return s.toString(); }
    public static byte[] unhex(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16); return b; }
}
