package com.edustride.app.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch

@Composable
fun AutomationsScreen(
    session: AppSessionState,
    appViewModel: AppViewModel
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    if (!user.isSuperAdmin) {
        Box(Modifier.fillMaxSize().padding(20.dp), contentAlignment = Alignment.Center) {
            EmptyStateCard(Icons.Default.AdminPanelSettings, "SuperAdmin Only", "Automation controls and session promotions require SuperAdmin access.")
        }
        return
    }

    var sysStatus by remember { mutableStateOf<SystemStatusDto?>(null) }
    var syllabusClass by remember { mutableStateOf(session.classes.firstOrNull() ?: "VII") }
    var subjects by remember { mutableStateOf<List<SubjectDto>>(emptyList()) }
    var materials by remember { mutableStateOf<List<StudyMaterialDto>>(emptyList()) }
    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var reports by remember { mutableStateOf<List<ProgressReportItemDto>>(emptyList()) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var busyAction by remember { mutableStateOf<String?>(null) }

    // Custom Broadcast Mail state
    var mailClass by remember { mutableStateOf(session.classes.firstOrNull() ?: "VII") }
    var mailSubject by remember { mutableStateOf("") }
    var mailBody by remember { mutableStateOf("") }

    // Promotion 2.0 state
    val nowIst = IstTime.now()
    val defaultFiscalYear = if (nowIst.monthValue >= 4) nowIst.year + 1 else nowIst.year
    var promoteMode by remember { mutableIntStateOf(0) } // 0 = Full Campus, 1 = Class, 2 = Single Student
    var promoteFromClass by remember { mutableStateOf(session.classes.firstOrNull() ?: "VII") }
    var promoteToClass by remember { mutableStateOf(session.classes.getOrNull(1) ?: "GRADUATED") }
    var promoteDecision by remember { mutableStateOf("Promoted") }
    var promoteYear by remember { mutableStateOf(defaultFiscalYear.toString()) }
    var promoteMonthlyFee by remember { mutableStateOf("") }
    var carryForwardArrears by remember { mutableStateOf(true) }
    var clearGraduatedBiometrics by remember { mutableStateOf(true) }
    var removeGraduatedFromBatches by remember { mutableStateOf(true) }
    var customCampusTargets by remember(session.classes) { mutableStateOf<Map<String, String>>(emptyMap()) }
    var customCampusFees by remember(session.classes) { mutableStateOf<Map<String, String>>(emptyMap()) }
    var classRoster by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var perStudentDecisions by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var selectedSingleStudentId by remember { mutableStateOf("") }
    var previewData by remember { mutableStateOf<PromotePreviewDataDto?>(null) }
    var promotionBatches by remember { mutableStateOf<List<PromoteBatchHistoryItemDto>>(emptyList()) }
    var rollbackTarget by remember { mutableStateOf<PromoteBatchHistoryItemDto?>(null) }
    var confirmPromote by remember { mutableStateOf(false) }

    fun loadBatches() {
        scope.launch {
            safeApiCall { api.getPromotionBatches() }.onSuccess { promotionBatches = it.data ?: emptyList() }
        }
    }

    fun loadStatus() {
        scope.launch {
            safeApiCall { api.getAutomationStatus() }.onSuccess { sysStatus = it.data }
            safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { students = it.data ?: emptyList() }
            safeApiCall { api.getPromotionBatches() }.onSuccess { promotionBatches = it.data ?: emptyList() }
        }
    }

    fun loadPromoteClassRoster(cls: String) {
        if (cls.isBlank()) return
        scope.launch {
            safeApiCall { api.getStudents(classLevel = cls, limit = 500) }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                classRoster = list
                perStudentDecisions = emptyMap()
                selectedSingleStudentId = list.firstOrNull()?.id.orEmpty()
            }
        }
    }

    LaunchedEffect(Unit) { loadStatus() }
    LaunchedEffect(promoteFromClass) { loadPromoteClassRoster(promoteFromClass) }
    LaunchedEffect(syllabusClass) {
        safeApiCall { api.getSubjects(syllabusClass) }.onSuccess { subjects = it.data ?: emptyList() }
        safeApiCall { api.getStudyMaterials(syllabusClass) }.onSuccess { materials = it.data ?: emptyList() }
    }

    fun buildPromotionPayload(): Map<String, Any?> {
        val parsedYear = promoteYear.toIntOrNull() ?: defaultFiscalYear
        val sharedFee = promoteMonthlyFee.trim().toDoubleOrNull()
        val base = mutableMapOf<String, Any?>(
            "newAcademicYear" to parsedYear,
            "carryForwardArrears" to carryForwardArrears,
            "clearGraduatedBiometrics" to clearGraduatedBiometrics,
            "removeGraduatedFromBatches" to removeGraduatedFromBatches
        )
        when (promoteMode) {
            0 -> {
                val mappings = session.classes.reversed().map { src ->
                    val origIdx = session.classes.indexOf(src)
                    val defaultTarget = session.classes.getOrNull(origIdx + 1) ?: "GRADUATED"
                    val target = customCampusTargets[src] ?: defaultTarget
                    val status = when {
                        target == "GRADUATED" -> "Graduated"
                        target.equals(src, ignoreCase = true) -> "Retained"
                        else -> "Promoted"
                    }
                    val feeOverride = customCampusFees[src]?.trim()?.toDoubleOrNull() ?: sharedFee
                    buildMap<String, Any?> {
                        put("sourceClass", src)
                        put("targetClass", target)
                        put("promotionStatus", status)
                        if (feeOverride != null && feeOverride >= 0) put("newMonthlyFee", feeOverride)
                    }
                }
                base["classMappings"] = mappings
            }
            1 -> {
                base["sourceClass"] = promoteFromClass
                base["targetClass"] = promoteToClass
                base["promotionStatus"] = promoteDecision
                if (sharedFee != null && sharedFee >= 0) base["newMonthlyFee"] = sharedFee
                if (perStudentDecisions.isNotEmpty()) base["perStudentDecisions"] = perStudentDecisions
            }
            else -> {
                base["sourceClass"] = promoteFromClass
                base["targetClass"] = promoteToClass
                base["promotionStatus"] = promoteDecision
                if (sharedFee != null && sharedFee >= 0) base["newMonthlyFee"] = sharedFee
                if (selectedSingleStudentId.isNotBlank()) base["studentIds"] = listOf(selectedSingleStudentId)
            }
        }
        return base
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item { SectionHeader("Campus Automations", "Cron jobs, email broadcasts, reports & session promotions") }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        // Core System Health
        item {
            EduCard {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Core System Health", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                    IconButton(onClick = { loadStatus() }) { Icon(Icons.Default.Refresh, contentDescription = "Refresh") }
                }
                val st = sysStatus
                if (st == null) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                } else {
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusPill("DB: ${st.dbStatus.substringBefore(" ")}", c.success, c.successBg)
                        StatusPill("Students: ${st.studentCount}", c.accent, c.accentSoft)
                        StatusPill("Classes: ${st.classCount}", c.info, c.infoBg)
                    }
                    Spacer(Modifier.height(6.dp))
                    Text("Mailer: ${st.mailerStatus} • Uptime: ${st.uptime}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    Text("Memory: ${st.memory.usage} (${st.memory.free} free / ${st.memory.total}) • ${st.nodeVersion}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                }

                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = busyAction == null,
                        onClick = {
                            scope.launch {
                                busyAction = "fee"
                                safeApiCall("Fee reminder failed") { api.triggerFeeNag() }
                                    .onSuccess { feedback = true to (it.message ?: "Fee reminders sent") }
                                    .onFailure { feedback = false to (it.message ?: "Error") }
                                busyAction = null
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text(if (busyAction == "fee") "Sending..." else "Fee Reminders") }

                    FilledTonalButton(
                        enabled = busyAction == null,
                        onClick = {
                            scope.launch {
                                busyAction = "att"
                                safeApiCall("Attendance alert failed") { api.triggerAttendanceAlert() }
                                    .onSuccess { feedback = true to (it.message ?: "Attendance warnings sent") }
                                    .onFailure { feedback = false to (it.message ?: "Error") }
                                busyAction = null
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text(if (busyAction == "att") "Scanning..." else "Attendance Check") }
                }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    enabled = busyAction == null,
                    onClick = {
                        scope.launch {
                            busyAction = "report"
                            safeApiCall("Progress reports failed") {
                                api.triggerProgressReport(mapOf("target" to "all"))
                            }.onSuccess { resp ->
                                reports = resp.data ?: emptyList()
                                feedback = true to (resp.message ?: "Dispatched ${reports.size} reports")
                            }.onFailure { feedback = false to (it.message ?: "Error") }
                            busyAction = null
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (busyAction == "report") "Dispatching..." else "Dispatch All Monthly Progress Reports") }
            }
        }

        // Dispatched Progress Reports with 1-Tap WhatsApp
        if (reports.isNotEmpty()) {
            item {
                EduCard {
                    Text("Dispatched Reports (${reports.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                    Spacer(Modifier.height(8.dp))
                    reports.forEach { rep ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${rep.studentName} (#${rep.rollNumber})", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                Text("Avg ${rep.averagePercentage.toInt()}% • Att ${rep.attendanceRate.toInt()}% • Email: ${if (rep.emailSent) "Sent" else "Skipped"}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            }
                            if (rep.whatsappLink.isNotBlank()) {
                                OutlinedButton(onClick = { FileUtils.openExternalUrl(context, rep.whatsappLink) }) {
                                    Text("WhatsApp", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Syllabus Completion Analyzer
        item {
            EduCard {
                Text("Syllabus Completion Analyzer", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                Spacer(Modifier.height(8.dp))
                FilterChipRow(session.classes, syllabusClass, { syllabusClass = it }, labelMapper = { "Class $it" })
                Spacer(Modifier.height(10.dp))
                if (subjects.isEmpty()) {
                    Text("No subjects configured for Class $syllabusClass.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                } else {
                    subjects.forEach { subj ->
                        val done = materials
                            .filter { it.subject.equals(subj.name, true) && !it.status.equals("Drafting", true) }
                            .map { it.chapterName.trim().lowercase() }
                            .distinct().size
                        val pct = (done.toFloat() / subj.totalChapters.coerceAtLeast(1)).coerceIn(0f, 1f)
                        Column(Modifier.padding(vertical = 4.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(subj.name, style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                                Text("$done/${subj.totalChapters} (${(pct * 100).toInt()}%)", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                            }
                            Spacer(Modifier.height(3.dp))
                            AnimatedProgressBar(progress = pct, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
        }

        // Direct Mail & Live Notice Communicator
        item {
            EduCard {
                Text("Direct Mail & Notice Broadcast", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                Spacer(Modifier.height(8.dp))
                FilterChipRow(listOf("All") + session.classes, mailClass, { mailClass = it }, labelMapper = { if (it == "All") "All Campus" else "Class $it" })
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(mailSubject, { mailSubject = it }, label = { Text("Notice Subject *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(mailBody, { mailBody = it }, label = { Text("Message Body *") }, minLines = 3, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(10.dp))
                Button(
                    enabled = busyAction == null && mailSubject.isNotBlank() && mailBody.isNotBlank(),
                    onClick = {
                        scope.launch {
                            busyAction = "mail"
                            safeApiCall("Broadcast failed") {
                                api.sendCustomEmail(
                                    mapOf(
                                        "target" to "class",
                                        "class_level" to mailClass,
                                        "subject" to mailSubject.trim(),
                                        "body" to mailBody.trim()
                                    )
                                )
                            }.onSuccess {
                                feedback = true to (it.message ?: "Announcement broadcasted")
                                mailSubject = ""
                                mailBody = ""
                            }.onFailure { feedback = false to (it.message ?: "Error") }
                            busyAction = null
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (busyAction == "mail") "Broadcasting..." else "Send Email + Live Push Notice") }
            }
        }

        // Student Session Promotion 2.0
        item {
            val sameClassBlocked = (promoteMode == 1 || promoteMode == 2) &&
                promoteFromClass.equals(promoteToClass, true) &&
                promoteDecision == "Promoted"
            val singleMissing = promoteMode == 2 && selectedSingleStudentId.isBlank()
            val campusEmpty = promoteMode == 0 && session.classes.isEmpty()

            EduCard(borderColor = c.warning.copy(alpha = 0.4f)) {
                Text("Academic Session Promotion 2.0", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                Text("Top-down archival, fee arrears carry-forward, preview & transactional rollback.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                Spacer(Modifier.height(10.dp))

                EduSegmentedControl(
                    options = listOf("Full Campus", "Class", "Student"),
                    selectedIndex = promoteMode,
                    onSelect = {
                        promoteMode = it
                        previewData = null
                    }
                )
                Spacer(Modifier.height(10.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = promoteYear,
                        onValueChange = { promoteYear = it; previewData = null },
                        label = { Text("New Academic Year") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    if (promoteMode != 0) {
                        OutlinedTextField(
                            value = promoteMonthlyFee,
                            onValueChange = { promoteMonthlyFee = it; previewData = null },
                            label = { Text("New Fee (₹ opt)") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))

                when (promoteMode) {
                    0 -> {
                        Text("Top-Down Campus Matrix (Highest Class Runs First)", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        Spacer(Modifier.height(6.dp))
                        val targetOptions = session.classes + listOf("GRADUATED")
                        session.classes.reversed().forEach { src ->
                            val origIdx = session.classes.indexOf(src)
                            val defaultTarget = session.classes.getOrNull(origIdx + 1) ?: "GRADUATED"
                            val currentTarget = customCampusTargets[src] ?: defaultTarget
                            val feeVal = customCampusFees[src].orEmpty()
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 4.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(c.surfaceElevated)
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("Class $src → $currentTarget", style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                                    val chipStatus = when {
                                        currentTarget == "GRADUATED" -> "Graduated"
                                        currentTarget.equals(src, ignoreCase = true) -> "Retained"
                                        else -> "Promoted"
                                    }
                                    StatusPill(chipStatus, c.accent, c.accentSoft)
                                }
                                FilterChipRow(
                                    items = targetOptions,
                                    selected = currentTarget,
                                    onSelect = { chosen ->
                                        customCampusTargets = customCampusTargets + (src to chosen)
                                        previewData = null
                                    },
                                    labelMapper = { if (it == "GRADUATED") "GRADUATED" else "To $it" }
                                )
                                OutlinedTextField(
                                    value = feeVal,
                                    onValueChange = { txt ->
                                        customCampusFees = customCampusFees + (src to txt)
                                        previewData = null
                                    },
                                    label = { Text("New Fee for $src (optional ₹)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                    1 -> {
                        Text("Source Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        FilterChipRow(session.classes, promoteFromClass, { promoteFromClass = it; previewData = null }, labelMapper = { "From $it" })
                        Spacer(Modifier.height(8.dp))
                        Text("Target Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        FilterChipRow(session.classes + listOf("GRADUATED"), promoteToClass, { promoteToClass = it; previewData = null }, labelMapper = { if (it == "GRADUATED") "GRADUATED" else "To $it" })
                        Spacer(Modifier.height(8.dp))
                        FilterChipRow(listOf("Promoted", "Retained", "Graduated"), promoteDecision, { promoteDecision = it; previewData = null })
                        if (classRoster.isNotEmpty()) {
                            Spacer(Modifier.height(8.dp))
                            Text("Per-Student Decisions (${classRoster.size} active in $promoteFromClass)", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                            Spacer(Modifier.height(4.dp))
                            classRoster.forEach { st ->
                                val dec = perStudentDecisions[st.id] ?: promoteDecision
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 3.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(c.surfaceElevated)
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text("#${st.rollNumber} ${st.name}", style = MaterialTheme.typography.bodySmall, color = c.textPrimary, modifier = Modifier.weight(1f))
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        listOf("Promoted" to "Pro", "Retained" to "Ret", "Graduated" to "Grad").forEach { (full, short) ->
                                            val active = dec == full
                                            Surface(
                                                onClick = {
                                                    perStudentDecisions = perStudentDecisions + (st.id to full)
                                                    previewData = null
                                                },
                                                shape = RoundedCornerShape(8.dp),
                                                color = if (active) c.accent else c.surface,
                                                contentColor = if (active) androidx.compose.ui.graphics.Color.White else c.textMuted
                                            ) {
                                                Text(short, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    else -> {
                        Text("Student's Current Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        FilterChipRow(session.classes, promoteFromClass, { promoteFromClass = it; previewData = null })
                        Spacer(Modifier.height(8.dp))
                        if (classRoster.isEmpty()) {
                            Text("No active students found in Class $promoteFromClass.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                        } else {
                            Text("Select Student", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                            FilterChipRow(
                                items = classRoster.map { it.id },
                                selected = selectedSingleStudentId,
                                onSelect = { selectedSingleStudentId = it; previewData = null },
                                labelMapper = { sid ->
                                    val st = classRoster.firstOrNull { it.id == sid }
                                    if (st != null) "#${st.rollNumber} ${st.name}" else sid
                                }
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        Text("Target Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                        FilterChipRow(session.classes + listOf("GRADUATED"), promoteToClass, { promoteToClass = it; previewData = null }, labelMapper = { if (it == "GRADUATED") "GRADUATED" else "To $it" })
                        Spacer(Modifier.height(8.dp))
                        FilterChipRow(listOf("Promoted", "Retained", "Graduated"), promoteDecision, { promoteDecision = it; previewData = null })
                    }
                }

                Spacer(Modifier.height(10.dp))
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { carryForwardArrears = !carryForwardArrears; previewData = null },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(checked = carryForwardArrears, onCheckedChange = { carryForwardArrears = it; previewData = null })
                        Text("Carry forward unpaid dues as arrears", style = MaterialTheme.typography.bodySmall, color = c.textPrimary)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { clearGraduatedBiometrics = !clearGraduatedBiometrics },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(checked = clearGraduatedBiometrics, onCheckedChange = { clearGraduatedBiometrics = it })
                        Text("Clear graduated students' R307S fingerprint slots", style = MaterialTheme.typography.bodySmall, color = c.textPrimary)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { removeGraduatedFromBatches = !removeGraduatedFromBatches },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Checkbox(checked = removeGraduatedFromBatches, onCheckedChange = { removeGraduatedFromBatches = it })
                        Text("Remove graduated students from Special Batches", style = MaterialTheme.typography.bodySmall, color = c.textPrimary)
                    }
                }

                if (sameClassBlocked) {
                    Spacer(Modifier.height(4.dp))
                    Text("Source and Target class cannot match for Promoted status.", style = MaterialTheme.typography.bodySmall, color = c.danger)
                }

                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        enabled = !sameClassBlocked && !singleMissing && !campusEmpty && busyAction == null,
                        onClick = {
                            scope.launch {
                                busyAction = "preview"
                                safeApiCall("Preview failed") { api.previewPromotion(buildPromotionPayload()) }
                                    .onSuccess { previewData = it.data }
                                    .onFailure { feedback = false to (it.message ?: "Preview failed") }
                                busyAction = null
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) { Text(if (busyAction == "preview") "Previewing..." else "Preview Impact") }

                    Button(
                        enabled = !sameClassBlocked && !singleMissing && !campusEmpty && busyAction == null,
                        onClick = { confirmPromote = true },
                        colors = ButtonDefaults.buttonColors(containerColor = c.warning),
                        modifier = Modifier.weight(1f)
                    ) { Text(if (busyAction == "promote") "Running..." else "Run Promotion") }
                }

                previewData?.let { pv ->
                    Spacer(Modifier.height(10.dp))
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(c.surfaceElevated)
                            .padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text("Dry-Run Impact Summary", style = MaterialTheme.typography.labelLarge, color = c.accent)
                        Text(
                            "Eligible: ${pv.summary.eligibleCount} • Promoted: ${pv.summary.promotedCount} • Retained: ${pv.summary.retainedCount} • Graduated: ${pv.summary.graduatedCount}",
                            style = MaterialTheme.typography.bodySmall,
                            color = c.textPrimary
                        )
                        Text(
                            "Skipped (already promoted): ${pv.summary.skippedCount} • Arrears Carried: ₹${pv.summary.totalArrearsToCarry.toInt()}",
                            style = MaterialTheme.typography.labelSmall,
                            color = c.textMuted
                        )
                        Text(
                            "Biometrics to free: ${pv.summary.biometricSlotsToFree} • Special batch removals: ${pv.summary.specialBatchRemovals}",
                            style = MaterialTheme.typography.labelSmall,
                            color = c.textMuted
                        )
                    }
                }

                if (promotionBatches.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Text("Recent Promotion Batches", style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                    Spacer(Modifier.height(6.dp))
                    promotionBatches.take(5).forEach { batch ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(c.surfaceElevated)
                                .padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "Session ${batch.academicYear} → ${batch.promotedToYear} (${batch.totalStudents} students)",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = c.textPrimary,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    "${batch.sourceClasses.joinToString(", ")} → ${batch.targetClasses.joinToString(", ")} • Arrears ₹${batch.totalArrearsCarried.toInt()}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = c.textMuted
                                )
                            }
                            TextButton(
                                enabled = busyAction == null,
                                onClick = { rollbackTarget = batch },
                                colors = ButtonDefaults.textButtonColors(contentColor = c.danger)
                            ) {
                                Text("Rollback")
                            }
                        }
                    }
                }
            }
        }
    }

    if (confirmPromote) {
        val summaryLine = when (promoteMode) {
            0 -> "Run full campus top-down promotion across ${session.classes.size} classes for academic year $promoteYear?"
            1 -> "Promote Class $promoteFromClass → $promoteToClass ($promoteDecision) for academic year $promoteYear?"
            else -> "Process single student promotion in Class $promoteFromClass → $promoteToClass ($promoteDecision) for academic year $promoteYear?"
        }
        ConfirmActionDialog(
            title = "Confirm Session Promotion",
            message = summaryLine,
            confirmLabel = "Execute Promotion",
            isDestructive = true,
            onConfirm = {
                confirmPromote = false
                scope.launch {
                    busyAction = "promote"
                    safeApiCall("Promotion failed") {
                        api.promoteStudents(buildPromotionPayload())
                    }.onSuccess { resp ->
                        EduStrideApp.instance.cache.cacheStudentsForClass("ALL", emptyList())
                        previewData = null
                        val skipNote = if (resp.skippedCount > 0) " (${resp.skippedCount} skipped)" else ""
                        feedback = true to ((resp.message ?: "Promoted ${resp.data.size} students") + skipNote)
                        loadStatus()
                        appViewModel.refreshClasses()
                    }.onFailure { feedback = false to (it.message ?: "Error") }
                    busyAction = null
                }
            },
            onDismiss = { confirmPromote = false }
        )
    }

    rollbackTarget?.let { batch ->
        ConfirmActionDialog(
            title = "Rollback Promotion Batch",
            message = "Restore all ${batch.totalStudents} student(s) from session ${batch.academicYear} → ${batch.promotedToYear} back to their previous class, roll numbers, and ledgers?",
            confirmLabel = "Rollback",
            isDestructive = true,
            onConfirm = {
                val batchId = batch.promotionBatchId
                rollbackTarget = null
                scope.launch {
                    busyAction = "rollback"
                    safeApiCall("Rollback failed") {
                        api.rollbackPromotion(mapOf("promotionBatchId" to batchId))
                    }.onSuccess { resp ->
                        EduStrideApp.instance.cache.cacheStudentsForClass("ALL", emptyList())
                        val notice = resp.biometricNotice?.takeIf { it.isNotBlank() }?.let { " $it" }.orEmpty()
                        feedback = true to ((resp.message ?: "Rolled back ${resp.restoredCount} students") + notice)
                        loadStatus()
                        appViewModel.refreshClasses()
                    }.onFailure { feedback = false to (it.message ?: "Rollback failed") }
                    busyAction = null
                }
            },
            onDismiss = { rollbackTarget = null }
        )
    }
}
