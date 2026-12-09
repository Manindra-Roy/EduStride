package com.edustride.app.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.edustride.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

data class AppUpdateInfo(
    val versionName: String,
    val versionCode: Int,
    val apkFilename: String,
    val downloadUrl: String,
    val fallbackDownloadUrl: String,
    val releaseNotes: String,
    val forceUpdate: Boolean,
    val minSupportedVersionCode: Int
) {
    val isMandatory: Boolean
        get() = forceUpdate || BuildConfig.VERSION_CODE < minSupportedVersionCode
}

data class UpdateDownloadProgress(
    val bytesRead: Long = 0L,
    val totalBytes: Long = -1L
) {
    val fraction: Float
        get() = if (totalBytes > 0L) (bytesRead.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
    val percent: Int
        get() = (fraction * 100f).toInt()
}

object AppUpdateManager {

    private const val WEB_MANIFEST_URL = "https://edustride.in/app-version.json"

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    suspend fun fetchLatestUpdateInfo(apiBaseUrl: String): Result<AppUpdateInfo> = withContext(Dispatchers.IO) {
        val cleanBase = apiBaseUrl.trim().trimEnd('/')
        var lastError: Exception? = null

        // 1. Primary: GitHub Releases Latest API (instant OTA updates whenever a GitHub Release is published)
        val ghRepo = BuildConfig.GITHUB_REPO.trim()
        if (ghRepo.isNotEmpty()) {
            try {
                val ghReq = Request.Builder()
                    .url("https://api.github.com/repos/$ghRepo/releases/latest")
                    .header("Accept", "application/vnd.github+json")
                    .header("User-Agent", "EduStride-Android/${BuildConfig.VERSION_NAME}")
                    .header("Cache-Control", "no-cache")
                    .get()
                    .build()
                client.newCall(ghReq).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val body = resp.body?.string().orEmpty().trim()
                        if (body.startsWith("{")) {
                            val obj = JSONObject(body)
                            val tag = obj.optString("tag_name").trim().removePrefix("v").removePrefix("V")
                            val assets = obj.optJSONArray("assets")
                            var apkUrl = ""
                            var apkName = "EduStride-v$tag.apk"
                            if (assets != null) {
                                for (i in 0 until assets.length()) {
                                    val asset = assets.optJSONObject(i) ?: continue
                                    val name = asset.optString("name").trim()
                                    if (name.endsWith(".apk", ignoreCase = true)) {
                                        apkName = name
                                        apkUrl = asset.optString("browser_download_url").trim()
                                        break
                                    }
                                }
                            }
                            if (tag.isNotEmpty() && apkUrl.isNotEmpty()) {
                                val rawNotes = obj.optString("body").trim()
                                val cleanNotes = rawNotes
                                    .replace(Regex("[#*`]+"), "")
                                    .trim()
                                    .take(600)
                                    .ifEmpty { "New EduStride v$tag release available from GitHub Releases." }
                                val fallbackUrl = if (cleanBase.isNotEmpty()) {
                                    "$cleanBase/api/system/download-apk"
                                } else {
                                    "https://edustride.in/$apkName"
                                }
                                return@withContext Result.success(
                                    AppUpdateInfo(
                                        versionName = tag,
                                        versionCode = 0, // semver comparison handles GitHub tag_name cleanly
                                        apkFilename = apkName,
                                        downloadUrl = apkUrl,
                                        fallbackDownloadUrl = fallbackUrl,
                                        releaseNotes = cleanNotes,
                                        forceUpdate = rawNotes.contains("[FORCE_UPDATE]", ignoreCase = true),
                                        minSupportedVersionCode = 1
                                    )
                                )
                            }
                        }
                    } else {
                        lastError = Exception("GitHub Releases HTTP ${resp.code}")
                    }
                }
            } catch (e: Exception) {
                lastError = e
            }
        }

        // 2. Fallbacks: EduStride Backend API & Vercel Static Manifest
        val candidates = listOfNotNull(
            cleanBase.takeIf { it.isNotEmpty() }?.let { "$it/api/system/app-version" },
            WEB_MANIFEST_URL
        ).distinct()

        for (url in candidates) {
            try {
                val req = Request.Builder()
                    .url(url)
                    .header("Cache-Control", "no-cache")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        lastError = Exception("HTTP ${resp.code} from $url")
                        return@use
                    }
                    val body = resp.body?.string().orEmpty().trim()
                    if (!body.startsWith("{")) {
                        lastError = Exception("Invalid JSON manifest from $url")
                        return@use
                    }
                    val obj = JSONObject(body)
                    val versionName = obj.optString("versionName").trim()
                    val versionCode = obj.optInt("versionCode", 0)
                    if (versionName.isEmpty() && versionCode <= 0) {
                        lastError = Exception("Manifest missing version metadata")
                        return@use
                    }
                    val apkName = obj.optString("apkFilename").trim().ifEmpty { "EduStride-v$versionName.apk" }
                    val primaryUrl = obj.optString("downloadUrl").trim().ifEmpty { "https://edustride.in/$apkName" }
                    val fallbackUrl = obj.optString("fallbackDownloadUrl").trim()
                        .ifEmpty { if (cleanBase.isNotEmpty()) "$cleanBase/api/system/download-apk" else "https://api.edustride.in/api/system/download-apk" }
                    val notes = obj.optString("releaseNotes").trim()
                        .ifEmpty { "New features, performance improvements, and bug fixes." }
                    val force = obj.optBoolean("forceUpdate", false)
                    val minSupported = obj.optInt("minSupportedVersionCode", 1)

                    return@withContext Result.success(
                        AppUpdateInfo(
                            versionName = versionName.ifEmpty { BuildConfig.VERSION_NAME },
                            versionCode = versionCode,
                            apkFilename = apkName,
                            downloadUrl = primaryUrl,
                            fallbackDownloadUrl = fallbackUrl,
                            releaseNotes = notes,
                            forceUpdate = force,
                            minSupportedVersionCode = minSupported
                        )
                    )
                }
            } catch (e: Exception) {
                lastError = e
            }
        }
        Result.failure(lastError ?: Exception("Unable to reach EduStride update servers"))
    }

    fun isNewerThanInstalled(info: AppUpdateInfo): Boolean {
        if (info.versionCode > 0) {
            if (info.versionCode > BuildConfig.VERSION_CODE) return true
            if (info.versionCode == BuildConfig.VERSION_CODE) {
                return compareSemver(info.versionName, BuildConfig.VERSION_NAME) > 0
            }
            return false
        }
        return compareSemver(info.versionName, BuildConfig.VERSION_NAME) > 0
    }

    fun openPlayStoreListing(context: Context) {
        val pkg = context.packageName
        try {
            val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(market)
        } catch (_: Exception) {
            val web = Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(web)
        }
    }

    private fun compareSemver(remote: String, local: String): Int {
        val r = remote.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val l = local.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val maxLen = maxOf(r.size, l.size)
        for (i in 0 until maxLen) {
            val rv = r.getOrElse(i) { 0 }
            val lv = l.getOrElse(i) { 0 }
            if (rv != lv) return rv.compareTo(lv)
        }
        return 0
    }

    fun canRequestPackageInstalls(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun openInstallPermissionSettings(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }

    fun getCachedApkFile(context: Context): File = File(context.cacheDir, "EduStride-update.apk")

    suspend fun downloadApk(
        context: Context,
        info: AppUpdateInfo,
        onProgress: (UpdateDownloadProgress) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        val urls = listOf(info.downloadUrl, info.fallbackDownloadUrl)
            .map { it.trim() }
            .filter { it.startsWith("https://", true) || (BuildConfig.DEBUG && it.startsWith("http://", true)) }
            .distinct()

        val destFile = getCachedApkFile(context)
        val tempFile = File(context.cacheDir, "EduStride-update.apk.part")
        var lastErr: Exception? = null

        for (url in urls) {
            try {
                if (tempFile.exists()) tempFile.delete()
                val req = Request.Builder()
                    .url(url)
                    .header("Cache-Control", "no-cache")
                    .get()
                    .build()

                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        lastErr = Exception("Download HTTP ${resp.code}")
                        return@use
                    }
                    val body = resp.body ?: run {
                        lastErr = Exception("Empty download response")
                        return@use
                    }
                    val total = body.contentLength()
                    var readTotal = 0L
                    var lastEmit = 0L

                    body.byteStream().use { input ->
                        FileOutputStream(tempFile).use { output ->
                            val buf = ByteArray(16 * 1024)
                            var firstChunkChecked = false
                            while (true) {
                                val read = input.read(buf)
                                if (read == -1) break
                                if (!firstChunkChecked) {
                                    firstChunkChecked = true
                                    // Verify ZIP/APK header magic bytes ('P', 'K')
                                    if (read < 2 || buf[0] != 0x50.toByte() || buf[1] != 0x4B.toByte()) {
                                        throw Exception("Downloaded file is not a valid Android APK package")
                                    }
                                }
                                output.write(buf, 0, read)
                                readTotal += read
                                val now = System.currentTimeMillis()
                                if (now - lastEmit >= 80L || readTotal == total) {
                                    lastEmit = now
                                    onProgress(UpdateDownloadProgress(readTotal, total))
                                }
                            }
                        }
                    }

                    if (tempFile.length() < 500_000L) {
                        throw Exception("Downloaded APK appears incomplete (${tempFile.length()} bytes)")
                    }
                    if (destFile.exists()) destFile.delete()
                    if (!tempFile.renameTo(destFile)) {
                        tempFile.copyTo(destFile, overwrite = true)
                        tempFile.delete()
                    }
                    onProgress(UpdateDownloadProgress(destFile.length(), destFile.length()))
                    return@withContext Result.success(destFile)
                }
            } catch (e: Exception) {
                lastErr = e
                if (tempFile.exists()) tempFile.delete()
            }
        }
        Result.failure(lastErr ?: Exception("APK download failed"))
    }

    fun launchApkInstaller(context: Context, apkFile: File): Result<Unit> {
        return try {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
