package com.edustride.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch

@Composable
fun ClassRosterScreen(
    initialClassLevel: String,
    session: AppSessionState
) {
    val c = LocalEduColors.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    val lockedStudentClass = user.studentProfileObj()?.classLevel
    var activeClass by remember(initialClassLevel, lockedStudentClass) {
        mutableStateOf(
            if (user.isStudent && !lockedStudentClass.isNullOrBlank()) lockedStudentClass
            else initialClassLevel.ifBlank { session.classes.firstOrNull() ?: "VII" }
        )
    }

    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var subjects by remember { mutableStateOf<List<SubjectDto>>(emptyList()) }
    var search by remember { mutableStateOf("") }
    var feeFilter by remember { mutableStateOf("All") } // All, Paid, Defaulters
    var isLoading by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var confettiTick by remember { mutableIntStateOf(0) }
    val haptic = LocalHapticFeedback.current

    // Active modals
    var selectedStudent by remember { mutableStateOf<StudentDto?>(null) }
    var showAddEditDialog by remember { mutableStateOf<Pair<Boolean, StudentDto?>?>(null) } // Pair(isEdit, student)
    var markTarget by remember { mutableStateOf<StudentDto?>(null) }
    var deleteTarget by remember { mutableStateOf<StudentDto?>(null) }
    var showBulkAttendance by remember { mutableStateOf(false) }
    var showSubjectsModal by remember { mutableStateOf(false) }

    fun loadRoster() {
        scope.launch {
            isLoading = true
            val cached = cache.getCachedStudents(activeClass)
            if (cached.isNotEmpty() && students.isEmpty()) students = cached

            safeApiCall("Failed to load roster") {
                api.getStudents(classLevel = activeClass, limit = 500)
            }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                students = list
                cache.cacheStudentsForClass(activeClass, list)
            }.onFailure { feedback = false to (it.message ?: "Error loading roster") }

            safeApiCall { api.getSubjects(activeClass) }.onSuccess { subjects = it.data ?: emptyList() }
            isLoading = false
        }
    }

    LaunchedEffect(activeClass) {
        students = emptyList()
        loadRoster()
    }
    LaunchedEffect(Unit) {
        app.socketManager.events.collect { ev ->
            if (ev is RealtimeEvent.SessionPromoted ||
                (ev is RealtimeEvent.AttendanceUpdated && ev.classLevel.equals(activeClass, true))
            ) {
                loadRoster()
            }
        }
    }

    val filtered = remember(students, search, feeFilter) {
        students.filter { st ->
            val q = search.trim()
            val matchQ = q.isEmpty() || st.name.contains(q, true) || st.rollNumber.contains(q, true)
            val matchFee = when (feeFilter) {
                "Paid" -> st.feeStatus.equals("Paid", true) || st.isFreeTier
                "Defaulters" -> !st.isFreeTier && (st.feeStatus.equals("Unpaid", true) || st.feeStatus.equals("Partial/Pending", true))
                else -> true
            }
            matchQ && matchFee
        }
    }

    fun quickSwipeAttendance(st: StudentDto, status: String) {
        scope.launch {
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            val payload = mapOf(
                "date" to IstTime.todayIso(),
                "status" to status
            )
            safeApiCall("Quick attendance failed") { api.patchStudentAttendance(st.id, payload) }
                .onSuccess {
                    feedback = true to "Marked ${st.name} $status for today"
                    if (status == "Present") confettiTick++
                    loadRoster()
                }
                .onFailure { feedback = false to (it.message ?: "Error marking attendance") }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
    EduPullToRefresh(isRefreshing = isLoading, onRefresh = { loadRoster() }) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
        item {
            SectionHeader(
                title = "Class $activeClass Roster",
                subtitle = if (user.isStaff) "${students.size} students • Swipe right Present, left Absent" else "${students.size} students • Progress-ranked roll order"
            )
        }

        if (user.isStaff && session.classes.isNotEmpty()) {
            item {
                FilterChipRow(
                    items = session.classes,
                    selected = activeClass,
                    onSelect = { activeClass = it },
                    labelMapper = { "Class $it" }
                )
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    EduPrimaryButton(
                        text = "Add",
                        icon = Icons.Default.PersonAdd,
                        onClick = { showAddEditDialog = false to null },
                        modifier = Modifier.weight(0.95f).height(42.dp)
                    )
                    Surface(
                        onClick = { showBulkAttendance = true },
                        shape = RoundedCornerShape(14.dp),
                        color = c.surface,
                        border = BorderStroke(1.dp, c.accent.copy(alpha = 0.38f)),
                        modifier = Modifier.weight(1.2f).height(42.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Icon(Icons.Default.FactCheck, contentDescription = null, tint = c.accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Attendance", style = MaterialTheme.typography.labelLarge, color = c.textPrimary, fontWeight = FontWeight.Bold)
                        }
                    }
                    Surface(
                        onClick = { showSubjectsModal = true },
                        shape = RoundedCornerShape(14.dp),
                        color = c.surface,
                        border = BorderStroke(1.dp, c.borderStrong),
                        modifier = Modifier.weight(1f).height(42.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Icon(Icons.Default.MenuBook, contentDescription = null, tint = c.textSecondary, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Subjects", style = MaterialTheme.typography.labelLarge, color = c.textSecondary, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        item {
            SearchInputBar(search, { search = it }, "Search by student name or roll #...")
            if (user.isStaff) {
                Spacer(Modifier.height(8.dp))
                FilterChipRow(items = listOf("All", "Paid", "Defaulters"), selected = feeFilter, onSelect = { feeFilter = it })
            }
        }

        if (isLoading && students.isEmpty()) {
            item { ShimmerCardList(count = 4) }
        }

        if (filtered.isEmpty() && !isLoading) {
            item {
                EmptyStateCard(
                    icon = Icons.Default.Groups,
                    title = "No Students Found",
                    subtitle = "Try clearing filters or add a new student to Class $activeClass."
                )
            }
        }

        items(filtered, key = { it.id }) { st ->
            val isMe = user.isStudent && st.id == user.studentProfileId()
            val attPct = st.overallAttendancePct()
            val attTint = when {
                attPct >= 75 -> c.success
                attPct >= 50 -> c.warning
                else -> c.danger
            }

            val cardContent: @Composable () -> Unit = {
                EduCard(onClick = { selectedStudent = st }, contentPadding = 14.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val (rankBg, rankText, rankLabel) = when (st.rollNumber.trim()) {
                            "01", "1" -> Triple(Color(0x2AF59E0B), if (c.isDark) Color(0xFFF59E0B) else Color(0xFFB45309), "👑 01")
                            "02", "2" -> Triple(Color(0x2A94A3B8), if (c.isDark) Color(0xFF94A3B8) else Color(0xFF475569), "🥈 02")
                            "03", "3" -> Triple(Color(0x2AD97706), if (c.isDark) Color(0xFFD97706) else Color(0xFF92400E), "🥉 03")
                            else -> Triple(c.accentSoft, c.accent, "#${st.rollNumber.ifBlank { "--" }}")
                        }
                        Box(
                            modifier = Modifier
                                .widthIn(min = 56.dp)
                                .height(46.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(rankBg)
                                .padding(horizontal = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = rankLabel,
                                style = MaterialTheme.typography.labelLarge,
                                color = rankText,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.ExtraBold,
                                maxLines = 1
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(st.name, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                                if (isMe) StatusPill("Me", c.accent, c.accentSoft)
                                if (!st.status.equals("Active", true)) StatusPill(st.status, c.danger, c.dangerBg)
                            }
                            if (user.isStaff || isMe) {
                                Text(
                                    "${st.parentName.orEmpty().ifBlank { "Guardian" }} • ${st.primaryContact.orEmpty().ifBlank { "No phone" }}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = c.textMuted
                                )
                                Spacer(Modifier.height(6.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    StatusPill("Att $attPct%", attTint, attTint.copy(alpha = 0.14f))
                                    val feeText = if (st.isFreeTier) "Free Tier" else (st.feeStatus ?: "Unpaid")
                                    val feeTint = when {
                                        st.isFreeTier -> c.info
                                        feeText.equals("Paid", true) -> c.success
                                        feeText.equals("Not Due Yet", true) -> c.info
                                        feeText.startsWith("Partial", true) -> c.warning
                                        else -> c.danger
                                    }
                                    StatusPill(feeText, feeTint, feeTint.copy(alpha = 0.14f))
                                }
                            } else {
                                Text("Classmate • Private details shielded", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            }
                        }
                        if (user.isStaff) {
                            Column(
                                horizontalAlignment = Alignment.End,
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(c.warning.copy(alpha = 0.14f))
                                        .border(0.75.dp, c.warning.copy(alpha = 0.30f), RoundedCornerShape(10.dp))
                                        .clickable { markTarget = st },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Grade, contentDescription = "Log Marks", tint = c.warning, modifier = Modifier.size(16.dp))
                                }
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(c.info.copy(alpha = 0.14f))
                                        .border(0.75.dp, c.info.copy(alpha = 0.30f), RoundedCornerShape(10.dp))
                                        .clickable { showAddEditDialog = true to st },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit", tint = c.info, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }

            if (user.isStaff) {
                val dismissState = rememberSwipeToDismissBoxState(
                    confirmValueChange = { value ->
                        when (value) {
                            SwipeToDismissBoxValue.StartToEnd -> {
                                quickSwipeAttendance(st, "Present")
                                false // snap back smoothly
                            }
                            SwipeToDismissBoxValue.EndToStart -> {
                                quickSwipeAttendance(st, "Absent")
                                false
                            }
                            else -> false
                        }
                    }
                )
                SwipeToDismissBox(
                    state = dismissState,
                    backgroundContent = {
                        val dir = dismissState.dismissDirection
                        val isRight = dir == SwipeToDismissBoxValue.StartToEnd
                        val bgColor = when (dir) {
                            SwipeToDismissBoxValue.StartToEnd -> c.success
                            SwipeToDismissBoxValue.EndToStart -> c.danger
                            else -> Color.Transparent
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(20.dp))
                                .background(bgColor.copy(alpha = 0.88f))
                                .padding(horizontal = 20.dp),
                            contentAlignment = if (isRight) Alignment.CenterStart else Alignment.CenterEnd
                        ) {
                            if (dir != SwipeToDismissBoxValue.Settled) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Icon(
                                        if (isRight) Icons.Default.CheckCircle else Icons.Default.Cancel,
                                        contentDescription = null,
                                        tint = Color.White
                                    )
                                    Text(
                                        if (isRight) "MARK PRESENT" else "MARK ABSENT",
                                        style = MaterialTheme.typography.labelLarge,
                                        color = Color.White,
                                        fontWeight = FontWeight.ExtraBold
                                    )
                                }
                            }
                        }
                    },
                    content = { cardContent() }
                )
            } else {
                cardContent()
            }
        }
    }
    }
    ConfettiBurstOverlay(triggerKey = confettiTick)
    }

    // Student Detail Dialog
    selectedStudent?.let { st ->
        val isOwnOrStaff = user.isStaff || st.id == user.studentProfileId()
        StudentDetailDialog(
            student = st,
            subjects = subjects,
            canViewPrivate = isOwnOrStaff,
            isStaff = user.isStaff,
            onLogMarks = { selectedStudent = null; markTarget = st },
            onEdit = { selectedStudent = null; showAddEditDialog = true to st },
            onDelete = { selectedStudent = null; deleteTarget = st },
            onRosterChanged = { loadRoster() },
            onDismiss = { selectedStudent = null }
        )
    }

    // Add / Edit Student Dialog
    showAddEditDialog?.let { (isEdit, existing) ->
        AddEditStudentDialog(
            classLevel = activeClass,
            existing = existing,
            onDismiss = { showAddEditDialog = null },
            onSave = { payload ->
                scope.launch {
                    val res = if (isEdit && existing != null) {
                        safeApiCall("Update failed") { api.updateStudent(existing.id, payload) }
                    } else {
                        safeApiCall("Create failed") { api.createStudent(payload) }
                    }
                    res.onSuccess {
                        feedback = true to if (isEdit) "Student updated" else "Student added & ranked"
                        showAddEditDialog = null
                        loadRoster()
                    }.onFailure { feedback = false to (it.message ?: "Error") }
                }
            }
        )
    }

    // Log Exam Marks Dialog
    markTarget?.let { st ->
        LogExamMarksDialog(
            student = st,
            subjects = subjects,
            onDismiss = { markTarget = null },
            onSubmit = { isSchool, body ->
                scope.launch {
                    val res = if (isSchool) {
                        safeApiCall("Failed to save marks") { api.addSchoolTestScore(st.id, body) }
                    } else {
                        safeApiCall("Failed to save marks") { api.addTuitionTestScore(st.id, body) }
                    }
                    res.onSuccess {
                        feedback = true to "Exam score saved for ${st.name}"
                        confettiTick++
                        markTarget = null
                        loadRoster()
                    }.onFailure { feedback = false to (it.message ?: "Error") }
                }
            }
        )
    }

    // Bulk Attendance Dialog
    if (showBulkAttendance && user.isStaff) {
        BulkAttendanceDialog(
            classLevel = activeClass,
            students = students,
            onDismiss = { showBulkAttendance = false },
            onSaved = { msg ->
                feedback = true to msg
                confettiTick++
                showBulkAttendance = false
                loadRoster()
            }
        )
    }

    // Manage Subjects Dialog
    if (showSubjectsModal && user.isStaff) {
        ManageSubjectsDialog(
            classLevel = activeClass,
            subjects = subjects,
            onChanged = {
                scope.launch {
                    safeApiCall { api.getSubjects(activeClass) }.onSuccess { subjects = it.data ?: emptyList() }
                }
            },
            onDismiss = { showSubjectsModal = false }
        )
    }

    // Delete Confirmation
    deleteTarget?.let { st ->
        ConfirmActionDialog(
            title = "Delete Student",
            message = "Permanently remove ${st.name}, fee ledger, gate logs, and linked login?",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteStudent(st.id) }
                        .onSuccess { feedback = true to "Removed ${st.name}"; loadRoster() }
                        .onFailure { feedback = false to (it.message ?: "Error") }
                    deleteTarget = null
                }
            },
            onDismiss = { deleteTarget = null }
        )
    }
}

@Composable
private fun StudentDetailDialog(
    student: StudentDto,
    subjects: List<SubjectDto>,
    canViewPrivate: Boolean,
    isStaff: Boolean,
    onLogMarks: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onRosterChanged: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val detailScope = rememberCoroutineScope()
    val api = EduStrideApp.instance.apiClient.api
    var dailyLogs by remember { mutableStateOf<List<DailyAttendanceLogDto>>(emptyList()) }
    var fullStudent by remember { mutableStateOf(student) }
    var editingScore by remember { mutableStateOf<Pair<Boolean, TestScoreDto>?>(null) }
    var actionFeedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    fun refreshDetail() {
        detailScope.launch {
            safeApiCall { api.getStudentById(student.id) }.onSuccess { it.data?.let { full -> fullStudent = full } }
            safeApiCall { api.getStudentAttendance(student.id) }.onSuccess { dailyLogs = it.data ?: emptyList() }
        }
    }

    LaunchedEffect(student.id, canViewPrivate) {
        if (canViewPrivate) {
            refreshDetail()
        }
    }

    fun fmtMark(d: Double): String = if (d % 1.0 == 0.0) d.toInt().toString() else String.format("%.1f", d)

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxSize().padding(12.dp),
            shape = RoundedCornerShape(22.dp),
            color = c.canvas
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(fullStudent.name, style = MaterialTheme.typography.headlineSmall, color = c.textPrimary)
                            Text("Class ${fullStudent.classLevel} • Roll #${fullStudent.rollNumber}", style = MaterialTheme.typography.bodySmall, color = c.accent)
                        }
                        IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = "Close") }
                    }
                }

                if (!canViewPrivate) {
                    item {
                        EmptyStateCard(
                            icon = Icons.Default.Shield,
                            title = "Privacy Shield Active",
                            subtitle = "Guardian contacts, exam scores, attendance logs, and fee ledgers are private to each student."
                        )
                    }
                    return@LazyColumn
                }

                if (isStaff) {
                    item {
                        DigitalStudentIdCard(
                            name = fullStudent.name,
                            classLevel = fullStudent.classLevel,
                            rollNumber = fullStudent.rollNumber,
                            attendancePct = fullStudent.overallAttendancePct(),
                            status = fullStudent.status,
                            guardianName = fullStudent.parentName,
                            profilePic = null
                        )
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = onLogMarks, modifier = Modifier.weight(1f)) { Text("Log Marks") }
                            OutlinedButton(onClick = onEdit, modifier = Modifier.weight(1f)) { Text("Edit") }
                            OutlinedButton(
                                onClick = onDelete,
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = c.danger)
                            ) { Icon(Icons.Default.DeleteOutline, contentDescription = "Delete") }
                        }
                    }
                }

                item {
                    EduCard {
                        Text("Guardian & Tuition Info", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Spacer(Modifier.height(8.dp))
                        DetailLine("Guardian", fullStudent.parentName.orEmpty().ifBlank { "—" })
                        DetailLine("Parent Email", fullStudent.parentEmail.orEmpty().ifBlank { "—" })
                        DetailLine("Primary Phone", fullStudent.primaryContact.orEmpty().ifBlank { "—" })
                        if (!fullStudent.secondaryContact.isNullOrBlank()) {
                            DetailLine("Secondary Phone", fullStudent.secondaryContact!!)
                        }
                        DetailLine("Monthly Fee", if (fullStudent.isFreeTier) "Free Tier (Exempt)" else "₹${fullStudent.monthlyFee.toInt()}")
                        if (!fullStudent.isFreeTier && !fullStudent.effectiveBillingMode.isNullOrBlank()) {
                            val modeLabel = fullStudent.effectiveBillingMode!!.replaceFirstChar { it.uppercase() }
                            val srcLabel = if (fullStudent.feeBillingMode == "inherit") "Campus Default" else "Override"
                            DetailLine("Billing Mode", "$modeLabel ($srcLabel)")
                        }
                        DetailLine("Status", fullStudent.status)

                        val phoneDigits = fullStudent.primaryContact.orEmpty().filter { it.isDigit() }
                        if (phoneDigits.length >= 10) {
                            Spacer(Modifier.height(12.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(
                                    onClick = { com.edustride.app.util.FileUtils.openExternalUrl(ctx, "tel:$phoneDigits") },
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.Call, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Call Guardian", style = MaterialTheme.typography.labelMedium)
                                }
                                Button(
                                    onClick = {
                                        val waNum = if (phoneDigits.length == 10) "91$phoneDigits" else phoneDigits
                                        com.edustride.app.util.FileUtils.openExternalUrl(ctx, "https://wa.me/$waNum")
                                    },
                                    shape = RoundedCornerShape(12.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = c.success, contentColor = Color.White),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.Chat, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("WhatsApp", style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }
                }

                if (actionFeedback != null) {
                    item {
                        FloatingFeedbackBanner(
                            feedback = actionFeedback,
                            onDismiss = { actionFeedback = null }
                        )
                    }
                }

                if (fullStudent.testScores.isNotEmpty()) {
                    item {
                        EduCard {
                            Text("School Exam Trend", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Spacer(Modifier.height(10.dp))
                            AreaLineChart(
                                points = fullStudent.testScores.takeLast(6).map { ChartPoint(it.subject.take(6), it.percentage.toFloat()) },
                                lineColor = MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.height(10.dp))
                            fullStudent.testScores.reversed().take(10).forEach { score ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${score.subject} • ${score.testName}", style = MaterialTheme.typography.bodySmall, color = c.textPrimary, fontWeight = FontWeight.Medium)
                                        Text("${fmtMark(score.marksObtained)}/${fmtMark(score.totalMarks)} (${String.format("%.1f", score.percentage)}%)", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                                    }
                                    if (isStaff && score.id.isNotBlank()) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                            IconButton(onClick = { editingScore = true to score }, modifier = Modifier.size(32.dp)) {
                                                Icon(Icons.Default.Edit, contentDescription = "Edit score", tint = c.accent, modifier = Modifier.size(16.dp))
                                            }
                                            IconButton(
                                                onClick = {
                                                    detailScope.launch {
                                                        safeApiCall("Delete score failed") { api.deleteSchoolTestScore(fullStudent.id, score.id) }
                                                            .onSuccess { resp ->
                                                                resp.data?.let { fullStudent = it }
                                                                actionFeedback = true to "Deleted school score"
                                                                onRosterChanged()
                                                            }
                                                            .onFailure { actionFeedback = false to (it.message ?: "Delete failed") }
                                                    }
                                                },
                                                modifier = Modifier.size(32.dp)
                                            ) {
                                                Icon(Icons.Default.DeleteOutline, contentDescription = "Delete score", tint = c.danger, modifier = Modifier.size(16.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (fullStudent.tuitionTestScores.isNotEmpty()) {
                    item {
                        EduCard {
                            Text("Tuition Exam Trend", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Spacer(Modifier.height(10.dp))
                            AreaLineChart(
                                points = fullStudent.tuitionTestScores.takeLast(6).map { ChartPoint(it.subject.take(6), it.percentage.toFloat()) },
                                lineColor = c.success
                            )
                            Spacer(Modifier.height(10.dp))
                            fullStudent.tuitionTestScores.reversed().take(10).forEach { score ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${score.subject} • ${score.testName}", style = MaterialTheme.typography.bodySmall, color = c.textPrimary, fontWeight = FontWeight.Medium)
                                        Text("${fmtMark(score.marksObtained)}/${fmtMark(score.totalMarks)} (${String.format("%.1f", score.percentage)}%)", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                                    }
                                    if (isStaff && score.id.isNotBlank()) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                            IconButton(onClick = { editingScore = false to score }, modifier = Modifier.size(32.dp)) {
                                                Icon(Icons.Default.Edit, contentDescription = "Edit score", tint = c.accent, modifier = Modifier.size(16.dp))
                                            }
                                            IconButton(
                                                onClick = {
                                                    detailScope.launch {
                                                        safeApiCall("Delete score failed") { api.deleteTuitionTestScore(fullStudent.id, score.id) }
                                                            .onSuccess { resp ->
                                                                resp.data?.let { fullStudent = it }
                                                                actionFeedback = true to "Deleted tuition score"
                                                                onRosterChanged()
                                                            }
                                                            .onFailure { actionFeedback = false to (it.message ?: "Delete failed") }
                                                    }
                                                },
                                                modifier = Modifier.size(32.dp)
                                            ) {
                                                Icon(Icons.Default.DeleteOutline, contentDescription = "Delete score", tint = c.danger, modifier = Modifier.size(16.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                item {
                    EduCard {
                        Text("Attendance Logs (${dailyLogs.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Spacer(Modifier.height(8.dp))
                        if (dailyLogs.isEmpty()) {
                            Text("No daily logs recorded.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                        } else {
                            dailyLogs.take(12).forEach { log ->
                                val ok = log.status.equals("Present", true) || log.status.equals("Late", true)
                                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text("${IstTime.formatDisplayDate(log.date)} • ${log.sessionName}", style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                                    StatusPill(log.status, if (ok) c.success else c.danger, if (ok) c.successBg else c.dangerBg)
                                }
                            }
                        }
                    }
                }

                if (fullStudent.academicHistory.isNotEmpty()) {
                    item {
                        EduCard {
                            Text("Academic Session Archives", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Spacer(Modifier.height(8.dp))
                            fullStudent.academicHistory.forEach { hist ->
                                val schAvg = if (hist.testScores.isNotEmpty()) "${String.format("%.1f", hist.testScores.map { it.percentage }.average())}%" else "—"
                                val tuiAvg = if (hist.tuitionTestScores.isNotEmpty()) "${String.format("%.1f", hist.tuitionTestScores.map { it.percentage }.average())}%" else "—"
                                val held = hist.attendanceHistory.sumOf { it.totalClasses }
                                val attended = hist.attendanceHistory.sumOf { it.attended }
                                val attStr = if (held > 0) "${(attended * 100) / held}%" else "—"
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 6.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(c.surfaceElevated)
                                        .padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("${hist.academicYear} • Class ${hist.classLevel} (#${hist.rollNumber})", style = MaterialTheme.typography.bodySmall, color = c.textPrimary, fontWeight = FontWeight.SemiBold)
                                        StatusPill(hist.promotionStatus, c.info, c.infoBg)
                                    }
                                    Text(
                                        "School Avg: $schAvg • Tuition Avg: $tuiAvg • Attendance: $attStr",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted
                                    )
                                    if (hist.arrearsCarriedForward > 0) {
                                        Text(
                                            "Arrears Carried Forward: ₹${hist.arrearsCarriedForward.toInt()}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = c.warning
                                        )
                                    }
                                    if (hist.feeLedger.isNotEmpty()) {
                                        OutlinedButton(
                                            onClick = {
                                                com.edustride.app.util.PdfReceiptGenerator.generateAndShareReceipt(
                                                    ctx,
                                                    fullStudent.copy(classLevel = hist.classLevel, rollNumber = hist.rollNumber),
                                                    FeeLedgerDto(year = hist.academicYear, months = hist.feeLedger)
                                                )
                                            },
                                            shape = RoundedCornerShape(10.dp),
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                        ) {
                                            Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(14.dp))
                                            Spacer(Modifier.width(6.dp))
                                            Text("Archived Fee PDF", style = MaterialTheme.typography.labelSmall)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    editingScore?.let { (isSchoolEdit, scoreToEdit) ->
        LogExamMarksDialog(
            student = fullStudent,
            subjects = subjects,
            initialIsSchool = isSchoolEdit,
            existing = scoreToEdit,
            onDismiss = { editingScore = null },
            onSubmit = { isSchool, body ->
                detailScope.launch {
                    val res = if (isSchool) {
                        safeApiCall("Update score failed") { api.updateSchoolTestScore(fullStudent.id, scoreToEdit.id, body) }
                    } else {
                        safeApiCall("Update score failed") { api.updateTuitionTestScore(fullStudent.id, scoreToEdit.id, body) }
                    }
                    res.onSuccess { resp ->
                        resp.data?.let { fullStudent = it }
                        actionFeedback = true to "Exam score updated"
                        editingScore = null
                        onRosterChanged()
                    }.onFailure { actionFeedback = false to (it.message ?: "Update failed") }
                }
            }
        )
    }
}

@Composable
private fun DetailLine(label: String, value: String) {
    val c = LocalEduColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
        Text(value, style = MaterialTheme.typography.bodySmall, color = c.textPrimary, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun AddEditStudentDialog(
    classLevel: String,
    existing: StudentDto?,
    onDismiss: () -> Unit,
    onSave: (Map<String, Any?>) -> Unit
) {
    val c = LocalEduColors.current
    var name by remember { mutableStateOf(existing?.name.orEmpty()) }
    var parentName by remember { mutableStateOf(existing?.parentName.orEmpty()) }
    var parentEmail by remember { mutableStateOf(existing?.parentEmail.orEmpty()) }
    var primaryContact by remember { mutableStateOf(existing?.primaryContact.orEmpty()) }
    var secondaryContact by remember { mutableStateOf(existing?.secondaryContact.orEmpty()) }
    var monthlyFee by remember { mutableStateOf(if (existing != null) existing.monthlyFee.toInt().toString() else "1000") }
    var isFreeTier by remember { mutableStateOf(existing?.isFreeTier ?: false) }
    var feeBillingMode by remember { mutableStateOf(existing?.feeBillingMode ?: "inherit") }
    var status by remember { mutableStateOf(existing?.status ?: "Active") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text(if (existing != null) "Edit Student" else "Add Student to Class $classLevel", color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { OutlinedTextField(name, { name = it }, label = { Text("Student Name *") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(parentName, { parentName = it }, label = { Text("Guardian Name *") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(parentEmail, { parentEmail = it }, label = { Text("Parent Email") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(primaryContact, { primaryContact = it }, label = { Text("Primary Contact *") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(secondaryContact, { secondaryContact = it }, label = { Text("Secondary Contact") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(monthlyFee, { monthlyFee = it }, label = { Text("Monthly Tuition Fee (₹)") }, singleLine = true, enabled = !isFreeTier, modifier = Modifier.fillMaxWidth()) }
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = isFreeTier, onCheckedChange = { isFreeTier = it })
                        Text("Free Tier (Fee Exempt)", style = MaterialTheme.typography.bodySmall, color = c.textPrimary)
                    }
                }
                if (!isFreeTier) {
                    item {
                        Text("Fee Billing Mode", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        Spacer(Modifier.height(4.dp))
                        FilterChipRow(
                            items = listOf("inherit", "prepaid", "postpaid"),
                            selected = feeBillingMode,
                            onSelect = { feeBillingMode = it },
                            labelMapper = {
                                when (it) {
                                    "inherit" -> "Campus Default"
                                    "postpaid" -> "Postpaid"
                                    else -> "Prepaid"
                                }
                            }
                        )
                    }
                }
                if (existing != null) {
                    item {
                        FilterChipRow(items = listOf("Active", "Inactive"), selected = status, onSelect = { status = it })
                    }
                }
            }
        },
        confirmButton = {
            Button(
                enabled = name.isNotBlank() && parentName.isNotBlank() && primaryContact.isNotBlank(),
                onClick = {
                    onSave(
                        mapOf(
                            "name" to name.trim(),
                            "class_level" to classLevel,
                            "parent_name" to parentName.trim(),
                            "parent_email" to parentEmail.trim(),
                            "primary_contact" to primaryContact.trim(),
                            "secondary_contact" to secondaryContact.trim(),
                            "monthly_fee" to (if (isFreeTier) 0 else monthlyFee.toDoubleOrNull() ?: 0.0),
                            "is_free_tier" to isFreeTier,
                            "fee_billing_mode" to feeBillingMode,
                            "status" to status
                        )
                    )
                }
            ) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun LogExamMarksDialog(
    student: StudentDto,
    subjects: List<SubjectDto>,
    initialIsSchool: Boolean = true,
    existing: TestScoreDto? = null,
    onDismiss: () -> Unit,
    onSubmit: (Boolean, Map<String, Any?>) -> Unit
) {
    val c = LocalEduColors.current
    val isEdit = existing != null
    var isSchool by remember(existing) { mutableStateOf(initialIsSchool) }
    var subject by remember(existing) { mutableStateOf(existing?.subject ?: subjects.firstOrNull()?.name.orEmpty()) }
    var testName by remember(existing) { mutableStateOf(existing?.testName.orEmpty()) }
    var obtained by remember(existing) {
        mutableStateOf(
            existing?.let { if (it.marksObtained % 1.0 == 0.0) it.marksObtained.toInt().toString() else it.marksObtained.toString() }.orEmpty()
        )
    }
    var total by remember(existing) {
        mutableStateOf(
            existing?.let { if (it.totalMarks % 1.0 == 0.0) it.totalMarks.toInt().toString() else it.totalMarks.toString() } ?: "100"
        )
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text("${if (isEdit) "Edit Marks" else "Log Marks"} • ${student.name}", color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!isEdit) {
                    EduSegmentedControl(
                        options = listOf("School Exam", "Tuition Exam"),
                        selectedIndex = if (isSchool) 0 else 1,
                        onSelect = { isSchool = it == 0 }
                    )
                } else {
                    StatusPill(if (isSchool) "School Exam" else "Tuition Exam", c.accent, c.accentSoft)
                }
                if (subjects.isNotEmpty()) {
                    FilterChipRow(items = subjects.map { it.name }, selected = subject, onSelect = { subject = it })
                }
                OutlinedTextField(subject, { subject = it }, label = { Text("Subject *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(testName, { testName = it }, label = { Text("Test Name (e.g. Unit Test 1) *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(obtained, { obtained = it }, label = { Text("Obtained *") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(total, { total = it }, label = { Text("Total *") }, singleLine = true, modifier = Modifier.weight(1f))
                }
            }
        },
        confirmButton = {
            val ob = obtained.toDoubleOrNull()
            val tot = total.toDoubleOrNull()
            Button(
                enabled = subject.isNotBlank() && testName.isNotBlank() && ob != null && tot != null && tot > 0 && ob in 0.0..tot,
                onClick = {
                    onSubmit(
                        isSchool,
                        mapOf(
                            "subject" to subject.trim(),
                            "test_name" to testName.trim(),
                            "marks_obtained" to ob,
                            "total_marks" to tot,
                            "date" to (existing?.date ?: IstTime.todayIso())
                        )
                    )
                }
            ) { Text(if (isEdit) "Update Marks" else "Save Marks") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun BulkAttendanceDialog(
    classLevel: String,
    students: List<StudentDto>,
    onDismiss: () -> Unit,
    onSaved: (String) -> Unit
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()

    val activeStudents = remember(students) { students.filter { it.status.equals("Active", true) } }
    var date by remember { mutableStateOf(IstTime.todayIso()) }
    var sessionName by remember { mutableStateOf("Session 1") }
    var customSession by remember { mutableStateOf("") }
    var availableSessions by remember { mutableStateOf<List<AvailableSessionDto>>(emptyList()) }
    var statusMap by remember(activeStudents) { mutableStateOf(activeStudents.associate { it.id to "Present" }) }
    var saving by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    fun loadSession(targetSession: String?) {
        scope.launch {
            safeApiCall { api.getBulkAttendance(classLevel, date, targetSession) }.onSuccess { resp ->
                availableSessions = resp.availableSessions
                sessionName = resp.sessionName
                val activeIds = activeStudents.map { it.id }.toSet()
                val map = activeStudents.associate { it.id to "Present" }.toMutableMap()
                if (resp.exists) {
                    resp.records.forEach { r ->
                        if (r.studentId in activeIds) map[r.studentId] = r.status
                    }
                }
                statusMap = map
            }
        }
    }

    LaunchedEffect(date) { loadSession(null) }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize().padding(12.dp), shape = RoundedCornerShape(22.dp), color = c.canvas) {
            Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Bulk Attendance • Class $classLevel", style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                    IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = "Close") }
                }

                errorMsg?.let { StatusPill(it, c.danger, c.dangerBg) }
                Spacer(Modifier.height(8.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(date, { date = it }, label = { Text("Date (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.weight(1f))
                    TextButton(onClick = { date = IstTime.todayIso() }) { Text("Today") }
                }

                if (availableSessions.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    FilterChipRow(
                        items = availableSessions.map { it.sessionName },
                        selected = sessionName,
                        onSelect = { loadSession(it) },
                        labelMapper = { s ->
                            val logged = availableSessions.firstOrNull { it.sessionName == s }?.isLogged == true
                            if (logged) "✓ $s" else s
                        }
                    )
                }

                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(customSession, { customSession = it }, label = { Text("Extra Class Session (optional)") }, singleLine = true, modifier = Modifier.weight(1f))
                    TextButton(onClick = {
                        val allPresent = activeStudents.all { (statusMap[it.id] ?: "Present") == "Present" }
                        statusMap = activeStudents.associate { it.id to if (allPresent) "Absent" else "Present" }
                    }) { Text("Toggle All") }
                }

                Spacer(Modifier.height(10.dp))
                LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(activeStudents, key = { it.id }) { st ->
                        val curStatus = statusMap[st.id] ?: "Present"
                        val isPresent = curStatus == "Present"
                        EduCard(
                            onClick = {
                                val next = when (curStatus) {
                                    "Present" -> "Absent"
                                    "Absent" -> "Late"
                                    else -> "Present"
                                }
                                statusMap = statusMap + (st.id to next)
                            },
                            contentPadding = 12.dp
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("#${st.rollNumber}", fontFamily = FontFamily.Monospace, color = c.accent, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.width(10.dp))
                                Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary, modifier = Modifier.weight(1f))
                                StatusPill(
                                    curStatus,
                                    if (isPresent) c.success else if (curStatus == "Late") c.warning else c.danger,
                                    if (isPresent) c.successBg else if (curStatus == "Late") c.warningBg else c.dangerBg
                                )
                            }
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))
                Button(
                    enabled = !saving,
                    onClick = {
                        scope.launch {
                            saving = true
                            errorMsg = null
                            val finalSession = customSession.trim().ifEmpty { sessionName }
                            val listPayload = activeStudents.map { st ->
                                val stStatus = statusMap[st.id] ?: "Present"
                                mapOf("student_id" to st.id, "status" to stStatus, "attended" to (stStatus == "Present" || stStatus == "Late"))
                            }
                            safeApiCall("Failed to save attendance") {
                                api.saveBulkAttendance(
                                    mapOf(
                                        "class_level" to classLevel,
                                        "date" to date.trim(),
                                        "session_name" to finalSession,
                                        "attendance_list" to listPayload
                                    )
                                )
                            }.onSuccess { onSaved(it.message ?: "Attendance saved") }
                                .onFailure { errorMsg = it.message }
                            saving = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) { Text(if (saving) "Saving..." else "Commit Attendance Register") }
            }
        }
    }
}

@Composable
private fun ManageSubjectsDialog(
    classLevel: String,
    subjects: List<SubjectDto>,
    onChanged: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    var newName by remember { mutableStateOf("") }
    var newChapters by remember { mutableStateOf("8") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text("Manage Class $classLevel Subjects", color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                errorMsg?.let { Text(it, color = c.danger, style = MaterialTheme.typography.bodySmall) }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(newName, { newName = it }, label = { Text("Subject") }, singleLine = true, modifier = Modifier.weight(1.4f))
                    OutlinedTextField(newChapters, { newChapters = it }, label = { Text("Ch.") }, singleLine = true, modifier = Modifier.weight(0.7f))
                }
                Button(
                    enabled = newName.isNotBlank(),
                    onClick = {
                        scope.launch {
                            errorMsg = null
                            safeApiCall("Failed to add") {
                                api.createSubject(
                                    mapOf(
                                        "name" to newName.trim(),
                                        "class_level" to classLevel,
                                        "total_chapters" to (newChapters.toIntOrNull()?.coerceAtLeast(1) ?: 4)
                                    )
                                )
                            }.onSuccess { newName = ""; onChanged() }
                                .onFailure { errorMsg = it.message }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Add Subject") }

                Divider(color = c.border)
                LazyColumn(modifier = Modifier.heightIn(max = 220.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(subjects, key = { it.id }) { s ->
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(s.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                Text("${s.totalChapters} chapters", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                            }
                            IconButton(onClick = {
                                scope.launch {
                                    safeApiCall("Cannot delete") { api.deleteSubject(s.id) }
                                        .onSuccess { onChanged() }
                                        .onFailure { errorMsg = it.message }
                                }
                            }) { Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger) }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Done") } }
    )
}
