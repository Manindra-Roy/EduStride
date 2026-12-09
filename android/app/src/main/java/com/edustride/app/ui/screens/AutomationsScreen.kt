package com.edustride.app.ui.screens

import androidx.compose.foundation.background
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

    // Promotion state
    var promoteFromClass by remember { mutableStateOf(session.classes.firstOrNull() ?: "VII") }
    var promoteToClass by remember { mutableStateOf(session.classes.getOrNull(1) ?: "GRADUATED") }
    var promoteDecision by remember { mutableStateOf("Promoted") }
    var promoteYear by remember { mutableStateOf((IstTime.currentYear() + 1).toString()) }
    var confirmPromote by remember { mutableStateOf(false) }

    fun loadStatus() {
        scope.launch {
            safeApiCall { api.getAutomationStatus() }.onSuccess { sysStatus = it.data }
            safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { students = it.data ?: emptyList() }
        }
    }

    LaunchedEffect(Unit) { loadStatus() }
    LaunchedEffect(syllabusClass) {
        safeApiCall { api.getSubjects(syllabusClass) }.onSuccess { subjects = it.data ?: emptyList() }
        safeApiCall { api.getStudyMaterials(syllabusClass) }.onSuccess { materials = it.data ?: emptyList() }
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

        // Student Session Promotion Manager
        item {
            EduCard(borderColor = c.warning.copy(alpha = 0.4f)) {
                Text("Academic Session Promotion", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                Text("Archives grades, attendance & fee ledgers before advancing students.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                Spacer(Modifier.height(10.dp))
                Text("Source Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                FilterChipRow(session.classes, promoteFromClass, { promoteFromClass = it }, labelMapper = { "From $it" })
                Spacer(Modifier.height(8.dp))
                Text("Target Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                FilterChipRow(session.classes + listOf("GRADUATED"), promoteToClass, { promoteToClass = it }, labelMapper = { if (it == "GRADUATED") "GRADUATED" else "To $it" })
                Spacer(Modifier.height(8.dp))
                FilterChipRow(listOf("Promoted", "Retained", "Graduated"), promoteDecision, { promoteDecision = it })
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(promoteYear, { promoteYear = it }, label = { Text("New Academic Year") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(10.dp))
                val sameClassBlocked = promoteFromClass.equals(promoteToClass, true) && promoteDecision == "Promoted"
                if (sameClassBlocked) {
                    Text("Source and Target class cannot match for Promoted status.", style = MaterialTheme.typography.bodySmall, color = c.danger)
                    Spacer(Modifier.height(6.dp))
                }
                Button(
                    enabled = !sameClassBlocked && busyAction == null,
                    onClick = { confirmPromote = true },
                    colors = ButtonDefaults.buttonColors(containerColor = c.warning),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Run Batch Promotion") }
            }
        }
    }

    if (confirmPromote) {
        ConfirmActionDialog(
            title = "Confirm Session Promotion",
            message = "Promote all active students in Class $promoteFromClass to $promoteToClass ($promoteDecision) for academic year $promoteYear?",
            confirmLabel = "Promote",
            isDestructive = true,
            onConfirm = {
                confirmPromote = false
                scope.launch {
                    busyAction = "promote"
                    safeApiCall("Promotion failed") {
                        api.promoteStudents(
                            mapOf(
                                "sourceClass" to promoteFromClass,
                                "targetClass" to promoteToClass,
                                "promotionStatus" to promoteDecision,
                                "newAcademicYear" to (promoteYear.toIntOrNull() ?: (IstTime.currentYear() + 1))
                            )
                        )
                    }.onSuccess { resp ->
                        feedback = true to (resp.message ?: "Promoted ${resp.data.size} students")
                        loadStatus()
                        appViewModel.refreshClasses()
                    }.onFailure { feedback = false to (it.message ?: "Error") }
                    busyAction = null
                }
            },
            onDismiss = { confirmPromote = false }
        )
    }
}
