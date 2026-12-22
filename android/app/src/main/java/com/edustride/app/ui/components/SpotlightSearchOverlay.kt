package com.edustride.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.StudentDto
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils

private data class SpotlightCommand(
    val title: String,
    val subtitle: String,
    val icon: ImageVector,
    val tint: Color,
    val action: () -> Unit
)

@Composable
fun SpotlightSearchOverlay(
    session: AppSessionState,
    onNavigate: (String) -> Unit,
    onToggleTheme: () -> Unit,
    onOpenProfile: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val app = EduStrideApp.instance
    val user = session.user ?: return

    var query by remember { mutableStateOf("") }
    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var visible by remember { mutableStateOf(false) }
    val focusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        visible = true
        // Instant Room cache load
        val cached = app.cache.getCachedStudents("ALL")
        if (cached.isNotEmpty()) students = cached
        if (user.isStaff) {
            safeApiCall { app.apiClient.api.getStudents(classLevel = "ALL", limit = 1000) }.onSuccess { resp ->
                resp.data?.let {
                    students = it
                    app.cache.cacheStudentsForClass("ALL", it)
                }
            }
        }
        try {
            focusRequester.requestFocus()
        } catch (_: Exception) {
        }
    }

    val commands = remember(user, session.classes, session.isDarkMode, c) {
        buildList {
            add(SpotlightCommand("Dashboard Overview", "Live campus pulse & analytics", Icons.Default.Dashboard, c.accent) { onDismiss(); onNavigate("dashboard") })
            add(SpotlightCommand("Class Timetable", "Interactive 7-day schedule rail", Icons.Default.CalendarMonth, c.info) { onDismiss(); onNavigate("timetable") })
            add(SpotlightCommand("Class Chats", "Encrypted live lounges & voice notes", Icons.Default.Chat, Color(0xFF8B5CF6)) { onDismiss(); onNavigate("chats") })
            add(SpotlightCommand("Tuition Fees & PDF Receipts", "Monthly billing heatmap & ledger", Icons.Default.Payments, c.success) { onDismiss(); onNavigate("fees") })
            add(SpotlightCommand("LMS Study Center", "Notes, assignments & practice", Icons.Default.MenuBook, c.warning) { onDismiss(); onNavigate("lms") })
            add(SpotlightCommand(if (user.isStaff) "Biometric Gate Scanner" else "My Gate Logs", "Live ESP32 tray & entry telemetry", Icons.Default.Fingerprint, Color(0xFFEC4899)) { onDismiss(); onNavigate("biometric-gate") })
            if (user.isStaff) {
                add(SpotlightCommand("Special Batches", "Manage focus groups & batch chats", Icons.Default.Bolt, c.warning) { onDismiss(); onNavigate("special-batches") })
                add(SpotlightCommand("Provision New User", "Create Student, Teacher or Admin login", Icons.Default.PersonAdd, c.accent) { onDismiss(); onNavigate("register") })
                if (user.isSuperAdmin) {
                    add(SpotlightCommand("Automations & Cron", "Manual triggers, notices & theme defaults", Icons.Default.AutoMode, c.danger) { onDismiss(); onNavigate("automations") })
                }
            }
            add(SpotlightCommand(
                if (session.isDarkMode) "Switch to Porcelain Light Mode" else "Switch to Obsidian Dark Mode",
                "Instant live surface transition",
                if (session.isDarkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                c.warning
            ) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onToggleTheme()
                onDismiss()
            })
            add(SpotlightCommand("Profile & Accent Studio", "Change avatar, password & jewel accent", Icons.Default.Palette, c.accent) { onDismiss(); onOpenProfile() })
        }
    }

    val q = query.trim()
    val matchedStudents = remember(students, q, user.isStaff) {
        if (!user.isStaff) emptyList()
        else if (q.isEmpty()) students.take(4)
        else students.filter { st ->
            st.name.contains(q, true) ||
                st.rollNumber.contains(q, true) ||
                st.classLevel.contains(q, true) ||
                (st.parentName?.contains(q, true) == true) ||
                (st.primaryContact?.contains(q, true) == true)
        }.take(8)
    }

    val matchedClasses = remember(session.classes, q, user.isStaff) {
        if (!user.isStaff) emptyList()
        else if (q.isEmpty()) session.classes
        else session.classes.filter { it.contains(q, true) || "class $it".contains(q, true) }
    }

    val matchedCommands = remember(commands, q) {
        if (q.isEmpty()) commands.take(6)
        else commands.filter { it.title.contains(q, true) || it.subtitle.contains(q, true) }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(if (c.isDark) Color(0xD805070D) else Color(0xCC0F172A))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null
                ) { onDismiss() }
                .statusBarsPadding()
                .imePadding()
                .padding(horizontal = 14.dp, vertical = 18.dp)
        ) {
            AnimatedVisibility(
                visible = visible,
                enter = fadeIn(tween(170)) + scaleIn(tween(210), initialScale = 0.94f),
                exit = fadeOut(tween(130)) + scaleOut(tween(130), targetScale = 0.96f),
                modifier = Modifier.align(Alignment.TopCenter)
            ) {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 640.dp)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null
                        ) { /* consume click inside sheet */ },
                    shape = RoundedCornerShape(26.dp),
                    color = c.surface,
                    border = BorderStroke(
                        1.2.dp,
                        Brush.linearGradient(
                            listOf(c.accent.copy(alpha = 0.55f), c.borderStrong, c.accent.copy(alpha = 0.25f))
                        )
                    ),
                    shadowElevation = 24.dp
                ) {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        // Spotlight Input Header
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(c.surfaceElevated)
                                .padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(c.accentSoft)
                                    .border(1.dp, c.accent.copy(alpha = 0.35f), RoundedCornerShape(10.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.Search, contentDescription = null, tint = c.accent, modifier = Modifier.size(19.dp))
                            }
                            Spacer(Modifier.width(12.dp))
                            BasicTextField(
                                value = query,
                                onValueChange = { query = it },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.titleMedium.copy(color = c.textPrimary),
                                cursorBrush = SolidColor(c.accent),
                                decorationBox = { inner ->
                                    Box(modifier = Modifier.fillMaxWidth()) {
                                        if (query.isEmpty()) {
                                            Text(
                                                if (user.isStaff) "Search students, classes, commands..." else "Jump to timetable, fees, chats...",
                                                style = MaterialTheme.typography.bodyMedium,
                                                color = c.textMuted
                                            )
                                        }
                                        inner()
                                    }
                                },
                                modifier = Modifier.weight(1f).focusRequester(focusRequester)
                            )
                            if (query.isNotEmpty()) {
                                IconButton(onClick = { query = "" }, modifier = Modifier.size(30.dp)) {
                                    Icon(Icons.Default.Close, contentDescription = "Clear", tint = c.textMuted, modifier = Modifier.size(18.dp))
                                }
                            } else {
                                Surface(
                                    onClick = onDismiss,
                                    shape = RoundedCornerShape(8.dp),
                                    color = c.surfaceMuted
                                ) {
                                    Text(
                                        "ESC",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted,
                                        fontFamily = FontFamily.Monospace,
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                                    )
                                }
                            }
                        }

                        HorizontalDivider(color = c.border)

                        LazyColumn(
                            modifier = Modifier.fillMaxWidth().weight(1f, fill = false),
                            contentPadding = PaddingValues(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            // Students Section
                            if (matchedStudents.isNotEmpty()) {
                                item {
                                    Text(
                                        if (q.isEmpty()) "RECENT STUDENTS" else "STUDENTS (${matchedStudents.size})",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted,
                                        letterSpacing = 1.sp,
                                        modifier = Modifier.padding(start = 4.dp, top = 2.dp, bottom = 2.dp)
                                    )
                                }
                                items(matchedStudents, key = { "st_${it.id}" }) { st ->
                                    val digits = st.primaryContact.orEmpty().filter { it.isDigit() }
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(16.dp))
                                            .background(c.surfaceElevated)
                                            .border(0.75.dp, c.border, RoundedCornerShape(16.dp))
                                            .clickable {
                                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                onDismiss()
                                                onNavigate("class/${android.net.Uri.encode(st.classLevel)}")
                                            }
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(38.dp)
                                                .clip(RoundedCornerShape(11.dp))
                                                .background(c.accentSoft),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                "#${st.rollNumber.ifBlank { "--" }}",
                                                style = MaterialTheme.typography.labelMedium,
                                                color = c.accent,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                        Spacer(Modifier.width(10.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(st.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(
                                                "Class ${st.classLevel} • Att ${st.overallAttendancePct()}% • ${if (st.isFreeTier) "Free Tier" else (st.feeStatus ?: "Unpaid")}",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = c.textMuted,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        if (digits.length >= 10) {
                                            IconButton(
                                                onClick = { FileUtils.openExternalUrl(context, "tel:$digits") },
                                                modifier = Modifier.size(32.dp)
                                            ) {
                                                Icon(Icons.Default.Call, contentDescription = "Call", tint = c.accent, modifier = Modifier.size(17.dp))
                                            }
                                            IconButton(
                                                onClick = {
                                                    val wa = if (digits.length == 10) "91$digits" else digits
                                                    FileUtils.openExternalUrl(context, "https://wa.me/$wa")
                                                },
                                                modifier = Modifier.size(32.dp)
                                            ) {
                                                Icon(Icons.Default.Chat, contentDescription = "WhatsApp", tint = c.success, modifier = Modifier.size(17.dp))
                                            }
                                        }
                                    }
                                }
                            }

                            // Classes Jump Pills
                            if (matchedClasses.isNotEmpty()) {
                                item {
                                    Text(
                                        "JUMP TO CLASS",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted,
                                        letterSpacing = 1.sp,
                                        modifier = Modifier.padding(start = 4.dp, top = 6.dp, bottom = 2.dp)
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        matchedClasses.take(4).forEach { cls ->
                                            EduPillChip(
                                                label = "Class $cls",
                                                selected = false,
                                                onClick = {
                                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                    onDismiss()
                                                    onNavigate("class/${android.net.Uri.encode(cls)}")
                                                }
                                            )
                                        }
                                    }
                                }
                            }

                            // Commands
                            if (matchedCommands.isNotEmpty()) {
                                item {
                                    Text(
                                        "QUICK COMMANDS",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted,
                                        letterSpacing = 1.sp,
                                        modifier = Modifier.padding(start = 4.dp, top = 6.dp, bottom = 2.dp)
                                    )
                                }
                                items(matchedCommands, key = { "cmd_${it.title}" }) { cmd ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(c.surfaceElevated)
                                            .border(0.75.dp, c.border, RoundedCornerShape(14.dp))
                                            .clickable { cmd.action() }
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(34.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(cmd.tint.copy(alpha = 0.14f)),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Icon(cmd.icon, contentDescription = null, tint = cmd.tint, modifier = Modifier.size(18.dp))
                                        }
                                        Spacer(Modifier.width(12.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(cmd.title, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                            Text(cmd.subtitle, style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                                        }
                                        Icon(Icons.Default.ArrowForwardIos, contentDescription = null, tint = c.textMuted, modifier = Modifier.size(13.dp))
                                    }
                                }
                            }

                            if (matchedStudents.isEmpty() && matchedClasses.isEmpty() && matchedCommands.isEmpty()) {
                                item {
                                    EmptyStateCard(
                                        icon = Icons.Default.SearchOff,
                                        title = "No Matches for \"$q\"",
                                        subtitle = "Try searching by student name, roll #, class name, or module."
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
