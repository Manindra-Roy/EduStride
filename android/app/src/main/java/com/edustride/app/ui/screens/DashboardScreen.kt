package com.edustride.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

@Composable
fun DashboardScreen(
    session: AppSessionState,
    onNavigate: (String) -> Unit
) {
    val user = session.user ?: return
    if (user.isStudent) {
        StudentDashboardView(session = session, user = user, onNavigate = onNavigate)
    } else {
        StaffDashboardView(session = session, user = user, onNavigate = onNavigate)
    }
}

@Composable
private fun StaffDashboardView(
    session: AppSessionState,
    user: UserDto,
    onNavigate: (String) -> Unit
) {
    val c = LocalEduColors.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()

    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var feeStats by remember { mutableStateOf<FeeStatsDto?>(null) }
    var isRefreshing by remember { mutableStateOf(false) }
    var focusedSliceIdx by remember { mutableStateOf<Int?>(null) }

    fun loadData() {
        scope.launch {
            isRefreshing = true
            val cachedStudents = cache.getCachedStudents("ALL")
            if (cachedStudents.isNotEmpty() && students.isEmpty()) students = cachedStudents
            if (user.isSuperAdmin && feeStats == null) {
                feeStats = cache.readObject("fee_stats", FeeStatsDto::class.java)
            }

            safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                students = list
                cache.cacheStudentsForClass("ALL", list)
            }
            if (user.isSuperAdmin) {
                safeApiCall { api.getFeeStats() }.onSuccess { resp ->
                    resp.data?.let {
                        feeStats = it
                        cache.saveObject("fee_stats", it)
                    }
                }
            }
            isRefreshing = false
        }
    }

    LaunchedEffect(user.id) { loadData() }
    LaunchedEffect(Unit) {
        app.socketManager.events.collect { ev ->
            if (ev is RealtimeEvent.AttendanceUpdated || ev is RealtimeEvent.SessionPromoted) loadData()
        }
    }

    val activeStudents = remember(students) { students.filter { it.status.equals("Active", true) } }
    val currentMonthKey = remember { IstTime.todayIso().take(7) }
    val lowAttendanceCount = remember(activeStudents, currentMonthKey) {
        activeStudents.count { st ->
            val curMonth = st.attendanceHistory.firstOrNull { it.month == currentMonthKey }
            curMonth != null && curMonth.totalClasses > 0 && ((curMonth.attended * 100.0) / curMonth.totalClasses) < 75.0
        }
    }
    val classCounts = remember(activeStudents, session.classes) {
        val grouped = activeStudents.groupingBy { it.classLevel.uppercase() }.eachCount()
        val ordered = session.classes.ifEmpty { grouped.keys.sorted() }
        ordered.map { cls -> cls to (grouped[cls.uppercase()] ?: 0) }
    }
    val inrFormat = remember { NumberFormat.getCurrencyInstance(Locale("en", "IN")).apply { maximumFractionDigits = 0 } }

    EduPullToRefresh(isRefreshing = isRefreshing, onRefresh = { loadData() }) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Signature Obsidian Atelier Command Monolith
            item {
                StaggeredEntrance(0) {
                    val collectionRatePct = feeStats?.let { fs ->
                        val exp = fs.totalExpectedRevenue.coerceAtLeast(1.0)
                        ((fs.actualCollectedRevenue / exp) * 100.0).toInt().coerceIn(0, 100)
                    }
                    AtelierVaultCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StatusPill(
                                text = if (session.socketConnected) "LIVE COMMAND" else "ATELIER SYNC",
                                textColor = Color(0xFF34D399),
                                bgColor = Color(0x2410B981),
                                leadingDot = true
                            )
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                StatusPill(IstTime.formatDisplayDate(IstTime.todayIso()), Color(0xFFCBD5E1), Color(0x1FFFFFFF))
                                Box(
                                    modifier = Modifier
                                        .size(28.dp)
                                        .clip(CircleShape)
                                        .background(Color(0x1FFFFFFF))
                                        .border(0.75.dp, Color(0x36FFFFFF), CircleShape)
                                        .clickable { loadData() },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = Color.White, modifier = Modifier.size(15.dp))
                                }
                            }
                        }
                        Spacer(Modifier.height(14.dp))
                        val greeting = remember {
                            when (IstTime.now().hour) {
                                in 4..11 -> "Good morning"
                                in 12..16 -> "Good afternoon"
                                else -> "Good evening"
                            }
                        }
                        Text(
                            "$greeting, ${user.role}",
                            style = MaterialTheme.typography.headlineMedium,
                            color = Color.White,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            "Real-time campus telemetry, ledger standing & live operations.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF94A3B8)
                        )
                        Spacer(Modifier.height(16.dp))
                        // 3 Embedded Glass Telemetry Cells
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            VaultStatCell(
                                label = "ENROLLED",
                                value = activeStudents.size.toString(),
                                accent = c.accentSpec.primary400,
                                modifier = Modifier.weight(1f)
                            )
                            VaultStatCell(
                                label = "CLASSES",
                                value = classCounts.size.toString(),
                                accent = Color(0xFF38BDF8),
                                modifier = Modifier.weight(1f)
                            )
                            VaultStatCell(
                                label = if (collectionRatePct != null) "COLLECTED" else "ALERTS",
                                value = if (collectionRatePct != null) "$collectionRatePct%" else lowAttendanceCount.toString(),
                                accent = if (collectionRatePct != null) Color(0xFF34D399) else if (lowAttendanceCount > 0) Color(0xFFFBBF24) else Color(0xFF34D399),
                                modifier = Modifier.weight(1f)
                            )
                        }
                        if (isRefreshing) {
                            Spacer(Modifier.height(12.dp))
                            LinearProgressIndicator(
                                color = c.accentSpec.primary400,
                                trackColor = Color(0x22FFFFFF),
                                modifier = Modifier.fillMaxWidth().height(2.5.dp).clip(RoundedCornerShape(4.dp))
                            )
                        }
                    }
                }
            }

            // Sculpted Atelier Squircle Quick Dock
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    val firstClass = session.classes.firstOrNull() ?: "VII"
                    AtelierDockTile("Roster", Icons.Default.Groups, c.accent) { onNavigate("class/${android.net.Uri.encode(firstClass)}") }
                    AtelierDockTile("Batches", Icons.Default.Bolt, c.warning) { onNavigate("special-batches") }
                    AtelierDockTile("Schedule", Icons.Default.CalendarMonth, c.info) { onNavigate("timetable") }
                    AtelierDockTile("Fees", Icons.Default.Payments, c.success) { onNavigate("fees") }
                    AtelierDockTile("Chats", Icons.Default.Chat, Color(0xFF8B5CF6)) { onNavigate("chats") }
                    AtelierDockTile("Gate", Icons.Default.Fingerprint, Color(0xFFEC4899)) { onNavigate("biometric-gate") }
                    if (user.isSuperAdmin) {
                        AtelierDockTile("Cron", Icons.Default.AutoMode, c.danger) { onNavigate("automations") }
                    }
                }
            }

            if (isRefreshing && students.isEmpty()) {
                item { ShimmerCardList(count = 3) }
            } else {
                // Signature Editorial Treasury Vault Card (SuperAdmin)
                if (user.isSuperAdmin) {
                    val fs = feeStats
                    val collected = fs?.actualCollectedRevenue ?: 0.0
                    val outstanding = fs?.outstandingBalance ?: 0.0
                    val expected = (fs?.totalExpectedRevenue ?: (collected + outstanding)).coerceAtLeast(1.0)
                    val rate = (collected / expected).toFloat().coerceIn(0f, 1f)
                    val ratePct = (rate * 100f).toInt()
                    item {
                        EduCard(onClick = { onNavigate("fees") }, contentPadding = 18.dp, cornerRadius = 24.dp) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    "TREASURY LEDGER",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = c.textMuted,
                                    letterSpacing = 1.5.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                StatusPill(
                                    "$ratePct% Collected",
                                    if (ratePct >= 60) c.success else c.warning,
                                    if (ratePct >= 60) c.successBg else c.warningBg,
                                    leadingDot = true
                                )
                            }
                            Spacer(Modifier.height(14.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Bottom
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    EditorialCurrencyText(amount = collected, color = c.textPrimary, fontSizeSp = 27f)
                                    Spacer(Modifier.height(2.dp))
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Box(Modifier.size(6.dp).clip(CircleShape).background(c.success))
                                        Spacer(Modifier.width(5.dp))
                                        Text("Collected Revenue", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                                    }
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    EditorialCurrencyText(amount = outstanding, color = c.danger, fontSizeSp = 22f)
                                    Spacer(Modifier.height(2.dp))
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Box(Modifier.size(6.dp).clip(CircleShape).background(c.danger))
                                        Spacer(Modifier.width(5.dp))
                                        Text("Pending Due", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                                    }
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            SegmentedLedProgressBar(
                                progress = rate,
                                activeColor = if (ratePct >= 60) c.success else c.accent,
                                segments = 24
                            )
                            Spacer(Modifier.height(10.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(
                                    if (fs != null) "${fs.breakdown.paidMonths} paid • ${fs.breakdown.unpaidMonths} due months" else "Real-time ledger sync",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = c.textMuted
                                )
                                Text("Open Ledger →", style = MaterialTheme.typography.labelSmall, color = c.accent, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }

                // Asymmetric Split Bento Row (Campus Pulse + Attendance Shield — laser-matched height!)
                item {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)
                    ) {
                        // Left: Campus Roster Pulse with mini avatar stack & sparkline
                        EduCard(
                            onClick = { onNavigate("class/${android.net.Uri.encode(session.classes.firstOrNull() ?: "VII")}") },
                            contentPadding = 16.dp,
                            cornerRadius = 22.dp,
                            modifier = Modifier.weight(1.18f).fillMaxHeight()
                        ) {
                            Text("CAMPUS PULSE", style = MaterialTheme.typography.labelSmall, color = c.textMuted, letterSpacing = 1.2.sp)
                            Spacer(Modifier.height(6.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                Text(
                                    "${activeStudents.size}",
                                    style = MaterialTheme.typography.headlineLarge,
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                // Overlapping student initial chips
                                Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
                                    activeStudents.take(3).forEachIndexed { i, st ->
                                        val chipColor = ChartPalette[i % ChartPalette.size]
                                        Box(
                                            modifier = Modifier
                                                .size(28.dp)
                                                .clip(CircleShape)
                                                .background(chipColor.copy(alpha = 0.22f))
                                                .border(1.5.dp, c.surface, CircleShape),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                st.name.take(1).uppercase(),
                                                style = MaterialTheme.typography.labelSmall,
                                                color = chipColor,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                }
                            }
                            Spacer(Modifier.weight(1f))
                            Spacer(Modifier.height(10.dp))
                            val sparkPts = remember(classCounts) {
                                val vals = classCounts.map { it.second.toFloat() }
                                if (vals.size >= 2) vals else listOf(2f, 4f, 3f, 6f, 5f)
                            }
                            MiniSparkline(values = sparkPts, tint = c.accent, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(6.dp))
                            Text("Active across ${classCounts.size} classes", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                        }

                        // Right: Attendance Shield
                        val shieldTint = if (lowAttendanceCount > 0) c.warning else c.success
                        EduCard(
                            contentPadding = 16.dp,
                            cornerRadius = 22.dp,
                            borderColor = shieldTint.copy(alpha = 0.35f),
                            modifier = Modifier.weight(0.82f).fillMaxHeight()
                        ) {
                            Text("ATTENDANCE", style = MaterialTheme.typography.labelSmall, color = c.textMuted, letterSpacing = 1.2.sp)
                            Spacer(Modifier.height(12.dp))
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(shieldTint.copy(alpha = 0.16f))
                                    .border(1.dp, shieldTint.copy(alpha = 0.35f), RoundedCornerShape(14.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    if (lowAttendanceCount > 0) Icons.Default.WarningAmber else Icons.Default.VerifiedUser,
                                    contentDescription = null,
                                    tint = shieldTint,
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                            Spacer(Modifier.weight(1f))
                            Spacer(Modifier.height(10.dp))
                            Text(
                                if (lowAttendanceCount == 0) "100%" else "$lowAttendanceCount",
                                style = MaterialTheme.typography.headlineSmall,
                                color = shieldTint,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                if (lowAttendanceCount == 0) "All above 75%" else "Below 75% alert",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.textMuted
                            )
                        }
                    }
                }

            // Interactive Class Enrollment Ratios Donut Chart
            item {
                EduCard {
                    SectionHeader(
                        "Class Enrollment Ratios",
                        if (focusedSliceIdx != null) "Tap slice again or use button below to inspect" else "Tap any slice or class row to focus"
                    )
                    Spacer(Modifier.height(16.dp))
                    val slices = classCounts.mapIndexed { idx, (cls, count) ->
                        DonutSlice(cls, count.toFloat(), ChartPalette[idx % ChartPalette.size])
                    }
                    val focusedPair = focusedSliceIdx?.let { classCounts.getOrNull(it) }
                    val centerVal = if (focusedPair != null && activeStudents.isNotEmpty()) {
                        "${(focusedPair.second * 100 / activeStudents.size)}%"
                    } else {
                        activeStudents.size.toString()
                    }
                    val centerLbl = focusedPair?.first ?: "Enrolled"

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        DonutChart(
                            slices = slices,
                            centerValue = centerVal,
                            centerLabel = centerLbl,
                            size = 144.dp,
                            selectedIndex = focusedSliceIdx,
                            onSelectSlice = { focusedSliceIdx = it }
                        )
                        Spacer(Modifier.width(14.dp))
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(7.dp)
                        ) {
                            classCounts.forEachIndexed { idx, (cls, count) ->
                                val color = ChartPalette[idx % ChartPalette.size]
                                val isFocused = focusedSliceIdx == idx
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(if (isFocused) color.copy(alpha = 0.16f) else c.surfaceElevated)
                                        .border(
                                            width = if (isFocused) 1.25.dp else 0.75.dp,
                                            color = if (isFocused) color else c.border,
                                            shape = RoundedCornerShape(12.dp)
                                        )
                                        .clickable {
                                            if (isFocused) onNavigate("class/${android.net.Uri.encode(cls)}") else focusedSliceIdx = idx
                                        }
                                        .padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(Modifier.size(9.dp).clip(CircleShape).background(color))
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "Class $cls",
                                        style = MaterialTheme.typography.labelLarge,
                                        color = if (isFocused) color else c.textPrimary,
                                        fontWeight = if (isFocused) FontWeight.ExtraBold else FontWeight.SemiBold,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text("$count", style = MaterialTheme.typography.labelLarge, color = if (isFocused) color else c.textSecondary, fontFamily = FontFamily.Monospace)
                                }
                            }
                        }
                    }
                    if (focusedPair != null) {
                        Spacer(Modifier.height(12.dp))
                        EduPrimaryButton(
                            text = "Open Class ${focusedPair.first} Roster (${focusedPair.second} Students)",
                            icon = Icons.Default.Groups,
                            onClick = { onNavigate("class/${android.net.Uri.encode(focusedPair.first)}") }
                        )
                    }
                }
            }

            // Cron Daemon Handlers
            item {
                EduCard {
                    SectionHeader("Cron Daemon Handlers", "Automated background schedules")
                    Spacer(Modifier.height(12.dp))
                    CronItemRow("Fee Reminder Mailer", "Scans monthly fee ledgers for unpaid balances", "Monthly (5th)", c.warning, c.warningBg)
                    Spacer(Modifier.height(8.dp))
                    CronItemRow("Attendance Monitor", "Alerts guardians below 75% attendance target", "Weekly (Sun)", c.accent, c.accentSoft)
                    if (user.isSuperAdmin) {
                        Spacer(Modifier.height(12.dp))
                        FilledTonalButton(
                            onClick = { onNavigate("automations") },
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Default.AutoMode, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("Manage Cron & Automations", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
    }
}

@Composable
private fun VaultStatCell(label: String, value: String, accent: Color, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0x18FFFFFF))
            .border(0.75.dp, Color(0x22FFFFFF), RoundedCornerShape(16.dp))
            .padding(horizontal = 10.dp, vertical = 9.dp)
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8), letterSpacing = 0.9.sp)
        Spacer(Modifier.height(3.dp))
        Text(
            value,
            style = MaterialTheme.typography.titleLarge,
            color = accent,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.ExtraBold
        )
    }
}

@Composable
private fun CronItemRow(title: String, subtitle: String, schedule: String, tint: Color, bg: Color) {
    val c = LocalEduColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(c.surfaceElevated)
            .border(0.75.dp, c.border, RoundedCornerShape(14.dp))
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
            Spacer(Modifier.height(2.dp))
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
        }
        Spacer(Modifier.width(8.dp))
        StatusPill(schedule, tint, bg)
    }
}

@Composable
private fun StudentDashboardView(
    session: AppSessionState,
    user: UserDto,
    onNavigate: (String) -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()

    val studentId = user.studentProfileId()
    var student by remember { mutableStateOf(user.studentProfileObj()) }
    var dailyLogs by remember { mutableStateOf<List<DailyAttendanceLogDto>>(emptyList()) }
    var subjects by remember { mutableStateOf<List<SubjectDto>>(emptyList()) }
    var materials by remember { mutableStateOf<List<StudyMaterialDto>>(emptyList()) }
    var batches by remember { mutableStateOf<List<SpecialBatchDto>>(emptyList()) }
    var timetable by remember { mutableStateOf<List<TimetableDayDto>>(emptyList()) }
    var feedTab by remember { mutableIntStateOf(0) }
    var isRefreshing by remember { mutableStateOf(false) }

    fun loadStudentData() {
        if (studentId.isBlank()) return
        scope.launch {
            isRefreshing = true
            cache.readObject("student_profile_$studentId", StudentDto::class.java)?.let { student = it }
            cache.readList<TimetableDayDto>("timetable_all", CacheRepository.listType<TimetableDayDto>())?.let { timetable = it }
            cache.readList<SpecialBatchDto>("special_batches_list", CacheRepository.listType<SpecialBatchDto>())?.let { batches = it }

            kotlinx.coroutines.coroutineScope {
                launch {
                    safeApiCall { api.getStudentById(studentId) }.onSuccess { r ->
                        r.data?.let { s ->
                            student = s
                            cache.saveObject("student_profile_$studentId", s)
                            safeApiCall { api.getSubjects(s.classLevel) }.onSuccess { subjects = it.data ?: emptyList() }
                        }
                    }
                }
                launch { safeApiCall { api.getStudentAttendance(studentId) }.onSuccess { dailyLogs = it.data ?: emptyList() } }
                launch { safeApiCall { api.getStudyMaterials() }.onSuccess { materials = it.data ?: emptyList() } }
                launch {
                    safeApiCall { api.getSpecialBatches() }.onSuccess {
                        batches = it.data ?: emptyList()
                        cache.saveObject("special_batches_list", batches)
                    }
                }
                launch {
                    safeApiCall { api.getTimetable() }.onSuccess {
                        timetable = it.data ?: emptyList()
                        cache.saveObject("timetable_all", timetable)
                    }
                }
            }
            isRefreshing = false
        }
    }

    LaunchedEffect(studentId) { loadStudentData() }
    LaunchedEffect(Unit) {
        app.socketManager.events.collect { ev ->
            if (ev is RealtimeEvent.AttendanceUpdated) loadStudentData()
        }
    }

    val s = student
    val attendancePct = s?.overallAttendancePct() ?: 100
    val attColor = when {
        attendancePct >= 75 -> c.success
        attendancePct >= 50 -> c.warning
        else -> c.danger
    }
    val todayName = IstTime.currentDayName()
    val todaySlots = remember(timetable, s?.classLevel, todayName) {
        val day = timetable.firstOrNull { it.day.equals(todayName, true) }
        day?.slots?.filter { s == null || it.grade.equals(s.classLevel, true) } ?: emptyList()
    }

    EduPullToRefresh(isRefreshing = isRefreshing, onRefresh = { loadStudentData() }) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Holographic Student Campus ID Pass
            item {
                StaggeredEntrance(0) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        DigitalStudentIdCard(
                            name = s?.name ?: user.displayName(),
                            classLevel = s?.classLevel.orEmpty().ifBlank { "--" },
                            rollNumber = s?.rollNumber.orEmpty().ifBlank { "--" },
                            attendancePct = attendancePct,
                            status = s?.status ?: "Active",
                            guardianName = s?.parentName,
                            profilePic = user.profilePic
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            QuickActionTile("My Class", Icons.Default.Groups, c.accent) {
                                s?.classLevel?.takeIf { it.isNotBlank() }?.let { onNavigate("class/${android.net.Uri.encode(it)}") }
                            }
                            QuickActionTile("Chats", Icons.Default.Chat, Color(0xFF8B5CF6)) { onNavigate("chats") }
                            QuickActionTile("Gate", Icons.Default.Fingerprint, c.success) { onNavigate("biometric-gate") }
                            QuickActionTile("Fees", Icons.Default.Payments, c.warning) { onNavigate("fees") }
                            QuickActionTile("Refresh", Icons.Default.Refresh, c.info) { loadStudentData() }
                        }
                    }
                }
            }

        // Radial Attendance Gauge + Recent Logs
        item {
            EduCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    RadialAttendanceGauge(percentage = attendancePct, tint = attColor, size = 104.dp)
                    Spacer(Modifier.width(16.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Attendance Standing", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Spacer(Modifier.height(4.dp))
                        StatusPill(
                            if (attendancePct >= 75) "Compliant (75%+)" else "Below 75% Target",
                            attColor,
                            attColor.copy(alpha = 0.14f),
                            leadingDot = true
                        )
                        Spacer(Modifier.height(8.dp))
                        val recent = dailyLogs.take(3)
                        if (recent.isEmpty()) {
                            Text("No recent attendance logs yet.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                        } else {
                            recent.forEach { log ->
                                val ok = log.status.equals("Present", true) || log.status.equals("Late", true)
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(IstTime.formatDisplayDate(log.date), style = MaterialTheme.typography.labelSmall, color = c.textSecondary)
                                    Text(log.status, style = MaterialTheme.typography.labelSmall, color = if (ok) c.success else c.danger, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Today's Schedule
        item {
            EduCard {
                SectionHeader("Today's Schedule ($todayName)", "Live IST period tracker")
                Spacer(Modifier.height(10.dp))
                if (todaySlots.isEmpty()) {
                    Text("No scheduled classes for today.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                } else {
                    todaySlots.forEach { slot ->
                        val status = IstTime.getPeriodStatus(todayName, slot.time)
                        val (stColor, stBg) = when (status) {
                            "LIVE" -> c.success to c.successBg
                            "DONE" -> c.textMuted to c.surfaceMuted
                            else -> c.accent to c.accentSoft
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(c.surfaceElevated)
                                .border(0.75.dp, if (status == "LIVE") c.success.copy(alpha = 0.45f) else c.border, RoundedCornerShape(14.dp))
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(Modifier.width(4.dp).height(34.dp).clip(RoundedCornerShape(4.dp)).background(stColor))
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(slot.subject, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                Text("${slot.time}${slot.teacher?.takeIf { it.isNotBlank() }?.let { " • $it" } ?: ""}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            }
                            StatusPill(if (status == "LIVE") "LIVE NOW" else status, stColor, stBg, leadingDot = status == "LIVE")
                        }
                    }
                }
            }
        }

        // Syllabus Progress
        if (subjects.isNotEmpty()) {
            item {
                EduCard {
                    SectionHeader(
                        "Syllabus Progress",
                        "Completed chapters via LMS",
                        trailing = { TextButton(onClick = { onNavigate("lms") }) { Text("Open LMS") } }
                    )
                    Spacer(Modifier.height(8.dp))
                    subjects.forEach { subj ->
                        val completed = materials
                            .filter { it.subject.equals(subj.name, true) && !it.status.equals("Drafting", true) }
                            .map { it.chapterName.trim().lowercase() }
                            .distinct()
                            .size
                        val pct = (completed.toFloat() / subj.totalChapters.coerceAtLeast(1)).coerceIn(0f, 1f)
                        Column(modifier = Modifier.padding(vertical = 6.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(subj.name, style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                                Text("$completed / ${subj.totalChapters} ch", style = MaterialTheme.typography.labelSmall, color = c.textMuted, fontFamily = FontFamily.Monospace)
                            }
                            Spacer(Modifier.height(5.dp))
                            AnimatedProgressBar(progress = pct, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
        }

        // Enrolled Special Batches
        if (batches.isNotEmpty()) {
            item { SectionHeader("Enrolled Special Batches", "Merit rank, handouts & lounge") }
            items(batches, key = { it.id }) { batch ->
                val meInBatch = batch.studentList().firstOrNull { it.id == studentId }
                EduCard(borderColor = c.accent.copy(alpha = 0.28f)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(batch.name, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Text(batch.subject, style = MaterialTheme.typography.bodySmall, color = c.accent)
                        }
                        Button(
                            onClick = { onNavigate("chats?room=${android.net.Uri.encode("BATCH_${batch.id}")}") },
                            shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(Icons.Default.Chat, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Lounge", style = MaterialTheme.typography.labelMedium)
                        }
                    }
                    if (meInBatch != null) {
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusPill("Rank #${meInBatch.batchMeritRank ?: "-"}", c.warning, c.warningBg)
                            StatusPill("Att ${meInBatch.batchAttendancePct?.toInt() ?: 100}%", c.success, c.successBg)
                            StatusPill("Avg ${meInBatch.batchTestAvgPct?.toInt() ?: 0}%", c.info, c.infoBg)
                        }
                    }
                    val handouts = batch.extraLessons.filter { !it.workflowStage.equals("Drafting", true) }.take(2)
                    if (handouts.isNotEmpty()) {
                        Spacer(Modifier.height(10.dp))
                        handouts.forEach { lesson ->
                            val url = app.prefs.resolveAssetUrl(lesson.fileUrl)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 3.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(c.surfaceElevated)
                                    .clickable(enabled = url != null) {
                                        if (url != null) FileUtils.downloadOrOpenUrl(context, url, lesson.filename)
                                    }
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Description, contentDescription = null, tint = c.accent, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(lesson.title, style = MaterialTheme.typography.bodySmall, color = c.textPrimary, modifier = Modifier.weight(1f))
                                if (url != null) Icon(Icons.Default.Download, contentDescription = "Download", tint = c.textMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }

        val recentScores = s?.testScores?.takeLast(6) ?: emptyList()
        if (recentScores.isNotEmpty()) {
            item {
                EduCard {
                    SectionHeader("Academic Performance Curve", "Last ${recentScores.size} school exams")
                    Spacer(Modifier.height(12.dp))
                    AreaLineChart(
                        points = recentScores.map { ChartPoint(it.subject.take(6), it.percentage.toFloat()) },
                        lineColor = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }

        // Tabbed Feed with bespoke sliding segmented control
        item {
            EduCard {
                EduSegmentedControl(
                    options = listOf("Exam Scores", "Attendance Logs"),
                    selectedIndex = feedTab,
                    onSelect = { feedTab = it }
                )
                Spacer(Modifier.height(14.dp))
                if (feedTab == 0) {
                    val schoolScores = s?.testScores.orEmpty().reversed()
                    val tuitionScores = s?.tuitionTestScores.orEmpty().reversed()
                    Text("School Exams (${schoolScores.size})", style = MaterialTheme.typography.titleSmall, color = c.accent)
                    Spacer(Modifier.height(6.dp))
                    if (schoolScores.isEmpty()) {
                        Text("No school exams recorded yet.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    } else {
                        schoolScores.forEach { score -> ExamScoreRow(score) }
                    }
                    Spacer(Modifier.height(12.dp))
                    Text("Tuition Exams (${tuitionScores.size})", style = MaterialTheme.typography.titleSmall, color = c.success)
                    Spacer(Modifier.height(6.dp))
                    if (tuitionScores.isEmpty()) {
                        Text("No tuition exams recorded yet.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    } else {
                        tuitionScores.forEach { score -> ExamScoreRow(score) }
                    }
                } else {
                    if (dailyLogs.isEmpty()) {
                        Text("No daily attendance logs recorded yet.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    } else {
                        dailyLogs.forEach { log ->
                            val ok = log.status.equals("Present", true) || log.status.equals("Late", true)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(log.sessionName, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text(IstTime.formatDisplayDate(log.date), style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                StatusPill(log.status, if (ok) c.success else c.danger, if (ok) c.successBg else c.dangerBg)
                            }
                        }
                    }
                }
            }
        }
    }
    }
}

@Composable
private fun ExamScoreRow(score: TestScoreDto) {
    val c = LocalEduColors.current
    val pct = score.percentage.toInt()
    val (rating, tint, bg) = when {
        pct >= 85 -> Triple("Excellent", c.success, c.successBg)
        pct >= 65 -> Triple("Good", c.info, c.infoBg)
        pct >= 40 -> Triple("Passed", c.warning, c.warningBg)
        else -> Triple("Needs Review", c.danger, c.dangerBg)
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(c.surfaceElevated)
            .border(0.75.dp, c.border, RoundedCornerShape(14.dp))
            .padding(12.dp)
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text("${score.subject} • ${score.testName}", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                Text(IstTime.formatDisplayDate(score.date), style = MaterialTheme.typography.bodySmall, color = c.textMuted)
            }
            StatusPill("$pct% • $rating", tint, bg)
        }
        Spacer(Modifier.height(8.dp))
        AnimatedProgressBar(progress = pct / 100f, color = tint, height = 6.dp)
        Spacer(Modifier.height(4.dp))
        Text("${score.marksObtained.toInt()} / ${score.totalMarks.toInt()} marks", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
    }
}

@Composable
private fun QuickActionTile(
    label: String,
    icon: ImageVector,
    tint: Color,
    onClick: () -> Unit
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    Surface(
        onClick = {
            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            onClick()
        },
        shape = RoundedCornerShape(16.dp),
        color = c.surface,
        border = BorderStroke(1.dp, c.borderStrong),
        shadowElevation = if (c.isDark) 0.dp else 2.dp
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(tint.copy(alpha = 0.14f)),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
            }
            Spacer(Modifier.width(8.dp))
            Text(label, style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
        }
    }
}
