package com.devicex.app.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Per-CAN-ID statistical and bit-level reverse-engineering analyzer.
 * Labels all automated observations as hypotheses until verified by the user.
 */
public final class CanAnalyzer {
    public static final class IdStats {
        public long canId;
        public boolean extended;
        public long firstSeenMs;
        public long lastSeenMs;
        public long count;
        public double minIntMs = Double.MAX_VALUE;
        public double maxIntMs = 0;
        public double avgIntMs = 0;
        public int dlcMask = 0;
        public int lastDlc = 0;
        public final byte[] lastData = new byte[8];
        public final int[] changedBits = new int[8]; // bitmask of bits that have toggled
        public final int[] minByte = new int[8];
        public final int[] maxByte = new int[8];
        public int changedBytesMask = 0;
        public boolean possibleCounter = false;
        public int counterByte = -1;
        public int counterHits = 0;

        public IdStats(long id, boolean ext, long ts, int dlc, byte[] d) {
            canId = id;
            extended = ext;
            firstSeenMs = lastSeenMs = ts;
            lastDlc = dlc;
            dlcMask = 1 << Math.min(8, dlc);
            for (int i = 0; i < 8; i++) {
                int v = (i < d.length) ? (d[i] & 0xFF) : 0;
                lastData[i] = (byte) v;
                minByte[i] = v;
                maxByte[i] = v;
            }
        }
    }

    private final Map<Long, IdStats> map = new HashMap<Long, IdStats>();

    public synchronized void clear() { map.clear(); }

    public synchronized void feed(long tsMs, long canId, boolean ext, int dlc, byte[] data) {
        long key = canId | (ext ? 0x80000000L : 0L);
        IdStats st = map.get(key);
        if (st == null) {
            st = new IdStats(canId, ext, tsMs, dlc, data);
            st.count = 1;
            map.put(key, st);
            return;
        }
        long dt = tsMs - st.lastSeenMs;
        if (dt >= 0 && st.count > 0) {
            if (dt < st.minIntMs) st.minIntMs = dt;
            if (dt > st.maxIntMs) st.maxIntMs = dt;
            st.avgIntMs = ((st.avgIntMs * (st.count - 1)) + dt) / st.count;
        }
        st.lastSeenMs = tsMs;
        st.count++;
        st.lastDlc = dlc;
        st.dlcMask |= (1 << Math.min(8, dlc));

        for (int i = 0; i < 8; i++) {
            int oldV = st.lastData[i] & 0xFF;
            int newV = (i < data.length) ? (data[i] & 0xFF) : 0;
            int diff = oldV ^ newV;
            if (diff != 0) {
                st.changedBytesMask |= (1 << i);
                st.changedBits[i] |= diff;
                if (((oldV + 1) & 0xFF) == newV || ((oldV + 1) & 0x0F) == (newV & 0x0F)) {
                    st.counterHits++;
                    if (st.counterHits > 5) {
                        st.possibleCounter = true;
                        st.counterByte = i;
                    }
                }
            }
            if (newV < st.minByte[i]) st.minByte[i] = newV;
            if (newV > st.maxByte[i]) st.maxByte[i] = newV;
            st.lastData[i] = (byte) newV;
        }
    }

    public synchronized List<Map<String, Object>> summaryList() {
        List<IdStats> list = new ArrayList<IdStats>(map.values());
        Collections.sort(list, new Comparator<IdStats>() {
            @Override public int compare(IdStats a, IdStats b) {
                return Long.compare(a.canId, b.canId);
            }
        });
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>(list.size());
        for (IdStats st : list) {
            Map<String, Object> m = new HashMap<String, Object>();
            m.put("id", st.canId);
            m.put("hexId", String.format("0x%03X", st.canId));
            m.put("ext", st.extended);
            m.put("count", st.count);
            m.put("first", st.firstSeenMs);
            m.put("last", st.lastSeenMs);
            double fps = st.avgIntMs > 0.1 ? (1000.0 / st.avgIntMs) : 0.0;
            m.put("fps", Math.round(fps * 10.0) / 10.0);
            m.put("minInt", st.minIntMs == Double.MAX_VALUE ? 0 : Math.round(st.minIntMs));
            m.put("maxInt", Math.round(st.maxIntMs));
            m.put("avgInt", Math.round(st.avgIntMs));
            m.put("dlc", st.lastDlc);
            m.put("dlcVar", Integer.bitCount(st.dlcMask) > 1);
            m.put("chgBytes", st.changedBytesMask);
            m.put("counterByte", st.possibleCounter ? st.counterByte : -1);
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < st.lastDlc && i < 8; i++) {
                if (i > 0) hex.append(' ');
                hex.append(String.format("%02X", st.lastData[i] & 0xFF));
            }
            m.put("hex", hex.toString());
            List<Integer> chgBits = new ArrayList<Integer>(8);
            List<Integer> mins = new ArrayList<Integer>(8);
            List<Integer> maxs = new ArrayList<Integer>(8);
            for (int i = 0; i < 8; i++) {
                chgBits.add(st.changedBits[i]);
                mins.add(st.minByte[i]);
                maxs.add(st.maxByte[i]);
            }
            m.put("chgBits", chgBits);
            m.put("minB", mins);
            m.put("maxB", maxs);
            out.add(m);
        }
        return out;
    }
}
