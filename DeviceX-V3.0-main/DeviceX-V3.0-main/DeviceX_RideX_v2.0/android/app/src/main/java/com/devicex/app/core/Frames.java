package com.devicex.app.core;

import java.io.ByteArrayOutputStream;

/** Frame builder and parser. Must match dx_frame.h in the firmware. */
public final class Frames {
    private Frames() {}
    public static final int HEADER = 8;
    public static int crc16(byte[] d, int off, int len) {
        int c = 0xFFFF;
        for (int i = off; i < off + len; i++) { c ^= (d[i] & 255) << 8; for (int b = 0; b < 8; b++) c = (c & 0x8000) != 0 ? (c << 1 ^ 0x1021) & 0xFFFF : c << 1 & 0xFFFF; }
        return c;
    }
    public static byte[] build(int type, int seq, byte[] p) {
        if (p.length > Ids.MAX_PAYLOAD) throw new IllegalArgumentException("payload too long");
        byte[] f = new byte[HEADER + p.length + 2];
        f[0] = (byte) Ids.SOF0; f[1] = (byte) Ids.SOF1; f[2] = (byte) Ids.VERSION; f[3] = (byte) type;
        f[4] = (byte) seq; f[5] = (byte) (seq >> 8); f[6] = (byte) p.length; f[7] = (byte) (p.length >> 8);
        System.arraycopy(p, 0, f, HEADER, p.length);
        int c = crc16(f, 2, HEADER - 2 + p.length); f[HEADER + p.length] = (byte) c; f[HEADER + p.length + 1] = (byte) (c >> 8);
        return f;
    }
    public interface Sink { void frame(int type, int seq, In data); }
    public static final class Parser {
        private byte[] buf = new byte[4096]; private int n;
        public long good, crcErrors, badBytes;
        public void reset() { n = 0; }
        public void feed(byte[] d, int len, Sink out) {
            if (n + len > buf.length) buf = java.util.Arrays.copyOf(buf, n + len + 1024);
            System.arraycopy(d, 0, buf, n, len); n += len;
            int p = 0;
            while (p < n) {
                if ((buf[p] & 255) != Ids.SOF0 || (p + 1 < n && (buf[p + 1] & 255) != Ids.SOF1)) { p++; badBytes++; continue; }
                if (n - p < HEADER) break;
                int l = buf[p + 6] & 255 | (buf[p + 7] & 255) << 8;
                if (buf[p + 2] != Ids.VERSION || l > Ids.MAX_PAYLOAD) { crcErrors++; p++; continue; }
                if (n - p < HEADER + l + 2) break;
                int c = buf[p + HEADER + l] & 255 | (buf[p + HEADER + l + 1] & 255) << 8;
                if (c != crc16(buf, p + 2, HEADER - 2 + l)) { crcErrors++; p++; continue; }
                good++;
                out.frame(buf[p + 3] & 255, buf[p + 4] & 255 | (buf[p + 5] & 255) << 8, new In(java.util.Arrays.copyOfRange(buf, p + HEADER, p + HEADER + l)));
                p += HEADER + l + 2;
            }
            System.arraycopy(buf, p, buf, 0, n - p); n -= p;
        }
    }
    /** Little-endian payload reader. */
    public static final class In {
        private final byte[] d; private int p;
        public In(byte[] d) { this.d = d; }
        public int left() { return d.length - p; }
        public int u8() { if (p >= d.length) throw new IndexOutOfBoundsException("short payload"); return d[p++] & 255; }
        public int u16() { int a = u8(); return a | u8() << 8; }
        public int s16() { return (short) u16(); }
        public long u32() { long a = u16(); return a | (long) u16() << 16; }
        public byte[] raw(int n) { if (left() < n) throw new IndexOutOfBoundsException("short payload"); byte[] b = java.util.Arrays.copyOfRange(d, p, p + n); p += n; return b; }
        public String str() { return new String(raw(u8()), java.nio.charset.StandardCharsets.UTF_8); }
    }
    /** Little-endian payload writer. */
    public static final class Out {
        private final ByteArrayOutputStream b = new ByteArrayOutputStream();
        public Out u8(int v) { b.write(v); return this; }
        public Out u16(int v) { return u8(v).u8(v >> 8); }
        public Out u32(long v) { return u16((int) v).u16((int) (v >> 16)); }
        public Out raw(byte[] d) { b.write(d, 0, d.length); return this; }
        public Out raw(byte[] d, int o, int n) { b.write(d, o, n); return this; }
        public Out str(String s) { byte[] d = Crypto.ascii(s); return u8(d.length).raw(d); }
        public byte[] get() { return b.toByteArray(); }
    }
}
