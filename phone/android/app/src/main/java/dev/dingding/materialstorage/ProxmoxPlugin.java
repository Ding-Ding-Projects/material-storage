package dev.dingding.materialstorage;

import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Hands the checked connections of PinnedLines to the page. What stands in the way comes back as a word, not as an error. */
@CapacitorPlugin(name = "Proxmox")
public class ProxmoxPlugin extends Plugin {

    private final PinnedLines lines = new PinnedLines();
    private final ExecutorService pool = Executors.newCachedThreadPool();

    private interface Work {
        JSObject run() throws Exception;
    }

    private void away(PluginCall call, Work work) {
        pool.execute(() -> {
            try {
                call.resolve(work.run());
            } catch (Exception e) {
                call.resolve(new JSObject().put("trouble", "lost").put("why", e.getMessage()));
            }
        });
    }

    private static JSObject told(PinnedLines.Seen s) {
        return new JSObject().put("line", s.line).put("trouble", s.trouble).put("why", s.why).put("pin", s.pin).put("der", s.der == null ? null : Base64.encodeToString(s.der, Base64.NO_WRAP)).put("trusted", s.trusted);
    }

    @PluginMethod
    public void look(PluginCall call) {
        away(call, () -> told(lines.look(call.getString("host", ""), call.getInt("port", 0))));
    }

    @PluginMethod
    public void dial(PluginCall call) {
        away(call, () -> told(lines.dial(call.getString("host", ""), call.getInt("port", 0), call.getString("pin"))));
    }

    @PluginMethod
    public void plain(PluginCall call) {
        away(call, () -> told(lines.plain(call.getString("host", ""), call.getInt("port", 0))));
    }

    @PluginMethod
    public void finish(PluginCall call) {
        away(call, () -> {
            lines.finish(call.getString("line", ""));
            return new JSObject();
        });
    }

    @PluginMethod
    public void door(PluginCall call) {
        away(call, () -> {
            PinnedLines.Seen s = lines.door(call.getString("host", "127.0.0.1"), call.getInt("port", 0));
            return told(s).put("port", s.port);
        });
    }

    @PluginMethod
    public void came(PluginCall call) {
        away(call, () -> new JSObject().put("line", lines.came(call.getString("line", ""))));
    }

    @PluginMethod
    public void read(PluginCall call) {
        away(call, () -> {
            byte[] b = lines.read(call.getString("line", ""));
            return b == null ? new JSObject().put("end", true) : new JSObject().put("data", Base64.encodeToString(b, Base64.NO_WRAP));
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        away(call, () -> {
            lines.write(call.getString("line", ""), Base64.decode(call.getString("data", ""), Base64.NO_WRAP));
            return new JSObject();
        });
    }

    @PluginMethod
    public void shut(PluginCall call) {
        away(call, () -> {
            lines.shut(call.getString("line", ""));
            return new JSObject();
        });
    }

    /** A page that starts anew knows nothing of the connections of the one before. */
    @PluginMethod
    public void clear(PluginCall call) {
        away(call, () -> {
            lines.shutAll();
            return new JSObject();
        });
    }

    @PluginMethod
    public void find(PluginCall call) {
        away(call, () -> new JSObject().put("hosts", new JSArray(lines.find(call.getInt("port", 8006)))));
    }

    @Override
    protected void handleOnDestroy() {
        pool.execute(lines::shutAll);
    }
}
