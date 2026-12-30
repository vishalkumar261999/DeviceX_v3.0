package com.devicex.app.core;

/**
 * Reusable CAN signal decoder supporting Intel (little-endian) and Motorola (big-endian) layouts,
 * signed/unsigned extraction, scale, and offset. Does not modify raw CAN data.
 */
public final class CanDecoder {
    public static final class SignalDef {
        public String name;
        public long canId;
        public boolean extended;
        public int startByte;   // 0..7
        public int startBit;    // 0..7 within startByte (or 0..63)
        public int bitLength;   // 1..32
        public boolean bigEndian; // true = Motorola, false = Intel
        public boolean signed;
        public double scale = 1.0;
        public double offset = 0.0;
        public String unit = "";
        public double minVal = 0.0;
        public double maxVal = 100.0;
    }

    public static double decode(SignalDef def, byte[] data) {
        if (def == null || data == null || data.length == 0) return Double.NaN;
        int len = Math.max(1, Math.min(32, def.bitLength));
        int bitPos = def.startByte * 8 + def.startBit;
        long raw = 0;

        if (!def.bigEndian) {
            // Intel (little-endian)
            for (int i = 0; i < len; i++) {
                int bp = bitPos + i;
                int byteIdx = bp / 8;
                int bitInByte = bp % 8;
                if (byteIdx < data.length) {
                    long bit = (data[byteIdx] >> bitInByte) & 1L;
                    raw |= (bit << i);
                }
            }
        } else {
            // Motorola (big-endian): startBit is MSB, walks downward within byte then next byte
            int curByte = def.startByte;
            int curBit = def.startBit;
            for (int i = 0; i < len; i++) {
                raw <<= 1;
                if (curByte >= 0 && curByte < data.length) {
                    raw |= (data[curByte] >> curBit) & 1L;
                }
                curBit--;
                if (curBit < 0) {
                    curBit = 7;
                    curByte++;
                }
            }
        }

        if (def.signed && len < 64) {
            long signBit = 1L << (len - 1);
            if ((raw & signBit) != 0) {
                raw |= (~0L << len);
            }
        }
        return raw * def.scale + def.offset;
    }
}
