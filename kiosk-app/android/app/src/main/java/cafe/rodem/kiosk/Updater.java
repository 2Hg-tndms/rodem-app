package cafe.rodem.kiosk;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Calendar;
import java.util.TimeZone;

/**
 * RODEM KIOSK 자동 업데이트 (8단계)
 * - 켤 때(1분 뒤)와 6시간마다 GitHub Releases 에서 kiosk-v 로 시작하는 최신 버전을 확인
 * - 새 버전이 있으면 "업데이트할까요?" 창 (일요일 9~14시에는 묻지 않음, "나중에"를 누르면 하루 동안 안 물음)
 * - 받은 뒤 앱 고정을 풀고 안드로이드 설치 화면을 띄움 (설치 버튼은 사람이 눌러야 함)
 */
public class Updater {
    private static final String API = "https://api.github.com/repos/2Hg-tndms/rodem-app/releases?per_page=30";
    private static final long EVERY = 6L * 60 * 60 * 1000;

    private final Activity act;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private boolean busy = false;
    private File pendingApk = null;
    /** 업데이트 때문에 앱 고정을 풀었으면 돌아왔을 때 다시 고정 */
    public boolean repin = false;

    public Updater(Activity act) {
        this.act = act;
        this.prefs = act.getSharedPreferences("rodem-update", Context.MODE_PRIVATE);
    }

    public void start() {
        ui.postDelayed(new Runnable() {
            @Override public void run() { check(false); ui.postDelayed(this, EVERY); }
        }, 60 * 1000);
    }

    /** 설치 권한 설정에서 돌아왔을 때 이어서 설치 */
    public boolean onResume() {
        if (pendingApk != null && canInstall()) { File f = pendingApk; pendingApk = null; install(f); return true; }
        return pendingApk != null;
    }

    private String current() {
        try { return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName; }
        catch (Exception e) { return "0.0.0"; }
    }

    static int cmp(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? parse(x[i]) : 0, q = i < y.length ? parse(y[i]) : 0;
            if (p != q) return p < q ? -1 : 1;
        }
        return 0;
    }
    private static int parse(String s) { try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception e) { return 0; } }

    static boolean inServiceHours() {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("Asia/Seoul"));
        int h = c.get(Calendar.HOUR_OF_DAY);
        return c.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY && h >= 9 && h < 14;
    }

    public void check(final boolean force) {
        if (busy) return;
        if (!force && inServiceHours()) return;
        if (!force && System.currentTimeMillis() < prefs.getLong("snoozeUntil", 0)) return;
        busy = true;
        new Thread(() -> {
            String bestVer = null, bestUrl = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(API).openConnection();
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("User-Agent", "RODEM-KIOSK");
                c.setConnectTimeout(15000); c.setReadTimeout(20000);
                if (c.getResponseCode() == 200) {
                    String body = readAll(c.getInputStream());
                    JSONArray arr = new JSONArray(body);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject r = arr.getJSONObject(i);
                        String tag = r.optString("tag_name", "");
                        if (!tag.startsWith("kiosk-v") || r.optBoolean("draft") || r.optBoolean("prerelease")) continue;
                        String ver = tag.substring("kiosk-v".length());
                        JSONArray assets = r.optJSONArray("assets");
                        if (assets == null) continue;
                        for (int j = 0; j < assets.length(); j++) {
                            JSONObject a = assets.getJSONObject(j);
                            if (a.optString("name").endsWith(".apk") && (bestVer == null || cmp(ver, bestVer) > 0)) {
                                bestVer = ver; bestUrl = a.optString("browser_download_url");
                            }
                        }
                    }
                }
                c.disconnect();
            } catch (Exception ignored) { }
            final String v = bestVer, u = bestUrl;
            ui.post(() -> {
                busy = false;
                if (v != null && u != null && cmp(v, current()) > 0) ask(v, u);
            });
        }).start();
    }

    private void ask(final String ver, final String url) {
        if (act.isFinishing()) return;
        new AlertDialog.Builder(act)
            .setTitle("RODEM KIOSK 새 버전 " + ver)
            .setMessage("지금 버전: " + current() + "\n\n업데이트할까요? (관리자만 눌러 주세요)\n받은 뒤 설치 화면에서 '설치'를 누르면 돼요.")
            .setCancelable(false)
            .setPositiveButton("업데이트", (d, w) -> download(ver, url))
            .setNegativeButton("나중에", (d, w) -> prefs.edit().putLong("snoozeUntil", System.currentTimeMillis() + 24L * 60 * 60 * 1000).apply())
            .show();
    }

    private void download(final String ver, final String url) {
        final AlertDialog prog = new AlertDialog.Builder(act).setTitle("새 버전 받는 중…").setMessage("0%").setCancelable(false).show();
        busy = true;
        new Thread(() -> {
            File out = null; String err = null;
            try {
                File dir = new File(act.getCacheDir(), "update");
                dir.mkdirs();
                for (File old : dir.listFiles() == null ? new File[0] : dir.listFiles()) old.delete();
                out = new File(dir, "RODEM-KIOSK-" + ver + ".apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setRequestProperty("User-Agent", "RODEM-KIOSK");
                c.setConnectTimeout(15000); c.setReadTimeout(30000);
                int total = c.getContentLength();
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024]; int n; long got = 0; int lastPct = -1;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n); got += n;
                        if (total > 0) {
                            final int pct = (int) (got * 100 / total);
                            if (pct != lastPct) { lastPct = pct; ui.post(() -> prog.setMessage(pct + "%")); }
                        }
                    }
                }
                c.disconnect();
                if (out.length() < 100 * 1024) err = "받은 파일이 너무 작아요";
            } catch (Exception e) { err = String.valueOf(e.getMessage()); }
            final File f = out; final String e2 = err;
            ui.post(() -> {
                busy = false;
                try { prog.dismiss(); } catch (Exception ignored) { }
                if (e2 != null || f == null) {
                    new AlertDialog.Builder(act).setTitle("업데이트를 받지 못했어요").setMessage(e2 == null ? "" : e2).setPositiveButton("확인", null).show();
                    return;
                }
                if (!canInstall()) {
                    pendingApk = f;
                    new AlertDialog.Builder(act)
                        .setTitle("설치 허용이 필요해요")
                        .setMessage("다음 화면에서 'RODEM KIOSK'의 '이 출처 허용'을 켠 뒤 뒤로 돌아오면 설치가 이어져요.")
                        .setPositiveButton("설정 열기", (d, w) -> {
                            unpin();
                            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName()));
                            try { act.startActivity(i); } catch (Exception ignored) { }
                        })
                        .setNegativeButton("취소", (d, w) -> pendingApk = null)
                        .show();
                    return;
                }
                install(f);
            });
        }).start();
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || act.getPackageManager().canRequestPackageInstalls();
    }

    private void unpin() { try { act.stopLockTask(); repin = true; } catch (Exception ignored) { } }

    private void install(File apk) {
        unpin();   // 앱 고정 중에는 설치 화면이 뜨지 않음
        try {
            Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".fileprovider", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
        } catch (Exception e) {
            new AlertDialog.Builder(act).setTitle("설치 화면을 열지 못했어요").setMessage(String.valueOf(e.getMessage())).setPositiveButton("확인", null).show();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }
}
