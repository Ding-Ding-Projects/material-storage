package dev.dingding.materialstorage;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The private vault on Android. Its key may be locked with a key of the phone that only a face or a finger of today
 * opens: the screen lock does not, and Android ends that key when a face or a finger is added. While the vault is
 * open, older phones show a blank card for the app in the list of open apps.
 */
@CapacitorPlugin(name = "Vault")
public class VaultPlugin extends Plugin {

    private static final String NAME = "material-storage-vault-", STORE = "AndroidKeyStore", WAY = "AES/GCM/NoPadding";
    private static final int STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG;
    private final ExecutorService pool = Executors.newSingleThreadExecutor();

    private interface Work {
        void run() throws Exception;
    }

    private static JSObject no(String why) {
        return new JSObject().put("yes", false).put("why", why);
    }

    /** Whatever goes wrong here leaves the PIN or the password as the way in, so it is an answer and not a fault. */
    private void away(PluginCall call, Work work) {
        pool.execute(() -> {
            try {
                work.run();
            } catch (Exception e) {
                call.resolve(no("none"));
            }
        });
    }

    private boolean can() {
        return BiometricManager.from(getContext()).canAuthenticate(STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    @PluginMethod
    public void about(PluginCall call) {
        call.resolve(new JSObject().put("way", can() ? "biometric" : ""));
    }

    private static String name(PluginCall call) {
        return NAME + call.getString("id", "");
    }

    private static KeyStore store() throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        return store;
    }

    private static void forget(String name) throws Exception {
        KeyStore store = store();
        if (store.containsAlias(name)) store.deleteEntry(name);
    }

    private static SecretKey make(String name) throws Exception {
        forget(name);
        KeyGenParameterSpec.Builder about = new KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
            .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
        // Before Android 11 a key that wants its owner for each use takes only a strong face or finger by itself.
        if (Build.VERSION.SDK_INT >= 30) about.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        KeyGenerator made = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        made.init(about.build());
        return made.generateKey();
    }

    private interface Yes {
        void with(Cipher cipher) throws Exception;
    }

    private void ask(PluginCall call, Cipher cipher, Yes yes) {
        getActivity().runOnUiThread(() -> {
            // Android shows nothing and never answers once the app is on its way out.
            if (getActivity().isFinishing() || getActivity().getSupportFragmentManager().isStateSaved()) {
                call.resolve(no("cancel"));
                return;
            }
            BiometricPrompt prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    away(call, () -> yes.with(result.getCryptoObject().getCipher()));
                }

                @Override
                public void onAuthenticationError(int code, CharSequence words) {
                    boolean many = code == BiometricPrompt.ERROR_LOCKOUT || code == BiometricPrompt.ERROR_LOCKOUT_PERMANENT;
                    boolean left = code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_TIMEOUT;
                    call.resolve(no(many ? "many" : left ? "cancel" : "no"));
                }
            });
            prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle("Material Storage").setSubtitle(call.getString("why", "")).setAllowedAuthenticators(STRONG)
                .setNegativeButtonText(call.getString("other", getContext().getString(android.R.string.cancel))).build(), new BiometricPrompt.CryptoObject(cipher));
        });
    }

    @PluginMethod
    public void keep(PluginCall call) {
        away(call, () -> {
            Cipher cipher = Cipher.getInstance(WAY);
            cipher.init(Cipher.ENCRYPT_MODE, make(name(call)));
            ask(call, cipher, (c) -> {
                byte[] box = c.doFinal(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
                call.resolve(new JSObject().put("yes", true).put("box", Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(box, Base64.NO_WRAP)));
            });
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        away(call, () -> {
            String[] parts = call.getString("box", "").split("\\.");
            SecretKey key = (SecretKey) store().getKey(name(call), null);
            if (parts.length != 2 || key == null) {
                call.resolve(no("gone"));
                return;
            }
            Cipher cipher = Cipher.getInstance(WAY);
            try {
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            } catch (KeyPermanentlyInvalidatedException e) {
                forget(name(call));
                call.resolve(no("new"));
                return;
            }
            ask(call, cipher, (c) -> call.resolve(new JSObject().put("yes", true).put("text", new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8))));
        });
    }

    @PluginMethod
    public void drop(PluginCall call) {
        pool.execute(() -> {
            try {
                forget(name(call));
            } catch (Exception e) {
                // It is not there then.
            }
            call.resolve();
        });
    }

    /** From Android 13 on the app never has a picture in that list. Before, a window that is marked as secret has none. */
    @PluginMethod
    public void cover(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < 33) {
                if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void seen(PluginCall call) {
        call.resolve();
    }
}
