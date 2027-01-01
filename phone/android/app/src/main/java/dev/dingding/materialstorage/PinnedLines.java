package dev.dingding.materialstorage;

import java.io.IOException;
import java.io.InputStream;
import java.net.BindException;
import java.net.ConnectException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.NoRouteToHostException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Connections to a server of a person's own, whose certificate nobody official vouches for. Checking is never switched
 * off: a certificate is either one the phone trusts for that name, or exactly the one the person looked at and agreed to.
 * It is compared while the connection is being set up, so not one byte of the app reaches anything else. Plain
 * connections are only for SSH, which locks itself and compares the key of the server on its own. Nothing here
 * belongs to Android, so the same code is tried on a computer.
 */
final class PinnedLines {

    /** What a server showed, or what stood in the way. */
    static final class Seen {
        String line, trouble, why, pin;
        byte[] der;
        boolean trusted;
        int port;
    }

    private final Map<String, Socket> lines = new ConcurrentHashMap<>();
    private final Map<String, ServerSocket> doors = new ConcurrentHashMap<>();
    private final AtomicInteger next = new AtomicInteger();

    /** Takes note of the certificate. Without a pin only what the phone trusts goes on; `looking` ends before anything is said. */
    private static final class Judge implements X509TrustManager {
        final String pin;
        final boolean looking;
        final Seen seen = new Seen();

        Judge(String pin, boolean looking) {
            this.pin = pin;
            this.looking = looking;
        }

        @Override
        public void checkServerTrusted(X509Certificate[] chain, String how) throws CertificateException {
            if (chain == null || chain.length == 0) throw new CertificateException("There is no certificate.");
            seen.der = chain[0].getEncoded();
            seen.pin = print(seen.der);
            try {
                system().checkServerTrusted(chain, how);
                seen.trusted = true;
            } catch (CertificateException e) {
                seen.trusted = false;
            }
            if (!looking && (pin != null ? !pin.equals(seen.pin) : !seen.trusted)) throw new CertificateException("This is another certificate.");
        }

        @Override
        public void checkClientTrusted(X509Certificate[] chain, String how) throws CertificateException {
            throw new CertificateException("Nobody signs in here.");
        }

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }

    private static X509TrustManager system() throws CertificateException {
        try {
            TrustManagerFactory f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            f.init((KeyStore) null);
            for (TrustManager t : f.getTrustManagers()) if (t instanceof X509TrustManager) return (X509TrustManager) t;
        } catch (java.security.GeneralSecurityException e) {
            throw new CertificateException(e);
        }
        throw new CertificateException("The phone has no list of its own.");
    }

    static String print(byte[] der) throws CertificateException {
        try {
            StringBuilder s = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(der)) s.append(s.length() == 0 ? "" : ":").append(String.format("%02X", b));
            return s.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new CertificateException(e);
        }
    }

    private static String trouble(Exception e) {
        if (e instanceof UnknownHostException) return "name";
        if (e instanceof SocketTimeoutException) return "timeout";
        if (e instanceof NoRouteToHostException) return "unreachable";
        if (e instanceof BindException) return String.valueOf(e.getMessage()).matches("(?is).*(EACCES|permission).*") ? "rights" : "used";
        if (e instanceof ConnectException) return String.valueOf(e.getMessage()).matches("(?is).*(ETIMEDOUT|timed out).*") ? "timeout" : String.valueOf(e.getMessage()).matches("(?is).*(ENETUNREACH|EHOSTUNREACH|unreachable).*") ? "unreachable" : "refused";
        return e instanceof SSLException ? "tls" : "lost";
    }

    private SSLSocket open(String host, int port, Judge judge) throws Exception {
        Socket plain = new Socket();
        try {
            plain.connect(new InetSocketAddress(InetAddress.getByName(host), port), 15_000);
            plain.setTcpNoDelay(true);
            plain.setSoTimeout(15_000);
            SSLContext c = SSLContext.getInstance("TLS");
            c.init(null, new TrustManager[] { judge }, null);
            SSLSocket s = (SSLSocket) c.getSocketFactory().createSocket(plain, host, port, true);
            List<String> ways = new ArrayList<>();
            for (String w : s.getSupportedProtocols()) if (w.equals("TLSv1.2") || w.equals("TLSv1.3")) ways.add(w);
            s.setEnabledProtocols(ways.toArray(new String[0]));
            s.startHandshake();
            // What the phone trusts has to be for this name as well.
            if (judge.seen.trusted && !named(judge.seen, host)) judge.seen.trusted = false;
            if (!judge.looking && judge.pin == null && !judge.seen.trusted) throw new SSLException("This is another certificate.");
            s.setSoTimeout(0);
            return s;
        } catch (Exception e) {
            try { plain.close(); } catch (IOException x) { /* it is closed already */ }
            throw e;
        }
    }

    /** Whether a certificate is for this name or address. */
    private static boolean named(Seen seen, String host) {
        try {
            X509Certificate c = (X509Certificate) java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(new java.io.ByteArrayInputStream(seen.der));
            if (c.getSubjectAlternativeNames() == null) return false;
            for (List<?> n : c.getSubjectAlternativeNames()) {
                String name = String.valueOf(n.get(1));
                if (((Integer) n.get(0)) == 7 ? name.equals(host) : ((Integer) n.get(0)) == 2 && (name.equalsIgnoreCase(host) || (name.startsWith("*.") && host.indexOf('.') > 0 && host.substring(host.indexOf('.')).equalsIgnoreCase(name.substring(1))))) return true;
            }
        } catch (CertificateException e) { /* then it is not for this name */ }
        return false;
    }

    /** Reads the certificate. Nothing is sent. */
    Seen look(String host, int port) {
        Judge judge = new Judge(null, true);
        try {
            open(host, port, judge).close();
        } catch (Exception e) {
            if (judge.seen.der == null) { judge.seen.trouble = trouble(e); judge.seen.why = e.getMessage(); }
        }
        return judge.seen;
    }

    /** A connection that is certainly the right one. */
    Seen dial(String host, int port, String pin) {
        Judge judge = new Judge(pin, false);
        try {
            SSLSocket s = open(host, port, judge);
            judge.seen.line = "line-" + next.incrementAndGet();
            lines.put(judge.seen.line, s);
        } catch (Exception e) {
            boolean other = judge.seen.der != null && (pin != null ? !pin.equals(judge.seen.pin) : !judge.seen.trusted);
            judge.seen.trouble = other ? "certificate" : trouble(e);
            judge.seen.why = e.getMessage();
        }
        return judge.seen;
    }

    private String keep(Socket s) {
        String line = "line-" + next.incrementAndGet();
        lines.put(line, s);
        return line;
    }

    /** A connection for what locks itself. */
    Seen plain(String host, int port) {
        Seen seen = new Seen();
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(InetAddress.getByName(host), port), 15_000);
            s.setTcpNoDelay(true);
            seen.line = keep(s);
        } catch (Exception e) {
            try { s.close(); } catch (IOException x) { /* it is closed already */ }
            seen.trouble = trouble(e);
            seen.why = e.getMessage();
        }
        return seen;
    }

    /** Says that nothing more comes from here. */
    void finish(String line) throws IOException {
        Socket s = lines.get(line);
        if (s != null && !(s instanceof SSLSocket)) s.shutdownOutput();
    }

    /** A port of this phone. */
    Seen door(String host, int port) {
        Seen seen = new Seen();
        try {
            ServerSocket s = new ServerSocket();
            try {
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(InetAddress.getByName(host), port));
            } catch (IOException e) {
                s.close();
                throw e;
            }
            seen.line = "door-" + next.incrementAndGet();
            seen.port = s.getLocalPort();
            doors.put(seen.line, s);
        } catch (Exception e) {
            seen.trouble = trouble(e);
            seen.why = e.getMessage();
        }
        return seen;
    }

    /** Waits for somebody at a door. Null once it is closed. */
    String came(String door) {
        ServerSocket s = doors.get(door);
        if (s == null) return null;
        try {
            Socket c = s.accept();
            c.setTcpNoDelay(true);
            return keep(c);
        } catch (IOException e) {
            shut(door);
            return null;
        }
    }

    /** Waits for bytes. Null is the end. */
    byte[] read(String line) throws IOException {
        Socket s = lines.get(line);
        if (s == null) return null;
        byte[] b = new byte[1 << 17];
        InputStream in = s.getInputStream();
        int n;
        try {
            n = in.read(b);
        } catch (IOException e) {
            if (!lines.containsKey(line)) return null;
            shut(line);
            throw e;
        }
        // The other side of a plain one may have said all it has and still listen.
        if (n < 0) { if (s instanceof SSLSocket) shut(line); return null; }
        return Arrays.copyOf(b, n);
    }

    void write(String line, byte[] data) throws IOException {
        Socket s = lines.get(line);
        if (s == null) throw new IOException("The connection is closed.");
        synchronized (s) { s.getOutputStream().write(data); s.getOutputStream().flush(); }
    }

    void shut(String line) {
        Socket s = line == null ? null : lines.remove(line);
        if (s != null) try { s.close(); } catch (IOException e) { /* it is closed already */ }
        ServerSocket d = line == null ? null : doors.remove(line);
        if (d != null) try { d.close(); } catch (IOException e) { /* it is closed already */ }
    }

    void shutAll() {
        for (String door : new ArrayList<>(doors.keySet())) shut(door);
        for (String line : new ArrayList<>(lines.keySet())) shut(line);
    }

    /** Servers in the same home network. Only asked for by a person, and only whether the one port answers. */
    List<String> find(int port) throws Exception {
        Set<String> near = new LinkedHashSet<>();
        for (NetworkInterface i : Collections.list(NetworkInterface.getNetworkInterfaces())) if (i.isUp() && !i.isLoopback()) for (InetAddress a : Collections.list(i.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress()) near.add(a.getHostAddress().replaceAll("\\d+$", ""));
        List<String> found = Collections.synchronizedList(new ArrayList<>());
        ExecutorService pool = Executors.newFixedThreadPool(48);
        int nets = 0;
        for (String net : near) if (nets++ < 3) for (int i = 1; i < 255; i++) { String host = net + i; pool.execute(() -> { try (Socket s = new Socket()) { s.connect(new InetSocketAddress(host, port), 700); found.add(host); } catch (IOException e) { /* nobody is there */ } }); }
        pool.shutdown();
        pool.awaitTermination(20, TimeUnit.SECONDS);
        return new ArrayList<>(found);
    }
}
