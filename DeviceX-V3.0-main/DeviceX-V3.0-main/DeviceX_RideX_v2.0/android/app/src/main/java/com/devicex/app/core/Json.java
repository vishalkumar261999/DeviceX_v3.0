package com.devicex.app.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Small JSON reader/writer, so the core has no Android dependency and can be tested on a PC. */
public final class Json {
    private final String s;
    private int i;
    private Json(String s) { this.s = s; }

    /** o("a", 1, "b", "x") gives {"a":1,"b":"x"} */
    public static Map<String, Object> o(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        for (int k = 0; k + 1 < kv.length; k += 2) m.put((String) kv[k], kv[k + 1]);
        return m;
    }
    public static String write(Object v) { StringBuilder b = new StringBuilder(); put(b, v); return b.toString(); }
    private static void put(StringBuilder b, Object v) {
        if (v == null) b.append("null");
        else if (v instanceof Map) {
            char c = '{';
            for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) { b.append(c); str(b, String.valueOf(e.getKey())); b.append(':'); put(b, e.getValue()); c = ','; }
            if (c == '{') b.append('{');
            b.append('}');
        } else if (v instanceof List) {
            b.append('['); boolean f = true;
            for (Object x : (List<?>) v) { if (!f) b.append(','); put(b, x); f = false; }
            b.append(']');
        } else if (v instanceof Number || v instanceof Boolean) b.append(v);
        else str(b, v.toString());
    }
    private static void str(StringBuilder b, String t) {
        b.append('"');
        for (int k = 0; k < t.length(); k++) {
            char c = t.charAt(k);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 32 || c == 0x2028 || c == 0x2029 || c == '<') b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        b.append('"');
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> parse(String t) {
        Json j = new Json(t == null || t.isEmpty() ? "{}" : t);
        Object v = j.val();
        if (!(v instanceof Map)) throw new IllegalArgumentException("not an object");
        return (Map<String, Object>) v;
    }
    private void ws() { while (i < s.length() && s.charAt(i) <= ' ') i++; }
    private char peek() { ws(); if (i >= s.length()) throw new IllegalArgumentException("end of JSON"); return s.charAt(i); }
    private Object val() {
        char c = peek();
        if (c == '{') {
            Map<String, Object> m = new LinkedHashMap<String, Object>(); i++;
            if (peek() == '}') { i++; return m; }
            while (true) { peek(); String k = text(); if (peek() != ':') throw new IllegalArgumentException(":"); i++; m.put(k, val()); c = peek(); i++; if (c == '}') return m; if (c != ',') throw new IllegalArgumentException(","); }
        }
        if (c == '[') {
            List<Object> l = new ArrayList<Object>(); i++;
            if (peek() == ']') { i++; return l; }
            while (true) { l.add(val()); c = peek(); i++; if (c == ']') return l; if (c != ',') throw new IllegalArgumentException(","); }
        }
        if (c == '"') return text();
        if (s.startsWith("true", i)) { i += 4; return true; }
        if (s.startsWith("false", i)) { i += 5; return false; }
        if (s.startsWith("null", i)) { i += 4; return null; }
        int a = i; while (i < s.length() && "+-.eE0123456789".indexOf(s.charAt(i)) >= 0) i++;
        return Double.valueOf(s.substring(a, i));
    }
    private String text() {
        if (s.charAt(i++) != '"') throw new IllegalArgumentException("\"");
        StringBuilder b = new StringBuilder();
        while (true) {
            char c = s.charAt(i++);
            if (c == '"') return b.toString();
            if (c == '\\') { c = s.charAt(i++); if (c == 'n') c = '\n'; else if (c == 't') c = '\t'; else if (c == 'r') c = '\r'; else if (c == 'b') c = '\b'; else if (c == 'f') c = '\f'; else if (c == 'u') { c = (char) Integer.parseInt(s.substring(i, i + 4), 16); i += 4; } }
            b.append(c);
        }
    }
    public static int num(Map<String, Object> m, String k, int def) { Object v = m.get(k); return v instanceof Number ? ((Number) v).intValue() : def; }
    public static String text(Map<String, Object> m, String k) { Object v = m.get(k); return v == null ? null : v.toString(); }
}
