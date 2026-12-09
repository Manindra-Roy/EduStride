# ProGuard / R8 Rules for EduStride Native Android App

# Preserve generic signatures, annotations, and inner/enclosing class metadata
-keepattributes Signature, InnerClasses, EnclosingMethod, *Annotation*, Exceptions

# Keep Retrofit & OkHttp
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations
-keepclassmembers,allowshrinking,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-dontwarn org.codehaus.mojo.animal_sniffer.IgnoreJRERequirement
-dontwarn javax.annotation.**
-dontwarn kotlin.Unit
-dontwarn retrofit2.KotlinExtensions
-dontwarn okio.**
-dontwarn okhttp3.**

# Keep Gson data models (never strip serialized field names)
-keep class com.edustride.app.data.model.** { *; }
-keep class com.edustride.app.data.local.** { *; }
-keep class com.google.gson.** { *; }

# Keep Android 15+ dataSync FGS timeout callback (invoked via ART dispatch on API 35+)
-keepclassmembers class com.edustride.app.BackgroundSocketService {
    public void onTimeout(int, int);
}

# Keep Socket.io client library and JSON references
-keep class io.socket.** { *; }
-dontwarn io.socket.**
-keep class org.json.** { *; }
-dontwarn org.json.**
