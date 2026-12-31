package com.edustride.app.util

import android.app.DownloadManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import android.widget.Toast
import com.edustride.app.BuildConfig
import com.edustride.app.EduStrideApp
import com.edustride.app.SecureTokenStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

object IstTime {
    val ZONE: ZoneId = ZoneId.of("Asia/Kolkata")
    val DAYS_OF_WEEK = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    val MONTHS = listOf(
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    )

    fun now(): ZonedDateTime = ZonedDateTime.now(ZONE)

    fun todayIso(): String = now().toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)

    fun yesterdayIso(): String = now().toLocalDate().minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE)

    fun currentDayName(): String = now().dayOfWeek.name.lowercase().replaceFirstChar { it.uppercase() }

    fun currentYear(): Int = now().year

    fun formatDisplayDate(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
        return try {
            val zdt = if (iso.length == 10) {
                LocalDate.parse(iso).atStartOfDay(ZONE)
            } else {
                Instant.parse(iso).atZone(ZONE)
            }
            zdt.format(DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH))
        } catch (_: Exception) {
            iso.take(10)
        }
    }

    fun formatDisplayTime(iso: String?): String {
        if (iso.isNullOrBlank()) return ""
        return try {
            val zdt = Instant.parse(iso).atZone(ZONE)
            zdt.format(DateTimeFormatter.ofPattern("hh:mm a", Locale.ENGLISH))
        } catch (_: Exception) {
            ""
        }
    }

    fun formatShortDateTime(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
        return try {
            val zdt = Instant.parse(iso).atZone(ZONE)
            zdt.format(DateTimeFormatter.ofPattern("dd MMM, hh:mm a", Locale.ENGLISH))
        } catch (_: Exception) {
            iso.take(16)
        }
    }

    /**
     * Parses a timetable range like "04:00 PM - 05:30 PM" or "12:00 PM - 01:00 PM"
     * and returns "LIVE", "UPCOMING", or "DONE" relative to current IST time.
     */
    fun getPeriodStatus(day: String, timeRange: String): String {
        if (!day.equals(currentDayName(), ignoreCase = true)) return "SCHEDULED"
        val parts = timeRange.split("-", "–", "to").map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return "UPCOMING"
        val start = parseTimeOfDay(parts[0]) ?: return "UPCOMING"
        val end = if (parts.size >= 2) parseTimeOfDay(parts[1]) else start.plusMinutes(60)
        val nowTime = now().toLocalTime()
        return when {
            end != null && !nowTime.isBefore(start) && nowTime.isBefore(end) -> "LIVE"
            end != null && !nowTime.isBefore(end) -> "DONE"
            else -> "UPCOMING"
        }
    }

    private fun parseTimeOfDay(raw: String): LocalTime? {
        val cleaned = raw.trim().uppercase(Locale.ENGLISH)
        val regex = Regex("""(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?""")
        val m = regex.find(cleaned) ?: return null
        var hour = m.groupValues[1].toIntOrNull() ?: return null
        val minute = m.groupValues[2].toIntOrNull() ?: 0
        val ampm = m.groupValues[3]
        if (ampm == "PM" && hour < 12) hour += 12
        if (ampm == "AM" && hour == 12) hour = 0
        if (hour !in 0..23 || minute !in 0..59) return null
        return LocalTime.of(hour, minute)
    }

    fun formatDurationMinutes(mins: Int?): String {
        if (mins == null || mins < 0) return "—"
        val h = mins / 60
        val m = mins % 60
        return if (h > 0) "${h}h ${m}m" else "${m}m"
    }
}

object FileUtils {
    fun String.toPlainRequestBody(): RequestBody =
        this.toRequestBody("text/plain".toMediaTypeOrNull())

    suspend fun uriToMultipart(
        context: Context,
        uri: Uri,
        fieldName: String,
        maxBytes: Long
    ): Result<MultipartBody.Part> = withContext(Dispatchers.IO) {
        try {
            val resolver = context.contentResolver
            val mimeType = resolver.getType(uri) ?: "application/octet-stream"
            var fileName = "upload_${System.currentTimeMillis()}"
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0) {
                        cursor.getString(nameIdx)?.takeIf { it.isNotBlank() }?.let { fileName = it }
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        val size = cursor.getLong(sizeIdx)
                        if (size > maxBytes) {
                            return@withContext Result.failure(Exception("File exceeds ${maxBytes / (1024 * 1024)} MB limit"))
                        }
                    }
                }
            }
            val out = ByteArrayOutputStream()
            val input = resolver.openInputStream(uri)
                ?: return@withContext Result.failure(Exception("Unable to read selected file"))
            input.use { stream ->
                val buf = ByteArray(16 * 1024)
                var totalRead = 0L
                while (true) {
                    val read = stream.read(buf)
                    if (read == -1) break
                    totalRead += read
                    if (totalRead > maxBytes) {
                        return@withContext Result.failure(Exception("File exceeds ${maxBytes / (1024 * 1024)} MB limit"))
                    }
                    out.write(buf, 0, read)
                }
            }
            val bytes = out.toByteArray()
            var safeName = fileName.replace(Regex("""[^\w.\- ]"""), "_").trim()
            if (safeName.isEmpty()) safeName = "upload_${System.currentTimeMillis()}"
            val hasExt = safeName.contains('.') && safeName.substringAfterLast('.').isNotBlank()
            if (!hasExt) {
                val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() }
                if (ext != null) safeName = "$safeName.$ext"
            }
            val reqBody = bytes.toRequestBody(mimeType.toMediaTypeOrNull())
            Result.success(MultipartBody.Part.createFormData(fieldName, safeName, reqBody))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun fileToMultipart(file: File, fieldName: String, mimeType: String): MultipartBody.Part {
        val body = file.asRequestBody(mimeType.toMediaTypeOrNull())
        return MultipartBody.Part.createFormData(fieldName, file.name, body)
    }

    fun downloadOrOpenUrl(context: Context, url: String, fileName: String? = null) {
        val clean = url.trim()
        if (clean.isEmpty()) return
        try {
            val safeName = (fileName?.takeIf { it.isNotBlank() }
                ?: clean.substringAfterLast('/').substringBefore('?').ifBlank { "EduStride_File" })
                .replace(Regex("""[^\w.\- ]"""), "_")
            val request = DownloadManager.Request(Uri.parse(clean)).apply {
                setTitle(safeName)
                setDescription("Downloading from EduStride")
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
                val token = SecureTokenStore.readToken(context)
                val targetHttpUrl = clean.toHttpUrlOrNull()
                val apiBaseUrl = EduStrideApp.instance.prefs.getApiBaseUrl().toHttpUrlOrNull()
                val isSameApiOrigin = targetHttpUrl != null &&
                    apiBaseUrl != null &&
                    targetHttpUrl.host.equals(apiBaseUrl.host, ignoreCase = true) &&
                    targetHttpUrl.port == apiBaseUrl.port &&
                    (targetHttpUrl.scheme.equals("https", ignoreCase = true) ||
                        (BuildConfig.DEBUG && targetHttpUrl.scheme.equals("http", ignoreCase = true)))
                if (token.isNotEmpty() && isSameApiOrigin) {
                    addRequestHeader("Authorization", "Bearer $token")
                }
            }
            val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.enqueue(request)
            Toast.makeText(context, "Downloading $safeName...", Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            openExternalUrl(context, clean)
        }
    }

    fun openExternalUrl(context: Context, url: String) {
        val clean = url.trim()
        if (clean.isEmpty()) return
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(clean)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(context, "Unable to open link", Toast.LENGTH_SHORT).show()
        }
    }

    fun copyToClipboard(context: Context, label: String, text: String) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
        Toast.makeText(context, "$label copied", Toast.LENGTH_SHORT).show()
    }
}
