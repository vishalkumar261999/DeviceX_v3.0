package com.devicex.app.core;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** A byte link to the controller: Bluetooth SPP on the phone, TCP in the PC test. */
public interface Transport {
    void open() throws IOException;      // blocks until connected
    InputStream in() throws IOException;
    OutputStream out() throws IOException;
    void close();                        // safe to call from any thread, also stops open()
}
