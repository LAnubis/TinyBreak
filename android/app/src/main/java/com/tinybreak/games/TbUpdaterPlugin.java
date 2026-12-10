package com.tinybreak.games;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.List;

/**
 * 应用内更新（2026-12-10 P2）：
 * downloadAndInstall(url, name) —— DownloadManager 后台下载到 app 专属目录，
 *   下载完成自动调起系统安装器（FileProvider 授权）；
 *   未授权"安装未知应用"时自动跳设置页，用户回来再点一次即可。
 * query(downloadId) —— 轮询下载进度 {status, bytes, total}（DownloadManager 状态码）。
 */
@CapacitorPlugin(name = "TbUpdater")
public class TbUpdaterPlugin extends Plugin {

    private long lastDownloadId = -1;

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        String name = call.getString("name", "tinybreak-update.apk");
        if (url == null || url.isEmpty()) { call.reject("缺少 url"); return; }
        try {
            Context ctx = getContext();
            DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle("碎片小盒更新");
            req.setDescription("下载完成后将自动打开安装");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setMimeType("application/vnd.android.package-archive");
            req.setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, name);
            long id = dm.enqueue(req);
            lastDownloadId = id;
            watchCompletion(id, name);
            JSObject ret = new JSObject();
            ret.put("downloadId", id);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("下载启动失败: " + e.getMessage(), e);
        }
    }

    private void watchCompletion(long id, String name) {
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent intent) {
                long doneId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (doneId != id) return;
                try { c.unregisterReceiver(this); } catch (Exception ignored) { }
                installApk(name);
            }
        };
        getContext().registerReceiver(receiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE));
    }

    private void installApk(String name) {
        try {
            File f = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name);
            if (!f.exists()) return;
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            // 未授权"安装未知应用"等 → 跳设置页授权，回来再点一次
            try {
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(s);
            } catch (Exception ignored) { }
        }
    }

    /** 已安装应用列表（P2 · 2026-12-10）：全量采集，需 QUERY_ALL_PACKAGES；由 JS 端同意开关控制是否调用 */
    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            List<ApplicationInfo> apps = pm.getInstalledApplications(0);
            JSArray arr = new JSArray();
            for (ApplicationInfo ai : apps) {
                JSObject o = new JSObject();
                o.put("pkg", ai.packageName);
                CharSequence label = pm.getApplicationLabel(ai);
                o.put("name", label != null ? label.toString() : ai.packageName);
                arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("apps", arr);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("获取应用列表失败: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void query(PluginCall call) {
        try {
            Long id = call.getLong("downloadId");
            long useId = (id != null) ? id : lastDownloadId;
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Query q = new DownloadManager.Query();
            q.setFilterById(useId);
            JSObject ret = new JSObject();
            Cursor cur = dm.query(q);
            if (cur.moveToFirst()) {
                ret.put("status", cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)));
                ret.put("bytes", cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                ret.put("total", cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
            }
            cur.close();
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("查询失败: " + e.getMessage(), e);
        }
    }
}
