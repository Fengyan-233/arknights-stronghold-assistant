package com.weishu.stronghold;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Main Capacitor BridgeActivity for Stronghold Protocol (卫戍协议助手).
 * Configures dark tactical system bars (#0b0f17) and edge-to-edge safe-area insets
 * across Android 7.0 (API 24) through Android 15 (API 35).
 */
public class MainActivity extends BridgeActivity {
    private static final int TACTICAL_DARK_BG = Color.parseColor("#0b0f17");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBarsAndEdgeToEdge();
    }

    @SuppressWarnings("deprecation")
    private void configureSystemBarsAndEdgeToEdge() {
        Window window = getWindow();
        if (window == null) {
            return;
        }

        // Enable edge-to-edge display so WebView and CSS env(safe-area-inset-*) render cleanly
        WindowCompat.setDecorFitsSystemWindows(window, false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        // Apply tactical dark background (#0b0f17); API 35+ enforces transparent edge-to-edge bars
        window.getDecorView().setBackgroundColor(TACTICAL_DARK_BG);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            window.setStatusBarColor(TACTICAL_DARK_BG);
            window.setNavigationBarColor(TACTICAL_DARK_BG);
        }

        // Keep light icons (white status & navigation indicators) over the dark #0b0f17 chrome
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        // Apply safe-area padding for system bars & display cutouts on the root container
        View contentView = window.findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }
}
