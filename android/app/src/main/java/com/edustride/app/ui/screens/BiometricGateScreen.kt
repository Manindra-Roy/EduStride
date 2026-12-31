package com.edustride.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.IstTime
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun BiometricGateScreen(session: AppSessionState) {
    val user = session.user ?: return
    if (user.isStudent) {
        StudentGateLogsView(user = user)
    } else {
        StaffGateConsoleView(session = session, user = user)
    }
}

@Composable
private fun StudentGateLogsView(user: UserDto) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val app = EduStrideApp.instance
    val scope = rememberCoroutineScope()

    var dateFilter by remember { mutableStateOf("") }
    var stats by remember { mutableStateOf(GateLogsStatsDto()) }
    var logs by remember { mutableStateOf<List<GateEntryLogDto>>(emptyList()) }

    fun loadLogs() {
        scope.launch {
            safeApiCall { api.getBiometricLogs(date = dateFilter.ifBlank { null }) }.onSuccess { resp ->
                stats = resp.stats
                logs = resp.data
            }
        }
    }

    LaunchedEffect(user.id, dateFilter) { loadLogs() }
    LaunchedEffect(Unit) {
        app.socketManager.events.collect { ev ->
            if (ev is RealtimeEvent.GateScan) loadLogs()
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { SectionHeader("Campus Gate Logs", "Personal biometric entry & exit timeline (IST)") }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("Entries Today", stats.entriesToday.toString(), icon = Icons.Default.Login, tint = c.success, modifier = Modifier.weight(1f))
                KpiCard("Exits Today", stats.exitsToday.toString(), icon = Icons.Default.Logout, tint = c.warning, modifier = Modifier.weight(1f))
            }
        }

        item {
            EduSegmentedControl(
                options = listOf("All Dates", "Today", "Yesterday"),
                selectedIndex = when (dateFilter) {
                    IstTime.todayIso() -> 1
                    IstTime.yesterdayIso() -> 2
                    else -> 0
                },
                onSelect = { idx ->
                    dateFilter = when (idx) {
                        1 -> IstTime.todayIso()
                        2 -> IstTime.yesterdayIso()
                        else -> ""
                    }
                }
            )
        }

        if (logs.isEmpty()) {
            item { EmptyStateCard(Icons.Default.Fingerprint, "No Gate Scans", "No biometric entry or exit events recorded for this selection.") }
        }

        items(logs, key = { it.id }) { log ->
            val isEntry = log.eventType.equals("ENTRY", true)
            EduCard(contentPadding = 14.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatusPill(log.eventType, if (isEntry) c.success else c.warning, if (isEntry) c.successBg else c.warningBg)
                    Spacer(Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(IstTime.formatShortDateTime(log.timestamp), style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                        val detail = buildString {
                            if (log.durationMinutes != null) append("Stay ${IstTime.formatDurationMinutes(log.durationMinutes)} • ")
                            if (log.attendanceMarked) append("Attendance: ${log.attendanceSession.ifBlank { "Synced" }}")
                            else append("Gate ${log.deviceId}")
                        }
                        Text(detail, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    }
                }
            }
        }
    }
}

@Composable
private fun StaffGateConsoleView(session: AppSessionState, user: UserDto) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val scope = rememberCoroutineScope()

    var devices by remember { mutableStateOf<List<BiometricDeviceDto>>(emptyList()) }
    var selectedDeviceId by remember { mutableStateOf<String?>(null) }
    var templates by remember { mutableStateOf<List<FingerprintTemplateDto>>(emptyList()) }
    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var logs by remember { mutableStateOf<List<GateEntryLogDto>>(emptyList()) }
    var stats by remember { mutableStateOf(GateLogsStatsDto()) }

    var activeTab by remember { mutableIntStateOf(0) } // 0 = Feed, 1 = Enroll
    var showSettingsDrawer by remember { mutableStateOf(false) }
    var revealApiKey by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    // Filters
    var dateFilter by remember { mutableStateOf(IstTime.todayIso()) }
    var classFilter by remember { mutableStateOf("ALL") }
    var eventFilter by remember { mutableStateOf("ALL") }
    var search by remember { mutableStateOf("") }

    // Modals
    var showAddScanner by remember { mutableStateOf(false) }
    var showClearAllConfirm by remember { mutableStateOf(false) }
    var enrollWizardCmd by remember { mutableStateOf<PendingCommandDto?>(null) }

    val selectedDevice = devices.firstOrNull { it.deviceId == selectedDeviceId } ?: devices.firstOrNull()

    fun loadAll() {
        scope.launch {
            safeApiCall { api.getBiometricDevices() }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                devices = list
                if (selectedDeviceId == null && list.isNotEmpty()) selectedDeviceId = list.first().deviceId
            }
            safeApiCall {
                api.getBiometricLogs(
                    date = dateFilter.ifBlank { null },
                    classLevel = if (classFilter == "ALL") null else classFilter,
                    eventType = if (eventFilter == "ALL") null else eventFilter,
                    search = search.ifBlank { null }
                )
            }.onSuccess { resp ->
                stats = resp.stats
                logs = resp.data
            }
            val devId = selectedDeviceId ?: devices.firstOrNull()?.deviceId
            if (!devId.isNullOrBlank()) {
                safeApiCall { api.getBiometricTemplates(devId) }.onSuccess { templates = it.data ?: emptyList() }
            }
            if (students.isEmpty()) {
                safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { students = it.data ?: emptyList() }
            }
        }
    }

    LaunchedEffect(user.id, dateFilter, classFilter, eventFilter, selectedDeviceId) { loadAll() }
    LaunchedEffect(search) {
        delay(300L)
        loadAll()
    }

    // Adaptive polling + real-time Socket.IO events
    LaunchedEffect(selectedDeviceId) {
        while (true) {
            delay(10_000L)
            loadAll()
        }
    }

    LaunchedEffect(Unit) {
        app.socketManager.events.collect { ev ->
            when (ev) {
                is RealtimeEvent.GateScan -> loadAll()
                is RealtimeEvent.GateDeviceUpdated -> {
                    devices = devices.map { d ->
                        if (d.deviceId == ev.device.deviceId) ev.device.copy(apiKey = d.apiKey) else d
                    }
                }
                is RealtimeEvent.GateCommandUpdate -> {
                    val updatedCmd = PendingCommandDto(
                        commandId = ev.commandId,
                        action = ev.action,
                        slotId = ev.slotId,
                        studentName = ev.studentName,
                        fingerIndex = ev.fingerIndex,
                        fingerLabel = ev.fingerLabel,
                        status = ev.status,
                        step = ev.step,
                        progress = ev.progress,
                        message = ev.message
                    )
                    if (ev.action == "ENROLL") {
                        enrollWizardCmd = updatedCmd
                    } else if (enrollWizardCmd != null &&
                        ev.deviceId == selectedDeviceId &&
                        (ev.action == "NONE" || ev.status == "FAILED" || ev.status == "IDLE")
                    ) {
                        enrollWizardCmd = updatedCmd
                    }
                    if (ev.status == "COMPLETED" || ev.status == "FAILED") {
                        loadAll()
                    }
                }
                else -> Unit
            }
        }
    }

    fun updateDeviceField(body: Map<String, Any?>, successText: String) {
        val dev = selectedDevice ?: return
        scope.launch {
            safeApiCall("Update failed") { api.updateBiometricDevice(dev.deviceId, body) }
                .onSuccess { resp ->
                    resp.data?.let { updated ->
                        devices = devices.map { if (it.deviceId == updated.deviceId) updated else it }
                    }
                    feedback = true to successText
                }
                .onFailure { feedback = false to (it.message ?: "Failed") }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            SectionHeader(
                title = "Biometric Gate Scanner",
                subtitle = "Live ESP32 R307S telemetry, tray & enrollment",
                trailing = {
                    Row {
                        IconButton(onClick = { loadAll() }) { Icon(Icons.Default.Refresh, contentDescription = "Refresh") }
                        if (user.isSuperAdmin) {
                            IconButton(onClick = { showAddScanner = true }) { Icon(Icons.Default.AddCircleOutline, contentDescription = "Add Scanner", tint = c.accent) }
                        }
                    }
                }
            )
        }

        if (devices.size > 1) {
            item {
                FilterChipRow(
                    items = devices.map { it.deviceId },
                    selected = selectedDevice?.deviceId.orEmpty(),
                    onSelect = { selectedDeviceId = it },
                    labelMapper = { id -> devices.firstOrNull { it.deviceId == id }?.name ?: id }
                )
            }
        }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        // Hero Hardware Command Deck
        if (selectedDevice != null) {
            val dev = selectedDevice
            val drift = dev.totalTemplates != templates.size && dev.isOnline
            item {
                HeroGradientCard(watermarkIcon = Icons.Default.Fingerprint) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                StatusPill(
                                    if (dev.isOnline) "ONLINE" else "OFFLINE",
                                    if (dev.isOnline) c.success else c.danger,
                                    if (dev.isOnline) c.successBg else c.dangerBg,
                                    leadingDot = true
                                )
                                StatusPill("${templates.size}/1000", c.accent, c.accentSoft)
                            }
                            Spacer(Modifier.height(8.dp))
                            Text(dev.name, style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                            Text("${dev.deviceId} • ${dev.ipAddress.ifBlank { "No IP" }} • FW ${dev.firmwareVersion.ifBlank { "—" }}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                        }
                    }

                    if (drift) {
                        Spacer(Modifier.height(8.dp))
                        StatusPill("Sensor Drift Detected (R307S=${dev.totalTemplates} vs DB=${templates.size}) — Run Sync", c.warning, c.warningBg)
                    }

                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { updateDeviceField(mapOf("device_power_on" to !dev.devicePowerOn), if (!dev.devicePowerOn) "Power ON sent" else "Standby sent") },
                            colors = ButtonDefaults.buttonColors(containerColor = if (dev.devicePowerOn) c.success else c.surfaceMuted, contentColor = if (dev.devicePowerOn) Color.White else c.textPrimary),
                            modifier = Modifier.weight(1f)
                        ) { Text(if (dev.devicePowerOn) "Power ON" else "Standby") }

                        Button(
                            onClick = { updateDeviceField(mapOf("sensing_enabled" to !dev.sensingEnabled), if (!dev.sensingEnabled) "Scanner Active" else "Scanner Paused") },
                            colors = ButtonDefaults.buttonColors(containerColor = if (dev.sensingEnabled) MaterialTheme.colorScheme.primary else c.warning, contentColor = Color.White),
                            modifier = Modifier.weight(1f)
                        ) { Text(if (dev.sensingEnabled) "Sensing Active" else "Paused") }
                    }

                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = { showSettingsDrawer = !showSettingsDrawer }, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(if (showSettingsDrawer) "Hide Hardware & Tray Controls" else "Hardware, Tray v3.2 & Credentials")
                    }

                    if (showSettingsDrawer) {
                        Divider(color = c.border)
                        Spacer(Modifier.height(10.dp))

                        // Attendance & Alert Switches
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Auto-Mark Attendance", style = MaterialTheme.typography.bodyMedium, color = c.textPrimary)
                            Switch(checked = dev.autoMarkAttendance, onCheckedChange = {
                                updateDeviceField(mapOf("auto_mark_attendance" to it), "Auto-mark updated")
                            })
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Parent Alerts", style = MaterialTheme.typography.bodyMedium, color = c.textPrimary)
                            Switch(checked = dev.parentAlertsEnabled, onCheckedChange = {
                                updateDeviceField(mapOf("parent_alerts_enabled" to it), "Parent alerts updated")
                            })
                        }

                        // Cooldown quick selector
                        Text("Double-Scan Cooldown: ${dev.cooldownSeconds}s", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        Spacer(Modifier.height(4.dp))
                        FilterChipRow(
                            items = listOf("15", "60", "120", "300", "600"),
                            selected = dev.cooldownSeconds.toString(),
                            onSelect = { updateDeviceField(mapOf("cooldown_seconds" to it.toInt()), "Cooldown ${it}s") },
                            labelMapper = { "${it}s" }
                        )

                        Spacer(Modifier.height(12.dp))
                        Text("Motorized Cabinet Tray (v3.2 Smart)", style = MaterialTheme.typography.titleSmall, color = c.accent)
                        Spacer(Modifier.height(8.dp))
                        CabinetTrayVisualizer(
                            trayState = dev.trayState,
                            closedSwitchHit = dev.traySwitches.closed,
                            openSwitchHit = dev.traySwitches.open
                        )
                        if (dev.trayFault.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            StatusPill("FAULT: ${dev.trayFault}", c.danger, c.dangerBg)
                        }
                        Spacer(Modifier.height(8.dp))
                        FilterChipRow(
                            items = listOf("LIMIT_360", "TIMED_360", "ANGLE_180"),
                            selected = dev.trayConfig.mode,
                            onSelect = { mode ->
                                updateDeviceField(mapOf("tray_config" to mapOf("mode" to mode)), "Tray mode: $mode")
                            }
                        )
                        Spacer(Modifier.height(8.dp))
                        fun fireTray(action: String) {
                            scope.launch {
                                safeApiCall("Tray command failed") {
                                    api.sendTrayCommand(dev.deviceId, mapOf("action" to action, "duration_ms" to 200))
                                }.onSuccess { feedback = true to "Sent $action" }
                                    .onFailure { feedback = false to (it.message ?: "Error") }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilledTonalButton(onClick = { fireTray("TRAY_OPEN") }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Open") }
                            FilledTonalButton(onClick = { fireTray("TRAY_CLOSE") }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Close") }
                            Button(onClick = { fireTray("TRAY_STOP") }, colors = ButtonDefaults.buttonColors(containerColor = c.danger), modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("STOP") }
                            OutlinedButton(onClick = { fireTray("TRAY_HOME") }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Home") }
                        }
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(onClick = { fireTray("TRAY_NUDGE_OPEN") }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Nudge +") }
                            OutlinedButton(onClick = { fireTray("TRAY_NUDGE_CLOSE") }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Nudge -") }
                            OutlinedButton(onClick = {
                                scope.launch {
                                    safeApiCall("Reboot failed") { api.rebootBiometricDevice(dev.deviceId) }
                                        .onSuccess { feedback = true to "ESP32 reboot queued" }
                                }
                            }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(6.dp)) { Text("Reboot") }
                        }

                        // SuperAdmin ESP32 Credentials
                        if (user.isSuperAdmin && !dev.apiKey.isNullOrBlank()) {
                            Spacer(Modifier.height(12.dp))
                            Divider(color = c.border)
                            Spacer(Modifier.height(10.dp))
                            Text("ESP32 Setup Credentials (config.h)", style = MaterialTheme.typography.titleSmall, color = c.warning)
                            Spacer(Modifier.height(6.dp))
                            val maskedKey = if (revealApiKey) dev.apiKey else "•".repeat(16) + dev.apiKey.takeLast(4)
                            Text("SERVER_BASE_URL: ${session.serverUrl}", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = c.textSecondary)
                            Text("DEVICE_ID: ${dev.deviceId}", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = c.textSecondary)
                            Text("DEVICE_API_KEY: $maskedKey", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = c.textPrimary)
                            Spacer(Modifier.height(6.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { revealApiKey = !revealApiKey }) { Text(if (revealApiKey) "Hide" else "Reveal") }
                                OutlinedButton(onClick = { FileUtils.copyToClipboard(context, "Device API Key", dev.apiKey) }) { Text("Copy Key") }
                                OutlinedButton(onClick = {
                                    updateDeviceField(mapOf("regenerate_key" to true), "API Key regenerated")
                                }) { Text("Rotate", color = c.danger) }
                            }
                        }
                    }
                }
            }

            // Live Pending Command Banner
            if (dev.pendingCommand.action != "NONE" && dev.pendingCommand.status != "IDLE") {
                item {
                    EduCard(containerColor = c.accentSoft, borderColor = c.accent) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Hardware Command: ${dev.pendingCommand.action} (${dev.pendingCommand.status})", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                Text(dev.pendingCommand.message.ifBlank { dev.pendingCommand.studentName }, style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                            }
                            TextButton(onClick = {
                                scope.launch {
                                    safeApiCall { api.cancelBiometricCommand(dev.deviceId, mapOf("clear_queue" to false)) }
                                        .onSuccess { loadAll(); feedback = true to "Command cancelled" }
                                }
                            }) { Text("Cancel", color = c.danger) }
                        }
                    }
                }
            }
        }

        // 4 KPI Cards
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("Entries", stats.entriesToday.toString(), icon = Icons.Default.Login, tint = c.success, modifier = Modifier.weight(1f))
                KpiCard("Exits", stats.exitsToday.toString(), icon = Icons.Default.Logout, tint = c.warning, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard("On Campus Now", stats.insideNow.toString(), icon = Icons.Default.PersonPin, tint = c.info, modifier = Modifier.weight(1f))
                KpiCard("Auto-Marked", stats.attendanceSynced.toString(), icon = Icons.Default.CheckCircle, tint = c.accent, modifier = Modifier.weight(1f))
            }
        }

        // Main Tabs: Live Feed vs Enroll Fingerprints
        item {
            EduSegmentedControl(
                options = listOf("Live Entry & Exit", "Enroll Fingerprints"),
                selectedIndex = activeTab,
                onSelect = { activeTab = it }
            )
        }

        if (activeTab == 0) {
            item {
                SearchInputBar(search, { search = it }, "Search student name or roll...")
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    EduPillChip("Today", dateFilter == IstTime.todayIso(), { dateFilter = IstTime.todayIso() })
                    EduPillChip("Yesterday", dateFilter == IstTime.yesterdayIso(), { dateFilter = IstTime.yesterdayIso() })
                    EduPillChip("All", eventFilter == "ALL", { eventFilter = "ALL" })
                    EduPillChip("Entry", eventFilter == "ENTRY", { eventFilter = "ENTRY" })
                    EduPillChip("Exit", eventFilter == "EXIT", { eventFilter = "EXIT" })
                }
            }

            if (logs.isEmpty()) {
                item { EmptyStateCard(Icons.Default.Fingerprint, "No Gate Scans", "Waiting for students to scan at the gate.") }
            }

            items(logs, key = { it.id }) { log ->
                val st = log.studentObj()
                val isEntry = log.eventType.equals("ENTRY", true)
                EduCard(contentPadding = 14.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StatusPill(log.eventType, if (isEntry) c.success else c.warning, if (isEntry) c.successBg else c.warningBg)
                        Spacer(Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(st?.name ?: "Student", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                            Text("Class ${st?.classLevel ?: "-"} #${st?.rollNumber ?: "-"} • ${IstTime.formatDisplayTime(log.timestamp)}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            if (log.durationMinutes != null) {
                                Text("Stay: ${IstTime.formatDurationMinutes(log.durationMinutes)}", style = MaterialTheme.typography.labelSmall, color = c.info)
                            }
                        }
                        if (log.notification.whatsappLink.isNotBlank()) {
                            IconButton(onClick = { FileUtils.openExternalUrl(context, log.notification.whatsappLink) }) {
                                Icon(Icons.Default.Share, contentDescription = "WhatsApp Parent", tint = c.success)
                            }
                        }
                    }
                }
            }
        } else {
            // Enroll Fingerprints Tab
            item {
                val activeStudents = students.filter { it.status.equals("Active", true) }
                val enrolledStudentIds = templates.map { it.studentId() }.toSet()
                val covPct = if (activeStudents.isNotEmpty()) enrolledStudentIds.size.toFloat() / activeStudents.size else 0f
                EduCard {
                    Text("Campus Fingerprint Coverage: ${enrolledStudentIds.size} / ${activeStudents.size} students", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                    Spacer(Modifier.height(6.dp))
                    LinearProgressIndicator(progress = covPct.coerceIn(0f, 1f), modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(4.dp)))
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                val dev = selectedDevice ?: return@OutlinedButton
                                scope.launch {
                                    safeApiCall("Sync failed") { api.syncBiometricSlots(dev.deviceId) }
                                        .onSuccess { feedback = true to (it.message ?: "Sensor sync queued") }
                                        .onFailure { feedback = false to (it.message ?: "Error") }
                                }
                            },
                            modifier = Modifier.weight(1f)
                        ) { Text("Sync Sensor") }
                        if (user.isSuperAdmin) {
                            OutlinedButton(
                                onClick = { showClearAllConfirm = true },
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = c.danger),
                                modifier = Modifier.weight(1f)
                            ) { Text("Clear All") }
                        }
                    }
                }
            }

            item {
                SearchInputBar(search, { search = it }, "Search students to enroll...")
                Spacer(Modifier.height(8.dp))
                FilterChipRow(listOf("ALL") + session.classes, classFilter, { classFilter = it }, labelMapper = { if (it == "ALL") "All Classes" else "Class $it" })
            }

            val enrollStudents = students.filter { st ->
                st.status.equals("Active", true) &&
                    (classFilter == "ALL" || st.classLevel.equals(classFilter, true)) &&
                    (search.isBlank() || st.name.contains(search, true) || st.rollNumber.contains(search, true))
            }

            items(enrollStudents, key = { it.id }) { st ->
                val stTemplates = templates.filter { it.studentId() == st.id }
                val primaryTpl = stTemplates.firstOrNull { it.fingerIndex == 1 }
                val backupTpl = stTemplates.firstOrNull { it.fingerIndex == 2 }
                val dev = selectedDevice

                EduCard(contentPadding = 14.dp) {
                    Text("${st.name} (Class ${st.classLevel} • #${st.rollNumber})", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FingerSlotButton(
                            label = if (primaryTpl != null) "Primary (#${primaryTpl.slotId})" else "Enroll Primary",
                            isEnrolled = primaryTpl != null,
                            onEnroll = {
                                if (dev == null) return@FingerSlotButton
                                scope.launch {
                                    safeApiCall("Enroll failed") {
                                        api.enrollFingerprint(dev.deviceId, mapOf("student_id" to st.id, "finger_index" to 1, "finger_label" to "Primary Finger"))
                                    }.onSuccess { resp ->
                                        enrollWizardCmd = resp.data?.pendingCommand
                                        feedback = true to (resp.message ?: "Place finger on scanner")
                                    }.onFailure { feedback = false to (it.message ?: "Error") }
                                }
                            },
                            onRemove = {
                                if (dev == null || primaryTpl == null) return@FingerSlotButton
                                scope.launch {
                                    safeApiCall("Remove failed") { api.deleteFingerprintTemplate(dev.deviceId, st.id, primaryTpl.slotId, 1) }
                                        .onSuccess { loadAll(); feedback = true to "Primary finger removed" }
                                }
                            },
                            modifier = Modifier.weight(1f)
                        )
                        FingerSlotButton(
                            label = if (backupTpl != null) "Backup (#${backupTpl.slotId})" else "Enroll Backup",
                            isEnrolled = backupTpl != null,
                            onEnroll = {
                                if (dev == null) return@FingerSlotButton
                                scope.launch {
                                    safeApiCall("Enroll failed") {
                                        api.enrollFingerprint(dev.deviceId, mapOf("student_id" to st.id, "finger_index" to 2, "finger_label" to "Backup Finger"))
                                    }.onSuccess { resp ->
                                        enrollWizardCmd = resp.data?.pendingCommand
                                        feedback = true to (resp.message ?: "Place backup finger on scanner")
                                    }.onFailure { feedback = false to (it.message ?: "Error") }
                                }
                            },
                            onRemove = {
                                if (dev == null || backupTpl == null) return@FingerSlotButton
                                scope.launch {
                                    safeApiCall("Remove failed") { api.deleteFingerprintTemplate(dev.deviceId, st.id, backupTpl.slotId, 2) }
                                        .onSuccess { loadAll(); feedback = true to "Backup finger removed" }
                                }
                            },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }

    // Live Enrollment Wizard Dialog
    enrollWizardCmd?.let { cmd ->
        AlertDialog(
            onDismissRequest = { enrollWizardCmd = null },
            containerColor = c.surface,
            title = { Text("Live Fingerprint Enrollment", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    PulsingRadarIcon(
                        icon = Icons.Default.Fingerprint,
                        tint = when (cmd.status) {
                            "COMPLETED" -> c.success
                            "FAILED" -> c.danger
                            else -> MaterialTheme.colorScheme.primary
                        },
                        isActive = cmd.status != "COMPLETED" && cmd.status != "FAILED",
                        size = 64.dp
                    )
                    Text("${cmd.studentName} • ${cmd.fingerLabel}", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                    AnimatedProgressBar(
                        progress = (cmd.progress / 100f).coerceIn(0f, 1f),
                        color = when (cmd.status) {
                            "COMPLETED" -> c.success
                            "FAILED" -> c.danger
                            else -> MaterialTheme.colorScheme.primary
                        },
                        height = 8.dp
                    )
                    StatusPill("${cmd.status} (${cmd.progress}%)", c.accent, c.accentSoft)
                    Text(
                        cmd.message.ifBlank { "Waiting for ESP32 scanner... Place finger firmly on sensor." },
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textSecondary
                    )
                }
            },
            confirmButton = {
                Button(onClick = { enrollWizardCmd = null; loadAll() }) {
                    Text(if (cmd.status == "COMPLETED" || cmd.status == "FAILED") "Done" else "Hide")
                }
            }
        )
    }

    // Register New Scanner (SuperAdmin)
    if (showAddScanner && user.isSuperAdmin) {
        var devId by remember { mutableStateOf("") }
        var devName by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddScanner = false },
            containerColor = c.surface,
            title = { Text("Register Gate Scanner", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(devId, { devId = it }, label = { Text("Device ID (e.g. GATE-ESP32-02) *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(devName, { devName = it }, label = { Text("Scanner Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = devId.isNotBlank(),
                    onClick = {
                        scope.launch {
                            safeApiCall("Create failed") {
                                api.createBiometricDevice(mapOf("device_id" to devId.trim(), "name" to devName.trim().ifBlank { "Gate Scanner" }))
                            }.onSuccess {
                                showAddScanner = false
                                feedback = true to "Scanner registered"
                                loadAll()
                            }.onFailure { feedback = false to (it.message ?: "Error") }
                        }
                    }
                ) { Text("Register") }
            },
            dismissButton = { TextButton(onClick = { showAddScanner = false }) { Text("Cancel") } }
        )
    }

    // Clear All Confirmation (requires typing CLEAR)
    if (showClearAllConfirm && selectedDevice != null) {
        var confirmText by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showClearAllConfirm = false },
            containerColor = c.surface,
            title = { Text("Clear All Fingerprints?", color = c.danger, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("This wipes all 1000 R307S sensor slots on ${selectedDevice.deviceId}. Type CLEAR to confirm.", style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                    OutlinedTextField(confirmText, { confirmText = it }, label = { Text("Type CLEAR") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = confirmText.trim() == "CLEAR",
                    colors = ButtonDefaults.buttonColors(containerColor = c.danger),
                    onClick = {
                        scope.launch {
                            safeApiCall("Clear failed") { api.clearAllFingerprints(selectedDevice.deviceId) }
                                .onSuccess { showClearAllConfirm = false; feedback = true to "Clear All queued"; loadAll() }
                                .onFailure { feedback = false to (it.message ?: "Error") }
                        }
                    }
                ) { Text("Wipe Sensor") }
            },
            dismissButton = { TextButton(onClick = { showClearAllConfirm = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun FingerSlotButton(
    label: String,
    isEnrolled: Boolean,
    onEnroll: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically) {
        if (isEnrolled) {
            FilledTonalButton(
                onClick = onEnroll,
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                modifier = Modifier.weight(1f)
            ) { Text(label, style = MaterialTheme.typography.labelSmall, maxLines = 1) }
            IconButton(onClick = onRemove, modifier = Modifier.size(30.dp)) {
                Icon(Icons.Default.DeleteOutline, contentDescription = "Remove", tint = c.danger, modifier = Modifier.size(16.dp))
            }
        } else {
            OutlinedButton(
                onClick = onEnroll,
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.Fingerprint, contentDescription = null, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(4.dp))
                Text(label, style = MaterialTheme.typography.labelSmall, maxLines = 1)
            }
        }
    }
}
