# Keep JS bridge methods
-keepclassmembers class com.nqam.sumikanji.MainActivity$SumiJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
