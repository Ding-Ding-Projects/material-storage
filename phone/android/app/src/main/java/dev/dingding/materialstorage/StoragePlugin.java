package dev.dingding.materialstorage;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.system.Os;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.annotation.RequiresApi;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.spec.MGF1ParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

/**
 * What the page cannot do itself on Android: keep the sign-in under a key of the phone, ask for a finger or a
 * face, talk to places that refuse web pages, take files that other apps share, and hand finished files on.
 */
@CapacitorPlugin(name = "Storage")
public class StoragePlugin extends Plugin {

    private static final String KEY = "material-storage";
    private final ExecutorService pool = Executors.newFixedThreadPool(6);
    private final List<JSObject> arrived = new ArrayList<>();

    @Override
    public void load() {
        File dir = work();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) { File[] in = f.listFiles(); if (in != null) for (File g : in) g.delete(); f.delete(); }
        // Halves of files from a start that was cut short.
        File[] kept = new File(getContext().getFilesDir(), "kept").listFiles();
        if (kept != null) for (File f : kept) { File[] in = f.listFiles((d, n) -> n.endsWith(".part")); if (in != null) for (File g : in) g.delete(); }
        take(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        take(intent);
    }

    /** A folder of this app alone. It is emptied at every start. */
    private File work() {
        File dir = new File(getContext().getCacheDir(), "passing");
        dir.mkdirs();
        return dir;
    }

    private File file(String id) {
        if (id == null || !id.matches("[A-Za-z0-9-]{8,60}")) throw new IllegalArgumentException("That is not a file of this app.");
        return new File(work(), id);
    }

    private interface Work {
        void run() throws Exception;
    }

    private void away(PluginCall call, Work work) {
        pool.execute(() -> {
            try {
                work.run();
            } catch (Exception e) {
                String why = e.getMessage() == null ? e.toString() : e.getMessage();
                call.reject(why.contains("ENOSPC") || why.contains("No space left") ? "This device has no room left for the app." : why);
            }
        });
    }

    // ---- The sign-in ----
    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY)) return (SecretKey) store.getKey(KEY, null);
        KeyGenerator made = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        made.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return made.generateKey();
    }

    @PluginMethod
    public void seal(PluginCall call) {
        away(call, () -> {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] box = c.doFinal(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            call.resolve(new JSObject().put("box", Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(box, Base64.NO_WRAP)));
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        away(call, () -> {
            String[] parts = call.getString("box", "").split("\\.");
            if (parts.length != 2) throw new IllegalStateException("Please type the password again.");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            call.resolve(new JSObject().put("text", new String(c.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8)));
        });
    }

    // ---- A face, a finger or the screen lock ----
    private static final int WEAK = BiometricManager.Authenticators.BIOMETRIC_WEAK, STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG, CODE = BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private static final String GUARD = "material-storage-guard", TRIAL = "material-storage-guard-trial", FACES = "material-storage-guard-faces";
    private static final OAEPParameterSpec PAD = new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);

    private boolean can(int ways) {
        return BiometricManager.from(getContext()).canAuthenticate(ways) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private boolean secure() {
        return getContext().getSystemService(KeyguardManager.class).isDeviceSecure();
    }

    /** Older phones cannot tie a key to both a finger and the screen lock, and a key never opens for a weak face. */
    private boolean binds() {
        return Build.VERSION.SDK_INT >= 30 && secure() && (can(STRONG) || !can(WEAK));
    }

    @PluginMethod
    public void about(PluginCall call) {
        String maker = Build.MANUFACTURER, model = Build.MODEL;
        PackageManager has = getContext().getPackageManager();
        // Android does not say which of the two is set up, so they are named after what the phone has.
        boolean face = has.hasSystemFeature(PackageManager.FEATURE_FACE), finger = has.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        call.resolve(new JSObject().put("name", model.toLowerCase(java.util.Locale.ROOT).startsWith(maker.toLowerCase(java.util.Locale.ROOT)) ? model : maker + " " + model)
            .put("biometric", can(WEAK | CODE)).put("way", !can(WEAK) ? "code" : face && finger ? "both" : face ? "face" : finger ? "finger" : "code").put("shots", Build.VERSION.SDK_INT < 33));
    }

    private interface Yes {
        void with(Cipher cipher) throws Exception;
    }

    private static JSObject no(String why) {
        return new JSObject().put("yes", false).put("why", why);
    }

    /** The phone itself makes sure that its owner is there. With a cipher, its key works for this one answer alone. */
    private void owner(PluginCall call, Cipher cipher, Yes yes) {
        getActivity().runOnUiThread(() -> {
            // Android shows nothing and never answers once the app is on its way out.
            if (getActivity().isFinishing() || getActivity().getSupportFragmentManager().isStateSaved()) {
                call.resolve(no("cancel"));
                return;
            }
            BiometricPrompt prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    away(call, () -> yes.with(cipher == null || result.getCryptoObject() == null ? null : result.getCryptoObject().getCipher()));
                }

                @Override
                public void onAuthenticationError(int code, CharSequence words) {
                    boolean many = code == BiometricPrompt.ERROR_LOCKOUT || code == BiometricPrompt.ERROR_LOCKOUT_PERMANENT;
                    boolean left = code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_TIMEOUT;
                    call.resolve(no(!secure() ? "none" : many ? "many" : left ? "cancel" : "no"));
                }
            });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder().setTitle("Material Storage").setSubtitle(call.getString("why", "")).setAllowedAuthenticators((cipher == null ? WEAK : STRONG) | CODE).build();
            if (cipher == null) prompt.authenticate(info);
            else prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }

    @PluginMethod
    public void ask(PluginCall call) {
        owner(call, null, (c) -> call.resolve(new JSObject().put("yes", true)));
    }

    private static KeyStore store() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private static void forget(String name) throws Exception {
        KeyStore store = store();
        if (store.containsAlias(name)) store.deleteEntry(name);
    }

    /** Anything can be locked with the public half. The private half stays in the safe of the phone and opens for one answer at a time. */
    @RequiresApi(30)
    private static void guardMake(String name) throws Exception {
        forget(name);
        KeyPairGenerator made = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
        made.initialize(new KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_DECRYPT).setKeySize(2048)
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
            .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL).build());
        made.generateKeyPair();
    }

    /** Locks nothing. Android ends this key when a face or a finger is added, which it does not do for a key that the screen lock opens too. */
    @RequiresApi(30)
    private void facesMake() throws Exception {
        forget(FACES);
        if (!can(STRONG)) return;
        KeyGenerator made = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        made.init(new KeyGenParameterSpec.Builder(FACES, KeyProperties.PURPOSE_ENCRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG).setInvalidatedByBiometricEnrollment(true).build());
        made.generateKey();
    }

    private static boolean facesChanged() {
        try {
            if (!store().containsAlias(FACES)) return false;
            Cipher.getInstance("AES/GCM/NoPadding").init(Cipher.ENCRYPT_MODE, (SecretKey) store().getKey(FACES, null));
            return false;
        } catch (KeyPermanentlyInvalidatedException e) {
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static byte[] guardLock(String name, byte[] text) throws Exception {
        // As a plain key: the one of the keystore would want the owner here too.
        PublicKey key = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(store().getCertificate(name).getPublicKey().getEncoded()));
        Cipher c = Cipher.getInstance("RSA/ECB/OAEPPadding");
        c.init(Cipher.ENCRYPT_MODE, key, PAD);
        return c.doFinal(text);
    }

    private static Cipher guardCipher(String name) throws Exception {
        Cipher c = Cipher.getInstance("RSA/ECB/OAEPPadding");
        c.init(Cipher.DECRYPT_MODE, (PrivateKey) store().getKey(name, null), PAD);
        return c;
    }

    /** Asks once, and tries a key of its own with that same answer. Where that fails, only the screen can be guarded. */
    @PluginMethod
    public void guardOn(PluginCall call) {
        away(call, () -> {
            byte[] test = new byte[44];
            new SecureRandom().nextBytes(test);
            Cipher ready = null;
            byte[] made = null;
            if (binds() && Build.VERSION.SDK_INT >= 30) try {
                guardMake(TRIAL);
                made = guardLock(TRIAL, test);
                ready = guardCipher(TRIAL);
            } catch (Exception e) {
                ready = null;
            }
            byte[] box = made;
            owner(call, ready, (c) -> {
                boolean bound = false;
                if (c != null) try {
                    bound = Arrays.equals(c.doFinal(box), test);
                } catch (Exception e) {
                    bound = false;
                }
                forget(TRIAL);
                call.resolve(new JSObject().put("yes", true).put("bound", bound));
            });
        });
    }

    /** Never asks: this happens while the files are open. */
    @PluginMethod
    public void guardSeal(PluginCall call) {
        away(call, () -> {
            if (Build.VERSION.SDK_INT < 30) throw new IllegalStateException("This device cannot keep such a key.");
            if (call.getBoolean("fresh", false) || !store().containsAlias(GUARD)) {
                guardMake(GUARD);
                // Only a new key takes the faces and fingers of today.
                try {
                    facesMake();
                } catch (Exception e) {
                    forget(FACES);
                }
            }
            call.resolve(new JSObject().put("box", Base64.encodeToString(guardLock(GUARD, call.getString("text", "").getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP)));
        });
    }

    @PluginMethod
    public void guardOpen(PluginCall call) {
        away(call, () -> {
            if (!secure()) {
                call.resolve(no("none"));
                return;
            }
            Cipher cipher;
            try {
                cipher = guardCipher(GUARD);
            } catch (Exception e) {
                call.resolve(no("gone"));
                return;
            }
            if (facesChanged()) {
                call.resolve(no("new"));
                return;
            }
            owner(call, cipher, (c) -> {
                try {
                    call.resolve(new JSObject().put("yes", true).put("text", new String(c.doFinal(Base64.decode(call.getString("box", ""), Base64.NO_WRAP)), StandardCharsets.UTF_8)));
                } catch (Exception e) {
                    call.resolve(no("gone"));
                }
            });
        });
    }

    @PluginMethod
    public void guardDrop(PluginCall call) {
        away(call, () -> {
            forget(GUARD);
            forget(FACES);
            call.resolve();
        });
    }

    @PluginMethod
    public void cover(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).cover(call.getBoolean("on", MainActivity.COVERED));
            call.resolve();
        });
    }

    /** Android has no cover of its own to take away. */
    @PluginMethod
    public void uncovered(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void settings(PluginCall call) {
        getActivity().startActivity(new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS));
        call.resolve();
    }

    // ---- Bytes between the page and a file ----
    @PluginMethod
    public void append(PluginCall call) {
        away(call, () -> {
            try (OutputStream out = new FileOutputStream(file(call.getString("id")), true)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.NO_WRAP));
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void drop(PluginCall call) {
        away(call, () -> {
            file(call.getString("id")).delete();
            call.resolve();
        });
    }

    // ---- What the app keeps: the locked files and its own data, as files that nothing clears ----
    private File shelf(PluginCall call) {
        String dir = call.getString("dir");
        if (dir == null || !dir.matches("[a-z0-9]{1,40}")) throw new IllegalArgumentException("That is not a folder of this app.");
        return new File(new File(getContext().getFilesDir(), "kept"), dir);
    }

    private File spot(PluginCall call, String key) {
        String name = call.getString(key);
        if (name == null || !name.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,119}")) throw new IllegalArgumentException("That is not a file of this app.");
        return new File(shelf(call), name);
    }

    @PluginMethod
    public void keepAppend(PluginCall call) {
        away(call, () -> {
            shelf(call).mkdirs();
            try (OutputStream out = new FileOutputStream(spot(call, "name"), true)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.NO_WRAP));
            }
            call.resolve();
        });
    }

    /** Takes the place of a file with that name in one step. */
    @PluginMethod
    public void keepMove(PluginCall call) {
        away(call, () -> {
            File from = spot(call, "from");
            try (FileOutputStream out = new FileOutputStream(from, true)) {
                out.getFD().sync();
            }
            Os.rename(from.getPath(), spot(call, "name").getPath());
            call.resolve();
        });
    }

    @PluginMethod
    public void keepRead(PluginCall call) {
        away(call, () -> {
            File from = spot(call, "name");
            if (!from.isFile()) {
                call.resolve(new JSObject().put("missing", true));
                return;
            }
            try (RandomAccessFile in = new RandomAccessFile(from, "r")) {
                long size = in.length(), at = Math.min(size, Math.max(0, call.getData().optLong("at")));
                byte[] b = new byte[(int) Math.min(size - at, Math.max(0, Math.min(4 << 20, call.getInt("length", 0))))];
                in.seek(at);
                in.readFully(b);
                call.resolve(new JSObject().put("size", size).put("data", Base64.encodeToString(b, Base64.NO_WRAP)));
            }
        });
    }

    @PluginMethod
    public void keepList(PluginCall call) {
        away(call, () -> {
            JSArray list = new JSArray();
            File[] all = shelf(call).listFiles();
            if (all != null) for (File f : all) if (!f.getName().endsWith(".part")) list.put(new JSArray().put(f.getName()).put(f.length()));
            call.resolve(new JSObject().put("files", list));
        });
    }

    @PluginMethod
    public void keepDrop(PluginCall call) {
        away(call, () -> {
            if (call.getString("name") != null) {
                File f = spot(call, "name");
                if (f.exists() && !f.delete()) throw new IllegalStateException("A file could not be removed.");
            } else {
                File dir = shelf(call);
                File[] all = dir.listFiles();
                if (all != null) for (File f : all) f.delete();
                dir.delete();
            }
            call.resolve();
        });
    }

    // ---- The network ----
    /** Without https only the own network is asked, and a name counts when every address behind it is there. */
    private static void ownNetwork(String host) throws java.io.IOException {
        for (java.net.InetAddress a : java.net.InetAddress.getAllByName(host.replaceAll("^\\[|\\]$", ""))) {
            byte[] b = a.getAddress();
            if (!a.isLoopbackAddress() && !a.isLinkLocalAddress() && !(b.length == 4 && a.isSiteLocalAddress()) && !(b.length == 16 && (b[0] & 0xfe) == 0xfc)) throw new IllegalStateException("The address leads somewhere unsafe.");
        }
    }

    /** Sends a request, with its body from a file, and puts the answer into a file. */
    @PluginMethod
    public void request(PluginCall call) {
        away(call, () -> {
            URL url = new URL(call.getString("url", ""));
            if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) throw new IllegalArgumentException("Unknown address.");
            if (url.getProtocol().equals("http")) ownNetwork(url.getHost());
            JSObject headers = call.getObject("headers", new JSObject());
            String method = call.getString("method", "GET"), from = call.getString("body");
            File body = from == null ? null : file(from);
            HttpURLConnection c = null;
            for (int i = 0; i < 6; i++) {
                c = (HttpURLConnection) url.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(30_000);
                c.setReadTimeout(120_000);
                // This one way of asking is not known to the class, so it is named in a header that both places take.
                if (method.equals("PATCH")) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); } else c.setRequestMethod(method);
                for (Iterator<String> names = headers.keys(); names.hasNext();) { String n = names.next(); c.setRequestProperty(n, headers.getString(n)); }
                c.setRequestProperty("User-Agent", "material-storage");
                if (body != null) {
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length());
                    try (InputStream in = new BufferedInputStream(new FileInputStream(body)); OutputStream out = new BufferedOutputStream(c.getOutputStream(), 1 << 16)) { copy(in, out); }
                } else if (!method.equals("GET") && !method.equals("HEAD") && !method.equals("DELETE")) { c.setDoOutput(true); c.setFixedLengthStreamingMode(0); c.getOutputStream().close(); }
                int s = c.getResponseCode();
                String to = c.getHeaderField("Location");
                if (!method.equals("GET") || s < 300 || s > 399 || to == null) break;
                URL next = new URL(url, to);
                if (url.getProtocol().equals("https") && !next.getProtocol().equals("https")) throw new IllegalStateException("The address leads somewhere unsafe.");
                if (!next.getAuthority().equals(url.getAuthority())) { JSObject less = new JSObject(); for (Iterator<String> names = headers.keys(); names.hasNext();) { String n = names.next(); if (!n.equalsIgnoreCase("authorization")) less.put(n, headers.getString(n)); } headers = less; }
                c.disconnect();
                url = next;
            }
            int status = c.getResponseCode();
            JSObject back = new JSObject();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) if (h.getKey() != null) back.put(h.getKey().toLowerCase(java.util.Locale.ROOT), String.join(", ", h.getValue()));
            String id = UUID.randomUUID().toString();
            File out = file(id);
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            try (OutputStream o = new BufferedOutputStream(new FileOutputStream(out), 1 << 16)) { if (in != null) { copy(in, o); in.close(); } }
            c.disconnect();
            call.resolve(new JSObject().put("status", status).put("headers", back).put("id", id).put("path", out.getAbsolutePath()).put("size", out.length()));
        });
    }

    private static void copy(InputStream in, OutputStream out) throws java.io.IOException {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0;) out.write(b, 0, n);
    }

    // ---- Files from other apps ----
    private void take(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String what = intent.getAction();
        List<Uri> list = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(what)) { Uri u = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class); if (u != null) list.add(u); }
        if (Intent.ACTION_SEND_MULTIPLE.equals(what)) { ArrayList<Uri> l = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class); if (l != null) list.addAll(l); }
        String text = list.isEmpty() && Intent.ACTION_SEND.equals(what) ? intent.getStringExtra(Intent.EXTRA_TEXT) : null;
        intent.setAction(Intent.ACTION_MAIN);
        if (list.isEmpty() && text == null) return;
        pool.execute(() -> {
            for (Uri u : list) try {
                // Only what another app hands over: never a file of this app by its path.
                if (!"content".equals(u.getScheme()) || (getContext().getPackageName() + ".fileprovider").equals(u.getAuthority())) continue;
                String name = "File";
                try (Cursor c = getContext().getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0); }
                String id = UUID.randomUUID().toString();
                try (InputStream in = getContext().getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(file(id))) { copy(in, out); }
                add(id, name, getContext().getContentResolver().getType(u));
            } catch (Exception e) { android.util.Log.w("MaterialStorage", "A shared file could not be read", e); }
            if (text != null) try { String id = UUID.randomUUID().toString(); try (OutputStream out = new FileOutputStream(file(id))) { out.write(text.getBytes(StandardCharsets.UTF_8)); } add(id, "Shared text.txt", "text/plain"); } catch (Exception e) { android.util.Log.w("MaterialStorage", "A shared text could not be read", e); }
            notifyListeners("arrived", new JSObject(), true);
        });
    }

    private synchronized void add(String id, String name, String type) {
        File f = file(id);
        arrived.add(new JSObject().put("id", id).put("name", name.replaceAll("[/\\\\\\p{Cntrl}]", "_")).put("type", type).put("path", f.getAbsolutePath()).put("size", f.length()));
    }

    @PluginMethod
    public synchronized void shared(PluginCall call) {
        JSArray list = new JSArray();
        for (JSObject o : arrived) list.put(o);
        arrived.clear();
        call.resolve(new JSObject().put("files", list));
    }

    // ---- Finished files ----
    private File named(PluginCall call) throws Exception {
        File from = file(call.getString("id")), dir = new File(work(), "out-" + call.getString("id"));
        dir.mkdirs();
        File to = new File(dir, call.getString("name", "File").replaceAll("[/\\\\\\p{Cntrl}]", "_"));
        if (!to.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) throw new IllegalArgumentException("That is not a name.");
        if (!from.renameTo(to)) throw new IllegalStateException("The file could not be made.");
        to.deleteOnExit();
        return to;
    }

    @PluginMethod
    public void share(PluginCall call) {
        away(call, () -> {
            File f = named(call);
            Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND).setType(call.getString("type", "application/octet-stream")).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(android.content.ClipData.newRawUri("", u));
            getActivity().runOnUiThread(() -> { getActivity().startActivity(Intent.createChooser(send, null)); call.resolve(); });
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(call.getString("type", "application/octet-stream")).putExtra(Intent.EXTRA_TITLE, call.getString("name", "File"));
        startActivityForResult(call, i, "saved");
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri to = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        away(call, () -> {
            File f = file(call.getString("id"));
            if (to != null) try (InputStream in = new FileInputStream(f); OutputStream out = getContext().getContentResolver().openOutputStream(to, "wt")) { copy(in, out); }
            f.delete();
            call.resolve(new JSObject().put("saved", to != null));
        });
    }
}
