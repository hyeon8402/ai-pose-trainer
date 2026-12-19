package io.github.hyeon8402.aipt;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Updates the app from inside it (web/js/app-update.js): downloads the newer APK from the
 * GitHub release into the app's cache, reporting "progress", then opens Android's own
 * "update this app?" screen. Android installs it only if it is signed with the same key.
 * The first time, Android asks to allow installing apps from AI PT ("canInstall" / "allowInstall").
 */
@CapacitorPlugin(name = "AppInstaller")
public class AppInstallerPlugin extends Plugin {

    private static final String HOST = "github.com";

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", canInstall());
        call.resolve(r);
    }

    /** Opens the settings page "install unknown apps → AI PT". */
    @PluginMethod
    public void allowInstall(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        // only the project's own releases, never an address from elsewhere
        if (url == null || !url.startsWith("https://" + HOST + "/hyeon8402/ai-pose-trainer/releases/download/")) {
            call.reject("이 앱의 GitHub 릴리스 주소가 아니에요", "BAD_URL");
            return;
        }
        if (!canInstall()) {
            call.reject("이 앱에서 설치 허용이 꺼져 있어요", "NOT_ALLOWED");
            return;
        }
        new Thread(() -> {
            File dir = new File(getContext().getCacheDir(), "updates");
            File out = new File(dir, "AI-PT.apk");
            try {
                dir.mkdirs();
                for (File f : dir.listFiles()) f.delete();
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong(), got = 0, lastSent = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        fo.write(buf, 0, n);
                        got += n;
                        if (got - lastSent > 256 * 1024) {
                            lastSent = got;
                            JSObject p = new JSObject();
                            p.put("received", got);
                            p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                if (total > 0 && got != total) throw new Exception("다운로드가 중간에 끊겼어요");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                JSObject r = new JSObject();
                r.put("bytes", got);
                call.resolve(r);
            } catch (Exception e) {
                out.delete();
                call.reject(e.getMessage() == null ? "다운로드 실패" : e.getMessage(), "DOWNLOAD");
            }
        }).start();
    }
}
