package dev.dingding.materialstorage;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The page says here how far its work is. {@link #now} is the one place for everything that shows it outside of the page. */
@CapacitorPlugin(name = "Work")
public class WorkPlugin extends Plugin {

    static final class Standing {
        final String state, title, line, pause;
        final int in, left;
        final double share;

        Standing(PluginCall c) {
            state = c.getString("state", "done");
            title = c.getString("title", "Material Storage");
            line = c.getString("line", "");
            pause = c.getString("stop", "Pause");
            in = c.getInt("in", 0);
            left = c.getInt("left", 0);
            share = Math.min(1, Math.max(0, c.getDouble("share", 0.0)));
        }

        boolean going() {
            return state.equals("going") || state.equals("waiting");
        }
    }

    static volatile Standing now;
    private static volatile WorkPlugin here;
    private long since, last, began;
    private int from;
    private boolean on, out, cut, asked;
    private JSObject told;

    @Override
    public void load() {
        here = this;
    }

    /** A service may only begin while the app is on the screen, so it begins once the work takes longer than a moment, or on leaving. */
    private synchronized void begin() {
        if (on || cut || now == null || !now.going()) return;
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), WorkService.class));
            on = true;
        } catch (RuntimeException e) {
            Log.w("Material Storage", "The work could not go on outside of the app.", e);
        }
        // Without this the work goes on as well, only nothing shows it.
        if (!asked && !out && Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            asked = true;
            getActivity().requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7);
        }
    }

    private synchronized void end() {
        if (on) getContext().stopService(new Intent(getContext(), WorkService.class));
        on = false;
        cut = false;
    }

    private final android.os.Handler display = new android.os.Handler(android.os.Looper.getMainLooper());
    private boolean ownsDisplay;
    private final Runnable releaseDisplay = () -> keepDisplay(false);

    private void keepDisplay(boolean enabled) {
        display.removeCallbacks(releaseDisplay);
        if (getActivity() == null) return;
        android.view.Window window = getActivity().getWindow();
        int flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        if (enabled && window.getDecorView().hasWindowFocus()) {
            if ((window.getAttributes().flags & flag) == 0) {
                window.addFlags(flag);
                ownsDisplay = true;
            }
            if (ownsDisplay) display.postDelayed(releaseDisplay, 35000);
        } else if (ownsDisplay) {
            window.clearFlags(flag);
            ownsDisplay = false;
        }
    }

    @PluginMethod
    public void tell(PluginCall call) {
        Standing s = new Standing(call);
        boolean screen = s.state.equals("going") && Boolean.TRUE.equals(call.getBoolean("screen", false));
        display.post(() -> keepDisplay(screen));
        boolean was = now != null && now.going();
        now = s;
        if (s.going()) {
            long t = System.currentTimeMillis();
            if (!was) began = t;
            if (out) last = t;
            else if (!on && t - began > 3000) begin();
            // Said again to the service as well, which keeps the phone awake for as long as numbers come.
            if (on) try { getContext().startService(new Intent(getContext(), WorkService.class)); } catch (RuntimeException e) { WorkService.show(getContext()); }
        } else end();
        call.resolve(new JSObject().put("long", true));
    }

    @Override
    protected void handleOnPause() {
        keepDisplay(false);
        begin();
    }

    @Override
    protected void handleOnStop() {
        if (now == null || !now.going()) return;
        out = true;
        since = last = System.currentTimeMillis();
        from = now.in;
    }

    @Override
    protected void handleOnStart() {
        if (!out) return;
        out = false;
        long t = System.currentTimeMillis();
        told = new JSObject().put("seconds", (last - since) / 1000).put("away", (t - since) / 1000).put("files", Math.max(0, now.in - from)).put("cut", cut);
        cut = false;
    }

    @PluginMethod
    public void away(PluginCall call) {
        JSObject o = told;
        told = null;
        call.resolve(o == null ? new JSObject() : o);
    }

    static void pause() {
        WorkPlugin p = here;
        if (p != null) p.notifyListeners("pause", new JSObject());
    }

    static void cut() {
        WorkPlugin p = here;
        if (p != null) { p.cut = true; p.on = false; }
    }
}
