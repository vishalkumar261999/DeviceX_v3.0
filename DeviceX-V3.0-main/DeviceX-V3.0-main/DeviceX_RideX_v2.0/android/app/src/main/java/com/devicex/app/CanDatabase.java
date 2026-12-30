package com.devicex.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileWriter;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * High-throughput SQLite CAN recording database with bounded background batch writer.
 * Never blocks Bluetooth reception or UI thread.
 */
public final class CanDatabase extends SQLiteOpenHelper {
    private static final String DB_NAME = "devicex_can.db";
    private static final int DB_VER = 1;
    private static final int QUEUE_CAP = 8192;
    private static final int BATCH_SIZE = 128;

    public static final class CanRow {
        public long id;
        public long sessionId;
        public long tsMs;
        public long canId;
        public int flags; // bit0=ext, bit1=rtr
        public int dlc;
        public byte[] data;
        public String sourceMode; // LIVE, SIMULATED
    }

    private final LinkedBlockingQueue<CanRow> queue = new LinkedBlockingQueue<CanRow>(QUEUE_CAP);
    private final AtomicBoolean recording = new AtomicBoolean(false);
    private final AtomicBoolean paused = new AtomicBoolean(false);
    private final AtomicLong activeSessionId = new AtomicLong(-1);
    private final AtomicLong sessionFrames = new AtomicLong(0);
    private final AtomicLong droppedFrames = new AtomicLong(0);
    private volatile long sessionStartMs = 0;
    private volatile String activeSourceMode = "LIVE";
    private final Context ctx;

    public CanDatabase(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VER);
        this.ctx = context.getApplicationContext();
        Thread worker = new Thread(new Runnable() {
            @Override public void run() { writerLoop(); }
        }, "dx-can-db");
        worker.setDaemon(true);
        worker.start();
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE sessions (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "name TEXT NOT NULL," +
            "condition_label TEXT," +
            "notes TEXT," +
            "bitrate INTEGER," +
            "source_mode TEXT NOT NULL," +
            "started_at INTEGER NOT NULL," +
            "ended_at INTEGER DEFAULT 0," +
            "frame_count INTEGER DEFAULT 0)");
        db.execSQL("CREATE TABLE frames (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "session_id INTEGER NOT NULL," +
            "ts_ms INTEGER NOT NULL," +
            "can_id INTEGER NOT NULL," +
            "flags INTEGER NOT NULL," +
            "dlc INTEGER NOT NULL," +
            "data BLOB NOT NULL)");
        db.execSQL("CREATE INDEX idx_frames_session_can ON frames(session_id, can_id)");
        db.execSQL("CREATE INDEX idx_frames_session_ts ON frames(session_id, ts_ms)");
        db.execSQL("CREATE TABLE decoders (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "json_def TEXT NOT NULL)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {}

    public long startSession(String name, String condition, String notes, int bitrate, String sourceMode) {
        stopSession();
        SQLiteDatabase db = getWritableDatabase();
        ContentValues cv = new ContentValues();
        long now = System.currentTimeMillis();
        cv.put("name", name == null || name.isEmpty() ? "Session " + now : name);
        cv.put("condition_label", condition == null ? "" : condition);
        cv.put("notes", notes == null ? "" : notes);
        cv.put("bitrate", bitrate);
        cv.put("source_mode", sourceMode == null ? "LIVE" : sourceMode);
        cv.put("started_at", now);
        long sid = db.insert("sessions", null, cv);
        activeSessionId.set(sid);
        activeSourceMode = sourceMode == null ? "LIVE" : sourceMode;
        sessionFrames.set(0);
        droppedFrames.set(0);
        sessionStartMs = now;
        paused.set(false);
        recording.set(sid > 0);
        return sid;
    }

    public void pauseSession(boolean p) { paused.set(p); }

    public void stopSession() {
        long sid = activeSessionId.getAndSet(-1);
        recording.set(false);
        paused.set(false);
        if (sid > 0) {
            flushRemaining();
            SQLiteDatabase db = getWritableDatabase();
            ContentValues cv = new ContentValues();
            cv.put("ended_at", System.currentTimeMillis());
            cv.put("frame_count", sessionFrames.get());
            db.update("sessions", cv, "id=?", new String[]{String.valueOf(sid)});
        }
    }

    public void enqueue(long tsMs, long canId, int flags, int dlc, byte[] data, String sourceMode) {
        if (!recording.get() || paused.get()) return;
        if (sourceMode != null && !sourceMode.equals(activeSourceMode)) return; // Never mix LIVE and SIMULATED
        long sid = activeSessionId.get();
        if (sid <= 0) return;
        CanRow r = new CanRow();
        r.sessionId = sid;
        r.tsMs = tsMs;
        r.canId = canId;
        r.flags = flags;
        r.dlc = dlc;
        r.data = data != null ? data.clone() : new byte[8];
        if (!queue.offer(r)) {
            droppedFrames.incrementAndGet();
        }
    }

    private void writerLoop() {
        List<CanRow> batch = new ArrayList<CanRow>(BATCH_SIZE);
        while (true) {
            try {
                CanRow first = queue.take();
                batch.clear();
                batch.add(first);
                queue.drainTo(batch, BATCH_SIZE - 1);
                writeBatch(batch);
            } catch (InterruptedException e) {
                return;
            } catch (RuntimeException e) {
                // Keep writer alive on transient SQLite error
            }
        }
    }

    private void flushRemaining() {
        List<CanRow> batch = new ArrayList<CanRow>();
        queue.drainTo(batch);
        if (!batch.isEmpty()) writeBatch(batch);
    }

    private void writeBatch(List<CanRow> batch) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            SQLiteStatement stmt = db.compileStatement(
                "INSERT INTO frames(session_id, ts_ms, can_id, flags, dlc, data) VALUES(?,?,?,?,?,?)");
            for (int i = 0; i < batch.size(); i++) {
                CanRow r = batch.get(i);
                stmt.clearBindings();
                stmt.bindLong(1, r.sessionId);
                stmt.bindLong(2, r.tsMs);
                stmt.bindLong(3, r.canId);
                stmt.bindLong(4, r.flags);
                stmt.bindLong(5, r.dlc);
                stmt.bindBlob(6, r.data);
                stmt.executeInsert();
                sessionFrames.incrementAndGet();
            }
            stmt.close();
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    public Map<String, Object> getRecordingStats() {
        Map<String, Object> m = new HashMap<String, Object>();
        File dbFile = ctx.getDatabasePath(DB_NAME);
        m.put("recording", recording.get());
        m.put("paused", paused.get());
        m.put("sessionId", activeSessionId.get());
        m.put("frameCount", sessionFrames.get());
        m.put("droppedFrames", droppedFrames.get());
        m.put("queueDepth", queue.size());
        m.put("durationMs", recording.get() ? (System.currentTimeMillis() - sessionStartMs) : 0L);
        m.put("dbBytes", dbFile.exists() ? dbFile.length() : 0L);
        m.put("freeBytes", ctx.getFilesDir().getUsableSpace());
        m.put("sourceMode", activeSourceMode);
        return m;
    }

    public List<Map<String, Object>> listSessions() {
        List<Map<String, Object>> list = new ArrayList<Map<String, Object>>();
        SQLiteDatabase db = getReadableDatabase();
        Cursor c = db.rawQuery(
            "SELECT id, name, condition_label, notes, bitrate, source_mode, started_at, ended_at, frame_count " +
            "FROM sessions ORDER BY id DESC LIMIT 100", null);
        try {
            while (c.moveToNext()) {
                Map<String, Object> m = new HashMap<String, Object>();
                m.put("id", c.getLong(0));
                m.put("name", c.getString(1));
                m.put("condition", c.getString(2));
                m.put("notes", c.getString(3));
                m.put("bitrate", c.getInt(4));
                m.put("sourceMode", c.getString(5));
                m.put("startedAt", c.getLong(6));
                m.put("endedAt", c.getLong(7));
                m.put("frameCount", c.getLong(8));
                list.add(m);
            }
        } finally {
            c.close();
        }
        return list;
    }

    public List<Map<String, Object>> queryFrames(long sessionId, long filterCanId, int limit, int offset) {
        List<Map<String, Object>> list = new ArrayList<Map<String, Object>>();
        SQLiteDatabase db = getReadableDatabase();
        String sql = filterCanId >= 0
            ? "SELECT ts_ms, can_id, flags, dlc, data FROM frames WHERE session_id=? AND can_id=? ORDER BY id ASC LIMIT ? OFFSET ?"
            : "SELECT ts_ms, can_id, flags, dlc, data FROM frames WHERE session_id=? ORDER BY id ASC LIMIT ? OFFSET ?";
        String[] args = filterCanId >= 0
            ? new String[]{String.valueOf(sessionId), String.valueOf(filterCanId), String.valueOf(limit), String.valueOf(offset)}
            : new String[]{String.valueOf(sessionId), String.valueOf(limit), String.valueOf(offset)};
        Cursor c = db.rawQuery(sql, args);
        try {
            while (c.moveToNext()) {
                Map<String, Object> m = new HashMap<String, Object>();
                m.put("ts", c.getLong(0));
                m.put("id", c.getLong(1));
                m.put("flags", c.getInt(2));
                m.put("dlc", c.getInt(3));
                byte[] d = c.getBlob(4);
                StringBuilder hex = new StringBuilder();
                for (int i = 0; i < d.length; i++) {
                    if (i > 0) hex.append(' ');
                    hex.append(String.format("%02X", d[i] & 0xFF));
                }
                m.put("hex", hex.toString());
                list.add(m);
            }
        } finally {
            c.close();
        }
        return list;
    }

    public void deleteSession(long sessionId) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            db.delete("frames", "session_id=?", new String[]{String.valueOf(sessionId)});
            db.delete("sessions", "id=?", new String[]{String.valueOf(sessionId)});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    public File exportSession(long sessionId, String format, long filterCanId) throws IOException {
        File dir = new File(ctx.getCacheDir(), "exports");
        if (!dir.exists()) dir.mkdirs();
        String ext = "bin".equals(format) ? "bin" : "json".equals(format) ? "json" : "csv";
        File out = new File(dir, "can_session_" + sessionId + "." + ext);
        SQLiteDatabase db = getReadableDatabase();
        String sql = filterCanId >= 0
            ? "SELECT ts_ms, can_id, flags, dlc, data FROM frames WHERE session_id=? AND can_id=? ORDER BY id ASC"
            : "SELECT ts_ms, can_id, flags, dlc, data FROM frames WHERE session_id=? ORDER BY id ASC";
        String[] args = filterCanId >= 0
            ? new String[]{String.valueOf(sessionId), String.valueOf(filterCanId)}
            : new String[]{String.valueOf(sessionId)};
        Cursor c = db.rawQuery(sql, args);
        try {
            if ("bin".equals(format)) {
                BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(out));
                ByteBuffer bb = ByteBuffer.allocate(18).order(ByteOrder.LITTLE_ENDIAN);
                try {
                    while (c.moveToNext()) {
                        bb.clear();
                        bb.putInt((int) c.getLong(0));
                        bb.putInt((int) c.getLong(1));
                        bb.put((byte) c.getInt(2));
                        bb.put((byte) c.getInt(3));
                        byte[] d = c.getBlob(4);
                        for (int i = 0; i < 8; i++) bb.put(i < d.length ? d[i] : 0);
                        bos.write(bb.array());
                    }
                } finally {
                    bos.close();
                }
            } else if ("json".equals(format)) {
                FileWriter fw = new FileWriter(out);
                try {
                    fw.write("{\"sessionId\":" + sessionId + ",\"frames\":[");
                    boolean first = true;
                    while (c.moveToNext()) {
                        if (!first) fw.write(",");
                        first = false;
                        byte[] d = c.getBlob(4);
                        StringBuilder hex = new StringBuilder();
                        for (int i = 0; i < d.length; i++) hex.append(String.format("%02X", d[i] & 0xFF));
                        fw.write("{\"ts\":" + c.getLong(0) + ",\"id\":\"0x" + Long.toHexString(c.getLong(1)).toUpperCase() +
                            "\",\"ext\":" + ((c.getInt(2) & 1) != 0) + ",\"dlc\":" + c.getInt(3) + ",\"data\":\"" + hex + "\"}");
                    }
                    fw.write("]}");
                } finally {
                    fw.close();
                }
            } else {
                FileWriter fw = new FileWriter(out);
                try {
                    fw.write("timestamp_ms,can_id,type,dlc,d0,d1,d2,d3,d4,d5,d6,d7\n");
                    while (c.moveToNext()) {
                        byte[] d = c.getBlob(4);
                        fw.write(c.getLong(0) + ",0x" + Long.toHexString(c.getLong(1)).toUpperCase() + "," +
                            ((c.getInt(2) & 1) != 0 ? "EXT" : "STD") + "," + c.getInt(3));
                        for (int i = 0; i < 8; i++) fw.write("," + String.format("%02X", i < d.length ? (d[i] & 0xFF) : 0));
                        fw.write("\n");
                    }
                } finally {
                    fw.close();
                }
            }
        } finally {
            c.close();
        }
        return out;
    }
}
