package com.edustride.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.data.call.ActiveRoomCallInfo
import com.edustride.app.data.call.CallParticipant
import com.edustride.app.data.call.VoiceCallState
import com.edustride.app.ui.theme.LocalEduColors

fun formatVoiceCallDuration(seconds: Int): String {
    val mins = seconds / 60
    val secs = seconds % 60
    return "%02d:%02d".format(mins, secs)
}

@Composable
fun IncomingVoiceCallBanner(
    callInfo: ActiveRoomCallInfo?,
    onJoin: (ActiveRoomCallInfo) -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val pulse = rememberInfiniteTransition(label = "incomingCallPulse")
    val ringScale by pulse.animateFloat(
        initialValue = 0.94f,
        targetValue = 1.08f,
        animationSpec = infiniteRepeatable(tween(900, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "ringScale"
    )
    val bannerSurface = if (c.isDark) Color(0xFA0B1120) else Color(0xFAFFFFFF)
    val bannerAccent = if (c.isDark) Color(0xFF34D399) else c.success
    val bannerDot = if (c.isDark) Color(0xFF10B981) else c.success
    val bannerBorder = bannerDot.copy(alpha = if (c.isDark) 0.65f else 0.45f)
    val badgeBg = if (c.isDark) Color(0x2810B981) else Color(0x1E10B981)
    val titleColor = if (c.isDark) Color.White else c.textPrimary
    val subtitleColor = if (c.isDark) Color(0xFF94A3B8) else c.textSecondary
    val dismissBg = if (c.isDark) Color(0x22FFFFFF) else c.surfaceMuted
    val dismissTint = if (c.isDark) Color(0xFFCBD5E1) else c.textSecondary

    AnimatedVisibility(
        visible = callInfo != null,
        enter = fadeIn() + slideInVertically { -it },
        exit = fadeOut() + slideOutVertically { -it },
        modifier = modifier
    ) {
        callInfo?.let { info ->
            val roomDisplay = if (info.room.startsWith("BATCH_", true)) {
                "Special Batch Lounge"
            } else {
                "Class ${info.room} Lounge"
            }

            Surface(
                shape = RoundedCornerShape(22.dp),
                color = bannerSurface,
                border = BorderStroke(1.2.dp, bannerBorder),
                shadowElevation = if (c.isDark) 14.dp else 10.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .scale(ringScale)
                            .clip(CircleShape)
                            .background(badgeBg)
                            .border(1.2.dp, bannerAccent.copy(alpha = 0.7f), CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            Icons.Default.Call,
                            contentDescription = "Incoming Voice Call",
                            tint = bannerAccent,
                            modifier = Modifier.size(21.dp)
                        )
                    }

                    Spacer(Modifier.width(12.dp))

                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Box(Modifier.size(7.dp).clip(CircleShape).background(bannerDot))
                            Text(
                                "LIVE VOICE CALL",
                                style = MaterialTheme.typography.labelSmall,
                                color = bannerAccent,
                                letterSpacing = 1.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                        }
                        Spacer(Modifier.height(2.dp))
                        Text(
                            info.callerName,
                            style = MaterialTheme.typography.titleSmall,
                            color = titleColor,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            roomDisplay,
                            style = MaterialTheme.typography.bodySmall,
                            color = subtitleColor,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    Spacer(Modifier.width(8.dp))

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(dismissBg)
                                .clickable {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onDismiss()
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = dismissTint, modifier = Modifier.size(17.dp))
                        }

                        Button(
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onJoin(info)
                            },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color(0xFF10B981),
                                contentColor = Color.White
                            ),
                            shape = RoundedCornerShape(14.dp),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                            modifier = Modifier.height(36.dp)
                        ) {
                            Icon(Icons.Default.Call, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(5.dp))
                            Text("Join", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.ExtraBold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun FloatingActiveCallPill(
    callState: VoiceCallState,
    onExpand: () -> Unit,
    onToggleMute: () -> Unit,
    onEndCall: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val pulse = rememberInfiniteTransition(label = "activeCallDot")
    val dotAlpha by pulse.animateFloat(
        initialValue = 0.45f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(750, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "dotAlpha"
    )
    val pillSurface = if (c.isDark) Color(0xFA0B1120) else Color(0xFAFFFFFF)
    val pillAccent = if (c.isDark) Color(0xFF34D399) else c.success
    val pillDot = if (c.isDark) Color(0xFF10B981) else c.success
    val pillBorder = pillDot.copy(alpha = if (c.isDark) 0.65f else 0.45f)
    val pillTitle = if (c.isDark) Color.White else c.textPrimary
    val muteBg = when {
        callState.isMuted -> if (c.isDark) Color(0x3DF43F5E) else Color(0x1EE11D48)
        c.isDark -> Color(0x24FFFFFF)
        else -> c.surfaceMuted
    }
    val muteBorder = when {
        callState.isMuted -> if (c.isDark) Color(0x88FB7185) else c.danger.copy(alpha = 0.45f)
        c.isDark -> Color(0x33FFFFFF)
        else -> c.borderStrong
    }
    val muteTint = when {
        callState.isMuted -> if (c.isDark) Color(0xFFFB7185) else c.danger
        c.isDark -> Color.White
        else -> c.textPrimary
    }

    AnimatedVisibility(
        visible = callState.isInCall && !callState.isExpanded,
        enter = fadeIn() + slideInVertically { it },
        exit = fadeOut() + slideOutVertically { it },
        modifier = modifier
    ) {
        Surface(
            onClick = {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onExpand()
            },
            shape = RoundedCornerShape(50),
            color = pillSurface,
            border = BorderStroke(1.1.dp, pillBorder),
            shadowElevation = if (c.isDark) 14.dp else 10.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(if (c.isDark) Color(0x2A10B981) else Color(0x1E10B981)),
                    contentAlignment = Alignment.Center
                ) {
                    Box(
                        Modifier
                            .size(10.dp)
                            .clip(CircleShape)
                            .background(pillDot.copy(alpha = dotAlpha))
                    )
                }

                Spacer(Modifier.width(10.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        callState.roomLabel.ifBlank { "Live Voice Call" },
                        style = MaterialTheme.typography.labelLarge,
                        color = pillTitle,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val peerCount = callState.participants.size + 1
                    Text(
                        "${formatVoiceCallDuration(callState.durationSec)} • $peerCount in call • Tap to open",
                        style = MaterialTheme.typography.labelSmall,
                        color = pillAccent,
                        fontFamily = FontFamily.Monospace,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(Modifier.width(8.dp))

                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(muteBg)
                        .border(0.75.dp, muteBorder, CircleShape)
                        .clickable {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onToggleMute()
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        if (callState.isMuted) Icons.Default.MicOff else Icons.Default.Mic,
                        contentDescription = if (callState.isMuted) "Unmute" else "Mute",
                        tint = muteTint,
                        modifier = Modifier.size(18.dp)
                    )
                }

                Spacer(Modifier.width(8.dp))

                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(Color(0xFFE11D48))
                        .clickable {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            onEndCall()
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Default.CallEnd,
                        contentDescription = "Leave Call",
                        tint = Color.White,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun ActiveVoiceCallDeckDialog(
    callState: VoiceCallState,
    selfName: String,
    selfRole: String,
    selfProfilePic: String?,
    canEndForAll: Boolean,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onMinimize: () -> Unit,
    onLeaveCall: () -> Unit,
    onEndForEveryone: () -> Unit
) {
    if (!callState.isInCall || !callState.isExpanded) return
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val pulse = rememberInfiniteTransition(label = "callDeckPulse")
    val ring1 by pulse.animateFloat(
        initialValue = 0.88f,
        targetValue = 1.18f,
        animationSpec = infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "ring1"
    )
    val ring2 by pulse.animateFloat(
        initialValue = 1.05f,
        targetValue = 1.35f,
        animationSpec = infiniteRepeatable(tween(2200, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "ring2"
    )

    Dialog(
        onDismissRequest = onMinimize,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(
                            Color(0xFF070B14),
                            Color(0xFF0E1526),
                            Color(0xFF070A12)
                        )
                    )
                )
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // Subtle ambient accent glow
            Canvas(modifier = Modifier.fillMaxSize()) {
                if (size.width <= 0f || size.height <= 0f) return@Canvas
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(Color(0xFF10B981).copy(alpha = 0.16f), Color.Transparent),
                        center = androidx.compose.ui.geometry.Offset(size.width * 0.5f, size.height * 0.24f),
                        radius = size.width * 0.72f
                    ),
                    radius = size.width * 0.72f,
                    center = androidx.compose.ui.geometry.Offset(size.width * 0.5f, size.height * 0.24f)
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Top Bar
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        onClick = onMinimize,
                        shape = RoundedCornerShape(14.dp),
                        color = Color(0x1EFFFFFF),
                        border = BorderStroke(1.dp, Color(0x30FFFFFF))
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.KeyboardArrowDown, contentDescription = "Minimize", tint = Color.White, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Minimize", style = MaterialTheme.typography.labelMedium, color = Color.White)
                        }
                    }

                    StatusPill(
                        text = if (callState.isConnecting) "CONNECTING" else if (callState.isHost) "HOSTING LIVE" else "LIVE AUDIO",
                        textColor = Color(0xFF34D399),
                        bgColor = Color(0x2810B981),
                        leadingDot = true
                    )
                }

                Spacer(Modifier.height(26.dp))

                // Pulsing WebRTC Audio Beacon
                Box(modifier = Modifier.size(124.dp), contentAlignment = Alignment.Center) {
                    Box(
                        modifier = Modifier
                            .size(116.dp)
                            .scale(if (callState.isMuted) 0.95f else ring2)
                            .clip(CircleShape)
                            .background(
                                (if (callState.isMuted) Color(0xFFF43F5E) else Color(0xFF10B981)).copy(alpha = 0.08f)
                            )
                            .border(
                                1.dp,
                                (if (callState.isMuted) Color(0xFFF43F5E) else Color(0xFF10B981)).copy(alpha = 0.25f),
                                CircleShape
                            )
                    )
                    Box(
                        modifier = Modifier
                            .size(90.dp)
                            .scale(if (callState.isMuted) 0.98f else ring1)
                            .clip(CircleShape)
                            .background(
                                (if (callState.isMuted) Color(0xFFF43F5E) else Color(0xFF10B981)).copy(alpha = 0.16f)
                            )
                    )
                    UserAvatar(
                        name = selfName,
                        profilePic = selfProfilePic,
                        size = 66.dp,
                        showOnlineRing = !callState.isMuted
                    )
                }

                Spacer(Modifier.height(16.dp))

                Text(
                    callState.roomLabel.ifBlank { "Class Voice Lounge" },
                    style = MaterialTheme.typography.headlineSmall,
                    color = Color.White,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )

                Spacer(Modifier.height(4.dp))

                Text(
                    formatVoiceCallDuration(callState.durationSec),
                    style = MaterialTheme.typography.titleMedium,
                    color = Color(0xFF34D399),
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold
                )

                Spacer(Modifier.height(6.dp))

                Text(
                    when {
                        callState.participants.isEmpty() -> "Waiting for others to join — encrypted P2P WebRTC audio"
                        callState.participants.size == 1 -> "1 participant connected via WebRTC audio"
                        else -> "${callState.participants.size} participants connected via WebRTC audio"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF94A3B8)
                )

                Spacer(Modifier.height(22.dp))

                // Participants Roster Card
                Surface(
                    modifier = Modifier.fillMaxWidth().weight(1f),
                    shape = RoundedCornerShape(24.dp),
                    color = Color(0x14FFFFFF),
                    border = BorderStroke(1.dp, Color(0x26FFFFFF))
                ) {
                    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "PARTICIPANTS (${callState.participants.size + 1})",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF94A3B8),
                                letterSpacing = 1.2.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                if (callState.isSpeakerOn) "Speaker" else "Earpiece / BT",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.accentSpec.primary400
                            )
                        }

                        Spacer(Modifier.height(12.dp))

                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            // Self row
                            item(key = "self") {
                                CallParticipantRow(
                                    name = "$selfName (You)",
                                    role = if (callState.isHost) "$selfRole • Host" else selfRole,
                                    statusLabel = if (callState.isMuted) "Muted" else "Live Mic",
                                    statusColor = if (callState.isMuted) Color(0xFFFB7185) else Color(0xFF34D399)
                                )
                            }

                            items(callState.participants, key = { it.socketId }) { peer ->
                                val connected = peer.connectionState == "connected"
                                CallParticipantRow(
                                    name = peer.name,
                                    role = peer.role.ifBlank { "Participant" },
                                    statusLabel = if (connected) "Connected" else "Connecting...",
                                    statusColor = if (connected) Color(0xFF34D399) else Color(0xFFFBBF24)
                                )
                            }
                        }
                    }
                }

                Spacer(Modifier.height(20.dp))

                // Primary Call Controls Dock
                Surface(
                    shape = RoundedCornerShape(28.dp),
                    color = Color(0x1CFFFFFF),
                    border = BorderStroke(1.dp, Color(0x2BFFFFFF)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CallDeckControlButton(
                                label = if (callState.isMuted) "Unmute" else "Mute",
                                icon = if (callState.isMuted) Icons.Default.MicOff else Icons.Default.Mic,
                                active = callState.isMuted,
                                activeColor = Color(0xFFF43F5E),
                                onClick = {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onToggleMute()
                                }
                            )

                            CallDeckControlButton(
                                label = if (callState.isSpeakerOn) "Speaker" else "Earpiece",
                                icon = if (callState.isSpeakerOn) Icons.Default.VolumeUp else Icons.Default.Hearing,
                                active = callState.isSpeakerOn,
                                activeColor = c.accentSpec.primary500,
                                onClick = {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onToggleSpeaker()
                                }
                            )

                            CallDeckControlButton(
                                label = if (canEndForAll) "Leave" else "End Call",
                                icon = Icons.Default.CallEnd,
                                active = true,
                                activeColor = Color(0xFFE11D48),
                                onClick = {
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    onLeaveCall()
                                }
                            )
                        }

                        if (canEndForAll) {
                            Spacer(Modifier.height(12.dp))
                            OutlinedButton(
                                onClick = {
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    onEndForEveryone()
                                },
                                border = BorderStroke(1.dp, Color(0x66F43F5E)),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFFFB7185)),
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.fillMaxWidth().height(42.dp)
                            ) {
                                Icon(Icons.Default.PhoneDisabled, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("End Call for Everyone", fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CallParticipantRow(
    name: String,
    role: String,
    statusLabel: String,
    statusColor: Color
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0x14FFFFFF))
            .border(0.75.dp, Color(0x20FFFFFF), RoundedCornerShape(16.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(CircleShape)
                .background(statusColor.copy(alpha = 0.2f)),
            contentAlignment = Alignment.Center
        ) {
            Text(
                name.trim().take(1).uppercase(),
                style = MaterialTheme.typography.titleSmall,
                color = statusColor,
                fontWeight = FontWeight.ExtraBold
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                name,
                style = MaterialTheme.typography.titleSmall,
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                role,
                style = MaterialTheme.typography.labelSmall,
                color = Color(0xFF94A3B8),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        StatusPill(
            text = statusLabel,
            textColor = statusColor,
            bgColor = statusColor.copy(alpha = 0.16f),
            leadingDot = true
        )
    }
}

@Composable
private fun CallDeckControlButton(
    label: String,
    icon: ImageVector,
    active: Boolean,
    activeColor: Color,
    onClick: () -> Unit
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(if (active) activeColor else Color(0x22FFFFFF))
                .border(
                    1.dp,
                    if (active) activeColor.copy(alpha = 0.8f) else Color(0x30FFFFFF),
                    CircleShape
                )
                .clickable(onClick = onClick),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = label, tint = Color.White, modifier = Modifier.size(24.dp))
        }
        Spacer(Modifier.height(6.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = Color(0xFFCBD5E1),
            fontWeight = FontWeight.SemiBold
        )
    }
}
