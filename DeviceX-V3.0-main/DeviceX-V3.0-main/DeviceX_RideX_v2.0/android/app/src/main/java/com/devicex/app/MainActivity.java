package com.devicex.app;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Vibrator;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.devicex.app.core.AppCore;
import com.devicex.app.core.DeviceLink;
import com.devicex.app.core.Json;
import com.devicex.app.core.Transport;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/** Android shell: shows the local screens and connects them to the app core. No web content is ever loaded. */
public class MainActivity extends Activity implements AppCore.Platform, DeviceLink.Listener {
    private static final int PERMS = 1, PICK = 2, ENABLE = 3;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web; private AppCore core; private SharedPreferences prefs; private volatile boolean ready; private boolean scanning; private String after;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("devicex", MODE_PRIVATE);
        core = new AppCore(this, this, new Vault(getSharedPreferences("devicex_login", MODE_PRIVATE)), new DeviceLink.Maker() { public Transport make(String a) { return new BtTransport(a); } });
        final CanDatabase canDb = new CanDatabase(this);
        core.setCanStore(new AppCore.CanStore() {
            public long startSession(String n, String c, String nt, int br, String sm) { return canDb.startSession(n, c, nt, br, sm); }
            public void pauseSession(boolean p) { canDb.pauseSession(p); }
            public void stopSession() { canDb.stopSession(); }
            public void enqueue(long ts, long id, int fl, int dlc, byte[] d, String sm) { canDb.enqueue(ts, id, fl, dlc, d, sm); }
            public Map<String, Object> getRecordingStats() { return canDb.getRecordingStats(); }
            public java.util.List<Map<String, Object>> listSessions() { return canDb.listSessions(); }
            public java.util.List<Map<String, Object>> queryFrames(long sid, long fid, int lim, int off) { return canDb.queryFrames(sid, fid, lim, off); }
            public void deleteSession(long sid) { canDb.deleteSession(sid); }
            public String exportSessionText(long sid, String fmt, long fid) {
                try {
                    java.io.File f = canDb.exportSession(sid, fmt, fid);
                    if ("bin".equals(fmt)) return "Binary exported to: " + f.getAbsolutePath() + " (" + f.length() + " bytes)";
                    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                    try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
                        byte[] buf = new byte[4096]; int r;
                        while ((r = fis.read(buf)) > 0 && out.size() < 200000) out.write(buf, 0, r);
                    }
                    return out.toString("UTF-8");
                } catch (IOException e) { return "Export error: " + e.getMessage(); }
            }
        });
        web = new WebView(this); web.setBackgroundColor(0xFF0F1214); setContentView(web);
        web.getSettings().setJavaScriptEnabled(true); web.getSettings().setAllowContentAccess(false); web.getSettings().setTextZoom(100); web.setHapticFeedbackEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; }     // stay on the local screens
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(WebView v, String url) { ready = true; }
        });
        web.addJavascriptInterface(new Bridge(), "DXNative");
        web.loadUrl("file:///android_asset/index.html");
        IntentFilter f = new IntentFilter(BluetoothDevice.ACTION_FOUND); f.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
        registerReceiver(found, f);
        permissions();
    }
    /** The only door between the screens and the app. */
    public final class Bridge { @JavascriptInterface public String call(String method, String json) { return core.call(method, json); } }
    public void on(final String type, final Map<String, Object> data) {
        final String js = "window.DX&&DX.on(" + Json.write(Json.o("t", type, "d", data)) + ")";
        ui.post(new Runnable() { public void run() { if (ready && web != null) web.evaluateJavascript(js, null); } });
    }
    // Leaving the app releases starter and horn. The firmware also does this by itself within 0.5 s.
    @Override protected void onPause() { core.link.releaseAll(); super.onPause(); }
    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (!has) core.link.releaseAll(); }
    @Override protected void onResume() { super.onResume(); core.link.retryNow(); }
    @Override protected void onDestroy() { ready = false; unregisterReceiver(found); stopScan(); core.link.releaseAll(); core.link.disconnect(); web.destroy(); web = null; super.onDestroy(); }
    @Override public void onBackPressed() { moveTaskToBack(true); }

    // ---------- Bluetooth permissions and search ----------
    private static final String CONNECT = "android.permission.BLUETOOTH_CONNECT", SCAN = "android.permission.BLUETOOTH_SCAN", FINE = "android.permission.ACCESS_FINE_LOCATION";
    private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    private boolean permissions() {
        String[] need = Build.VERSION.SDK_INT >= 31 ? new String[]{CONNECT, SCAN, FINE, "android.permission.ACCESS_COARSE_LOCATION"} : new String[]{FINE, "android.permission.ACCESS_COARSE_LOCATION"};
        if (Build.VERSION.SDK_INT >= 31 ? has(CONNECT) && has(SCAN) && has(FINE) : has(FINE)) return true;
        requestPermissions(need, PERMS); return false;
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        if (code != PERMS) return;
        if (Build.VERSION.SDK_INT >= 31 && !has(CONNECT)) { say("Allow Nearby devices for DeviceX in the phone settings"); return; }
        String a = after; after = null; if (a != null) bluetooth(a);
    }
    private void say(String t) { on("scan", Json.o("text", t)); on("toast", Json.o("text", t, "bad", true)); }
    public void bluetooth(final String what) { ui.post(new Runnable() { public void run() { bt(what); } }); }
    private void bt(String what) {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) { say("This phone has no Bluetooth"); return; }
        try {
            if (what.equals("stopScan")) { stopScan(); return; }
            if (Build.VERSION.SDK_INT >= 31 && !has(CONNECT)) { after = "scan"; permissions(); return; }
            if (!a.isEnabled()) { startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), ENABLE); return; }
            for (BluetoothDevice d : a.getBondedDevices()) report(d, true, 0);
            if (what.equals("scan")) {
                if (!permissions()) { on("scan", Json.o("text", "Paired devices are shown. To search for new ones, allow the permissions.")); return; }
                a.cancelDiscovery(); scanning = a.startDiscovery();
                on("scan", Json.o("text", scanning ? "Searching for about 12 seconds…" : "Search did not start. Turn on Location, or pair the controller in the phone's Bluetooth settings."));
            }
        } catch (SecurityException e) { say("Bluetooth permission is missing"); }
    }
    @Override protected void onActivityResult(int code, int res, Intent d) {
        if (code == ENABLE && res == RESULT_OK) { bt("scan"); core.link.retryNow(); }
        if (code == PICK && res == RESULT_OK && d != null && d.getData() != null) readFirmware(d.getData());
    }
    private void stopScan() { try { if (scanning) BluetoothAdapter.getDefaultAdapter().cancelDiscovery(); } catch (SecurityException e) { /* nothing to stop */ } scanning = false; }
    private void report(BluetoothDevice d, boolean paired, int rssi) { core.link.found(); on("found", Json.o("addr", d.getAddress(), "name", d.getName(), "paired", paired, "rssi", rssi)); }
    private final BroadcastReceiver found = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            try {
                if (BluetoothDevice.ACTION_FOUND.equals(i.getAction())) { BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE); if (d != null) report(d, d.getBondState() == BluetoothDevice.BOND_BONDED, i.getShortExtra(BluetoothDevice.EXTRA_RSSI, (short) 0)); }
                else if (scanning) { scanning = false; on("scan", Json.o("text", "Search finished. If the controller is missing, move closer and search again.")); }
            } catch (SecurityException e) { say("Bluetooth permission is missing"); }
        }
    };

    // ---------- other phone functions ----------
    public String pref(String k) { return prefs.getString("ui_" + k, null); }
    public void setPref(String k, String v) { prefs.edit().putString("ui_" + k, v).apply(); }
    public String info() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return ""; } }
    public void vibrate(int ms) { Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE); if (v != null) v.vibrate(ms); }
    public void keepScreen(final boolean on) { ui.post(new Runnable() { public void run() { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); } }); }
    public void share(final String title, final String text) {
        ui.post(new Runnable() { public void run() {
            String t = text.length() > 200000 ? text.substring(0, text.indexOf('\n') + 1) + text.substring(text.indexOf('\n', text.length() - 200000) + 1) : text;   // Android limits the size: keep the newest part
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, t), title));
        } });
    }
    public void pickFirmware() { ui.post(new Runnable() { public void run() { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK); } }); }
    private void readFirmware(final Uri u) {
        new Thread(new Runnable() { public void run() {
            try (InputStream in = getContentResolver().openInputStream(u)) {
                ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] k = new byte[16384]; int n;
                while ((n = in.read(k)) > 0) { o.write(k, 0, n); if (o.size() > 4 << 20) throw new IOException("This file is too large"); }
                core.firmwareChosen(o.toByteArray());
            } catch (IOException | RuntimeException e) { on("ota", Json.o("phase", "failed", "pct", 0, "text", "The file could not be read")); }
        } }).start();
    }
}
