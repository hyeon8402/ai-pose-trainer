package io.github.hyeon8402.aipt;

import android.content.res.AssetManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The body tracking (MediaPipe) without internet, for web/js/pose-files.js.
 *
 * The library and the "full" model are inside the APK (assets/pose, put there by
 * scripts/pose-files.mjs). The WebView can't read them there once it shows the newer screens
 * downloaded from GitHub Pages (those are served from another folder), so they are copied once
 * into files/pose/<id>, which the WebView can always read. "heavy" is too big for the APK: it
 * is downloaded once, checked (size and SHA-256) and kept in files/pose/extra.
 * files/pose is left out of Android's backup (res/xml), which has a 25 MB limit.
 */
@CapacitorPlugin(name = "PoseFiles")
public class PoseFilesPlugin extends Plugin {

    private static final String ASSETS = "pose";
    private static final Object LOCK = new Object();

    private File root() {
        return new File(getContext().getFilesDir(), "pose");
    }

    private JSONObject list() throws Exception {
        try (InputStream in = getContext().getAssets().open(ASSETS + "/files.json")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            copy(in, out, null, null, 0);
            return new JSONObject(out.toString("UTF-8"));
        }
    }

    private File extra(JSONObject heavy) throws Exception {
        return new File(new File(root(), "extra"), heavy.getString("sha256").substring(0, 12) + "_" + heavy.getString("name"));
    }

    /** → { version, dir, heavy: path or "" }: copies the files out of the APK the first time. */
    @PluginMethod
    public void prepare(PluginCall call) {
        new Thread(() -> {
            try {
                JSONObject list = list();
                File dir = new File(root(), list.getString("id"));
                synchronized (LOCK) {
                    JSONArray files = list.getJSONArray("files");
                    AssetManager assets = getContext().getAssets();
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject f = files.getJSONObject(i);
                        File to = new File(dir, f.getString("name"));
                        if (to.length() == f.getLong("size")) continue;
                        try (InputStream in = assets.open(ASSETS + "/" + f.getString("name"))) {
                            store(in, to, f.getLong("size"), f.getString("sha256"), false);
                        }
                    }
                    // files of an older app version
                    File[] all = root().listFiles();
                    if (all != null) for (File d : all) if (!d.getName().equals(dir.getName()) && !d.getName().equals("extra")) delete(d);
                }
                JSONObject heavy = list.getJSONObject("heavy");
                File h = extra(heavy);
                JSObject r = new JSObject();
                r.put("version", list.getString("version"));
                r.put("dir", dir.getAbsolutePath());
                r.put("heavy", h.length() == heavy.getLong("size") ? h.getAbsolutePath() : "");
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "AI 모델 준비 실패" : e.getMessage(), "PREPARE");
            }
        }).start();
    }

    /** → { path }: the "heavy" model, downloaded the first time ("progress": received, total). */
    @PluginMethod
    public void heavy(PluginCall call) {
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                JSONObject f = list().getJSONObject("heavy"); // the address is in the APK, never from the page
                File to = extra(f);
                synchronized (LOCK) {
                    if (to.length() != f.getLong("size")) {
                        c = (HttpURLConnection) new URL(f.getString("url")).openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(30000);
                        if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
                        delete(to.getParentFile()); // an older version, or a part of a download
                        try (InputStream in = c.getInputStream()) {
                            store(in, to, f.getLong("size"), f.getString("sha256"), true);
                        }
                    }
                }
                JSObject r = new JSObject();
                r.put("path", to.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "모델을 받지 못했어요" : e.getMessage(), "DOWNLOAD");
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    /** Written beside its place first and moved there only when complete, so a cut-off copy is never used. */
    private void store(InputStream in, File to, long size, String sha256, boolean tell) throws Exception {
        File dir = to.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("폴더를 만들지 못했어요");
        File part = new File(dir, to.getName() + ".part");
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            try (FileOutputStream out = new FileOutputStream(part)) {
                copy(in, out, sha, tell ? this : null, size);
                out.getFD().sync();
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : sha.digest()) hex.append(String.format("%02x", b));
            if (part.length() != size || !hex.toString().equals(sha256)) throw new IOException("받은 파일이 온전하지 않아요: " + to.getName());
            to.delete();
            if (!part.renameTo(to)) throw new IOException("저장하지 못했어요: " + to.getName());
        } finally {
            part.delete();
        }
    }

    private static void copy(InputStream in, OutputStream out, MessageDigest sha, PoseFilesPlugin tell, long total) throws IOException {
        byte[] buf = new byte[64 * 1024];
        long got = 0;
        long sent = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (sha != null) sha.update(buf, 0, n);
            got += n;
            if (tell != null && got - sent > 512 * 1024) {
                sent = got;
                JSObject p = new JSObject();
                p.put("received", got);
                p.put("total", total);
                tell.notifyListeners("progress", p);
            }
        }
    }

    private static void delete(File f) {
        File[] inside = f.listFiles();
        if (inside != null) for (File x : inside) delete(x);
        f.delete();
    }
}
