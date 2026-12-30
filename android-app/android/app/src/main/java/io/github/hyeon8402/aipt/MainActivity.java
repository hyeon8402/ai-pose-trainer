package io.github.hyeon8402.aipt;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

/**
 * The app screens come from the app itself (bundled, or the newer copy web/js/app-update.js
 * downloaded from GitHub Pages), so they open without internet. Things fetched from the web
 * (Gemini pictures) use the WebView cache: with no network it is allowed to serve old copies.
 * The camera's pose models are on the phone: PoseFilesPlugin.
 */
public class MainActivity extends BridgeActivity {

    private ConnectivityManager.NetworkCallback netCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppInstallerPlugin.class);
        registerPlugin(MediaSaverPlugin.class);
        registerPlugin(PoseFilesPlugin.class);
        registerPlugin(RestAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        updateCacheMode(cm);
        netCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                runOnUiThread(() -> updateCacheMode(cm));
            }

            @Override
            public void onLost(Network network) {
                runOnUiThread(() -> updateCacheMode(cm));
            }
        };
        try {
            cm.registerDefaultNetworkCallback(netCallback);
        } catch (Exception ignored) {}
    }

    private void updateCacheMode(ConnectivityManager cm) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        boolean online = false;
        try {
            Network n = cm.getActiveNetwork();
            NetworkCapabilities caps = n == null ? null : cm.getNetworkCapabilities(n);
            online = caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception ignored) {}
        getBridge().getWebView().getSettings().setCacheMode(online ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK);
    }

    @Override
    public void onDestroy() {
        try {
            ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCallback);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
