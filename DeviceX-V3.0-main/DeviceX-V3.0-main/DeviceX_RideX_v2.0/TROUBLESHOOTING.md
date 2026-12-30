# Troubleshooting Guide

- **IMU shows "No sensor" or "Sensor failed":** Check 3.3 V power, GND, SDA (GPIO21), SCL (GPIO22), and AD0 -> GND. Modules reporting `WHO_AM_I = 0x70` are supported automatically; check **Eng Lab** for detected I2C address and `WHO_AM_I`.
- **CAN Explorer shows 0 RX Frames:** Verify ignition is ON, confirm CAN-H and CAN-L are not swapped, verify SN65HVD230 is powered at 3.3 V, and test `500 kbit/s` and `250 kbit/s`.
- **CAN Bus-Off / High Bus Errors:** Wrong bitrate selected or missing/double 120 Ω bus termination. Stop CAN, change bitrate, and check wiring.
- **LOCK returns "Motion sensor not available":** Security Centre refuses to claim tilt protection without a healthy IMU. Fix I2C wiring first.
- **Bluetooth connects then disconnects:** Default password on fresh NVS is `DeviceX@101`. Change it on first login. If forgotten, connect ESP32 via USB Serial (115200) and send `RESET PASSWORD`.
