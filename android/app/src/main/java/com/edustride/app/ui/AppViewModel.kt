package com.edustride.app.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.edustride.app.BackgroundSocketService
import com.edustride.app.EduStrideApp
import com.edustride.app.SecureTokenStore
import com.edustride.app.data.model.InstitutionDto
import com.edustride.app.data.model.LoginInstitutionOption
import com.edustride.app.data.model.LoginResult
import com.edustride.app.data.model.SharedGson
import com.edustride.app.data.model.SpecialBatchDto
import com.edustride.app.data.model.UserDto
import com.google.gson.JsonParser
import retrofit2.HttpException
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.util.AppUpdateInfo
import com.edustride.app.util.AppUpdateManager
import com.edustride.app.util.FileUtils
import com.edustride.app.util.UpdateDownloadProgress
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import java.io.File
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class InAppBanner(
    val id: Long = System.currentTimeMillis(),
    val title: String,
    val message: String,
    val targetRoute: String = "dashboard"
)

data class AppSessionState(
    val isBootstrapping: Boolean = true,
    val user: UserDto? = null,
    val institution: InstitutionDto? = null,
    val activeInstitutionId: String? = null,
    val systemInitialized: Boolean = true,
    val classes: List<String> = emptyList(),
    val enrolledBatchIds: List<String> = emptyList(),
    val isDarkMode: Boolean = true,
    val systemAccent: String = "indigo",
    val userAccent: String? = null,
    val serverUrl: String = "",
    val socketConnected: Boolean = false,
    val inAppToastsEnabled: Boolean = true,
    val backgroundPushEnabled: Boolean = true,
    val gateAlertsEnabled: Boolean = true,
    val availableUpdate: AppUpdateInfo? = null,
    val showUpdateSheet: Boolean = false,
    val isCheckingUpdate: Boolean = false,
    val isDownloadingUpdate: Boolean = false,
    val updateProgress: UpdateDownloadProgress = UpdateDownloadProgress(),
    val downloadedUpdateFile: File? = null,
    val updateError: String? = null,
    val updateStatusMessage: String? = null,
    val activeBanner: InAppBanner? = null,
    val pendingDeepLinkRoute: String? = null
) {
    val effectiveAccent: String get() = userAccent ?: systemAccent
}

class AppViewModel : ViewModel() {
    private val app = EduStrideApp.instance
    private val prefs = app.prefs
    private val api = app.apiClient.api
    private val cache = app.cache
    val socket = app.socketManager
    val callManager = app.callManager
    val callState = callManager.state

    private val _state = MutableStateFlow(
        AppSessionState(
            isDarkMode = prefs.isDarkMode(),
            systemAccent = prefs.getSystemAccent(),
            userAccent = prefs.getUserAccent(),
            serverUrl = prefs.getApiBaseUrl(),
            inAppToastsEnabled = prefs.areInAppToastsEnabled(),
            backgroundPushEnabled = prefs.isBackgroundPushEnabled(),
            gateAlertsEnabled = prefs.areGateAlertsEnabled()
        )
    )
    val state: StateFlow<AppSessionState> = _state.asStateFlow()

    init {
        observeAuthEvents()
        observeSocket()
        bootstrap()
    }

    private fun observeAuthEvents() {
        viewModelScope.launch {
            app.apiClient.unauthorizedEvents.collect {
                clearLocalSession()
            }
        }
    }

    private fun observeSocket() {
        viewModelScope.launch {
            socket.isConnected.collect { connected ->
                _state.update { it.copy(socketConnected = connected) }
            }
        }
        viewModelScope.launch {
            socket.events.collect { ev ->
                val me = _state.value.user ?: return@collect
                if (ev is RealtimeEvent.SessionPromoted) {
                    launch {
                        cache.cacheStudentsForClass("ALL", emptyList())
                        val refreshedClasses = refreshClasses()
                        safeApiCall { api.getMe() }.onSuccess { auth ->
                            auth.user?.let { freshUser ->
                                cache.saveObject("current_user", freshUser)
                                auth.institution?.let { cache.saveObject("current_institution", it) }
                                _state.update { s ->
                                    s.copy(
                                        user = freshUser,
                                        institution = auth.institution ?: s.institution
                                    )
                                }
                                connectRealtimeForUser(freshUser, refreshedClasses, _state.value.enrolledBatchIds)
                            }
                        }
                    }
                    if (prefs.areInAppToastsEnabled()) {
                        val staffClassRoute = _state.value.classes.firstOrNull()
                            ?.let { "class/${android.net.Uri.encode(it)}" }
                            ?: "dashboard"
                        when {
                            ev.rollback -> showBanner(
                                "Session Rollback",
                                "An academic session promotion was rolled back.",
                                if (me.isStaff) staffClassRoute else "dashboard"
                            )
                            ev.newClass.isNotBlank() -> showBanner(
                                "Session Promoted",
                                "Promoted from Class ${ev.oldClass} to Class ${ev.newClass} (${ev.academicYear}).",
                                "dashboard"
                            )
                            else -> showBanner(
                                "Session Promotion Complete",
                                "Processed ${ev.count} student(s) for Academic Year ${ev.academicYear}.",
                                staffClassRoute
                            )
                        }
                    }
                    return@collect
                }
                if (!prefs.areInAppToastsEnabled()) return@collect
                when (ev) {
                    is RealtimeEvent.NewMessage -> {
                        val isSelf = ev.message.senderId == me.id
                        if (!isSelf && !socket.isViewingChatRoom(ev.message.classLevel)) {
                            val roomLabel = if (ev.message.classLevel.startsWith("BATCH_", true)) "Batch Chat" else "Class ${ev.message.classLevel}"
                            val preview = ev.message.parsedAttachment()?.let {
                                when (it.type) {
                                    "audio" -> "Sent a voice note"
                                    "image" -> "Sent an image"
                                    else -> "Sent ${it.displayName}"
                                }
                            } ?: ev.message.messageText.take(80)
                            val target = if (ev.message.classLevel.isNotBlank()) "chats?room=${android.net.Uri.encode(ev.message.classLevel)}" else "chats"
                            showBanner(roomLabel, "${ev.message.senderName}: $preview", target)
                        }
                    }
                    is RealtimeEvent.NewStudyMaterial -> {
                        showBanner(ev.title, ev.body, if (ev.isSpecialBatch && me.isStaff) "special-batches" else "lms")
                    }
                    is RealtimeEvent.NewNotice -> {
                        showBanner("Notice: ${ev.subject}", ev.body, "dashboard")
                    }
                    is RealtimeEvent.GateScan -> {
                        if (me.isStaff && prefs.areGateAlertsEnabled()) {
                            val evType = ev.log.eventType.ifBlank { "ENTRY" }
                            val verb = if (evType.equals("EXIT", true)) "exited campus" else "entered campus"
                            val stObj = ev.log.studentObj()
                            val stName = stObj?.name?.ifBlank { null } ?: "Student"
                            val clsSuffix = stObj?.classLevel?.takeIf { it.isNotBlank() }?.let { " (Class $it)" } ?: ""
                            showBanner("Gate $evType", "$stName$clsSuffix $verb", "biometric-gate")
                        }
                    }
                    is RealtimeEvent.IncomingCall -> Unit
                    else -> Unit
                }
            }
        }
    }

    fun clearUpdateError() {
        _state.update { it.copy(updateError = null) }
    }

    private fun showBanner(title: String, message: String, targetRoute: String) {
        val banner = InAppBanner(title = title, message = message, targetRoute = targetRoute)
        _state.update { it.copy(activeBanner = banner) }
        viewModelScope.launch {
            delay(4500L)
            _state.update { cur -> if (cur.activeBanner?.id == banner.id) cur.copy(activeBanner = null) else cur }
        }
    }

    fun dismissBanner() {
        _state.update { it.copy(activeBanner = null) }
    }

    fun consumeDeepLink(route: String?) {
        _state.update { it.copy(pendingDeepLinkRoute = route) }
    }

    fun bootstrap() {
        viewModelScope.launch {
            // 1. Instant cold-start hydration from Room cache
            val cachedUser = cache.readObject("current_user", UserDto::class.java)
            val cachedInst = cache.readObject("current_institution", InstitutionDto::class.java)
            val savedInstId = prefs.getActiveInstitutionId().ifBlank { null }
            val cachedClasses = cache.readList<String>("classes_list", CacheRepository.listType<String>()) ?: emptyList()
            val token = SecureTokenStore.readToken(app)

            if (token.isNotEmpty() && cachedUser != null) {
                callManager.syncUserIdentity(cachedUser.email, cachedUser.displayName(), cachedUser.isStaff)
                val shouldLoadCampus = !cachedUser.isPlatformAdmin || !savedInstId.isNullOrBlank()
                _state.update {
                    it.copy(
                        user = cachedUser,
                        institution = cachedInst,
                        activeInstitutionId = savedInstId,
                        classes = if (shouldLoadCampus) cachedClasses else emptyList(),
                        userAccent = cachedUser.themeColor ?: prefs.getUserAccent(),
                        isBootstrapping = false
                    )
                }
                if (shouldLoadCampus) {
                    connectRealtimeForUser(cachedUser, cachedClasses, emptyList())
                }
            }

            // 2. Fetch system theme + init status + classes in background
            launch {
                safeApiCall { api.getSystemTheme() }.onSuccess { resp ->
                    resp.themeColor?.let { accent ->
                        prefs.setSystemAccent(accent)
                        _state.update { it.copy(systemAccent = accent) }
                    }
                }
            }
            launch {
                safeApiCall { api.getCallSettings() }.onSuccess { resp ->
                    callManager.setStudentCallsEnabledState(resp.studentCallsEnabled)
                }
            }
            launch {
                safeApiCall { api.getInitStatus() }.onSuccess { resp ->
                    _state.update { it.copy(systemInitialized = resp.initialized) }
                }
            }
            if (cachedUser == null || !cachedUser.isPlatformAdmin || !savedInstId.isNullOrBlank()) {
                launch { refreshClasses() }
            }
            launch { checkForAppUpdate(silent = true) }

            // 3. Validate session with /api/auth/me
            if (token.isNotEmpty()) {
                val res = safeApiCall { api.getMe() }
                res.onSuccess { auth ->
                    val freshUser = auth.user
                    if (freshUser != null) {
                        onAuthenticated(freshUser, token, auth.institution, persistToken = false)
                    } else {
                        clearLocalSession()
                    }
                }.onFailure { err ->
                    val httpCode = (err.cause as? HttpException)?.code()
                    // If PlatformAdmin's saved active institution was deleted/invalid, clear just that and retry
                    if ((httpCode == 400 || httpCode == 404) && prefs.getActiveInstitutionId().isNotBlank()) {
                        callManager.resetTenantState()
                        prefs.clearBackgroundSession()
                        cache.clearTenantCache()
                        socket.disconnect()
                        try {
                            app.stopService(Intent(app, BackgroundSocketService::class.java))
                        } catch (_: Exception) {
                        }
                        prefs.setSystemAccent("indigo")
                        _state.update { it.copy(activeInstitutionId = null, institution = null, classes = emptyList(), enrolledBatchIds = emptyList(), systemAccent = "indigo") }
                        val retry = safeApiCall { api.getMe() }
                        retry.onSuccess { auth ->
                            val freshUser = auth.user
                            if (freshUser != null) {
                                onAuthenticated(freshUser, token, auth.institution, persistToken = false)
                            } else {
                                clearLocalSession()
                            }
                        }.onFailure {
                            clearLocalSession()
                        }
                    } else if (cachedUser == null || httpCode == 401) {
                        clearLocalSession()
                    }
                }
            }
            _state.update { it.copy(isBootstrapping = false) }
        }
    }

    suspend fun login(email: String, password: String, institutionCode: String? = null): LoginResult {
        val cleanCode = institutionCode?.trim()?.uppercase().orEmpty()
        val payload = buildMap<String, Any?> {
            put("email", email.trim())
            put("password", password.trim())
            if (cleanCode.isNotEmpty()) put("institution_code", cleanCode)
        }
        return try {
            val auth = api.login(payload)
            val token = auth.token
            val user = auth.user
            if (!token.isNullOrBlank() && user != null) {
                if (user.isPlatformAdmin) {
                    prefs.setLastInstitutionCode("")
                    prefs.clearActiveInstitution()
                } else {
                    val codeToSave = auth.institution?.code?.takeIf { it.isNotBlank() } ?: cleanCode
                    if (codeToSave.isNotEmpty() && codeToSave != "PLATFORM") {
                        prefs.setLastInstitutionCode(codeToSave)
                    }
                    prefs.clearActiveInstitution()
                }
                val authRes = onAuthenticated(user, token, auth.institution)
                authRes.fold(
                    onSuccess = { LoginResult.Success(user) },
                    onFailure = { LoginResult.Failure(it.message ?: "Unable to store session") }
                )
            } else {
                LoginResult.Failure(auth.message ?: "Invalid server response")
            }
        } catch (e: HttpException) {
            val raw = try { e.response()?.errorBody()?.string() } catch (_: Exception) { null }
            if (e.code() == 409 && !raw.isNullOrBlank()) {
                try {
                    val obj = JsonParser.parseString(raw).asJsonObject
                    if (obj.get("requires_institution_code")?.asBoolean == true) {
                        val msg = obj.get("message")?.takeIf { !it.isJsonNull }?.asString
                            ?: "Multiple institutions match this account. Please select one."
                        val options = mutableListOf<LoginInstitutionOption>()
                        obj.getAsJsonArray("institutions")?.forEach { elem ->
                            try {
                                options.add(SharedGson.fromJson(elem, LoginInstitutionOption::class.java))
                            } catch (_: Exception) {
                            }
                        }
                        return LoginResult.RequiresInstitutionCode(msg, options)
                    }
                } catch (_: Exception) {
                }
            }
            val msg = com.edustride.app.data.model.extractApiErrorMessage(raw, "Sign in failed (HTTP ${e.code()})")
            LoginResult.Failure(msg)
        } catch (e: Exception) {
            LoginResult.Failure(e.message ?: "Network error — check your connection.")
        }
    }

    suspend fun register(
        email: String,
        password: String,
        role: String,
        classLevel: String? = null,
        rollNumber: String? = null,
        studentId: String? = null,
        autoLoginIfRoot: Boolean = false
    ): Result<UserDto> {
        val body = mutableMapOf<String, Any?>(
            "email" to email.trim(),
            "password" to password.trim(),
            "role" to role
        )
        if (role == "Student") {
            if (!studentId.isNullOrBlank()) {
                body["student_id"] = studentId.trim()
            } else {
                body["class_level"] = classLevel?.trim().orEmpty()
                body["roll_number"] = rollNumber?.trim().orEmpty()
            }
        }
        val res = safeApiCall("Account creation failed") { api.register(body) }
        return res.fold(
            onSuccess = { auth ->
                val user = auth.user
                if (user != null) {
                    _state.update { it.copy(systemInitialized = true) }
                    if (autoLoginIfRoot && !auth.token.isNullOrBlank()) {
                        onAuthenticated(user, auth.token, auth.institution).map { user }
                    } else {
                        Result.success(user)
                    }
                } else {
                    Result.failure(Exception(auth.message ?: "Registration failed"))
                }
            },
            onFailure = { Result.failure(it) }
        )
    }

    private suspend fun onAuthenticated(
        user: UserDto,
        token: String,
        institution: InstitutionDto? = null,
        persistToken: Boolean = true
    ): Result<Unit> {
        if (persistToken && !SecureTokenStore.saveToken(app, token)) {
            return Result.failure(Exception("Unable to store secure session token on device"))
        }
        cache.saveObject("current_user", user)
        if (institution != null) {
            cache.saveObject("current_institution", institution)
            if (user.isPlatformAdmin) {
                prefs.setActiveInstitution(institution.id, institution.code, institution.name, institution.tagline, institution.logoUrl)
            }
        } else if (user.isPlatformAdmin && persistToken) {
            prefs.clearActiveInstitution()
            cache.saveObject("current_institution", null)
        }
        val activeInstId = if (user.isPlatformAdmin) prefs.getActiveInstitutionId().ifBlank { null } else null
        prefs.setUserAccent(user.themeColor)
        val resolvedSysAccent = institution?.themeColor?.takeIf { it.isNotBlank() } ?: if (user.isPlatformAdmin && activeInstId.isNullOrBlank()) "indigo" else prefs.getSystemAccent()
        prefs.setSystemAccent(resolvedSysAccent)
        institution?.settings?.let { st ->
            callManager.setStudentCallsEnabledState(st.studentCallsEnabled)
        }
        callManager.syncUserIdentity(user.email, user.displayName(), user.isStaff)
        val shouldLoadCampus = !user.isPlatformAdmin || !activeInstId.isNullOrBlank()
        val initialClasses = if (shouldLoadCampus) _state.value.classes else emptyList()
        if (shouldLoadCampus) {
            connectRealtimeForUser(user, initialClasses, emptyList())
        } else {
            socket.disconnect()
        }
        _state.update {
            it.copy(
                user = user,
                institution = institution,
                activeInstitutionId = activeInstId,
                classes = initialClasses,
                systemAccent = resolvedSysAccent,
                userAccent = user.themeColor,
                systemInitialized = true,
                isBootstrapping = false
            )
        }
        if (shouldLoadCampus) {
            // Hydrate fresh classes + special batches in viewModelScope so LoginScreen unmount never cancels it
            viewModelScope.launch {
                val classes = refreshClasses()
                val batches = safeApiCall { api.getSpecialBatches() }.getOrNull()?.data ?: emptyList()
                cache.saveObject("special_batches_list", batches)
                val batchIds = batches.map { it.id }.filter { it.isNotBlank() }
                _state.update { it.copy(enrolledBatchIds = batchIds) }
                connectRealtimeForUser(user, classes, batchIds)
            }
        }
        return Result.success(Unit)
    }

    fun enterInstitution(inst: InstitutionDto) {
        val currentUser = _state.value.user ?: return
        if (!currentUser.isPlatformAdmin || inst.id.isBlank()) return
        viewModelScope.launch {
            callManager.resetTenantState()
            socket.disconnect()
            cache.clearTenantCache()
            val accent = inst.themeColor.takeIf { it.isNotBlank() } ?: "indigo"
            prefs.setSystemAccent(accent)
            callManager.setStudentCallsEnabledState(inst.settings.studentCallsEnabled)
            prefs.setActiveInstitution(inst.id, inst.code, inst.name, inst.tagline, inst.logoUrl)
            cache.saveObject("current_institution", inst)
            _state.update {
                it.copy(
                    institution = inst,
                    activeInstitutionId = inst.id,
                    systemAccent = accent,
                    classes = emptyList(),
                    enrolledBatchIds = emptyList(),
                    socketConnected = false
                )
            }
            launch {
                safeApiCall { api.getSystemTheme() }.onSuccess { resp ->
                    resp.themeColor?.let { fetched ->
                        prefs.setSystemAccent(fetched)
                        _state.update { s -> s.copy(systemAccent = fetched) }
                    }
                }
            }
            launch {
                safeApiCall { api.getCallSettings() }.onSuccess { resp ->
                    callManager.setStudentCallsEnabledState(resp.studentCallsEnabled)
                }
            }
            val classes = refreshClasses()
            val batches = safeApiCall { api.getSpecialBatches() }.getOrNull()?.data ?: emptyList()
            cache.saveObject("special_batches_list", batches)
            val batchIds = batches.map { it.id }.filter { it.isNotBlank() }
            _state.update { it.copy(enrolledBatchIds = batchIds) }
            connectRealtimeForUser(currentUser, classes, batchIds)
        }
    }

    fun exitInstitution() {
        viewModelScope.launch {
            callManager.resetTenantState()
            socket.disconnect()
            prefs.clearBackgroundSession()
            cache.clearTenantCache()
            prefs.setSystemAccent("indigo")
            try {
                app.stopService(Intent(app, BackgroundSocketService::class.java))
            } catch (_: Exception) {
            }
            _state.update {
                it.copy(
                    institution = null,
                    activeInstitutionId = null,
                    systemAccent = "indigo",
                    classes = emptyList(),
                    enrolledBatchIds = emptyList(),
                    socketConnected = false,
                    activeBanner = null
                )
            }
        }
    }

    private fun connectRealtimeForUser(user: UserDto, classes: List<String>, batchIds: List<String>) {
        val rooms = linkedSetOf<String>()
        if (user.isStaff) {
            rooms.add("All")
            rooms.add("GATE_MONITOR")
            classes.forEach { rooms.add(it.uppercase()) }
        } else {
            val studentClass = user.studentProfileObj()?.classLevel?.uppercase()
            if (!studentClass.isNullOrBlank()) rooms.add(studentClass)
            val studentId = user.studentProfileId()
            if (studentId.isNotBlank()) rooms.add("USER_$studentId")
        }
        batchIds.forEach { rooms.add("BATCH_$it") }

        socket.connect(rooms)

        // Keep BackgroundSocketService aligned for notifications when app is backgrounded
        prefs.saveBackgroundSession(
            userId = user.id,
            email = user.email,
            name = user.displayName(),
            roomsCsv = rooms.joinToString(",")
        )
        if (prefs.isBackgroundPushEnabled()) {
            startBackgroundServiceSafely(app)
        }
    }

    fun ensureBackgroundServiceIfLoggedIn() {
        val u = _state.value.user
        val hasCampusContext = u != null && (!u.isPlatformAdmin || !_state.value.activeInstitutionId.isNullOrBlank())
        if (hasCampusContext && prefs.isBackgroundPushEnabled() && !BackgroundSocketService.isRunning()) {
            startBackgroundServiceSafely(app)
        }
    }

    fun setInAppToastsEnabled(enabled: Boolean) {
        prefs.setInAppToastsEnabled(enabled)
        _state.update { it.copy(inAppToastsEnabled = enabled) }
    }

    fun setBackgroundPushEnabled(enabled: Boolean) {
        prefs.setBackgroundPushEnabled(enabled)
        _state.update { it.copy(backgroundPushEnabled = enabled) }
        val u = _state.value.user
        val hasCampusContext = u != null && (!u.isPlatformAdmin || !_state.value.activeInstitutionId.isNullOrBlank())
        if (enabled && hasCampusContext) {
            startBackgroundServiceSafely(app)
        } else if (!enabled) {
            try {
                app.stopService(Intent(app, BackgroundSocketService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    fun setGateAlertsEnabled(enabled: Boolean) {
        prefs.setGateAlertsEnabled(enabled)
        _state.update { it.copy(gateAlertsEnabled = enabled) }
    }

    fun checkForAppUpdate(silent: Boolean = false) {
        if (!com.edustride.app.BuildConfig.ENABLE_SELF_UPDATE) {
            if (!silent) {
                _state.update { it.copy(updateStatusMessage = "Managed by Google Play Store") }
            }
            return
        }
        if (_state.value.isCheckingUpdate || _state.value.isDownloadingUpdate) return
        viewModelScope.launch {
            _state.update {
                it.copy(
                    isCheckingUpdate = true,
                    updateError = null,
                    updateStatusMessage = if (silent) it.updateStatusMessage else null
                )
            }
            val result = AppUpdateManager.fetchLatestUpdateInfo(prefs.getApiBaseUrl())
            result.onSuccess { info ->
                if (AppUpdateManager.isNewerThanInstalled(info)) {
                    _state.update {
                        it.copy(
                            isCheckingUpdate = false,
                            availableUpdate = info,
                            showUpdateSheet = true,
                            updateStatusMessage = "Update v${info.versionName} available"
                        )
                    }
                } else {
                    _state.update {
                        it.copy(
                            isCheckingUpdate = false,
                            availableUpdate = null,
                            showUpdateSheet = false,
                            updateStatusMessage = if (silent) null else "You're on the latest version (v${com.edustride.app.BuildConfig.VERSION_NAME})"
                        )
                    }
                }
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        isCheckingUpdate = false,
                        updateStatusMessage = if (silent) null else (err.message ?: "Unable to check for updates")
                    )
                }
            }
        }
    }

    fun openUpdateSheet() {
        if (_state.value.availableUpdate != null) {
            _state.update { it.copy(showUpdateSheet = true, updateError = null) }
        } else {
            checkForAppUpdate(silent = false)
        }
    }

    fun dismissUpdateSheet() {
        val upd = _state.value.availableUpdate
        if (upd?.isMandatory == true || _state.value.isDownloadingUpdate) return
        _state.update { it.copy(showUpdateSheet = false) }
    }

    fun startUpdateDownload() {
        val info = _state.value.availableUpdate ?: return
        if (_state.value.isDownloadingUpdate) return
        viewModelScope.launch {
            _state.update {
                it.copy(
                    isDownloadingUpdate = true,
                    updateError = null,
                    downloadedUpdateFile = null,
                    updateProgress = UpdateDownloadProgress()
                )
            }
            val res = AppUpdateManager.downloadApk(app, info) { prog ->
                _state.update { it.copy(updateProgress = prog) }
            }
            res.onSuccess { apkFile ->
                _state.update {
                    it.copy(
                        isDownloadingUpdate = false,
                        downloadedUpdateFile = apkFile,
                        updateError = null
                    )
                }
                if (AppUpdateManager.canRequestPackageInstalls(app)) {
                    AppUpdateManager.launchApkInstaller(app, apkFile).onFailure { err ->
                        _state.update { it.copy(updateError = err.message ?: "Could not open installer") }
                    }
                }
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        isDownloadingUpdate = false,
                        updateError = err.message ?: "Download failed. Please check your connection."
                    )
                }
            }
        }
    }

    fun installDownloadedApk(file: File) {
        AppUpdateManager.launchApkInstaller(app, file).onFailure { err ->
            _state.update { it.copy(updateError = err.message ?: "Installer launch failed") }
        }
    }

    private fun startBackgroundServiceSafely(context: Context) {
        try {
            val intent = Intent(context, BackgroundSocketService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (_: Exception) {
        }
    }

    suspend fun refreshClasses(): List<String> {
        val res = safeApiCall { api.getClasses() }
        val list = res.getOrNull()?.data
        if (list != null) {
            cache.saveObject("classes_list", list)
            _state.update { it.copy(classes = list) }
            return list
        }
        return _state.value.classes
    }

    suspend fun refreshCurrentUser() {
        safeApiCall { api.getMe() }.onSuccess { resp ->
            resp.user?.let { fresh ->
                cache.saveObject("current_user", fresh)
                resp.institution?.let { inst ->
                    cache.saveObject("current_institution", inst)
                    if (fresh.isPlatformAdmin) {
                        prefs.setActiveInstitution(inst.id, inst.code, inst.name, inst.tagline, inst.logoUrl)
                    }
                }
                callManager.syncUserIdentity(fresh.email, fresh.displayName(), fresh.isStaff)
                _state.update {
                    it.copy(
                        user = fresh,
                        institution = resp.institution ?: it.institution,
                        userAccent = fresh.themeColor
                    )
                }
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            safeApiCall { api.logout() }
            clearLocalSession()
        }
    }

    private suspend fun clearLocalSession() {
        callManager.syncUserIdentity(null, null, false)
        socket.disconnect()
        SecureTokenStore.clearToken(app)
        prefs.clearBackgroundSession()
        prefs.setSystemAccent("indigo")
        cache.clearAll()
        try {
            app.stopService(Intent(app, BackgroundSocketService::class.java))
        } catch (_: Exception) {
        }
        _state.update {
            it.copy(
                user = null,
                institution = null,
                activeInstitutionId = null,
                systemAccent = "indigo",
                classes = emptyList(),
                enrolledBatchIds = emptyList(),
                socketConnected = false,
                activeBanner = null
            )
        }
    }

    fun setDarkMode(dark: Boolean) {
        prefs.setDarkMode(dark)
        _state.update { it.copy(isDarkMode = dark) }
    }

    fun updateServerUrl(url: String): Boolean {
        val ok = prefs.setApiBaseUrl(url)
        if (ok) {
            _state.update { it.copy(serverUrl = prefs.getApiBaseUrl()) }
            bootstrap()
        }
        return ok
    }

    suspend fun updateUserAccent(accent: String?): Result<Unit> {
        val body = JsonObject().apply {
            if (accent == null) add("theme_color", JsonNull.INSTANCE)
            else addProperty("theme_color", accent)
        }
        val res = safeApiCall("Failed to update theme") {
            api.updateUserTheme(body)
        }
        return res.map {
            prefs.setUserAccent(accent)
            _state.update { st ->
                st.copy(
                    userAccent = accent,
                    user = st.user?.copy(themeColor = accent)
                )
            }
            _state.value.user?.let { cache.saveObject("current_user", it) }
        }
    }

    suspend fun updateSystemAccent(accent: String): Result<Unit> {
        val res = safeApiCall("Failed to update default accent") {
            api.updateSystemTheme(mapOf("theme_color" to accent))
        }
        return res.map {
            prefs.setSystemAccent(accent)
            _state.update { it.copy(systemAccent = accent) }
        }
    }

    suspend fun setStudentCallsEnabled(enabled: Boolean): Result<Boolean> {
        val res = safeApiCall("Failed to update student call setting") {
            api.updateCallSettings(mapOf("student_calls_enabled" to enabled))
        }
        return res.map { resp ->
            callManager.setStudentCallsEnabledState(resp.studentCallsEnabled)
            resp.studentCallsEnabled
        }
    }

    suspend fun uploadAvatar(uri: Uri): Result<String> {
        val partRes = FileUtils.uriToMultipart(app, uri, "avatar", 10L * 1024 * 1024)
        val part = partRes.getOrElse { return Result.failure(it) }
        val res = safeApiCall("Avatar upload failed") { api.uploadProfilePic(part) }
        return res.fold(
            onSuccess = { resp ->
                val url = resp.profilePic.orEmpty()
                _state.update { st -> st.copy(user = st.user?.copy(profilePic = url)) }
                _state.value.user?.let { cache.saveObject("current_user", it) }
                Result.success(url)
            },
            onFailure = { Result.failure(it) }
        )
    }

    suspend fun changePassword(currentPassword: String, newPassword: String): Result<String> {
        val res = safeApiCall("Password change failed") {
            api.changePassword(mapOf("currentPassword" to currentPassword, "newPassword" to newPassword))
        }
        return res.fold(
            onSuccess = { resp ->
                if (!resp.token.isNullOrBlank()) {
                    SecureTokenStore.saveToken(app, resp.token)
                    _state.value.user?.let { u ->
                        connectRealtimeForUser(u, _state.value.classes, _state.value.enrolledBatchIds)
                    }
                }
                Result.success(resp.message ?: "Password updated")
            },
            onFailure = { Result.failure(it) }
        )
    }
}
