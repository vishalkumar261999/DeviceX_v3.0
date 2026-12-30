#!/usr/bin/env python3
"""Makes a new signing key pair and writes the public key into the firmware and the app.
After this, build the app again and flash the controller once by USB. Old signed files stop working."""
import os
from cryptography.hazmat.primitives import serialization as s
from cryptography.hazmat.primitives.asymmetric import ec
d = os.path.dirname(os.path.abspath(__file__)); k = ec.generate_private_key(ec.SECP256R1()); os.makedirs(d + "/keys", exist_ok=True)
open(d + "/keys/devicex_private.pem", "wb").write(k.private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()))
p = k.public_key().public_bytes(s.Encoding.DER, s.PublicFormat.SubjectPublicKeyInfo)
open(d + "/../firmware/DeviceX_Firmware/dx_pubkey.h", "w").write("// Public key that checks update signatures. Made by tools/make_keys.py\n#pragma once\n#include <stdint.h>\nstatic const uint8_t DX_PUBKEY[] = {" + ", ".join(map(str, p)) + "};\n")
open(d + "/../android/app/src/main/java/com/devicex/app/core/OtaKey.java", "w").write("package com.devicex.app.core;\n\n/** Public key that checks update signatures. Made by tools/make_keys.py */\nfinal class OtaKey {\n    private OtaKey() {}\n    static final byte[] PUBLIC = {" + ", ".join(str(x - 256 if x > 127 else x) for x in p) + "};\n}\n")
print("New keys written")
