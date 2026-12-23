package com.nova.afk;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {
    @CapacitorPlugin(name = "NovaNotify")
    public static class NotifyPlugin extends Plugin {
        @PluginMethod
        public void set(PluginCall call) {
            KeepAliveService.update(getContext(), call.getString("text", ""));
            call.resolve();
        }
    }

    @Override
    public void onCreate(Bundle state) {
        registerPlugin(NotifyPlugin.class);
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        Intent i = new Intent(this, KeepAliveService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
    }
}
