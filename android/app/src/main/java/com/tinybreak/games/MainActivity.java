package com.tinybreak.games;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private boolean repaintOnFocus;

    @Override
    public void onPause() {
        repaintOnFocus = true;
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (hasWindowFocus()) restoreWebViewFrame();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            restoreWebViewFrame();
            if (getBridge() != null) {
                com.getcapacitor.PluginHandle updater = getBridge().getPlugin("TbUpdater");
                if (updater != null && updater.getInstance() instanceof TbUpdaterPlugin) {
                    ((TbUpdaterPlugin) updater.getInstance()).checkPendingInstall();
                }
            }
        } else repaintOnFocus = true;
    }

    private void restoreWebViewFrame() {
        if (!repaintOnFocus || getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        repaintOnFocus = false;
        // Wait for focus after keyguard dismissal, then request a fresh frame without reloading the game.
        webView.postOnAnimation(() -> {
            if (isFinishing() || isDestroyed() || !webView.isAttachedToWindow() || !hasWindowFocus()) {
                repaintOnFocus = true;
                return;
            }
            webView.requestLayout();
            webView.postInvalidateOnAnimation();
            View decor = getWindow().getDecorView();
            decor.postInvalidateOnAnimation();
            webView.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    if (webView.isAttachedToWindow() && hasWindowFocus()) webView.postInvalidateOnAnimation();
                }
            });
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TbUpdaterPlugin.class);   // 应用内更新（下载+安装）——须在 super 之前注册
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // 关闭 WebView 系统按键音（2026-12-10 用户反馈：敲木鱼连点时的系统触摸音像"咚咚"声）。
        // 应用内音效全部走 TBAudio（js/audio.js），系统点击音不需要；不随手机"触摸提示音"设置生效。
        try {
            WebView wv = getBridge().getWebView();
            if (wv != null) wv.setSoundEffectsEnabled(false);
        } catch (Throwable t) { /* 忽略：保底不影响启动 */ }
    }
}
