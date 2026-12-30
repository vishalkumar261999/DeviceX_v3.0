package com.devicex.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import com.devicex.app.core.Transport;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/** Bluetooth Classic SPP link. Uses the encrypted ("secure") socket. */
final class BtTransport implements Transport {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final String address; private volatile BluetoothSocket s; private volatile boolean closed;
    BtTransport(String address) { this.address = address; }
    public void open() throws IOException {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) throw new IOException("This phone has no Bluetooth");
        if (!a.isEnabled()) throw new IOException("Bluetooth is off");
        if (!BluetoothAdapter.checkBluetoothAddress(address)) throw new IOException("Wrong device address");
        BluetoothDevice d = a.getRemoteDevice(address);
        try { a.cancelDiscovery(); } catch (SecurityException e) { /* scan permission not given: nothing to stop */ }
        s = d.createRfcommSocketToServiceRecord(SPP);
        if (closed) { close(); throw new IOException("Cancelled"); }
        try { s.connect(); } catch (IOException e) { close(); throw new IOException("Controller not reachable"); }
    }
    public InputStream in() throws IOException { return s.getInputStream(); }
    public OutputStream out() throws IOException { BluetoothSocket x = s; if (x == null) throw new IOException("closed"); return x.getOutputStream(); }
    public void close() { closed = true; BluetoothSocket x = s; if (x != null) try { x.close(); } catch (IOException e) { /* already closed */ } }
}
