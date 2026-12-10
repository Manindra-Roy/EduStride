# ProGuard / R8 Rules for EduStride Native Android App

# Preserve generic signatures, annotations, and inner/enclosing class metadata
-keepattributes Signature, InnerClasses, EnclosingMethod, *Annotation*, Exceptions, AnnotationDefault

# Keep Retrofit & OkHttp (R8 Full Mode requires keeping Continuation, Call, and Response generic signatures)
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations
-keep interface com.edustride.app.data.remote.EduStrideApi { *; }
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-keepclassmembers,allowshrinking,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-dontwarn org.codehaus.mojo.animal_sniffer.IgnoreJRERequirement
-dontwarn javax.annotation.**
-dontwarn kotlin.Unit
-dontwarn retrofit2.KotlinExtensions
-dontwarn okio.**
-dontwarn okhttp3.**

# Keep Gson data models and TypeToken generic signatures (never strip serialized field names or TypeToken subclasses)
-keep class com.edustride.app.data.model.** { *; }
-keep class com.edustride.app.data.local.** { *; }
-keep class com.google.gson.** { *; }
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken

# Keep Android 15+ dataSync FGS timeout callback (invoked via ART dispatch on API 35+)
-keepclassmembers class com.edustride.app.BackgroundSocketService {
    public void onTimeout(int, int);
}

# Keep Socket.io client library and JSON references
-keep class io.socket.** { *; }
-dontwarn io.socket.**
-keep class org.json.** { *; }
-dontwarn org.json.**

# Keep WebRTC native JNI bindings (required for libjingle_peerconnection_so)
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
