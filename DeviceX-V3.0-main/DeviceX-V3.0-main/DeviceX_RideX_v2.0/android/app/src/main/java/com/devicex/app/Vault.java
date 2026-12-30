package com.devicex.app;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.devicex.app.core.DeviceLink;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Keeps login keys encrypted with a key from the Android Keystore. The password itself is never stored. */
final class Vault implements DeviceLink.Keys {
    private static final String ALIAS = "devicex_login";
    private final SharedPreferences p;
    Vault(SharedPreferences p) { this.p = p; }
    private static SecretKey master() throws Exception {
        KeyStore k = KeyStore.getInstance("AndroidKeyStore"); k.load(null);
        SecretKey s = (SecretKey) k.getKey(ALIAS, null); if (s != null) return s;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    public byte[] get(String uid) {
        String v = p.getString("key_" + uid, null); if (v == null) return null;
        try { byte[] b = Base64.decode(v, Base64.NO_WRAP); Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, master(), new GCMParameterSpec(128, b, 0, 12)); return c.doFinal(b, 12, b.length - 12); }
        catch (Exception e) { remove(uid); return null; }   // unreadable: the user logs in again
    }
    public void put(String uid, byte[] key) {
        try { Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, master()); byte[] iv = c.getIV(), e = c.doFinal(key), b = Arrays.copyOf(iv, iv.length + e.length); System.arraycopy(e, 0, b, iv.length, e.length); p.edit().putString("key_" + uid, Base64.encodeToString(b, Base64.NO_WRAP)).apply(); }
        catch (Exception e) { remove(uid); }
    }
    public void remove(String uid) { p.edit().remove("key_" + uid).apply(); }
}
