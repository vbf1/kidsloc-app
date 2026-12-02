package br.com.kidsloc.app

import android.os.Build
import android.view.Display
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        requestHighRefreshRate()
    }

    override fun onResume() {
        super.onResume()
        requestHighRefreshRate()
    }

    /**
     * WebView scrolling is rendered inside this Android window. On devices
     * with high-refresh displays, request the fastest supported display mode
     * so the Flutter/WebView surface can animate at 90/120 Hz when available.
     */
    private fun requestHighRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return

        val display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay
        } ?: return

        val currentMode = display.mode
        val preferredMode = display.supportedModes
            .filter { it.refreshRate >= 90f }
            .minWithOrNull(
                compareBy<Display.Mode> {
                    // Prefer the current resolution to avoid unnecessary mode changes.
                    if (it.physicalWidth == currentMode.physicalWidth &&
                        it.physicalHeight == currentMode.physicalHeight
                    ) 0 else 1
                }.thenByDescending { it.refreshRate }
            ) ?: return

        if (preferredMode.modeId == currentMode.modeId) return

        window.attributes = window.attributes.apply {
            preferredDisplayModeId = preferredMode.modeId
        }
    }
}
