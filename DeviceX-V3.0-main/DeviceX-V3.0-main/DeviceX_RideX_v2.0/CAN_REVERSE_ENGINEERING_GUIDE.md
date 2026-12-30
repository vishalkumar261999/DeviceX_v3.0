# CAN Reverse-Engineering Guide – Bajaj Pulsar NS400Z

## 1. Pre-Connection Checks
1. **Confirm Diagnostic Connector Pinout:** Identify CAN-H and CAN-L on your NS400Z diagnostic port from reliable service documentation and verify with a multimeter before connecting the SN65HVD230.
2. **Check Bus Termination:** With the motorcycle ignition OFF and battery disconnected, measure resistance between CAN-H and CAN-L:
   - ~60 Ω means two 120 Ω resistors are already on the bus -> **do NOT add** a 120 Ω resistor on the SN65HVD230.
   - ~120 Ω means one resistor is present; test listen-only first before adding termination.
3. **Listen-Only Safety:** `hw_can.cpp` configures ESP32 TWAI in `TWAI_MODE_LISTEN_ONLY`. It **cannot** transmit frames or ACK frames on the bus.

## 2. Discovering the Bitrate
1. Open **CAN Explorer** in DeviceX RideX.
2. Try **Auto-Detect Bitrate** or manually test `500 kbit/s`, `250 kbit/s`, `125 kbit/s`, and `1 Mbit/s` with Ignition ON.
3. A valid bitrate produces steady `RX Frames` with `0` new `Bus Errors`.

## 3. Recording & Reverse-Engineering Workflow
1. Go to **Recordings**, select an Operating Condition Label (e.g., `Ignition ON`, `Engine idling`, `Engine revving`, `Indicator LEFT`), and tap **Start Recording**.
2. Keep each session focused on one action (e.g., 15 seconds of idling, then 15 seconds of revving) so changes are easy to isolate.
3. Open **Signal Lab**, tap **Refresh Analysis**, and select a CAN ID to inspect its 8-byte Hex/Binary/Decimal values and bit-change matrix.
4. Once you identify a byte/bit, add a **Custom Signal Decoder** (Intel or Motorola, signed/unsigned, scale, offset) and verify it against real motorcycle behavior.
5. Export recordings as CSV/JSON/BIN for deeper PC analysis.
