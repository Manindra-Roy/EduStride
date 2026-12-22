package com.edustride.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.edustride.app.BuildConfig
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.AppUpdateInfo
import com.edustride.app.util.AppUpdateManager
import com.edustride.app.util.UpdateDownloadProgress
import java.io.File

@Composable
fun AppUpdateSheet(
    updateInfo: AppUpdateInfo,
    isDownloading: Boolean,
    progress: UpdateDownloadProgress,
    downloadedApk: File?,
    errorMsg: String?,
    onStartDownload: () -> Unit,
    onInstallReadyApk: (File) -> Unit,
    onClearError: () -> Unit = {},
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || (!updateInfo.isMandatory && !isDownloading) }
    )
    var hasInstallPermission by remember { mutableStateOf(AppUpdateManager.canRequestPackageInstalls(context)) }

    // Re-check install permission when returning from system Settings
    LaunchedEffect(downloadedApk, isDownloading) {
        hasInstallPermission = AppUpdateManager.canRequestPackageInstalls(context)
    }
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                hasInstallPermission = AppUpdateManager.canRequestPackageInstalls(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!updateInfo.isMandatory && !isDownloading) onDismiss() },
        sheetState = sheetState,
        containerColor = c.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            AtelierVaultCard(contentPadding = 18.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    StatusPill(
                        text = if (updateInfo.isMandatory) "REQUIRED UPDATE" else "NEW UPDATE READY",
                        textColor = if (updateInfo.isMandatory) Color(0xFFFBBF24) else Color(0xFF34D399),
                        bgColor = if (updateInfo.isMandatory) Color(0x28F59E0B) else Color(0x2410B981),
                        leadingDot = true
                    )
                    if (!updateInfo.isMandatory && !isDownloading) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(CircleShape)
                                .background(Color(0x1FFFFFFF))
                                .border(0.75.dp, Color(0x36FFFFFF), CircleShape)
                                .clickable { onDismiss() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White, modifier = Modifier.size(15.dp))
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Text(
                    "EduStride v${updateInfo.versionName}",
                    style = MaterialTheme.typography.headlineMedium,
                    color = Color.White,
                    fontWeight = FontWeight.ExtraBold
                )
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatusPill("Installed v${BuildConfig.VERSION_NAME}", Color(0xFFCBD5E1), Color(0x1FFFFFFF))
                    Icon(Icons.Default.ArrowForward, contentDescription = null, tint = c.accentSpec.primary400, modifier = Modifier.size(14.dp))
                    StatusPill(
                        if (updateInfo.versionCode > 0) "Build #${updateInfo.versionCode}" else "Latest Release",
                        c.accentSpec.primary400,
                        c.accentSpec.primary500.copy(alpha = 0.25f)
                    )
                }
            }

            // Release Notes Card
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(c.surfaceElevated)
                    .border(1.dp, c.border, RoundedCornerShape(18.dp))
                    .padding(14.dp)
            ) {
                Text(
                    "WHAT'S NEW",
                    style = MaterialTheme.typography.labelSmall,
                    color = c.textMuted,
                    letterSpacing = 1.2.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    updateInfo.releaseNotes,
                    style = MaterialTheme.typography.bodyMedium,
                    color = c.textPrimary
                )
            }

            if (!errorMsg.isNullOrBlank()) {
                FloatingFeedbackBanner(feedback = false to errorMsg, onDismiss = onClearError)
            }

            // Live Download Progress
            if (isDownloading) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(c.surfaceElevated)
                        .border(1.dp, c.accent.copy(alpha = 0.35f), RoundedCornerShape(18.dp))
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Downloading Signed APK...", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                        Text(
                            if (progress.totalBytes > 0) "${progress.percent}%" else "...",
                            style = MaterialTheme.typography.titleSmall,
                            color = c.accent,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                    SegmentedLedProgressBar(
                        progress = if (progress.totalBytes > 0) progress.fraction else 0.25f,
                        activeColor = c.accent,
                        segments = 24
                    )
                    val downloadedMb = String.format("%.2f MB", progress.bytesRead / (1024f * 1024f))
                    val totalMb = if (progress.totalBytes > 0) String.format(" / %.2f MB", progress.totalBytes / (1024f * 1024f)) else ""
                    Text("$downloadedMb$totalMb • Verified Package", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                }
            }

            if (!hasInstallPermission && downloadedApk != null) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(c.warningBg)
                        .border(1.dp, c.warning.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        "One-time Android permission required to install EduStride updates directly.",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.warning,
                        fontWeight = FontWeight.SemiBold
                    )
                    OutlinedButton(
                        onClick = {
                            AppUpdateManager.openInstallPermissionSettings(context)
                            hasInstallPermission = AppUpdateManager.canRequestPackageInstalls(context)
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.Security, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Allow 'Install Unknown Apps' for EduStride")
                    }
                }
            }

            // Primary Action CTA
            if (downloadedApk != null && !isDownloading) {
                EduPrimaryButton(
                    text = "Install EduStride v${updateInfo.versionName}",
                    icon = Icons.Default.SystemUpdate,
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        if (AppUpdateManager.canRequestPackageInstalls(context)) {
                            onInstallReadyApk(downloadedApk)
                        } else {
                            hasInstallPermission = false
                            AppUpdateManager.openInstallPermissionSettings(context)
                        }
                    }
                )
            } else {
                EduPrimaryButton(
                    text = if (isDownloading) "Downloading Update..." else "Download & Update Now",
                    icon = Icons.Default.Download,
                    enabled = !isDownloading,
                    loading = isDownloading,
                    onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        onStartDownload()
                    }
                )
            }

            if (!updateInfo.isMandatory && !isDownloading) {
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Remind Me Later", color = c.textMuted, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
