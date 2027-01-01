package com.edustride.app.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.FileUtils.toPlainRequestBody
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch

@Composable
fun SpecialBatchesScreen(
    session: AppSessionState,
    onOpenChatRoom: (String) -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    var batches by remember { mutableStateOf<List<SpecialBatchDto>>(emptyList()) }
    var selectedBatchId by remember { mutableStateOf<String?>(null) }
    var search by remember { mutableStateOf("") }
    var filterMode by remember { mutableStateOf("All") } // All, My, Active, Archived
    var workbenchTab by remember { mutableIntStateOf(0) } // 0..5
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    // Modals
    var showCreateEditBatch by remember { mutableStateOf<SpecialBatchDto?>(null) }
    var isCreateNew by remember { mutableStateOf(false) }
    var deleteBatchTarget by remember { mutableStateOf<SpecialBatchDto?>(null) }
    var showEnrollModal by remember { mutableStateOf(false) }
    var showAddTestModal by remember { mutableStateOf(false) }
    var showAddSlotModal by remember { mutableStateOf(false) }
    var showUploadLessonModal by remember { mutableStateOf(false) }

    fun loadBatches() {
        scope.launch {
            cache.readList<SpecialBatchDto>("special_batches_list", CacheRepository.listType<SpecialBatchDto>())
                ?.takeIf { batches.isEmpty() }?.let { batches = it }
            safeApiCall("Failed to load special batches") { api.getSpecialBatches() }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                batches = list
                cache.saveObject("special_batches_list", list)
                if (selectedBatchId == null && list.isNotEmpty()) selectedBatchId = list.first().id
            }.onFailure { feedback = false to (it.message ?: "Error") }
        }
    }

    LaunchedEffect(user.id) { loadBatches() }

    val filteredBatches = remember(batches, search, filterMode, user.id) {
        batches.filter { b ->
            val qOk = search.isBlank() || b.name.contains(search, true) || b.subject.contains(search, true)
            val fOk = when (filterMode) {
                "My" -> b.instructorId() == user.id
                "Active" -> b.status.equals("Active", true)
                "Archived" -> b.status.equals("Archived", true) || b.status.equals("Completed", true)
                else -> true
            }
            qOk && fOk
        }
    }

    val selected = batches.firstOrNull { it.id == selectedBatchId } ?: filteredBatches.firstOrNull()
    val canMutateSelected = selected != null && (user.isSuperAdmin || selected.instructorId() == user.id)

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            SectionHeader(
                title = "Special Batches",
                subtitle = "Merit leaderboards, attendance, tests & handouts",
                trailing = {
                    if (user.isStaff) {
                        Button(onClick = { isCreateNew = true; showCreateEditBatch = SpecialBatchDto() }) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Create")
                        }
                    }
                }
            )
        }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        // Global KPIs
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val handoutCount = batches.sumOf { it.extraLessons.size }
                KpiCard("Batches", batches.size.toString(), "${batches.count { it.status.equals("Active", true) }} active", Icons.Default.Bolt, c.accent, Modifier.weight(1f))
                KpiCard("Enrolled", batches.sumOf { it.students.size }.toString(), "$handoutCount ${if (handoutCount == 1) "handout" else "handouts"}", Icons.Default.Groups, c.success, Modifier.weight(1f))
            }
        }

        // Batch Selector
        item {
            SearchInputBar(search, { search = it }, "Search special batches...")
            Spacer(Modifier.height(8.dp))
            val filters = if (user.isTeacher) listOf("All", "My", "Active", "Archived") else listOf("All", "Active", "Archived")
            FilterChipRow(filters, filterMode, { filterMode = it })
        }

        if (filteredBatches.isEmpty()) {
            item {
                EmptyStateCard(
                    icon = Icons.Default.Bolt,
                    title = "No Special Batches",
                    subtitle = "Create a special batch for Olympiad, JEE/NEET foundation, or focused revision."
                )
            }
            return@LazyColumn
        }

        item {
            FilterChipRow(
                items = filteredBatches.map { it.id },
                selected = selected?.id.orEmpty(),
                onSelect = { selectedBatchId = it },
                labelMapper = { id -> filteredBatches.firstOrNull { it.id == id }?.name ?: "Batch" }
            )
        }

        if (selected != null) {
            // Selected Batch Header + Actions
            item {
                EduCard(borderColor = c.accent.copy(alpha = 0.35f)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(selected.name, style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                            Text("${selected.subject} • Fee ₹${selected.batchFee.toInt()} • ${selected.status}", style = MaterialTheme.typography.bodySmall, color = c.accent)
                            if (selected.description.isNotBlank()) {
                                Spacer(Modifier.height(4.dp))
                                Text(selected.description, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            }
                        }
                        if (canMutateSelected) {
                            Row {
                                IconButton(onClick = { isCreateNew = false; showCreateEditBatch = selected }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit Batch", tint = c.info)
                                }
                                IconButton(onClick = { deleteBatchTarget = selected }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete Batch", tint = c.danger)
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { onOpenChatRoom("BATCH_${selected.id}") }, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Chat, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Batch Lounge")
                        }
                        if (canMutateSelected) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        safeApiCall("Report failed") { api.triggerBatchReport(selected.id) }
                                            .onSuccess { feedback = true to (it.message ?: "Emailed ${it.sentCount} reports") }
                                            .onFailure { feedback = false to (it.message ?: "Error") }
                                    }
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.Email, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Email Reports")
                            }
                        }
                    }
                }
            }

            // 6 Workbench Tabs
            item {
                val tabs = listOf("Merit", "Roster", "Attendance", "Exams", "Timetable", "Handouts")
                FilterChipRow(
                    items = tabs.indices.map { it.toString() },
                    selected = workbenchTab.toString(),
                    onSelect = { workbenchTab = it.toInt() },
                    labelMapper = { tabs[it.toInt()] }
                )
            }

            val enrolled = selected.studentList()

            when (workbenchTab) {
                0 -> { // Merit & Performance
                    item {
                        EduCard {
                            Text("Merit Leaderboard (80% Exams + 20% Attendance)", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Spacer(Modifier.height(10.dp))
                            if (enrolled.isEmpty()) {
                                Text("No students enrolled yet.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            } else {
                                enrolled.sortedBy { it.batchMeritRank ?: 999 }.forEachIndexed { idx, st ->
                                    val medal = when (idx) { 0 -> "🥇"; 1 -> "🥈"; 2 -> "🥉"; else -> "#${idx + 1}" }
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(medal, style = MaterialTheme.typography.titleMedium, modifier = Modifier.width(34.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                            Text("Class ${st.classLevel} • Att ${st.batchAttendancePct?.toInt() ?: 0}% • Exam ${st.batchTestAvgPct?.toInt() ?: 0}%", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                        }
                                        StatusPill("${st.meritScore?.toInt() ?: 0} pts", c.accent, c.accentSoft)
                                    }
                                }
                            }
                        }
                    }
                    if (selected.testScores.isNotEmpty()) {
                        item {
                            EduCard {
                                Text("Batch Exam Averages (%)", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                                Spacer(Modifier.height(10.dp))
                                val pts = selected.testScores.takeLast(6).map { test ->
                                    val avg = if (test.scores.isNotEmpty() && test.totalMarks > 0) {
                                        test.scores.map { (it.marksObtained / test.totalMarks) * 100.0 }.average().toFloat()
                                    } else 0f
                                    ChartPoint(test.testName.take(8), avg)
                                }
                                SimpleBarChart(points = pts, barColor = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }

                1 -> { // Enrolled Roster
                    item {
                        EduCard {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("Enrolled Students (${enrolled.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                                if (canMutateSelected) {
                                    TextButton(onClick = { showEnrollModal = true }) { Text("+ Manage") }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            if (enrolled.isEmpty()) {
                                Text("Tap + Manage to enroll students into this batch.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                            } else {
                                enrolled.forEach { st ->
                                    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                            Text("Class ${st.classLevel} • Roll #${st.rollNumber}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                        }
                                        if (canMutateSelected) {
                                            IconButton(onClick = {
                                                scope.launch {
                                                    safeApiCall("Remove failed") { api.removeBatchStudent(selected.id, st.id) }
                                                        .onSuccess { loadBatches(); feedback = true to "Removed ${st.name}" }
                                                        .onFailure { feedback = false to (it.message ?: "Error") }
                                                }
                                            }) { Icon(Icons.Default.PersonRemove, contentDescription = "Remove", tint = c.danger) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                2 -> { // Attendance Register
                    item {
                        BatchAttendanceRegisterCard(
                            batch = selected,
                            canMutate = canMutateSelected,
                            onCommitted = {
                                feedback = true to "Batch attendance saved"
                                loadBatches()
                            },
                            onError = { feedback = false to it }
                        )
                    }
                }

                3 -> { // Exam Score Ledger
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Batch Tests (${selected.testScores.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            if (canMutateSelected) {
                                Button(onClick = { showAddTestModal = true }) { Text("+ Log Test") }
                            }
                        }
                    }
                    items(selected.testScores.reversed(), key = { it.id }) { test ->
                        EduCard {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(test.testName, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                                    Text("${test.subject} • Total ${test.totalMarks.toInt()} • ${IstTime.formatDisplayDate(test.date)}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                if (canMutateSelected) {
                                    IconButton(onClick = {
                                        scope.launch {
                                            safeApiCall("Delete failed") { api.deleteBatchTestScore(selected.id, test.id) }
                                                .onSuccess { loadBatches(); feedback = true to "Test deleted" }
                                        }
                                    }) { Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger) }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            test.scores.forEach { sc ->
                                val stName = sc.studentObj()?.name ?: enrolled.firstOrNull { it.id == sc.studentId() }?.name ?: "Student"
                                val pct = if (test.totalMarks > 0) (sc.marksObtained / test.totalMarks * 100).toInt() else 0
                                val grade = when { pct >= 90 -> "A+"; pct >= 75 -> "A"; pct >= 60 -> "B"; pct >= 40 -> "C"; else -> "F" }
                                Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(stName, style = MaterialTheme.typography.bodySmall, color = c.textPrimary)
                                    Text("${sc.marksObtained.toInt()}/${test.totalMarks.toInt()} ($grade)", style = MaterialTheme.typography.labelMedium, color = if (grade == "F") c.danger else c.success, fontFamily = FontFamily.Monospace)
                                }
                            }
                        }
                    }
                }

                4 -> { // 7-Day Timetable
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Batch Timetable (${selected.schedule.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            if (canMutateSelected) {
                                Button(onClick = { showAddSlotModal = true }) { Text("+ Add Slot") }
                            }
                        }
                    }
                    items(selected.schedule, key = { it.id }) { slot ->
                        EduCard(contentPadding = 12.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${slot.day} • ${slot.periodName}", style = MaterialTheme.typography.titleSmall, color = c.accent)
                                    Text("${slot.subject} (${slot.startTime} - ${slot.endTime})", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text("Room: ${slot.room}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                if (canMutateSelected) {
                                    IconButton(onClick = {
                                        scope.launch {
                                            safeApiCall { api.deleteBatchScheduleSlot(selected.id, slot.id) }
                                                .onSuccess { loadBatches(); feedback = true to "Slot removed" }
                                        }
                                    }) { Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger) }
                                }
                            }
                        }
                    }
                }

                5 -> { // LMS Handouts
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Batch Handouts (${selected.extraLessons.size})", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            if (canMutateSelected) {
                                Button(onClick = { showUploadLessonModal = true }) { Text("+ Upload") }
                            }
                        }
                    }
                    items(selected.extraLessons.reversed(), key = { it.id }) { lesson ->
                        val url = app.prefs.resolveAssetUrl(lesson.fileUrl)
                        EduCard(contentPadding = 14.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(lesson.title, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text("${lesson.subject.ifBlank { selected.subject }} • ${lesson.filename.ifBlank { "Note" }}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                    Spacer(Modifier.height(6.dp))
                                    StatusPill(lesson.workflowStage, c.info, c.infoBg)
                                }
                                if (url != null) {
                                    IconButton(onClick = { FileUtils.downloadOrOpenUrl(context, url, lesson.filename) }) {
                                        Icon(Icons.Default.Download, contentDescription = "Download", tint = c.accent)
                                    }
                                }
                                if (canMutateSelected) {
                                    IconButton(onClick = {
                                        scope.launch {
                                            safeApiCall { api.deleteBatchLesson(selected.id, lesson.id) }
                                                .onSuccess { loadBatches(); feedback = true to "Handout removed" }
                                        }
                                    }) { Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Create / Edit Batch Dialog
    showCreateEditBatch?.let { target ->
        var name by remember { mutableStateOf(target.name) }
        var subject by remember { mutableStateOf(target.subject) }
        var desc by remember { mutableStateOf(target.description) }
        var fee by remember { mutableStateOf(target.batchFee.toInt().toString()) }
        var status by remember { mutableStateOf(target.status.ifBlank { "Active" }) }
        AlertDialog(
            onDismissRequest = { showCreateEditBatch = null },
            containerColor = c.surface,
            title = { Text(if (isCreateNew) "Create Special Batch" else "Edit Special Batch", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("Batch Name *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(subject, { subject = it }, label = { Text("Subject *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(desc, { desc = it }, label = { Text("Description") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(fee, { fee = it }, label = { Text("Batch Fee (₹)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    FilterChipRow(listOf("Active", "Completed", "Archived"), status, { status = it })
                }
            },
            confirmButton = {
                Button(
                    enabled = name.isNotBlank() && subject.isNotBlank(),
                    onClick = {
                        scope.launch {
                            val body = mapOf(
                                "name" to name.trim(),
                                "subject" to subject.trim(),
                                "description" to desc.trim(),
                                "batch_fee" to (fee.toDoubleOrNull() ?: 0.0),
                                "status" to status
                            )
                            val res = if (isCreateNew) safeApiCall("Create failed") { api.createSpecialBatch(body) }
                            else safeApiCall("Update failed") { api.updateSpecialBatch(target.id, body) }
                            res.onSuccess {
                                feedback = true to if (isCreateNew) "Batch created" else "Batch updated"
                                showCreateEditBatch = null
                                loadBatches()
                            }.onFailure { feedback = false to (it.message ?: "Error") }
                        }
                    }
                ) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showCreateEditBatch = null }) { Text("Cancel") } }
        )
    }

    // Manage Enrollment Dialog
    if (showEnrollModal && selected != null) {
        ManageBatchEnrollmentDialog(
            batch = selected,
            classes = session.classes,
            onChanged = { loadBatches() },
            onDismiss = { showEnrollModal = false }
        )
    }

    // Add Batch Exam Dialog
    if (showAddTestModal && selected != null) {
        AddBatchTestDialog(
            batch = selected,
            onSaved = { showAddTestModal = false; feedback = true to "Test marks logged"; loadBatches() },
            onDismiss = { showAddTestModal = false }
        )
    }

    // Add Schedule Slot Dialog
    if (showAddSlotModal && selected != null) {
        var day by remember { mutableStateOf("Monday") }
        var period by remember { mutableStateOf("Period 1") }
        var subj by remember { mutableStateOf(selected.subject) }
        var start by remember { mutableStateOf("04:00 PM") }
        var end by remember { mutableStateOf("05:30 PM") }
        var room by remember { mutableStateOf("Extra Room") }
        AlertDialog(
            onDismissRequest = { showAddSlotModal = false },
            containerColor = c.surface,
            title = { Text("Add Batch Schedule Slot", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChipRow(IstTime.DAYS_OF_WEEK, day, { day = it }, labelMapper = { it.take(3) })
                    OutlinedTextField(period, { period = it }, label = { Text("Period Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(subj, { subj = it }, label = { Text("Subject") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(start, { start = it }, label = { Text("Start") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(end, { end = it }, label = { Text("End") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    OutlinedTextField(room, { room = it }, label = { Text("Room") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        val existingSlots = selected.schedule.map {
                            mapOf(
                                "day" to it.day,
                                "period_name" to it.periodName,
                                "subject" to it.subject,
                                "instructor_name" to it.instructorName,
                                "start_time" to it.startTime,
                                "end_time" to it.endTime,
                                "room" to it.room
                            )
                        }
                        val added = mapOf("day" to day, "period_name" to period, "subject" to subj, "start_time" to start, "end_time" to end, "room" to room)
                        safeApiCall("Failed") { api.updateSpecialBatch(selected.id, mapOf("schedule" to (existingSlots + added))) }
                            .onSuccess { showAddSlotModal = false; feedback = true to "Slot added"; loadBatches() }
                            .onFailure { feedback = false to (it.message ?: "Error") }
                    }
                }) { Text("Add") }
            },
            dismissButton = { TextButton(onClick = { showAddSlotModal = false }) { Text("Cancel") } }
        )
    }

    // Upload Handout Dialog
    if (showUploadLessonModal && selected != null) {
        UploadBatchLessonDialog(
            batch = selected,
            onUploaded = { showUploadLessonModal = false; feedback = true to "Handout published"; loadBatches() },
            onDismiss = { showUploadLessonModal = false }
        )
    }

    deleteBatchTarget?.let { b ->
        ConfirmActionDialog(
            title = "Delete Special Batch",
            message = "Delete ${b.name} and all its attendance/test/handout records?",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteSpecialBatch(b.id) }
                        .onSuccess { selectedBatchId = null; feedback = true to "Deleted ${b.name}"; loadBatches() }
                        .onFailure { feedback = false to (it.message ?: "Error") }
                    deleteBatchTarget = null
                }
            },
            onDismiss = { deleteBatchTarget = null }
        )
    }
}

@Composable
private fun BatchAttendanceRegisterCard(
    batch: SpecialBatchDto,
    canMutate: Boolean,
    onCommitted: () -> Unit,
    onError: (String) -> Unit
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    val enrolled = batch.studentList()
    val enrolledIds = enrolled.map { it.id }

    var date by remember { mutableStateOf(IstTime.todayIso()) }
    var session by remember { mutableStateOf("Session 1") }
    var statusMap by remember(batch.id, enrolledIds, date, session) {
        val existingRecord = batch.attendanceRecords.firstOrNull { rec ->
            rec.date.take(10) == date.trim().take(10) &&
                rec.sessionName.equals(session.trim(), ignoreCase = true)
        }
        val savedByStudent = existingRecord?.records
            ?.associate { it.studentId() to it.status.ifBlank { "Present" } }
            ?: emptyMap()
        mutableStateOf(enrolled.associate { st -> st.id to (savedByStudent[st.id] ?: "Present") })
    }
    var saving by remember { mutableStateOf(false) }

    EduCard {
        Text("Batch Attendance Register", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(date, { date = it }, label = { Text("Date (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(8.dp))
        FilterChipRow(listOf("Session 1", "Session 2", "Extra Batch Session"), session, { session = it })
        Spacer(Modifier.height(8.dp))
        if (canMutate) {
            TextButton(onClick = { statusMap = enrolled.associate { it.id to "Present" } }) { Text("Mark All Present") }
        }
        enrolled.forEach { st ->
            val stVal = statusMap[st.id] ?: "Present"
            Row(
                modifier = Modifier.fillMaxWidth().clickable(enabled = canMutate) {
                    val next = when (stVal) { "Present" -> "Absent"; "Absent" -> "Late"; "Late" -> "Excused"; else -> "Present" }
                    statusMap = statusMap + (st.id to next)
                }.padding(vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary, modifier = Modifier.weight(1f))
                val tint = when (stVal) { "Present" -> c.success; "Late" -> c.warning; "Excused" -> c.info; else -> c.danger }
                StatusPill(stVal, tint, tint.copy(alpha = 0.14f))
            }
        }
        if (canMutate && enrolled.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Button(
                enabled = !saving,
                onClick = {
                    scope.launch {
                        saving = true
                        val recs = enrolled.map { st ->
                            mapOf("student" to st.id, "status" to (statusMap[st.id] ?: "Present"), "remarks" to "")
                        }
                        safeApiCall("Save failed") {
                            api.saveBatchAttendance(batch.id, mapOf("date" to date, "session_name" to session, "records" to recs))
                        }.onSuccess { onCommitted() }.onFailure { onError(it.message ?: "Error") }
                        saving = false
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (saving) "Saving..." else "Save Batch Register") }
        }
    }
}

@Composable
private fun ManageBatchEnrollmentDialog(
    batch: SpecialBatchDto,
    classes: List<String>,
    onChanged: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    var allStudents by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var search by remember { mutableStateOf("") }
    var classFilter by remember { mutableStateOf("ALL") }
    val enrolledIds = remember(batch) { batch.studentIds().toSet() }

    LaunchedEffect(Unit) {
        safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { allStudents = it.data ?: emptyList() }
    }

    val filtered = allStudents.filter { st ->
        (classFilter == "ALL" || st.classLevel.equals(classFilter, true)) &&
            (search.isBlank() || st.name.contains(search, true) || st.rollNumber.contains(search, true))
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize().padding(14.dp), shape = RoundedCornerShape(20.dp), color = c.canvas) {
            Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Enroll Students", style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                    IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = "Close") }
                }
                SearchInputBar(search, { search = it }, "Search all campus students...")
                Spacer(Modifier.height(8.dp))
                FilterChipRow(listOf("ALL") + classes, classFilter, { classFilter = it }, labelMapper = { if (it == "ALL") "All" else "Class $it" })
                Spacer(Modifier.height(8.dp))
                LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(filtered, key = { it.id }) { st ->
                        val isIn = st.id in enrolledIds
                        EduCard(contentPadding = 12.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text("Class ${st.classLevel} • Roll #${st.rollNumber}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                if (isIn) {
                                    OutlinedButton(onClick = {
                                        scope.launch { safeApiCall { api.removeBatchStudent(batch.id, st.id) }.onSuccess { onChanged() } }
                                    }) { Text("Remove", color = c.danger) }
                                } else {
                                    Button(onClick = {
                                        scope.launch { safeApiCall { api.addBatchStudents(batch.id, mapOf("studentIds" to listOf(st.id))) }.onSuccess { onChanged() } }
                                    }) { Text("Enroll") }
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
private fun AddBatchTestDialog(
    batch: SpecialBatchDto,
    onSaved: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    val enrolled = batch.studentList()

    var testName by remember { mutableStateOf("") }
    var totalMarks by remember { mutableStateOf("100") }
    var marksMap by remember { mutableStateOf(enrolled.associate { it.id to "" }) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text("Log Batch Exam Marks", color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = {
            LazyColumn(modifier = Modifier.heightIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                errorMsg?.let { item { Text(it, color = c.danger, style = MaterialTheme.typography.bodySmall) } }
                item { OutlinedTextField(testName, { testName = it }, label = { Text("Test Name *") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                item { OutlinedTextField(totalMarks, { totalMarks = it }, label = { Text("Total Marks *") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
                items(enrolled, key = { it.id }) { st ->
                    OutlinedTextField(
                        value = marksMap[st.id].orEmpty(),
                        onValueChange = { marksMap = marksMap + (st.id to it) },
                        label = { Text("${st.name} (marks)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        },
        confirmButton = {
            Button(
                enabled = testName.isNotBlank() && (totalMarks.toDoubleOrNull() ?: 0.0) > 0,
                onClick = {
                    scope.launch {
                        val tot = totalMarks.toDoubleOrNull() ?: 100.0
                        val scores = marksMap.mapNotNull { (sid, txt) ->
                            val m = txt.toDoubleOrNull() ?: return@mapNotNull null
                            mapOf("student" to sid, "marks_obtained" to m)
                        }
                        if (scores.isEmpty()) { errorMsg = "Enter at least one student mark"; return@launch }
                        safeApiCall("Save failed") {
                            api.addBatchTestScore(
                                batch.id,
                                mapOf(
                                    "test_name" to testName.trim(),
                                    "subject" to batch.subject,
                                    "total_marks" to tot,
                                    "date" to IstTime.todayIso(),
                                    "scores" to scores
                                )
                            )
                        }.onSuccess { onSaved() }.onFailure { errorMsg = it.message }
                    }
                }
            ) { Text("Commit") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun UploadBatchLessonDialog(
    batch: SpecialBatchDto,
    onUploaded: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()

    var title by remember { mutableStateOf("") }
    var chapter by remember { mutableStateOf("") }
    var stage by remember { mutableStateOf("Notes Distributed") }
    var fileUri by remember { mutableStateOf<android.net.Uri?>(null) }
    var uploading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> fileUri = uri }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        title = { Text("Upload Batch Handout", color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                errorMsg?.let { Text(it, color = c.danger, style = MaterialTheme.typography.bodySmall) }
                OutlinedTextField(title, { title = it }, label = { Text("Lesson Title *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(chapter, { chapter = it }, label = { Text("Chapter Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                FilterChipRow(listOf("Drafting", "Notes Distributed", "Assignment Assigned", "Revised"), stage, { stage = it })
                OutlinedButton(onClick = { picker.launch("*/*") }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Default.AttachFile, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (fileUri != null) "File Selected (Tap to change)" else "Pick File (PDF/Doc/Image, max 15MB)")
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !uploading && title.isNotBlank(),
                onClick = {
                    scope.launch {
                        uploading = true
                        errorMsg = null
                        val filePart = fileUri?.let { u ->
                            FileUtils.uriToMultipart(context, u, "file", 15L * 1024 * 1024).getOrElse {
                                errorMsg = it.message
                                uploading = false
                                return@launch
                            }
                        }
                        safeApiCall("Upload failed") {
                            api.uploadBatchLesson(
                                id = batch.id,
                                file = filePart,
                                title = title.trim().toPlainRequestBody(),
                                subject = batch.subject.toPlainRequestBody(),
                                chapterName = chapter.trim().toPlainRequestBody(),
                                content = "".toPlainRequestBody(),
                                workflowStage = stage.toPlainRequestBody()
                            )
                        }.onSuccess { onUploaded() }.onFailure { errorMsg = it.message }
                        uploading = false
                    }
                }
            ) { Text(if (uploading) "Uploading..." else "Publish") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
