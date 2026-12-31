package com.edustride.app.ui.components

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.edustride.app.BackgroundSocketService
import com.edustride.app.BuildConfig
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.theme.AccentPalettes
import com.edustride.app.ui.theme.LocalEduColors
import kotlinx.coroutines.launch

@Composable
fun ProfileSettingsDialog(
    session: AppSessionState,
    appViewModel: AppViewModel,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val user = session.user ?: return
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var notifGranted by remember {
        mutableStateOf(
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        )
    }
    val notifPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        notifGranted = granted
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                notifGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    var statusMsg by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var uploadingAvatar by remember { mutableStateOf(false) }
    var showChangePassword by remember { mutableStateOf(false) }
    var currentPwd by remember { mutableStateOf("") }
    var newPwd by remember { mutableStateOf("") }
    var savingPwd by remember { mutableStateOf(false) }

    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                uploadingAvatar = true
                statusMsg = null
                appViewModel.uploadAvatar(uri)
                    .onSuccess { statusMsg = true to "Profile picture updated" }
                    .onFailure { statusMsg = false to (it.message ?: "Upload failed") }
                uploadingAvatar = false
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = c.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Profile & Appearance", style = MaterialTheme.typography.headlineSmall, color = c.textPrimary)
                IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = "Close", tint = c.textMuted) }
            }

            FloatingFeedbackBanner(feedback = statusMsg, onDismiss = { statusMsg = null })

            // Hero Identity Card
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(c.surfaceElevated)
                    .border(1.dp, c.border, RoundedCornerShape(18.dp))
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(contentAlignment = Alignment.BottomEnd) {
                    UserAvatar(user.displayName(), user.profilePic, size = 64.dp, showOnlineRing = false)
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.primary)
                            .border(2.dp, c.surfaceElevated, CircleShape)
                            .clickable(enabled = !uploadingAvatar) { avatarPicker.launch("image/*") },
                        contentAlignment = Alignment.Center
                    ) {
                        if (uploadingAvatar) {
                            CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.5.dp, color = Color.White)
                        } else {
                            Icon(Icons.Default.CameraAlt, contentDescription = "Upload Avatar", tint = Color.White, modifier = Modifier.size(13.dp))
                        }
                    }
                }
                Spacer(Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(user.displayName(), style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                    Text(user.email, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    Spacer(Modifier.height(6.dp))
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        StatusPill(user.role, c.accent, c.accentSoft, leadingDot = true)
                        session.institution?.let { inst ->
                            StatusPill("${inst.name} (${inst.code})", c.success, c.successBg)
                        }
                        user.studentProfileObj()?.let { sp ->
                            StatusPill("Class ${sp.classLevel} • #${sp.rollNumber}", c.info, c.infoBg)
                        }
                    }
                }
            }

            // Visual Dark / Light Theme Preview Cards
            Text("Appearance Mode", style = MaterialTheme.typography.labelLarge, color = c.textSecondary)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ThemePreviewCard(
                    title = "Porcelain Light",
                    selected = !session.isDarkMode,
                    bgPreview = Color(0xFFEDF2FA),
                    cardPreview = Color.White,
                    accentPreview = c.accentSpec.primary600,
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        appViewModel.setDarkMode(false)
                    },
                    modifier = Modifier.weight(1f)
                )
                ThemePreviewCard(
                    title = "Obsidian Dark",
                    selected = session.isDarkMode,
                    bgPreview = Color(0xFF090B11),
                    cardPreview = Color(0xFF171B2C),
                    accentPreview = c.accentSpec.primary400,
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        appViewModel.setDarkMode(true)
                    },
                    modifier = Modifier.weight(1f)
                )
            }

            // Personal Accent Jewel Swatches
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Brand Accent Palette", style = MaterialTheme.typography.labelLarge, color = c.textSecondary)
                if (session.userAccent != null) {
                    Text(
                        "Reset Default",
                        style = MaterialTheme.typography.labelMedium,
                        color = c.accent,
                        modifier = Modifier.clickable {
                            scope.launch {
                                appViewModel.updateUserAccent(null)
                                    .onSuccess { statusMsg = true to "Inheriting campus default accent" }
                                    .onFailure { statusMsg = false to (it.message ?: "Failed to reset accent") }
                            }
                        }
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                AccentPalettes.forEach { pal ->
                    val isSelected = session.effectiveAccent == pal.key
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .border(
                                width = if (isSelected) 2.5.dp else 0.dp,
                                color = if (isSelected) pal.primary500 else Color.Transparent,
                                shape = CircleShape
                            )
                            .padding(4.dp)
                            .clip(CircleShape)
                            .background(pal.primary500)
                            .clickable {
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                scope.launch {
                                    appViewModel.updateUserAccent(pal.key)
                                        .onSuccess { statusMsg = true to "Accent set to ${pal.label}" }
                                        .onFailure { statusMsg = false to (it.message ?: "Failed") }
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        if (isSelected) Icon(Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                    }
                }
            }

            if (user.isStaff) {
                Text("Campus Default Accent (Staff)", style = MaterialTheme.typography.labelLarge, color = c.textSecondary)
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    AccentPalettes.forEach { pal ->
                        val isSelected = session.systemAccent == pal.key
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(pal.primary500)
                                .border(
                                    width = if (isSelected) 2.5.dp else 0.dp,
                                    color = if (isSelected) c.textPrimary else Color.Transparent,
                                    shape = RoundedCornerShape(12.dp)
                                )
                                .clickable {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    scope.launch {
                                        appViewModel.updateSystemAccent(pal.key)
                                            .onSuccess { statusMsg = true to "System default updated to ${pal.label}" }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            if (isSelected) Icon(Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            HorizontalDivider(color = c.border)

            // Notification Center & Alert Controls
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Notification Center", style = MaterialTheme.typography.labelLarge, color = c.textSecondary)
                StatusPill(
                    text = if (notifGranted) "System Allowed" else "Permission Needed",
                    textColor = if (notifGranted) c.success else c.warning,
                    bgColor = if (notifGranted) c.successBg else c.warningBg,
                    leadingDot = true
                )
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(c.surfaceElevated)
                    .border(1.dp, c.border, RoundedCornerShape(18.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (!notifGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    EduPrimaryButton(
                        text = "Allow Android Notifications",
                        icon = Icons.Default.NotificationsActive,
                        onClick = { notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) }
                    )
                }
                NotificationToggleRow(
                    title = "In-App Live Banners",
                    subtitle = "Floating alerts while using EduStride",
                    checked = session.inAppToastsEnabled,
                    onCheckedChange = { appViewModel.setInAppToastsEnabled(it) }
                )
                HorizontalDivider(color = c.border)
                NotificationToggleRow(
                    title = "Background Push Sync",
                    subtitle = "Chats, notices & calls when app is closed",
                    checked = session.backgroundPushEnabled,
                    onCheckedChange = { appViewModel.setBackgroundPushEnabled(it) }
                )
                if (user.isStaff) {
                    HorizontalDivider(color = c.border)
                    NotificationToggleRow(
                        title = "Biometric Gate Alerts",
                        subtitle = "Live campus entry & exit notifications",
                        checked = session.gateAlertsEnabled,
                        onCheckedChange = { appViewModel.setGateAlertsEnabled(it) }
                    )
                }
                Spacer(Modifier.height(2.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            val ok = BackgroundSocketService.sendTestNotification(context)
                            statusMsg = if (ok) {
                                true to "Test notification sent! Pull down your status bar to inspect."
                            } else {
                                false to "Please allow Android Notification permission first."
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.Notifications, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Test Alert", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedButton(
                        onClick = {
                            try {
                                val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                                } else {
                                    Intent(Settings.ACTION_SETTINGS)
                                }
                                context.startActivity(intent)
                            } catch (_: Exception) {
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Channels", style = MaterialTheme.typography.labelLarge)
                    }
                }
            }

            HorizontalDivider(color = c.border)

            // In-App Software Update Card
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("App Updates", style = MaterialTheme.typography.labelLarge, color = c.textSecondary)
                val upd = session.availableUpdate
                StatusPill(
                    text = if (upd != null) "v${upd.versionName} Ready" else "v${BuildConfig.VERSION_NAME}",
                    textColor = if (upd != null) c.warning else c.success,
                    bgColor = if (upd != null) c.warningBg else c.successBg,
                    leadingDot = true
                )
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(c.surfaceElevated)
                    .border(1.dp, if (session.availableUpdate != null) c.warning.copy(alpha = 0.4f) else c.border, RoundedCornerShape(18.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(c.accentSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.SystemUpdate, contentDescription = null, tint = c.accent, modifier = Modifier.size(20.dp))
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (session.availableUpdate != null) "Update v${session.availableUpdate.versionName} Available"
                            else "EduStride Native v${BuildConfig.VERSION_NAME}",
                            style = MaterialTheme.typography.titleSmall,
                            color = c.textPrimary
                        )
                        Text(
                            session.updateStatusMessage ?: "Build #${BuildConfig.VERSION_CODE} • Auto-checks on launch",
                            style = MaterialTheme.typography.labelSmall,
                            color = c.textMuted
                        )
                    }
                }
                if (!BuildConfig.ENABLE_SELF_UPDATE) {
                    OutlinedButton(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            com.edustride.app.util.AppUpdateManager.openPlayStoreListing(context)
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.Shop, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Check on Google Play Store", fontWeight = FontWeight.SemiBold)
                    }
                } else if (session.availableUpdate != null) {
                    EduPrimaryButton(
                        text = "Download & Install v${session.availableUpdate.versionName}",
                        icon = Icons.Default.Download,
                        onClick = {
                            onDismiss()
                            appViewModel.openUpdateSheet()
                        }
                    )
                } else {
                    OutlinedButton(
                        enabled = !session.isCheckingUpdate,
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            appViewModel.checkForAppUpdate(silent = false)
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (session.isCheckingUpdate) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(8.dp))
                            Text("Checking for Updates...")
                        } else {
                            Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Check for Updates", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            HorizontalDivider(color = c.border)

            // Change Password Accordion
            OutlinedButton(
                onClick = { showChangePassword = !showChangePassword },
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().height(46.dp)
            ) {
                Icon(Icons.Default.LockReset, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(if (showChangePassword) "Hide Password Form" else "Change Account Password", fontWeight = FontWeight.SemiBold)
            }

            if (showChangePassword) {
                OutlinedTextField(
                    value = currentPwd,
                    onValueChange = { currentPwd = it },
                    label = { Text("Current Password") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = newPwd,
                    onValueChange = { newPwd = it },
                    label = { Text("New Password (min 6 chars)") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                EduPrimaryButton(
                    text = if (savingPwd) "Updating..." else "Update Password",
                    enabled = !savingPwd && currentPwd.isNotBlank() && newPwd.trim().length >= 6,
                    loading = savingPwd,
                    onClick = {
                        scope.launch {
                            savingPwd = true
                            appViewModel.changePassword(currentPwd, newPwd)
                                .onSuccess {
                                    statusMsg = true to it
                                    currentPwd = ""
                                    newPwd = ""
                                    showChangePassword = false
                                }
                                .onFailure { statusMsg = false to (it.message ?: "Failed") }
                            savingPwd = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                )
            }

            // Sign Out
            Button(
                onClick = { onDismiss(); appViewModel.logout() },
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = c.danger, contentColor = Color.White),
                modifier = Modifier.fillMaxWidth().height(48.dp)
            ) {
                Icon(Icons.Default.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Sign Out", fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun ThemePreviewCard(
    title: String,
    selected: Boolean,
    bgPreview: Color,
    cardPreview: Color,
    accentPreview: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = modifier
            .clip(shape)
            .background(c.surfaceElevated)
            .border(
                width = if (selected) 2.dp else 1.dp,
                color = if (selected) c.accent else c.border,
                shape = shape
            )
            .clickable(onClick = onClick)
            .padding(10.dp)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(bgPreview)
                .padding(7.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Box(Modifier.fillMaxWidth(0.55f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(accentPreview))
                Box(Modifier.fillMaxWidth().height(26.dp).clip(RoundedCornerShape(7.dp)).background(cardPreview))
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
            Text(title, style = MaterialTheme.typography.labelMedium, color = if (selected) c.accent else c.textPrimary, fontWeight = FontWeight.Bold)
            if (selected) Icon(Icons.Default.CheckCircle, contentDescription = null, tint = c.accent, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
private fun NotificationToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    val c = LocalEduColors.current
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
            Text(subtitle, style = MaterialTheme.typography.labelSmall, color = c.textMuted)
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange
        )
    }
}
