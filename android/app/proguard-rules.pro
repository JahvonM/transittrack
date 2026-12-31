# R8 for the store apps (McSween Driver, McSween Transport, McSween TV).
# It shrinks and renames library code only; the app's own code stays whole.
# Each build writes build/outputs/mapping/<variant>/mapping.txt, which
# tools/play/upload.py sends to Google Play with the bundle so crash reports
# show real names. The kiosk tablets don't use R8 (proguard-kiosk.pro).

# Real file names and line numbers in crash reports.
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
-renamesourcefileattribute SourceFile

# The app's own code: called from the web screens, the manifest, native code
# (sound boarding) and by reflection (hotspot, dashcam files).
-keep class com.transittrack.app.** { *; }

# Capacitor finds plugins and their methods by name and annotation at run time.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keep class org.apache.cordova.** { *; }

# WebRTC (remote support screen sharing) calls into Java from native code.
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**

# Web pages talk to Java through @JavascriptInterface methods.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
