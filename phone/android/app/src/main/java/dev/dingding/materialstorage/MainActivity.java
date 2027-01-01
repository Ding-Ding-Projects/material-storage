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
        registerPlugin(WorkPlugin.class);
        registerPlugin(ProxmoxPlugin.class);
        registerPlugin(VaultPlugin.class);
        registerPlugin(WorkPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The list of open apps shows a blank card instead of the files.
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}
