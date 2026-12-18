package com.reelrelay.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.net.HttpURLConnection;
import java.net.URL;

/** The app's screen: the ReelRelay dashboard, full screen, served by RelayService on this phone. */
public class MainActivity extends Activity {
    static final String HOME = "http://127.0.0.1:8765/";
    private static final int PICK_FILE = 10;
    private WebView web;
    private ValueCallback<Uri[]> pendingFiles;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private boolean waiting = false;

    private static final String STARTING = "<!doctype html><html><head><meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>html,body{height:100%;margin:0;background:#000;color:#fff;font-family:system-ui,sans-serif}"
            + "body{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:18px}"
            + ".r{width:46px;height:46px;border-radius:50%;border:5px solid rgba(255,255,255,.18);border-top-color:#fff;animation:s 1s linear infinite}"
            + "@keyframes s{to{transform:rotate(360deg)}}p{margin:0;font-weight:600;font-size:17px;opacity:.75}</style></head>"
            + "<body><div class=r></div><p>Starting ReelRelay…</p></body></html>";

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        RelayService.start(this);

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        setContentView(web);
        // Android 15 draws apps edge to edge: keep the page clear of the status bar,
        // navigation bar and keyboard.
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                boolean local = "127.0.0.1".equals(u.getHost()) || "localhost".equals(u.getHost());
                String path = u.getPath() == null ? "" : u.getPath();
                // Google refuses sign-in inside apps' web views, and other sites belong in the
                // browser: open those in the phone's browser. Sign-in comes back to 127.0.0.1.
                if (!local || path.startsWith("/connect/")) {
                    openExternal(u);
                    return true;
                }
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) waitForServer();  // engine still starting or restarting
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                String type = types != null && types.length > 0 ? types[0] : "";
                // .json files often show as "unknown type" in pickers, so allow all files for them.
                pick.setType(type.startsWith("video") ? "video/*" : "*/*");
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose a file"), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingFiles = null;
                    return false;
                }
                return true;
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            waitForServer();
        }
        askPermissionsOnce();
    }

    /** Show a spinner until the engine answers on 127.0.0.1:8765, then load the dashboard. */
    private void waitForServer() {
        if (waiting) return;
        waiting = true;
        web.loadDataWithBaseURL(null, STARTING, "text/html", "utf-8", null);
        new Thread(() -> {
            for (int i = 0; i < 600; i++) {  // up to ~5 minutes
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(HOME).openConnection();
                    c.setConnectTimeout(1000);
                    c.setReadTimeout(3000);
                    int code = c.getResponseCode();
                    c.disconnect();
                    if (code > 0) break;
                } catch (Exception ignored) {
                }
                if (i % 20 == 19) ui.post(() -> RelayService.start(this));
                try { Thread.sleep(500); } catch (InterruptedException e) { return; }
            }
            ui.post(() -> { waiting = false; web.loadUrl(HOME); });
        }).start();
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    /** Notifications (for the "running" notice) and an exemption from battery saving, asked once. */
    private void askPermissionsOnce() {
        SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
        PowerManager pm = getSystemService(PowerManager.class);
        if (!pm.isIgnoringBatteryOptimizations(getPackageName()) && !p.getBoolean("askedBattery", false)) {
            p.edit().putBoolean("askedBattery", true).apply();
            try {
                @SuppressLint("BatteryLife")
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (ActivityNotFoundException ignored) {
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == PICK_FILE && pendingFiles != null) {
            pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingFiles = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Coming back from the browser after signing in: show the latest state.
        if (!waiting && web.getUrl() != null && web.getUrl().startsWith(HOME)) {
            web.evaluateJavascript("typeof refresh==='function'&&refresh()", null);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            moveTaskToBack(true);  // keep running; the notification brings it back
        }
    }
}
