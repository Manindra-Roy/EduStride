package com.edustride.app.data.local

import android.content.Context
import com.edustride.app.BuildConfig

class AppPreferences(context: Context) {
    companion object {
        const val PREFS_NAME = "edustride_prefs"
        private const val KEY_API_URL = "api_base_url"
        private const val KEY_SOCKET_URL = "socket_url"
        private const val KEY_THEME_MODE = "theme_mode"
        private const val KEY_THEME_ACCENT = "theme_accent"
        private const val KEY_SYSTEM_ACCENT = "system_accent"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_USER_EMAIL = "user_email"
        private const val KEY_USER_CLASS = "user_class"
        private const val KEY_USER_NAME = "user_name"
        private const val KEY_CHAT_STEALTH = "chat_stealth"
        private const val KEY_IN_APP_TOASTS = "in_app_toasts"
        private const val KEY_BG_PUSH_ENABLED = "bg_push_enabled"
        private const val KEY_GATE_ALERTS_ENABLED = "gate_alerts_enabled"
        const val KEY_ACTIVE_INST_ID = "active_institution_id"
        private const val KEY_ACTIVE_INST_CODE = "active_institution_code"
        private const val KEY_ACTIVE_INST_NAME = "active_institution_name"
        private const val KEY_ACTIVE_INST_TAGLINE = "active_institution_tagline"
        private const val KEY_ACTIVE_INST_LOGO = "active_institution_logo"
        private const val KEY_LAST_INST_CODE = "last_institution_code"
    }

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getApiBaseUrl(): String {
        val saved = prefs.getString(KEY_API_URL, "").orEmpty().trim().trimEnd('/')
        if (saved.isNotEmpty() && isValidServerUrl(saved)) {
            return saved
        }
        return BuildConfig.DEFAULT_API_URL.trimEnd('/')
    }

    fun setApiBaseUrl(url: String): Boolean {
        val clean = url.trim().trimEnd('/')
        if (clean.isEmpty()) {
            prefs.edit()
                .remove(KEY_API_URL)
                .putString(KEY_SOCKET_URL, BuildConfig.DEFAULT_API_URL.trimEnd('/'))
                .apply()
            return true
        }
        if (!isValidServerUrl(clean)) return false
        prefs.edit()
            .putString(KEY_API_URL, clean)
            .putString(KEY_SOCKET_URL, clean)
            .apply()
        return true
    }

    fun isValidServerUrl(url: String): Boolean {
        val lower = url.lowercase()
        if (lower.startsWith("https://")) return url.length > 8
        if (BuildConfig.DEBUG && lower.startsWith("http://")) return url.length > 7
        return false
    }

    fun isDarkMode(): Boolean = prefs.getString(KEY_THEME_MODE, "dark") != "light"

    fun setDarkMode(dark: Boolean) {
        prefs.edit().putString(KEY_THEME_MODE, if (dark) "dark" else "light").apply()
    }

    fun getUserAccent(): String? = prefs.getString(KEY_THEME_ACCENT, null)?.takeIf { it.isNotBlank() }

    fun setUserAccent(accent: String?) {
        prefs.edit().apply {
            if (accent.isNullOrBlank()) remove(KEY_THEME_ACCENT) else putString(KEY_THEME_ACCENT, accent)
        }.apply()
    }

    fun getSystemAccent(): String = prefs.getString(KEY_SYSTEM_ACCENT, "indigo") ?: "indigo"

    fun setSystemAccent(accent: String) {
        prefs.edit().putString(KEY_SYSTEM_ACCENT, accent).apply()
    }

    fun getEffectiveAccent(): String = getUserAccent() ?: getSystemAccent()

    fun isChatStealth(): Boolean = prefs.getBoolean(KEY_CHAT_STEALTH, false)

    fun setChatStealth(stealth: Boolean) {
        prefs.edit().putBoolean(KEY_CHAT_STEALTH, stealth).apply()
    }

    fun areInAppToastsEnabled(): Boolean = prefs.getBoolean(KEY_IN_APP_TOASTS, true)

    fun setInAppToastsEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_IN_APP_TOASTS, enabled).apply()
    }

    fun isBackgroundPushEnabled(): Boolean = prefs.getBoolean(KEY_BG_PUSH_ENABLED, true)

    fun setBackgroundPushEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_BG_PUSH_ENABLED, enabled).apply()
    }

    fun areGateAlertsEnabled(): Boolean = prefs.getBoolean(KEY_GATE_ALERTS_ENABLED, true)

    fun setGateAlertsEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_GATE_ALERTS_ENABLED, enabled).apply()
    }

    /**
     * Syncs lightweight session metadata so BackgroundSocketService stays aligned
     * with the authenticated native session.
     */
    fun saveBackgroundSession(userId: String, email: String, name: String, roomsCsv: String) {
        val apiBase = getApiBaseUrl()
        prefs.edit()
            .putString(KEY_USER_ID, userId)
            .putString(KEY_USER_EMAIL, email)
            .putString(KEY_USER_NAME, name)
            .putString(KEY_USER_CLASS, roomsCsv)
            .putString(KEY_SOCKET_URL, apiBase)
            .apply()
    }

    fun getActiveInstitutionId(): String = prefs.getString(KEY_ACTIVE_INST_ID, "").orEmpty().trim()
    fun getActiveInstitutionCode(): String = prefs.getString(KEY_ACTIVE_INST_CODE, "").orEmpty().trim()
    fun getActiveInstitutionName(): String = prefs.getString(KEY_ACTIVE_INST_NAME, "").orEmpty().trim()
    fun getActiveInstitutionTagline(): String = prefs.getString(KEY_ACTIVE_INST_TAGLINE, "").orEmpty().trim()
    fun getActiveInstitutionLogo(): String? = prefs.getString(KEY_ACTIVE_INST_LOGO, null)?.takeIf { it.isNotBlank() }

    fun setActiveInstitution(id: String, code: String, name: String, tagline: String, logoUrl: String?) {
        prefs.edit()
            .putString(KEY_ACTIVE_INST_ID, id.trim())
            .putString(KEY_ACTIVE_INST_CODE, code.trim().uppercase())
            .putString(KEY_ACTIVE_INST_NAME, name.trim())
            .putString(KEY_ACTIVE_INST_TAGLINE, tagline.trim())
            .apply {
                if (logoUrl.isNullOrBlank()) remove(KEY_ACTIVE_INST_LOGO) else putString(KEY_ACTIVE_INST_LOGO, logoUrl)
            }
            .apply()
    }

    fun clearActiveInstitution() {
        prefs.edit()
            .remove(KEY_ACTIVE_INST_ID)
            .remove(KEY_ACTIVE_INST_CODE)
            .remove(KEY_ACTIVE_INST_NAME)
            .remove(KEY_ACTIVE_INST_TAGLINE)
            .remove(KEY_ACTIVE_INST_LOGO)
            .apply()
    }

    fun getLastInstitutionCode(): String = prefs.getString(KEY_LAST_INST_CODE, "").orEmpty().trim().uppercase()

    fun setLastInstitutionCode(code: String) {
        val clean = code.trim().uppercase()
        prefs.edit().apply {
            if (clean.isEmpty()) remove(KEY_LAST_INST_CODE) else putString(KEY_LAST_INST_CODE, clean)
        }.apply()
    }

    fun clearBackgroundSession() {
        prefs.edit()
            .remove(KEY_USER_ID)
            .remove(KEY_USER_EMAIL)
            .remove(KEY_USER_NAME)
            .remove(KEY_USER_CLASS)
            .remove(KEY_CHAT_STEALTH)
            .remove(KEY_ACTIVE_INST_ID)
            .remove(KEY_ACTIVE_INST_CODE)
            .remove(KEY_ACTIVE_INST_NAME)
            .remove(KEY_ACTIVE_INST_TAGLINE)
            .remove(KEY_ACTIVE_INST_LOGO)
            .apply()
    }

    fun resolveAssetUrl(rawUrl: String?): String? {
        val clean = rawUrl?.trim().orEmpty()
        if (clean.isEmpty()) return null
        if (clean.startsWith("https://", ignoreCase = true) ||
            (BuildConfig.DEBUG && clean.startsWith("http://", ignoreCase = true))
        ) {
            return clean
        }
        if (clean.startsWith("/")) {
            return "${getApiBaseUrl()}$clean"
        }
        return null
    }
}
