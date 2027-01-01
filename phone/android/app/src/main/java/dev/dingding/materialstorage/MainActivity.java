package dev.dingding.materialstorage;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(StoragePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The list of open apps shows a blank card instead of the files.
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        else cover(getPreferences(MODE_PRIVATE).getBoolean("cover", false));
    }

    /** An older Android can only keep the files out of that list by making no pictures of the screen at all. */
    void cover(boolean on) {
        getPreferences(MODE_PRIVATE).edit().putBoolean("cover", on).apply();
        if (android.os.Build.VERSION.SDK_INT >= 33) return;
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
