import com.devicex.app.core.*;
import com.sun.net.httpserver.*;
import java.io.*; import java.net.*; import java.nio.charset.StandardCharsets; import java.nio.file.*; import java.util.*; import java.util.concurrent.*;
/** Opens the real app screens in a PC browser, connected to dxsim. Usage: java Preview <assets folder> ; then open http://127.0.0.1:8099 */
public class Preview {
    static final LinkedBlockingQueue<String> q = new LinkedBlockingQueue<>(); static final Map<String,String> prefs = new ConcurrentHashMap<>(); static final Map<String,byte[]> keys = new ConcurrentHashMap<>(); static AppCore app; static byte[] fw;
    static class Tcp implements Transport { Socket s = new Socket(); public void open() throws IOException { s.connect(new InetSocketAddress("127.0.0.1", 7777), 2000); s.setTcpNoDelay(true);} public InputStream in() throws IOException { return s.getInputStream(); } public OutputStream out() throws IOException { return s.getOutputStream(); } public void close() { try { s.close(); } catch (IOException e) {} } }
    static void emit(String t, Map<String,Object> d) { q.add(Json.write(Json.o("t", t, "d", d))); }
    public static void main(String[] a) throws Exception {
        if (a.length > 1) fw = Files.readAllBytes(Paths.get(a[1]));
        app = new AppCore(Preview::emit, new AppCore.Platform() {
            public String pref(String k) { return prefs.get(k); } public void setPref(String k, String v) { prefs.put(k, v); }
            public void bluetooth(String x) { if (x.equals("paired")) { emit("found", Json.o("addr", "24:6F:28:5A:1C:3E", "name", "DeviceX-1C3E", "paired", true)); emit("found", Json.o("addr", "11:22:33:44:55:66", "name", "Headset", "paired", true)); app.link.found(); } }
            public void pickFirmware() { if (fw != null) app.firmwareChosen(fw); } public void vibrate(int m) {} public void share(String t, String x) {} public String info() { return "1.01.0"; } public void keepScreen(boolean on) {} },
            new DeviceLink.Keys() { public byte[] get(String u) { return keys.get(u); } public void put(String u, byte[] k) { keys.put(u, k); } public void remove(String u) { keys.remove(u); } }, x -> new Tcp());
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 8099), 0); s.setExecutor(Executors.newCachedThreadPool());
        s.createContext("/", h -> { String p = h.getRequestURI().getPath(); byte[] r; String ct = "text/plain";
            if (p.startsWith("/call/")) r = app.call(p.substring(6), new String(h.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
            else if (p.equals("/poll")) { List<String> l = new ArrayList<>(); try { String x = q.poll(5, TimeUnit.SECONDS); if (x != null) l.add(x); } catch (InterruptedException e) {} q.drainTo(l); r = ("[" + String.join(",", l) + "]").getBytes(StandardCharsets.UTF_8); }
            else { if (p.equals("/")) p = "/index.html"; Path f = Paths.get(a[0], p).normalize(); if (!f.startsWith(Paths.get(a[0])) || !Files.exists(f)) { h.sendResponseHeaders(404, -1); h.close(); return; } r = Files.readAllBytes(f); ct = p.endsWith("html") ? "text/html" : p.endsWith("css") ? "text/css" : p.endsWith("js") ? "text/javascript" : "font/woff2";
                if (p.equals("/index.html")) r = new String(r, StandardCharsets.UTF_8).replace("<script src=\"ids.js\">", "<script>window.DXNative={call(m,j){const x=new XMLHttpRequest();x.open('POST','/call/'+m,false);x.send(j);return x.responseText}};(async()=>{await new Promise(r=>addEventListener('load',r));for(;;){try{for(const e of await(await fetch('/poll')).json())DX.on(e)}catch(e){await new Promise(r=>setTimeout(r,500))}}})()</script><script src=\"ids.js\">").getBytes(StandardCharsets.UTF_8); }
            h.getResponseHeaders().set("Content-Type", ct); h.sendResponseHeaders(200, r.length == 0 ? -1 : r.length); if (r.length > 0) h.getResponseBody().write(r); h.close(); });
        s.start(); System.out.println("Preview on http://127.0.0.1:8099");
    }
}
