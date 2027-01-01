package dev.dingding.materialstorage;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Runs the connection of the Android app on a computer, for core/test/proxmox.test.mjs: one line of JSON in, one out. */
public final class Try {
    private static String word(String json, String name) {
        Matcher m = Pattern.compile("\"" + name + "\":(?:\"([^\"]*)\"|(-?\\d+))").matcher(json);
        return m.find() ? m.group(1) != null ? m.group(1) : m.group(2) : null;
    }

    private static synchronized void say(String n, String rest) {
        System.out.println("{\"n\":" + n + rest + "}");
        System.out.flush();
    }

    private static String text(String name, String v) {
        return v == null ? "" : ",\"" + name + "\":\"" + v.replace("\\", "\\\\").replace("\"", "\\\"").replaceAll("\\s+", " ") + "\"";
    }

    private static String seen(PinnedLines.Seen s) {
        return text("line", s.line) + text("trouble", s.trouble) + text("why", s.why) + text("pin", s.pin) + text("der", s.der == null ? null : Base64.getEncoder().encodeToString(s.der)) + ",\"trusted\":" + s.trusted;
    }

    public static void main(String[] a) throws Exception {
        PinnedLines lines = new PinnedLines();
        ExecutorService pool = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; });
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
        for (String l; (l = in.readLine()) != null;) {
            String j = l, n = word(j, "n"), op = word(j, "op"), line = word(j, "line");
            pool.execute(() -> {
                try {
                    switch (op) {
                        case "pve.look": say(n, seen(lines.look(word(j, "host"), Integer.parseInt(word(j, "port"))))); break;
                        case "pve.dial": say(n, seen(lines.dial(word(j, "host"), Integer.parseInt(word(j, "port")), word(j, "pin")))); break;
                        case "pve.read": { byte[] b = lines.read(line); say(n, b == null ? ",\"end\":true" : text("data", Base64.getEncoder().encodeToString(b))); break; }
                        case "pve.write": lines.write(line, Base64.getDecoder().decode(word(j, "data"))); say(n, ""); break;
                        case "pve.find": { List<String> h = lines.find(Integer.parseInt(word(j, "port"))); say(n, ",\"hosts\":[" + (h.isEmpty() ? "" : "\"" + String.join("\",\"", h) + "\"") + "]"); break; }
                        case "pve.plain": say(n, seen(lines.plain(word(j, "host"), Integer.parseInt(word(j, "port"))))); break;
                        case "pve.door": { PinnedLines.Seen d = lines.door(word(j, "host"), Integer.parseInt(word(j, "port"))); say(n, seen(d) + ",\"port\":" + d.port); break; }
                        case "pve.came": say(n, text("line", lines.came(line))); break;
                        case "pve.finish": lines.finish(line); say(n, ""); break;
                        case "pve.clear": lines.shutAll(); say(n, ""); break;
                        default: lines.shut(line); say(n, "");
                    }
                } catch (Exception e) {
                    say(n, text("trouble", "lost") + text("why", e.getMessage()));
                }
            });
        }
    }
}
