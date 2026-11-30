package com.daqyou.coinflip;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** 主 Activity：全屏 WebView 加载 assets 中的离线 Web App。
 *
 *  - 普通网页外链仍交给系统浏览器；
 *  - <input type="file"> 自行接管（自定义硬币上传正反面照片）；
 *  - 更新改为【应用内下载 APK】+ 下载完直接拉起系统安装器，不再跳浏览器。 */
public class MainActivity extends Activity {

    private static final int REQ_FILE_CHOOSER = 1001;
    private static final long MIN_APK_BYTES = 512 * 1024L;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    /** 下载线程是否在跑 */
    private volatile boolean downloading = false;
    /** 已下载完、等待安装的 APK（授权"未知来源"后返回要接着装） */
    private volatile File pendingApk = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);       // localStorage 需要（自定义硬币存在这里）
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        // 关键：允许 file:// 页面发起跨域请求（版本检查 fetch 线上清单需要）
        try {
            java.lang.reflect.Method m = WebSettings.class.getMethod(
                "setAllowUniversalAccessFromFileURLs", boolean.class);
            m.invoke(ws, true);
        } catch (Exception ignored) {}
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setUserAgentString(ws.getUserAgentString() + " CoinFlipAndroid/1.0");

        // 网页调用原生下载：window.CoinFlipApp.downloadAndInstall(urls, versionName)
        webView.addJavascriptInterface(new NativeBridge(), "CoinFlipApp");

        // 默认的 WebChromeClient 不处理 <input type="file">，必须自行接管，
        // 否则网页里点"选图"毫无反应（这是自定义硬币能用的前提）。
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view,
                                             ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                // 取消上一次未完成的请求，避免回调泄漏
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                filePathCallback = callback;
                try {
                    // ACTION_GET_CONTENT + image/* 走系统相册/文件选择器，
                    // 不需要任何存储权限（SAF 只授予本次选中的文件读权限）。
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("image/*");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(intent, "选择照片");
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(chooser, REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                    // 只把普通网页链接交给系统浏览器；APK 下载走原生下载，不会走到这里
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }
        });

        webView.setBackgroundColor(0xFF0B1020);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    /* ==================== 原生下载 + 安装 ==================== */

    /** 暴露给网页的接口 */
    private class NativeBridge {
        /** @param urls        多个下载地址，用 | 分隔，按顺序尝试（某个源挂了自动换下一个）
         *  @param versionName 版本名，仅用于命名本地文件 */
        @JavascriptInterface
        public void downloadAndInstall(final String urls, final String versionName) {
            if (downloading) {
                js("window.__apkProgress&&window.__apkProgress('busy',0,0,'')");
                return;
            }
            downloading = true;
            js("window.__apkProgress&&window.__apkProgress('start',0,0,'')");

            new Thread(new Runnable() {
                @Override
                public void run() {
                    String[] list = (urls == null || urls.trim().isEmpty())
                        ? new String[0] : urls.split("\\|");
                    String lastErr = "没有可用的下载地址";

                    for (String raw : list) {
                        if (raw == null) continue;
                        final String url = raw.trim();
                        if (url.isEmpty()) continue;
                        try {
                            File apk = downloadOne(url, versionName);
                            downloading = false;
                            pendingApk = apk;
                            js("window.__apkProgress&&window.__apkProgress('done',0,0,'')");
                            final File target = apk;
                            runOnUiThread(new Runnable() {
                                @Override public void run() { launchInstaller(target); }
                            });
                            return;
                        } catch (Exception e) {
                            String msg = e.getMessage();
                            lastErr = (msg == null || msg.isEmpty())
                                ? e.getClass().getSimpleName() : msg;
                        }
                    }
                    downloading = false;
                    js("window.__apkProgress&&window.__apkProgress('error',0,0,'"
                        + escapeJs(lastErr) + "')");
                }
            }, "apk-download").start();
        }

        /** 网页可主动查询是否已有下好的包 */
        @JavascriptInterface
        public void installPending() {
            final File f = pendingApk;
            if (f != null && f.exists()) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { launchInstaller(f); }
                });
            }
        }

        @JavascriptInterface
        public boolean isDownloading() { return downloading; }
    }

    /** 下载单个地址到 App 私有目录（不需要任何存储权限） */
    private File downloadOne(String urlStr, String versionName) throws IOException {
        HttpURLConnection conn = null;
        InputStream in = null;
        FileOutputStream out = null;
        File part = null;
        boolean ok = false;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", "CoinFlipAndroid");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) throw new IOException("服务器返回 " + code);

            int total = conn.getContentLength();
            File dir = apkDir();
            cleanOld(dir);

            part = new File(dir, "update.part");
            if (part.exists() && !part.delete()) throw new IOException("无法写入临时文件");

            in = conn.getInputStream();
            out = new FileOutputStream(part);
            byte[] buf = new byte[16 * 1024];
            long got = 0;
            int n;
            long lastSent = 0;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                got += n;
                long now = System.currentTimeMillis();
                if (now - lastSent > 150) {
                    lastSent = now;
                    js("window.__apkProgress&&window.__apkProgress('downloading',"
                        + got + "," + total + ",'')");
                }
            }
            out.flush();
            out.close();
            out = null;
            in.close();
            in = null;

            if (total > 0 && got != total) {
                throw new IOException("下载不完整 " + got + "/" + total);
            }
            if (got < MIN_APK_BYTES) {
                throw new IOException("下载内容过小（" + got + " 字节），可能不是安装包");
            }
            if (!isZip(part)) throw new IOException("下载内容不是有效的 APK");

            String ver = (versionName == null || versionName.trim().isEmpty())
                ? "latest" : versionName.trim().replaceAll("[^0-9A-Za-z._-]", "");
            File apk = new File(dir, "coinflip_" + ver + ".apk");
            if (apk.exists() && !apk.delete()) throw new IOException("无法覆盖旧安装包");
            if (!part.renameTo(apk)) throw new IOException("保存安装包失败");
            ok = true;
            return apk;
        } finally {
            try { if (out != null) out.close(); } catch (Exception ignored) {}
            try { if (in != null) in.close(); } catch (Exception ignored) {}
            if (conn != null) conn.disconnect();
            // 失败时清掉半截文件（成功时 part 已被重命名，这里不存在了）
            if (!ok && part != null && part.exists()) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
            }
        }
    }

    private File apkDir() {
        File d = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (d == null) d = new File(getFilesDir(), "downloads");
        if (!d.exists()) {
            //noinspection ResultOfMethodCallIgnored
            d.mkdirs();
        }
        return d;
    }

    private void cleanOld(File dir) {
        File[] olds = dir.listFiles();
        if (olds == null) return;
        for (File f : olds) {
            String n = f.getName();
            if (n.endsWith(".apk") || n.endsWith(".part")) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private boolean isZip(File f) {
        FileInputStream in = null;
        try {
            in = new FileInputStream(f);
            byte[] h = new byte[4];
            if (in.read(h) != 4) return false;
            return h[0] == 'P' && h[1] == 'K';
        } catch (Exception e) {
            return false;
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) {}
        }
    }

    /** 拉起系统安装器。Android 8+ 若未授权"安装未知应用"，先引导去授权。 */
    private void launchInstaller(File apk) {
        if (apk == null || !apk.exists()) {
            js("window.__apkProgress&&window.__apkProgress('error',0,0,'安装包不存在')");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getPackageManager().canRequestPackageInstalls()) {
            // 保留 pendingApk：用户授权后回到 App，onResume 会自动接着装
            js("window.__apkProgress&&window.__apkProgress('need_permission',0,0,'')");
            try {
                startActivity(new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())));
                return;
            } catch (Exception ignored) {
                // 个别 ROM 没有这个页面，直接尝试安装
            }
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            Uri uri;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                uri = Uri.parse("content://" + getPackageName() + ".apk/" + apk.getName());
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                uri = Uri.fromFile(apk);
            }
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            pendingApk = null;   // 安装器已拉起，避免返回时重复弹
            js("window.__apkProgress&&window.__apkProgress('installing',0,0,'')");
        } catch (Exception e) {
            js("window.__apkProgress&&window.__apkProgress('error',0,0,'无法打开安装程序')");
        }
    }

    /** 从"未知来源"授权页返回后，自动接着装 */
    @Override
    protected void onResume() {
        super.onResume();
        final File f = pendingApk;
        if (f != null && f.exists()
                && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || getPackageManager().canRequestPackageInstalls())) {
            webView.postDelayed(new Runnable() {
                @Override public void run() { launchInstaller(f); }
            }, 500);
        }
    }

    /* ==================== 工具 ==================== */

    private void js(final String code) {
        if (webView == null) return;
        webView.post(new Runnable() {
            @Override public void run() {
                try {
                    webView.evaluateJavascript(code, null);
                } catch (Throwable ignored) {}
            }
        });
    }

    private String escapeJs(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\"", "\\\"")
                .replace("\n", " ")
                .replace("\r", " ");
    }

    /* ==================== 文件选择回调 ==================== */

    /** 相册选择结果回传给 WebView（这一步不做的话选完图网页收不到）。 */
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    // 多选情况
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** 返回键：优先在 WebView 内回退 */
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
