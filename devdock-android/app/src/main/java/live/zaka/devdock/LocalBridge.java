package live.zaka.devdock;

import android.app.ActivityManager;
import android.content.Context;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 本地模型桥：暴露给 WebView 的 window.DevDockLocal。
 * 模型 Ornith-1.5-9B-uncensored.Q4_K_M.gguf（5.63GB）首次使用下载到 App 私有目录，
 * 支持断点续传（Range）+ 镜像回退；推理走 llama.cpp JNI 流式回调。
 */
public class LocalBridge {
    private final Context ctx;
    private final WebView web;
    private volatile boolean downloading = false;
    private volatile boolean cancelDownload = false;
    private volatile long downloadedBytes = 0;
    private volatile long totalBytes = 5630000000L;
    private volatile String lastError = "";
    private volatile long handle = 0;
    private volatile int loadedCtx = 0;
    private Thread downloadThread;
    private Thread chatThread;

    public LocalBridge(Context ctx, WebView web) {
        this.ctx = ctx.getApplicationContext();
        this.web = web;
    }

    private File modelFile() {
        File dir = new File(ctx.getFilesDir(), "models");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, "Ornith-1.5-9B-uncensored.Q4_K_M.gguf");
    }

    private File partFile() {
        return new File(modelFile().getAbsolutePath() + ".part");
    }

    private boolean isDownloaded() {
        File f = modelFile();
        // 允许与标称大小有 1% 误差（5.63GB 为约数），过小视为残文件
        return f.exists() && f.length() > totalBytes * 0.99;
    }

    @JavascriptInterface
    public String getState() {
        try {
            JSONObject o = new JSONObject();
            ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            if (am != null) am.getMemoryInfo(mi);
            long done = downloading || partFile().exists() ? partFile().length() : modelFile().length();
            o.put("available", true);
            o.put("downloaded", isDownloaded());
            o.put("downloading", downloading);
            o.put("downloadedBytes", done);
            o.put("totalBytes", totalBytes);
            o.put("progress", totalBytes > 0 ? Math.min(100.0, done * 100.0 / totalBytes) : 0);
            o.put("totalRamGb", mi.totalMem / 1073741824.0);
            o.put("loaded", handle != 0);
            if (!lastError.isEmpty()) o.put("error", lastError);
            return o.toString();
        } catch (Exception e) {
            return "{\"available\":true,\"downloaded\":false,\"downloading\":false,\"progress\":0,\"totalRamGb\":0,\"loaded\":false}";
        }
    }

    @JavascriptInterface
    public void downloadModel(String url, String mirrorUrl, String fileName, double expectedBytes) {
        if (downloading || isDownloaded()) return;
        if (expectedBytes > 0) totalBytes = (long) expectedBytes;
        cancelDownload = false;
        lastError = "";
        downloading = true;
        downloadThread = new Thread(() -> {
            boolean ok = downloadFrom(url);
            if (!ok && !cancelDownload) ok = downloadFrom(mirrorUrl); // 主源失败切 hf-mirror 续传
            downloading = false;
            if (ok) {
                File part = partFile();
                if (part.length() > totalBytes * 0.99) {
                    //noinspection ResultOfMethodCallIgnored
                    part.renameTo(modelFile());
                } else {
                    lastError = "下载文件不完整，可再次点击续传";
                }
            }
        }, "devdock-model-download");
        downloadThread.start();
    }

    private boolean downloadFrom(String url) {
        HttpURLConnection conn = null;
        try {
            long have = partFile().exists() ? partFile().length() : 0;
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setInstanceFollowRedirects(true);
            if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
            int code = conn.getResponseCode();
            boolean append = code == 206;
            if (code != 200 && code != 206) {
                lastError = "下载失败 HTTP " + code;
                return false;
            }
            if (!append) have = 0;
            long len = conn.getContentLengthLong();
            if (len > 0) totalBytes = have + len;
            try (InputStream in = conn.getInputStream();
                 FileOutputStream out = new FileOutputStream(partFile(), append)) {
                byte[] buf = new byte[1 << 18];
                int n;
                downloadedBytes = have;
                while ((n = in.read(buf)) > 0) {
                    if (cancelDownload) return false;
                    out.write(buf, 0, n);
                    downloadedBytes += n;
                }
                out.flush();
            }
            return true;
        } catch (Exception e) {
            lastError = "下载中断：" + e.getMessage() + "（可再次点击续传）";
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @JavascriptInterface
    public void cancelDownload() {
        cancelDownload = true;
    }

    @JavascriptInterface
    public void deleteModel() {
        stop();
        if (handle != 0) {
            LlamaNative.freeModel(handle);
            handle = 0;
            loadedCtx = 0;
        }
        //noinspection ResultOfMethodCallIgnored
        modelFile().delete();
        //noinspection ResultOfMethodCallIgnored
        partFile().delete();
    }

    @JavascriptInterface
    public void chatStream(String requestJson) {
        if (chatThread != null && chatThread.isAlive()) {
            emit("error", null, "上一条还在生成，先停止再发");
            return;
        }
        chatThread = new Thread(() -> {
            try {
                JSONObject req = new JSONObject(requestJson);
                String prompt = req.optString("prompt", "");
                float temp = (float) req.optDouble("temperature", 0.6);
                float topP = (float) req.optDouble("topP", 0.95);
                int ctxLen = req.optInt("ctx", 4096);
                int maxTokens = req.optInt("maxTokens", 2048);
                if (!isDownloaded()) {
                    emit("error", null, "本地模型还没下载完");
                    return;
                }
                if (handle == 0 || loadedCtx != ctxLen) {
                    if (handle != 0) LlamaNative.freeModel(handle);
                    handle = LlamaNative.loadModel(modelFile().getAbsolutePath(), ctxLen);
                    loadedCtx = ctxLen;
                    if (handle == 0) {
                        emit("error", null, "模型加载失败：多半内存不足（建议 12GB+），或把上下文调小再试");
                        return;
                    }
                }
                int rc = LlamaNative.generate(handle, prompt, temp, topP, maxTokens,
                        text -> emit("token", text, null));
                if (rc == 0) emit("done", null, null);
                else emit("error", null, "生成出错（code " + rc + "）");
            } catch (UnsatisfiedLinkError e) {
                emit("error", null, "本地推理库未编译进 APK：构建时需 NDK/CMake 编译 llama.cpp（见 README）");
            } catch (Exception e) {
                emit("error", null, "本地模型出错：" + e.getMessage());
            }
        }, "devdock-local-chat");
        chatThread.start();
    }

    @JavascriptInterface
    public void stop() {
        if (handle != 0) {
            try {
                LlamaNative.stopGenerate(handle);
            } catch (UnsatisfiedLinkError ignored) {
            }
        }
    }

    private void emit(String type, String text, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", type);
            if (text != null) o.put("text", text);
            if (message != null) o.put("message", message);
            String js = "window.__devdockLocalEvent && window.__devdockLocalEvent("
                    + JSONObject.quote(o.toString()) + ")";
            web.post(() -> web.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }
}
