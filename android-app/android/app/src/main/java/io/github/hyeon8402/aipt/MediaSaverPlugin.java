package io.github.hyeon8402.aipt;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Puts a video the app made (camera recording, "뼈대 영상 저장") into the phone's gallery,
 * album "AI PT" (Movies/AI PT), through MediaStore: no storage permission is needed on
 * Android 10 and newer. The web side first writes the video into the app's cache
 * (Filesystem plugin) and passes its path; only files in the app's own cache are taken.
 * On Android 8-9 it answers UNSUPPORTED and the web side uses the share sheet instead.
 */
@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {

    private static final String ALBUM = "AI PT";

    @PluginMethod
    public void saveVideo(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("이 안드로이드 버전은 갤러리 바로 저장을 지원하지 않아요", "UNSUPPORTED");
            return;
        }
        String path = call.getString("path");
        String name = call.getString("name", "workout.mp4");
        String mime = call.getString("mime", "video/mp4");
        if (path == null) {
            call.reject("저장할 파일이 없어요", "NO_FILE");
            return;
        }
        if (path.startsWith("file:")) path = Uri.parse(path).getPath();
        final File src = new File(path);
        try {
            String cache = getContext().getCacheDir().getCanonicalPath() + File.separator;
            if (!src.getCanonicalPath().startsWith(cache) || !src.isFile()) {
                call.reject("앱 임시 폴더의 파일만 저장할 수 있어요", "BAD_PATH");
                return;
            }
        } catch (Exception e) {
            call.reject("파일을 찾지 못했어요", "BAD_PATH");
            return;
        }
        if (!mime.startsWith("video/")) {
            call.reject("영상 파일만 저장해요", "BAD_TYPE");
            return;
        }
        final String fileName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        final String type = mime;
        new Thread(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            Uri item = null;
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Video.Media.DISPLAY_NAME, fileName);
                v.put(MediaStore.Video.Media.MIME_TYPE, type);
                v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + File.separator + ALBUM);
                v.put(MediaStore.Video.Media.IS_PENDING, 1);
                item = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                if (item == null) throw new Exception("갤러리에 자리를 만들지 못했어요");
                try (InputStream in = new FileInputStream(src); OutputStream out = resolver.openOutputStream(item)) {
                    if (out == null) throw new Exception("갤러리에 쓰지 못했어요");
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Video.Media.IS_PENDING, 0);
                resolver.update(item, done, null, null);
                JSObject r = new JSObject();
                r.put("uri", item.toString());
                r.put("album", ALBUM);
                call.resolve(r);
            } catch (Exception e) {
                if (item != null) {
                    try {
                        resolver.delete(item, null, null);
                    } catch (Exception ignored) {}
                }
                call.reject(e.getMessage() == null ? "갤러리에 저장하지 못했어요" : e.getMessage(), "FAILED");
            }
        }).start();
    }
}
