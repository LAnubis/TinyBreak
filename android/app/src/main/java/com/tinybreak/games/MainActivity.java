package com.tinybreak.games;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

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
