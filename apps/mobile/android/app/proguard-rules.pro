# ProGuard / R8 keep rules for Stronghold Protocol (卫戍协议助手) Capacitor Android shell

# Keep Capacitor core runtime and bridge classes
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep class com.weishu.stronghold.** { *; }

# Keep Capacitor plugin annotations and reflection-invoked plugin methods
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Keep WebView JavaScript bridge methods
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve WebViewClient / WebChromeClient subclasses
-keep public class * extends android.webkit.WebViewClient
-keep public class * extends android.webkit.WebChromeClient
