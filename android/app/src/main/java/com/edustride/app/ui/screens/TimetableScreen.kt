package com.edustride.app.ui.screens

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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.TimetableDayDto
import com.edustride.app.data.model.TimetableSlotDto
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.IstTime
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun TimetableScreen(session: AppSessionState) {
    val c = LocalEduColors.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    var timetable by remember { mutableStateOf<List<TimetableDayDto>>(emptyList()) }
    var searchQuery by remember { mutableStateOf("") }
    var selectedGrade by remember { mutableStateOf(if (user.isStudent) user.studentProfileObj()?.classLevel.orEmpty() else "ALL") }
    var selectedDay by remember { mutableStateOf(IstTime.currentDayName()) }
    var weeklyGridMode by remember { mutableStateOf(false) }
    var showEditor by remember { mutableStateOf(false) }
    var clockTick by remember { mutableIntStateOf(0) }
    var statusMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        cache.readList<TimetableDayDto>("timetable_all", CacheRepository.listType<TimetableDayDto>())?.let { timetable = it }
        safeApiCall { api.getTimetable() }.onSuccess { resp ->
            val data = resp.data ?: emptyList()
            timetable = data
            cache.saveObject("timetable_all", data)
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000L)
            clockTick++
        }
    }

    val filteredDays = remember(timetable, selectedGrade, searchQuery, clockTick) {
        timetable.map { day ->
            val slots = day.slots.filter { slot ->
                val gradeOk = selectedGrade == "ALL" || slot.grade.equals(selectedGrade, true)
                val q = searchQuery.trim()
                val qOk = q.isEmpty() ||
                    slot.subject.contains(q, true) ||
                    slot.grade.contains(q, true) ||
                    (slot.teacher?.contains(q, true) == true)
                gradeOk && qOk
            }
            day.copy(slots = slots)
        }
    }

    val activeDayObj = filteredDays.firstOrNull { it.day.equals(selectedDay, true) }
    val allTodaySlots = filteredDays.firstOrNull { it.day.equals(IstTime.currentDayName(), true) }?.slots.orEmpty()
    val liveSlot = allTodaySlots.firstOrNull { IstTime.getPeriodStatus(IstTime.currentDayName(), it.time) == "LIVE" }
    val uniqueTeachers = activeDayObj?.slots?.mapNotNull { it.teacher?.takeIf { t -> t.isNotBlank() } }?.distinct()?.size ?: 0

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            SectionHeader(
                title = "Class Timetable",
                subtitle = "Live IST period monitor & weekly planner",
                trailing = {
                    if (user.isStaff) {
                        Button(onClick = { showEditor = true }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
                            Icon(Icons.Default.EditCalendar, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Modify")
                        }
                    }
                }
            )
        }

        statusMessage?.let { msg ->
            item {
                StatusPill(msg, c.success, c.successBg)
            }
        }

        // KPI Summary Row
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    title = "Active Status",
                    value = liveSlot?.subject ?: "No Live Class",
                    subtitle = liveSlot?.let { "Class ${it.grade} • ${it.time}" } ?: "IST ${IstTime.formatDisplayTime(IstTime.now().toInstant().toString())}",
                    icon = Icons.Default.RadioButtonChecked,
                    tint = if (liveSlot != null) c.success else c.textMuted,
                    modifier = Modifier.weight(1f)
                )
                val scheduledCount = activeDayObj?.slots?.size ?: 0
                KpiCard(
                    title = "Scheduled",
                    value = "$scheduledCount ${if (scheduledCount == 1) "Class" else "Classes"}",
                    subtitle = "$uniqueTeachers ${if (uniqueTeachers == 1) "Educator" else "Educators"} on $selectedDay",
                    icon = Icons.Default.Schedule,
                    tint = c.accent,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        // Search & Bespoke Segmented View Toggle
        item {
            SearchInputBar(searchQuery, { searchQuery = it }, "Search subject, teacher, or grade...")
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                EduSegmentedControl(
                    options = listOf("Agenda", "Weekly Grid"),
                    selectedIndex = if (weeklyGridMode) 1 else 0,
                    onSelect = { weeklyGridMode = it == 1 },
                    modifier = Modifier.weight(1f)
                )
                EduPillChip(
                    label = "Today",
                    selected = selectedDay.equals(IstTime.currentDayName(), true) && !weeklyGridMode,
                    onClick = { selectedDay = IstTime.currentDayName(); weeklyGridMode = false }
                )
            }
        }

        // Grade Filter Pills (Staff)
        if (user.isStaff) {
            item {
                FilterChipRow(
                    items = listOf("ALL") + session.classes,
                    selected = selectedGrade,
                    onSelect = { selectedGrade = it },
                    labelMapper = { if (it == "ALL") "All Classes" else "Class $it" }
                )
            }
        }

        if (!weeklyGridMode) {
            // Bespoke Interactive 7-Day Calendar Strip
            item {
                val todayDay = IstTime.currentDayName()
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    IstTime.DAYS_OF_WEEK.forEach { d ->
                        val isSelected = selectedDay.equals(d, true)
                        val isToday = todayDay.equals(d, true)
                        val count = filteredDays.firstOrNull { it.day.equals(d, true) }?.slots?.size ?: 0
                        val shape = RoundedCornerShape(16.dp)
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(shape)
                                .then(
                                    if (isSelected) Modifier.background(
                                        androidx.compose.ui.graphics.Brush.verticalGradient(
                                            listOf(c.accentSpec.primary500, c.accentSpec.primary600)
                                        )
                                    ) else Modifier
                                        .background(c.surface)
                                        .border(
                                            width = if (isToday) 1.5.dp else 1.dp,
                                            color = if (isToday) c.accent else c.border,
                                            shape = shape
                                        )
                                )
                                .clickable { selectedDay = d }
                                .padding(vertical = 10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                d.take(3).uppercase(),
                                style = MaterialTheme.typography.labelSmall,
                                color = if (isSelected) Color.White.copy(alpha = 0.85f) else c.textMuted,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "$count",
                                style = MaterialTheme.typography.titleMedium,
                                color = if (isSelected) Color.White else c.textPrimary,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Spacer(Modifier.height(3.dp))
                            Box(
                                modifier = Modifier
                                    .size(5.dp)
                                    .clip(androidx.compose.foundation.shape.CircleShape)
                                    .background(
                                        when {
                                            isSelected && isToday -> Color.White
                                            isToday -> c.accent
                                            count > 0 && !isSelected -> c.borderStrong
                                            else -> Color.Transparent
                                        }
                                    )
                            )
                        }
                    }
                }
            }

            val slots = activeDayObj?.slots.orEmpty()
            if (slots.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Default.EventBusy,
                        title = "No Periods on $selectedDay",
                        subtitle = "Select another day or tap Modify to add classes."
                    )
                }
            } else {
                items(slots.indices.toList()) { idx ->
                    TimetableSlotCard(
                        day = selectedDay,
                        slot = slots[idx],
                        isLast = idx == slots.lastIndex
                    )
                }
            }
        } else {
            // Weekly 7-Day View
            items(filteredDays, key = { it.day }) { dayObj ->
                EduCard {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(dayObj.day, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        StatusPill("${dayObj.slots.size} periods", c.accent, c.accentSoft)
                    }
                    Spacer(Modifier.height(8.dp))
                    if (dayObj.slots.isEmpty()) {
                        Text("No classes scheduled.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    } else {
                        dayObj.slots.forEach { slot ->
                            Spacer(Modifier.height(6.dp))
                            TimetableSlotCard(day = dayObj.day, slot = slot, compact = true)
                        }
                    }
                }
            }
        }
    }

    if (showEditor && user.isStaff) {
        TimetableEditorDialog(
            initialDays = timetable,
            classes = session.classes,
            onDismiss = { showEditor = false },
            onSave = { updated ->
                scope.launch {
                    safeApiCall("Failed to save timetable") {
                        val payload = updated.map { d ->
                            mapOf(
                                "day" to d.day,
                                "slots" to d.slots.map { s ->
                                    mapOf("time" to s.time, "subject" to s.subject, "teacher" to (s.teacher ?: ""), "grade" to s.grade)
                                }
                            )
                        }
                        api.updateTimetable(mapOf("data" to payload))
                    }.onSuccess { resp ->
                        val saved = resp.data ?: updated
                        timetable = saved
                        cache.saveObject("timetable_all", saved)
                        statusMessage = "Timetable saved & synced"
                        showEditor = false
                    }
                }
            }
        )
    }
}

@Composable
private fun TimetableSlotCard(
    day: String,
    slot: TimetableSlotDto,
    compact: Boolean = false,
    isLast: Boolean = true
) {
    val c = LocalEduColors.current
    val status = IstTime.getPeriodStatus(day, slot.time)
    val (label, tint, bg) = when (status) {
        "LIVE" -> Triple("LIVE NOW", c.success, c.successBg)
        "DONE" -> Triple("Done", c.textMuted, c.surfaceMuted)
        "UPCOMING" -> Triple("Upcoming", c.warning, c.warningBg)
        else -> Triple(day.take(3), c.accent, c.accentSoft)
    }
    if (compact) {
        EduCard(
            contentPadding = 12.dp,
            containerColor = c.surfaceElevated,
            borderColor = if (status == "LIVE") c.success.copy(alpha = 0.55f) else c.border
        ) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(4.dp).height(34.dp).clip(RoundedCornerShape(4.dp)).background(tint))
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(slot.subject, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                        StatusPill("Class ${slot.grade}", c.accent, c.accentSoft)
                    }
                    Text(slot.teacher?.takeIf { it.isNotBlank() } ?: "Assigned Educator", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                }
                Text(slot.time, style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
            }
        }
        return
    }

    // Vertical Timeline Rail layout for Agenda view
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Column(
            modifier = Modifier.width(24.dp).padding(top = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(if (status == "LIVE") 13.dp else 10.dp)
                    .clip(androidx.compose.foundation.shape.CircleShape)
                    .background(tint)
            )
            if (!isLast) {
                Box(
                    modifier = Modifier
                        .padding(top = 6.dp)
                        .width(2.dp)
                        .height(64.dp)
                        .background(c.borderStrong)
                )
            }
        }
        Spacer(Modifier.width(8.dp))
        EduCard(
            modifier = Modifier.weight(1f),
            contentPadding = 14.dp,
            borderColor = if (status == "LIVE") c.success.copy(alpha = 0.55f) else c.border
        ) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(slot.subject, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        StatusPill("Class ${slot.grade}", c.accent, c.accentSoft)
                    }
                    Spacer(Modifier.height(5.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.PersonOutline, contentDescription = null, tint = c.textMuted, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(
                            slot.teacher?.takeIf { it.isNotBlank() } ?: "Assigned Educator",
                            style = MaterialTheme.typography.bodySmall,
                            color = c.textMuted
                        )
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    StatusPill(label, tint, bg, leadingDot = status == "LIVE")
                    Spacer(Modifier.height(6.dp))
                    Text(slot.time, style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                }
            }
        }
    }
}

@Composable
private fun TimetableEditorDialog(
    initialDays: List<TimetableDayDto>,
    classes: List<String>,
    onDismiss: () -> Unit,
    onSave: (List<TimetableDayDto>) -> Unit
) {
    val c = LocalEduColors.current
    val presets = listOf("08:00 AM - 09:00 AM", "04:00 PM - 05:00 PM", "05:00 PM - 06:00 PM", "06:00 PM - 07:00 PM", "07:00 PM - 08:00 PM")

    var draft by remember {
        mutableStateOf(
            IstTime.DAYS_OF_WEEK.map { dayName ->
                initialDays.firstOrNull { it.day.equals(dayName, true) } ?: TimetableDayDto(dayName, emptyList())
            }
        )
    }
    var editDay by remember { mutableStateOf(IstTime.DAYS_OF_WEEK.first()) }
    var newGrade by remember { mutableStateOf(classes.firstOrNull() ?: "VII") }
    var newTime by remember { mutableStateOf(presets[1]) }
    var newSubject by remember { mutableStateOf("") }
    var newTeacher by remember { mutableStateOf("") }
    var dirty by remember { mutableStateOf(false) }
    var confirmDiscard by remember { mutableStateOf(false) }

    Dialog(
        onDismissRequest = { if (dirty) confirmDiscard = true else onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxSize().padding(12.dp),
            shape = RoundedCornerShape(20.dp),
            color = c.canvas
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Modify Weekly Timetable", style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                    IconButton(onClick = { if (dirty) confirmDiscard = true else onDismiss() }) {
                        Icon(Icons.Default.Close, contentDescription = "Close")
                    }
                }
                Spacer(Modifier.height(8.dp))
                FilterChipRow(items = IstTime.DAYS_OF_WEEK, selected = editDay, onSelect = { editDay = it }, labelMapper = { it.take(3) })
                Spacer(Modifier.height(10.dp))

                val currentSlots = draft.firstOrNull { it.day == editDay }?.slots.orEmpty()

                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        EduCard {
                            Text("Add Slot to $editDay", style = MaterialTheme.typography.titleSmall, color = c.accent)
                            Spacer(Modifier.height(8.dp))
                            FilterChipRow(items = classes, selected = newGrade, onSelect = { newGrade = it }, labelMapper = { "Class $it" })
                            Spacer(Modifier.height(8.dp))
                            FilterChipRow(items = presets, selected = newTime, onSelect = { newTime = it })
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(value = newTime, onValueChange = { newTime = it }, label = { Text("Time Range") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(value = newSubject, onValueChange = { newSubject = it }, label = { Text("Subject") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(value = newTeacher, onValueChange = { newTeacher = it }, label = { Text("Teacher (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(10.dp))
                            Button(
                                enabled = newSubject.isNotBlank() && newTime.isNotBlank(),
                                onClick = {
                                    val slot = TimetableSlotDto(newTime.trim(), newSubject.trim(), newTeacher.trim(), newGrade)
                                    draft = draft.map { d -> if (d.day == editDay) d.copy(slots = d.slots + slot) else d }
                                    newSubject = ""
                                    dirty = true
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Add Period Slot")
                            }
                        }
                    }

                    items(currentSlots.indices.toList()) { idx ->
                        val slot = currentSlots[idx]
                        EduCard(contentPadding = 12.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${slot.subject} (Class ${slot.grade})", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text("${slot.time} • ${slot.teacher.orEmpty().ifBlank { "No teacher" }}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                IconButton(onClick = {
                                    draft = draft.map { d ->
                                        if (d.day == editDay) d.copy(slots = d.slots.filterIndexed { i, _ -> i != idx }) else d
                                    }
                                    dirty = true
                                }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Remove", tint = c.danger)
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = { if (dirty) confirmDiscard = true else onDismiss() }, modifier = Modifier.weight(1f)) {
                        Text("Cancel")
                    }
                    Button(onClick = { onSave(draft) }, modifier = Modifier.weight(1f)) {
                        Text("Save Schedule")
                    }
                }
            }
        }
    }

    if (confirmDiscard) {
        ConfirmActionDialog(
            title = "Discard Unsaved Changes?",
            message = "You have modified the weekly timetable. Discard changes?",
            confirmLabel = "Discard",
            isDestructive = true,
            onConfirm = { confirmDiscard = false; onDismiss() },
            onDismiss = { confirmDiscard = false }
        )
    }
}
