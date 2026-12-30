#!/usr/bin/env python3
"""Packs and signs a firmware .bin so that DeviceX accepts it.
Usage:  python sign_firmware.py firmware.bin 1.01.0 DeviceX_1.01.0.dxfw
Needs:  pip install cryptography
KEEP keys/devicex_private.pem SECRET. Anyone who has it can make firmware your controller accepts."""
import sys, struct, hashlib, os
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
HW_ID = 1
def pack(image, version, key):
    a, b, c = (int(x) for x in version.split("."))
    head = struct.pack("<BBBBI", a, b, c, HW_ID, len(image)) + hashlib.sha256(image).digest()
    sig = key.sign(hashlib.sha256(b"DXFW1" + head).digest(), ec.ECDSA(utils.Prehashed(hashes.SHA256())))
    return b"DXFW" + head + bytes([len(sig)]) + sig + image
if __name__ == "__main__":
    if len(sys.argv) != 4: sys.exit(__doc__)
    k = serialization.load_pem_private_key(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "keys/devicex_private.pem"), "rb").read(), None)
    out = pack(open(sys.argv[1], "rb").read(), sys.argv[2], k)
    open(sys.argv[3], "wb").write(out)
    print("Wrote", sys.argv[3], len(out), "bytes. Package SHA-256:", hashlib.sha256(out).hexdigest())
