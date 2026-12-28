package io.github.hyeon8402.aipt;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.annotation.RequiresApi;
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
 * Puts what the app made where the phone keeps such files, through MediaStore (no storage
 * permission is needed on Android 10 and newer):
 *   saveVideo  recordings → the gallery, album "AI PT" (Movies/AI PT)
 *   saveFile   a PNG or JPEG → the gallery, album "AI PT" (Pictures/AI PT);
 *              a PDF → the Download folder
 * The web side first writes the file into the app's cache
 * (Filesystem plugin) and passes its path; only files in the app's own cache are taken.
 * On Android 8-9 it answers UNSUPPORTED and the web side uses the share sheet instead.
 */
@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {

    private static final String ALBUM = "AI PT";

    @PluginMethod
    public void saveVideo(PluginCall call) {
        String mime = call.getString("mime", "video/mp4");
        if (!mime.startsWith("video/")) {
            call.reject("영상 파일만 저장해요", "BAD_TYPE");
            return;
        }
        save(call, mime, "workout.mp4", Environment.DIRECTORY_MOVIES + File.separator + ALBUM);
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String mime = call.getString("mime", "");
        if (mime.equals("image/png") || mime.equals("image/jpeg")) {
            save(call, mime, "AI-PT.png", Environment.DIRECTORY_PICTURES + File.separator + ALBUM);
        } else if (mime.equals("application/pdf")) {
            save(call, mime, "AI-PT.pdf", Environment.DIRECTORY_DOWNLOADS);
        } else {
            call.reject("그림과 PDF만 저장해요", "BAD_TYPE");
        }
    }

    private void save(PluginCall call, final String type, String otherName, final String folder) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("이 안드로이드 버전은 바로 저장을 지원하지 않아요", "UNSUPPORTED");
            return;
        }
        String path = call.getString("path");
        String name = call.getString("name", otherName);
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
        final String fileName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        new Thread(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            Uri item = null;
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                v.put(MediaStore.MediaColumns.MIME_TYPE, type);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, folder);
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                item = resolver.insert(collection(type), v);
                if (item == null) throw new Exception("폰에 자리를 만들지 못했어요");
                try (InputStream in = new FileInputStream(src); OutputStream out = resolver.openOutputStream(item)) {
                    if (out == null) throw new Exception("폰에 쓰지 못했어요");
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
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
                call.reject(e.getMessage() == null ? "폰에 저장하지 못했어요" : e.getMessage(), "FAILED");
            }
        }).start();
    }

    /** Only called on Android 10 and newer (save() has checked). */
    @RequiresApi(Build.VERSION_CODES.Q)
    private static Uri collection(String type) {
        String volume = MediaStore.VOLUME_EXTERNAL_PRIMARY;
        if (type.startsWith("video/")) return MediaStore.Video.Media.getContentUri(volume);
        if (type.startsWith("image/")) return MediaStore.Images.Media.getContentUri(volume);
        return MediaStore.Downloads.getContentUri(volume);
    }
}
