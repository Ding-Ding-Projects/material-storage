package dev.dingding.materialstorage;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(StoragePlugin.class);
        registerPlugin(WorkPlugin.class);
        registerPlugin(ProxmoxPlugin.class);
        registerPlugin(VaultPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        show(!getPreferences(MODE_PRIVATE).getBoolean("cover", COVERED));
    }

    /** Until the person chose, the files stay out of the list of open apps where that costs nothing: on Android 13 and newer. An older Android can only do it by making no pictures of the screen at all. */
    static final boolean COVERED = Build.VERSION.SDK_INT >= 33;

    /** What the person chose: a blank card in the list of open apps, or a picture of the files. */
    void cover(boolean on) {
        getPreferences(MODE_PRIVATE).edit().putBoolean("cover", on).apply();
        show(!on);
    }

    private void show(boolean files) {
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(files);
        else if (files) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
