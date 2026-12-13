package com.tinybreak.games;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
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
 *   下载成功且应用在前台时调起系统安装器；后台下载完则等应用恢复焦点。
 *   未授权安装未知应用时打开设置，授权后回到应用自动继续。
 * query(downloadId) —— 轮询下载进度 {status, bytes, total}（DownloadManager 状态码）。
 */
@CapacitorPlugin(name = "TbUpdater")
public class TbUpdaterPlugin extends Plugin {

    private long lastDownloadId = -1;
    private String lastDownloadName;
    private boolean launchedInstaller;
    private boolean openedPermissionSettings;
    private boolean resumed;
    private boolean receiverRegistered;
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) == lastDownloadId) checkPendingInstall();
        }
    };

    private SharedPreferences pending() {
        return getContext().getSharedPreferences("tinybreak_pending_update", Context.MODE_PRIVATE);
    }

    @Override public void load() {
        lastDownloadId = pending().getLong("id", -1);
        lastDownloadName = pending().getString("name", null);
        launchedInstaller = pending().getBoolean("launched", false);
        openedPermissionSettings = pending().getBoolean("permissionAsked", false);
        // DownloadManager 由系统进程发出通知；只处理本应用的下载 ID，并重新核对状态。
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED);
        receiverRegistered = true;
    }

    @Override protected void handleOnResume() {
        resumed = true;
        checkPendingInstall();
    }

    @Override protected void handleOnPause() { resumed = false; }

    @Override protected void handleOnDestroy() {
        resumed = false;
        if (receiverRegistered) getContext().unregisterReceiver(receiver);
        receiverRegistered = false;
    }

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
            getActivity().runOnUiThread(() -> {
                lastDownloadName = name;
                launchedInstaller = false;
                openedPermissionSettings = false;
                lastDownloadId = id;
                pending().edit().putLong("id", id).putString("name", name)
                        .putBoolean("launched", false).putBoolean("permissionAsked", false).apply();
                checkPendingInstall();
            });
            JSObject ret = new JSObject();
            ret.put("downloadId", id);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("下载启动失败: " + e.getMessage(), e);
        }
    }

    void checkPendingInstall() {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> {
            if (!resumed || !getActivity().hasWindowFocus() || launchedInstaller || lastDownloadId < 0 || lastDownloadName == null) return;
            try {
                DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(lastDownloadId))) {
                    if (cursor == null || !cursor.moveToFirst() || cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) != DownloadManager.STATUS_SUCCESSFUL) return;
                }
                File directory = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (directory == null) return;
                File apk = new File(directory, lastDownloadName).getCanonicalFile();
                if (!directory.getCanonicalFile().equals(apk.getParentFile()) || !apk.isFile()) return;
                if (android.os.Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                    if (!openedPermissionSettings) {
                        getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getContext().getPackageName())));
                        openedPermissionSettings = true;
                        pending().edit().putBoolean("permissionAsked", true).apply();
                    }
                    return;
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent installer = new Intent(Intent.ACTION_VIEW);
                installer.setDataAndType(uri, "application/vnd.android.package-archive");
                installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(installer);
                launchedInstaller = true;
                pending().edit().putBoolean("launched", true).apply();
            } catch (Exception e) {
                android.util.Log.w("TbUpdater", "Could not open the downloaded update", e);
            }
        });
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
            checkPendingInstall(); // 前台轮询补偿系统广播未送达的情况
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("查询失败: " + e.getMessage(), e);
        }
    }
}
