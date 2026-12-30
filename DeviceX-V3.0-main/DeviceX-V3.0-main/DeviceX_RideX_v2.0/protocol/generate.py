#!/usr/bin/env python3
"""Generates the ID files for firmware, app and UI from protocol.json. Run after any change."""
import json, os
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = json.load(open(f"{R}/protocol/protocol.json"))
H = "// GENERATED from protocol/protocol.json - do not edit by hand\n"
def w(path, s):
    path = f"{R}/{path}"; os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "w").write(s)
s = H + "#pragma once\n#include <stdint.h>\n"
s += f"#define DX_PROTO_VERSION {p['version']}\n#define DX_SOF0 {p['sof'][0]}\n#define DX_SOF1 {p['sof'][1]}\n#define DX_MAX_PAYLOAD {p['max_payload']}\n"
s += "".join(f"#define DXT_{k} {v}\n" for k, v in p["types"].items())
s += "".join(f"#define DXC_{k} {v}\n" for k, v in p["commands"].items())
s += "".join(f"#define DXE_{k} {v[0]}\n" for k, v in p["errors"].items())
s += "".join(f"#define DXV_{k} {v[0]}\n" for k, v in p["events"].items())
s += "".join(f"#define RLY_{r[0]} {i}\n" for i, r in enumerate(p["relays"])) + f"#define RLY_COUNT {len(p['relays'])}\n"
s += "static const uint8_t DX_RELAY_PINS[RLY_COUNT] = {" + ", ".join(str(r[1]) for r in p["relays"]) + "};\n"
w("firmware/DeviceX_RideX/dx_ids.h", s)
j = H + "package com.devicex.app.core;\n\npublic final class Ids {\n    private Ids() {}\n"
j += f"    public static final int VERSION = {p['version']}, SOF0 = {p['sof'][0]}, SOF1 = {p['sof'][1]}, MAX_PAYLOAD = {p['max_payload']}, RELAYS = {len(p['relays'])};\n"
for pre, sec in (("T_", "types"), ("C_", "commands")):
    j += "".join(f"    public static final int {pre}{k} = {v};\n" for k, v in p[sec].items())
for pre, sec in (("E_", "errors"), ("V_", "events")):
    j += "".join(f"    public static final int {pre}{k} = {v[0]};\n" for k, v in p[sec].items())
def fn(name, items): return f"    public static String {name}(int id) {{\n        switch (id) {{\n" + "".join(f'            case {i}: return "{t}";\n' for i, t in items) + '            default: return "Code " + id;\n        }\n    }\n'
j += fn("errorText", [(v[0], v[1]) for v in p["errors"].values()]) + fn("eventText", [(v[0], v[1]) for v in p["events"].values()])
j += fn("commandName", [(v, k) for k, v in p["commands"].items()]) + "}\n"
w("android/app/src/main/java/com/devicex/app/core/Ids.java", j)
w("android/app/src/main/assets/ids.js", H + "const IDS = " + json.dumps({"C": p["commands"], "R": p["relays"]}) + ";\n")
print("generated")
