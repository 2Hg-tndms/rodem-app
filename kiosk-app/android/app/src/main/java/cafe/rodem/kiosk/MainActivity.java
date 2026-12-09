package cafe.rodem.kiosk;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * RODEM KIOSK
 * - 서버의 키오스크 화면(https://rodem-app.vercel.app/kiosk/)을 전체 화면으로 띄움 → 화면 수정은 앱 재설치 없이 반영
 * - 화면 꺼짐 방지, 상단·하단 바 숨김(가장자리를 밀면 잠깐 나왔다 다시 숨음)
 * - 앱 고정: 켤 때 한 번 "앱을 고정할까요?" 를 물어봄. 풀 때는 뒤로 + 최근 앱 버튼을 함께 길게 누르기(기기마다 다름)
 * - 뒤로 버튼으로 앱이 꺼지지 않음
 * - 태블릿 글자 크기 설정과 상관없이 화면 글자 크기 고정
 * - 자동 업데이트(Updater): 새 버전이 있으면 물어보고 받아서 설치 화면을 띄움
 */
public class MainActivity extends BridgeActivity {
    private boolean askedPin = false;
    private Updater updater;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        // 뒤로 버튼: 아무 일도 하지 않음 (손님이 앱을 끄지 못하게)
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() { /* 무시 */ }
        });

        try {
            WebView wv = getBridge().getWebView();
            wv.getSettings().setTextZoom(100);          // 시스템 글자 크기 무시
            wv.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        } catch (Exception ignored) { }

        updater = new Updater(this);   // 자동 업데이트 (켜고 1분 뒤, 6시간마다 확인)
        updater.start();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
        if (updater != null) {
            boolean busyInstall = updater.onResume();
            if (!busyInstall && updater.repin) { updater.repin = false; handler.postDelayed(this::pinApp, 1500); }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
            if (!askedPin) {
                askedPin = true;
                handler.postDelayed(this::pinApp, 1500);   // 화면이 뜬 뒤에 물어봄
            }
        }
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
    }

    /** 앱 고정 (이미 고정돼 있으면 다시 묻지 않음) */
    private void pinApp() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE) return;
            startLockTask();
        } catch (Exception ignored) { }
    }
}
