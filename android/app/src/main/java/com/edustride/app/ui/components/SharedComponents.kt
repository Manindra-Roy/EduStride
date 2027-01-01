package com.edustride.app.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Velocity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Fingerprint
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material.icons.filled.ZoomOut
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.withStyle
import coil.compose.AsyncImage
import com.edustride.app.EduStrideApp
import com.edustride.app.ui.theme.LocalEduColors

@Composable
fun EduCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    contentPadding: Dp = 16.dp,
    containerColor: Color? = null,
    borderColor: Color? = null,
    cornerRadius: Dp = 20.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(cornerRadius)
    val bg = containerColor ?: c.surface
    val border = borderColor ?: c.border
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && onClick != null) 0.982f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "cardScale"
    )

    val borderBrush = if (borderColor != null) {
        Brush.verticalGradient(listOf(borderColor, borderColor.copy(alpha = 0.45f)))
    } else {
        Brush.verticalGradient(
            listOf(
                if (c.isDark) Color(0x32FFFFFF) else Color(0xFFFFFFFF),
                border,
                if (c.isDark) Color(0x0DFFFFFF) else border.copy(alpha = 0.65f)
            )
        )
    }

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .scale(scale)
            .then(
                if (onClick != null) {
                    Modifier.clip(shape).clickable(
                        interactionSource = interactionSource,
                        indication = LocalIndicationOrRipple(),
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onClick()
                        }
                    )
                } else Modifier
            ),
        shape = shape,
        color = bg,
        border = BorderStroke(1.dp, borderBrush),
        tonalElevation = 0.dp,
        shadowElevation = if (c.isDark) 0.dp else 4.dp
    ) {
        Column(modifier = Modifier.padding(contentPadding), content = content)
    }
}

@Composable
private fun LocalIndicationOrRipple() = androidx.compose.material.ripple.rememberRipple()

@Composable
fun HeroGradientCard(
    modifier: Modifier = Modifier,
    contentPadding: Dp = 18.dp,
    watermarkIcon: ImageVector? = null,
    holographicSheen: Boolean = true,
    content: @Composable ColumnScope.() -> Unit
) {
    val c = LocalEduColors.current
    val shape = RoundedCornerShape(26.dp)
    val inf = rememberInfiniteTransition(label = "aurora")
    val drift by inf.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(6500, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "auroraDrift"
    )
    val sheenProgress by inf.animateFloat(
        initialValue = -0.6f,
        targetValue = 1.6f,
        animationSpec = infiniteRepeatable(tween(5200, easing = LinearEasing), RepeatMode.Restart),
        label = "sheen"
    )
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = shape,
        color = Color.Transparent,
        border = BorderStroke(
            width = 1.dp,
            brush = Brush.linearGradient(
                listOf(
                    c.accent.copy(alpha = if (c.isDark) 0.55f else 0.42f),
                    c.border,
                    Color(0xFF10B981).copy(alpha = if (c.isDark) 0.35f else 0.28f)
                )
            )
        ),
        shadowElevation = if (c.isDark) 0.dp else 6.dp
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(c.heroGradient)
        ) {
            // Animated aurora light orbs + subtle holographic diagonal sheen
            Canvas(modifier = Modifier.matchParentSize()) {
                if (size.width <= 0f || size.height <= 0f) return@Canvas
                val orb1X = size.width * (0.14f + 0.24f * drift)
                val orb2X = size.width * (0.88f - 0.18f * drift)
                drawCircle(
                    brush = Brush.radialGradient(
                        colorStops = if (c.isDark) {
                            arrayOf(
                                0f to c.accentSpec.primary500.copy(alpha = 0.24f),
                                0.48f to c.accentSpec.primary500.copy(alpha = 0.08f),
                                1f to Color.Transparent
                            )
                        } else {
                            arrayOf(
                                0f to c.accentSpec.primary400.copy(alpha = 0.20f),
                                0.48f to c.accentSpec.primary400.copy(alpha = 0.07f),
                                1f to Color.Transparent
                            )
                        },
                        center = Offset(orb1X, size.height * 0.1f),
                        radius = size.width * 0.58f
                    ),
                    radius = size.width * 0.58f,
                    center = Offset(orb1X, size.height * 0.1f)
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colorStops = if (c.isDark) {
                            arrayOf(
                                0f to Color(0xFF10B981).copy(alpha = 0.14f),
                                0.5f to Color(0xFF10B981).copy(alpha = 0.05f),
                                1f to Color.Transparent
                            )
                        } else {
                            arrayOf(
                                0f to Color(0xFF10B981).copy(alpha = 0.12f),
                                0.5f to Color(0xFF10B981).copy(alpha = 0.04f),
                                1f to Color.Transparent
                            )
                        },
                        center = Offset(orb2X, size.height * 0.92f),
                        radius = size.width * 0.50f
                    ),
                    radius = size.width * 0.50f,
                    center = Offset(orb2X, size.height * 0.92f)
                )
                if (holographicSheen) {
                    val w = size.width
                    val h = size.height
                    val sheenTint = if (c.isDark) Color.White else c.accentSpec.primary400
                    val peakAlpha = if (c.isDark) 0.06f else 0.13f
                    val sx = w * sheenProgress
                    val cy = h * 0.5f
                    val halfX = w * 0.24f
                    val halfY = h * 0.34f
                    drawRect(
                        brush = Brush.linearGradient(
                            colorStops = arrayOf(
                                0f to Color.Transparent,
                                0.30f to sheenTint.copy(alpha = peakAlpha * 0.25f),
                                0.50f to sheenTint.copy(alpha = peakAlpha),
                                0.70f to sheenTint.copy(alpha = peakAlpha * 0.25f),
                                1f to Color.Transparent
                            ),
                            start = Offset(sx - halfX, cy - halfY),
                            end = Offset(sx + halfX, cy + halfY)
                        )
                    )
                }
            }
            if (watermarkIcon != null) {
                Icon(
                    imageVector = watermarkIcon,
                    contentDescription = null,
                    tint = c.accent.copy(alpha = if (c.isDark) 0.08f else 0.09f),
                    modifier = Modifier
                        .size(124.dp)
                        .align(Alignment.BottomEnd)
                        .offset(x = 18.dp, y = 20.dp)
                )
            }
            Column(modifier = Modifier.padding(contentPadding), content = content)
        }
    }
}

@Composable
fun EduSegmentedControl(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val count = options.size.coerceAtLeast(1)
    val safeIndex = selectedIndex.coerceIn(0, count - 1)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(44.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(c.surfaceMuted)
            .border(1.dp, c.border, RoundedCornerShape(16.dp))
            .padding(4.dp)
    ) {
        val segmentWidth = maxWidth / count
        val indicatorOffset by animateDpAsState(
            targetValue = segmentWidth * safeIndex,
            animationSpec = spring(dampingRatio = 0.78f, stiffness = 420f),
            label = "segSlide"
        )

        // Physically gliding gradient highlight pill
        Box(
            modifier = Modifier
                .offset(x = indicatorOffset)
                .width(segmentWidth)
                .fillMaxHeight()
                .clip(RoundedCornerShape(12.dp))
                .background(
                    Brush.horizontalGradient(listOf(c.accentSpec.primary500, c.accentSpec.primary600))
                )
        )

        Row(modifier = Modifier.fillMaxSize()) {
            options.forEachIndexed { idx, label ->
                val selected = idx == safeIndex
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null
                        ) {
                            if (!selected) {
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onSelect(idx)
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelLarge,
                        color = if (selected) Color.White else c.textSecondary,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
fun StaggeredEntrance(
    index: Int,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        kotlinx.coroutines.delay((index.coerceAtMost(8) * 32L))
        visible = true
    }
    val alpha by animateFloatAsState(
        targetValue = if (visible) 1f else 0f,
        animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing),
        label = "stagAlpha"
    )
    val offsetY by animateFloatAsState(
        targetValue = if (visible) 0f else 22f,
        animationSpec = spring(dampingRatio = 0.85f, stiffness = 360f),
        label = "stagY"
    )
    Box(
        modifier = modifier.graphicsLayer {
            this.alpha = alpha
            translationY = offsetY
        }
    ) {
        content()
    }
}

@Composable
fun EduPullToRefresh(
    isRefreshing: Boolean,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    var pullOffset by remember { mutableFloatStateOf(0f) }
    var snapped by remember { mutableStateOf(false) }
    val threshold = 165f

    val connection = remember(isRefreshing) {
        object : NestedScrollConnection {
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.Drag && available.y > 0f && !isRefreshing) {
                    val next = (pullOffset + available.y * 0.45f).coerceIn(0f, threshold * 1.4f)
                    if (next >= threshold && !snapped) {
                        snapped = true
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    } else if (next < threshold) {
                        snapped = false
                    }
                    pullOffset = next
                    return Offset(0f, available.y)
                }
                return Offset.Zero
            }

            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.Drag && available.y < 0f && pullOffset > 0f) {
                    val consumedY = available.y.coerceAtLeast(-pullOffset)
                    pullOffset = (pullOffset + consumedY).coerceAtLeast(0f)
                    return Offset(0f, consumedY)
                }
                return Offset.Zero
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                if (pullOffset >= threshold && !isRefreshing) {
                    onRefresh()
                }
                pullOffset = 0f
                snapped = false
                return Velocity.Zero
            }
        }
    }

    val animatedIndicatorOffset by animateFloatAsState(
        targetValue = if (isRefreshing) 54f else (pullOffset / 2.8f).coerceIn(0f, 64f),
        animationSpec = spring(dampingRatio = 0.75f, stiffness = 380f),
        label = "pullY"
    )

    Box(modifier = modifier.fillMaxSize().nestedScroll(connection)) {
        content()

        if (isRefreshing || pullOffset > 16f) {
            // Floating pull-to-refresh pill positioned cleanly below the floating top island
            Surface(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = topOverlayPadding() + animatedIndicatorOffset.dp.coerceAtLeast(4.dp)),
                shape = RoundedCornerShape(50),
                color = c.surface,
                border = BorderStroke(1.dp, c.accent.copy(alpha = 0.45f)),
                shadowElevation = 6.dp
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (isRefreshing) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(15.dp),
                            strokeWidth = 2.dp,
                            color = c.accent
                        )
                        Spacer(Modifier.width(8.dp))
                        Text("Syncing...", style = MaterialTheme.typography.labelMedium, color = c.accent)
                    } else {
                        val ready = pullOffset >= threshold
                        Text(
                            if (ready) "Release to refresh" else "Pull to refresh",
                            style = MaterialTheme.typography.labelMedium,
                            color = if (ready) c.accent else c.textMuted
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun TypingIndicatorBubble(label: String, modifier: Modifier = Modifier) {
    val c = LocalEduColors.current
    val inf = rememberInfiniteTransition(label = "typing")
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 4.dp))
            .background(c.incomingBubble)
            .border(1.dp, c.border, RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 4.dp))
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        repeat(3) { idx ->
            val offsetY by inf.animateFloat(
                initialValue = 0f,
                targetValue = -5f,
                animationSpec = infiniteRepeatable(
                    animation = tween(durationMillis = 420, delayMillis = idx * 140, easing = FastOutSlowInEasing),
                    repeatMode = RepeatMode.Reverse
                ),
                label = "dot$idx"
            )
            val dotAlpha by inf.animateFloat(
                initialValue = 0.55f,
                targetValue = 1f,
                animationSpec = infiniteRepeatable(
                    animation = tween(durationMillis = 420, delayMillis = idx * 140, easing = FastOutSlowInEasing),
                    repeatMode = RepeatMode.Reverse
                ),
                label = "dotAlpha$idx"
            )
            Box(
                modifier = Modifier
                    .offset(y = offsetY.dp)
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(c.accent.copy(alpha = dotAlpha))
            )
        }
        Spacer(Modifier.width(4.dp))
        Text(label, style = MaterialTheme.typography.labelSmall, color = c.textMuted)
    }
}

@Composable
fun CabinetTrayVisualizer(
    trayState: String,
    closedSwitchHit: Boolean,
    openSwitchHit: Boolean,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val targetFraction = when (trayState.uppercase()) {
        "OPEN", "EXTENDED" -> 1f
        "EXTENDING" -> 0.68f
        "RETRACTING", "HOMING" -> 0.32f
        "STOPPED" -> 0.5f
        "FAULT" -> 0.5f
        else -> 0f
    }
    val animPos by animateFloatAsState(
        targetValue = targetFraction,
        animationSpec = spring(dampingRatio = 0.8f, stiffness = 240f),
        label = "trayPos"
    )
    val stateColor = when (trayState.uppercase()) {
        "OPEN", "EXTENDED" -> c.success
        "FAULT" -> c.danger
        "EXTENDING", "RETRACTING", "HOMING" -> c.warning
        else -> c.accent
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(c.surfaceElevated)
            .border(1.dp, c.border, RoundedCornerShape(14.dp))
            .padding(12.dp)
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("ACTUATOR RAIL TELEMETRY", style = MaterialTheme.typography.labelSmall, color = c.textMuted, letterSpacing = 0.8.sp)
            StatusPill(trayState, stateColor, stateColor.copy(alpha = 0.16f), leadingDot = true)
        }
        Spacer(Modifier.height(10.dp))
        Canvas(modifier = Modifier.fillMaxWidth().height(22.dp)) {
            val cy = size.height / 2f
            val trackStart = 12.dp.toPx()
            val trackEnd = size.width - 12.dp.toPx()
            val trackW = (trackEnd - trackStart).coerceAtLeast(1f)
            // Base rail
            drawLine(
                color = c.surfaceMuted,
                start = Offset(trackStart, cy),
                end = Offset(trackEnd, cy),
                strokeWidth = 6.dp.toPx(),
                cap = StrokeCap.Round
            )
            // Active fill
            val carriageX = trackStart + trackW * animPos
            drawLine(
                color = stateColor,
                start = Offset(trackStart, cy),
                end = Offset(carriageX, cy),
                strokeWidth = 6.dp.toPx(),
                cap = StrokeCap.Round
            )
            // Limit switch endpoints
            drawCircle(color = if (closedSwitchHit) c.success else c.borderStrong, radius = 5.dp.toPx(), center = Offset(trackStart, cy))
            drawCircle(color = if (openSwitchHit) c.success else c.borderStrong, radius = 5.dp.toPx(), center = Offset(trackEnd, cy))
            // Glowing carriage thumb
            drawCircle(color = stateColor.copy(alpha = 0.25f), radius = 11.dp.toPx(), center = Offset(carriageX, cy))
            drawCircle(color = stateColor, radius = 6.5.dp.toPx(), center = Offset(carriageX, cy))
        }
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("SW Closed: ${if (closedSwitchHit) "ACTIVE" else "Open"}", style = MaterialTheme.typography.labelSmall, color = if (closedSwitchHit) c.success else c.textMuted)
            Text("SW Open: ${if (openSwitchHit) "ACTIVE" else "Open"}", style = MaterialTheme.typography.labelSmall, color = if (openSwitchHit) c.success else c.textMuted)
        }
    }
}

@Composable
fun EduPillChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: ImageVector? = null
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(13.dp)
    Row(
        modifier = modifier
            .clip(shape)
            .then(
                if (selected) Modifier.background(
                    Brush.horizontalGradient(listOf(c.accentSpec.primary500, c.accentSpec.primary600))
                ) else Modifier
                    .background(c.surface)
                    .border(1.dp, c.borderStrong, shape)
            )
            .clickable {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            }
            .padding(horizontal = 13.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        if (leadingIcon != null) {
            Icon(
                leadingIcon,
                contentDescription = null,
                tint = if (selected) Color.White else c.accent,
                modifier = Modifier.size(15.dp)
            )
            Spacer(Modifier.width(5.dp))
        }
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = if (selected) Color.White else c.textSecondary,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            maxLines = 1
        )
    }
}

@Composable
fun EduPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    loading: Boolean = false
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.965f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "btnScale"
    )
    val shape = RoundedCornerShape(16.dp)
    val brush = if (enabled) {
        Brush.horizontalGradient(listOf(c.accentSpec.primary500, c.accentSpec.primary600))
    } else {
        Brush.horizontalGradient(listOf(c.surfaceMuted, c.surfaceMuted))
    }

    Surface(
        modifier = modifier
            .height(50.dp)
            .scale(scale)
            .clip(shape)
            .clickable(
                enabled = enabled && !loading,
                interactionSource = interaction,
                indication = LocalIndicationOrRipple(),
                onClick = {
                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    onClick()
                }
            ),
        shape = shape,
        color = Color.Transparent,
        shadowElevation = if (enabled && !c.isDark) 5.dp else 0.dp
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(brush),
            contentAlignment = Alignment.Center
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.White)
                    Spacer(Modifier.width(10.dp))
                } else if (icon != null) {
                    Icon(icon, contentDescription = null, tint = if (enabled) Color.White else c.textMuted, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = text,
                    style = MaterialTheme.typography.labelLarge,
                    fontSize = 14.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (enabled) Color.White else c.textMuted
                )
            }
        }
    }
}

@Composable
fun AnimatedCounterText(
    targetValue: Int,
    prefix: String = "",
    suffix: String = "",
    style: androidx.compose.ui.text.TextStyle = MaterialTheme.typography.headlineMedium,
    color: Color = LocalEduColors.current.textPrimary,
    formatter: ((Int) -> String)? = null
) {
    val animated by animateIntAsState(
        targetValue = targetValue,
        animationSpec = tween(durationMillis = 750, easing = FastOutSlowInEasing),
        label = "counterAnim"
    )
    Text(
        text = prefix + (formatter?.invoke(animated) ?: animated.toString()) + suffix,
        style = style,
        color = color,
        fontWeight = FontWeight.ExtraBold,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis
    )
}

@Composable
fun PulsingRadarIcon(
    icon: ImageVector,
    tint: Color,
    isActive: Boolean,
    size: Dp = 64.dp
) {
    val c = LocalEduColors.current
    val inf = rememberInfiniteTransition(label = "radar")
    val ringScale by inf.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.45f,
        animationSpec = infiniteRepeatable(tween(1500, easing = FastOutSlowInEasing), RepeatMode.Restart),
        label = "radarScale"
    )
    val ringAlpha by inf.animateFloat(
        initialValue = 0.45f,
        targetValue = 0f,
        animationSpec = infiniteRepeatable(tween(1500, easing = FastOutSlowInEasing), RepeatMode.Restart),
        label = "radarAlpha"
    )
    Box(modifier = Modifier.size(size * 1.4f), contentAlignment = Alignment.Center) {
        if (isActive) {
            Box(
                modifier = Modifier
                    .size(size)
                    .scale(ringScale)
                    .clip(CircleShape)
                    .background(tint.copy(alpha = if (c.isDark) ringAlpha else ringAlpha * 0.6f))
                    .border(
                        1.5.dp,
                        tint.copy(alpha = (ringAlpha * (if (c.isDark) 1.25f else 1.45f)).coerceAtMost(0.85f)),
                        CircleShape
                    )
            )
        }
        Box(
            modifier = Modifier
                .size(size)
                .clip(CircleShape)
                .background(tint.copy(alpha = if (c.isDark) 0.16f else 0.12f))
                .border(1.5.dp, tint.copy(alpha = 0.55f), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(size * 0.48f))
        }
    }
}

@Composable
fun KpiCard(
    title: String,
    value: String,
    subtitle: String? = null,
    icon: ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val shape = RoundedCornerShape(20.dp)
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && onClick != null) 0.97f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow),
        label = "kpiScale"
    )

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .scale(scale)
            .then(
                if (onClick != null) {
                    Modifier.clip(shape).clickable(
                        interactionSource = interactionSource,
                        indication = LocalIndicationOrRipple(),
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onClick()
                        }
                    )
                } else Modifier
            ),
        shape = shape,
        color = c.surface,
        border = BorderStroke(1.dp, if (c.isDark) tint.copy(alpha = 0.20f) else c.border),
        shadowElevation = if (c.isDark) 0.dp else 3.dp
    ) {
        Box {
            // Subtle top-left accent ambient glow
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(
                        Brush.radialGradient(
                            colors = listOf(tint.copy(alpha = if (c.isDark) 0.11f else 0.07f), Color.Transparent),
                            center = Offset(320f, 30f),
                            radius = 280f
                        )
                    )
            )
            Column(modifier = Modifier.padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = title.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = c.textMuted,
                        letterSpacing = 0.7.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(RoundedCornerShape(11.dp))
                            .background(tint.copy(alpha = 0.15f))
                            .border(1.dp, tint.copy(alpha = 0.25f), RoundedCornerShape(11.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(18.dp))
                    }
                }
                Spacer(Modifier.height(10.dp))
                AnimatedContent(
                    targetState = value,
                    transitionSpec = {
                        (fadeIn(tween(260)) + slideInVertically(tween(260)) { it / 3 })
                            .togetherWith(fadeOut(tween(150)) + slideOutVertically(tween(150)) { -it / 3 })
                    },
                    label = "kpiVal"
                ) { displayVal ->
                    Text(
                        text = displayVal,
                        style = MaterialTheme.typography.headlineMedium,
                        color = c.textPrimary,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                if (!subtitle.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(6.dp).clip(CircleShape).background(tint))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = c.textMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun StatusPill(
    text: String,
    textColor: Color,
    bgColor: Color,
    modifier: Modifier = Modifier,
    leadingDot: Boolean = false
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(50))
            .background(bgColor)
            .border(0.75.dp, textColor.copy(alpha = 0.22f), RoundedCornerShape(50))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        if (leadingDot) {
            Box(Modifier.size(6.dp).clip(CircleShape).background(textColor))
            Spacer(Modifier.width(5.dp))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = textColor,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun FloatingFeedbackBanner(
    feedback: Pair<Boolean, String>?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    AnimatedVisibility(
        visible = feedback != null,
        enter = fadeIn() + slideInVertically { -it / 2 },
        exit = fadeOut() + slideOutVertically { -it / 2 },
        modifier = modifier
    ) {
        feedback?.let { (ok, msg) ->
            val tint = if (ok) c.success else c.danger
            val bg = if (ok) c.successBg else c.dangerBg
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(c.surface)
                    .background(bg)
                    .border(1.dp, tint.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    if (ok) Icons.Default.CheckCircle else Icons.Default.ErrorOutline,
                    contentDescription = null,
                    tint = tint,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    msg,
                    style = MaterialTheme.typography.bodySmall,
                    color = tint,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f)
                )
                IconButton(onClick = onDismiss, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = tint, modifier = Modifier.size(15.dp))
                }
            }
        }
    }
}

@Composable
fun SectionHeader(
    title: String,
    subtitle: String? = null,
    trailing: (@Composable () -> Unit)? = null
) {
    val c = LocalEduColors.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
            if (!subtitle.isNullOrBlank()) {
                Spacer(Modifier.height(2.dp))
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
            }
        }
        if (trailing != null) {
            Spacer(Modifier.width(8.dp))
            trailing()
        }
    }
}

@Composable
fun UserAvatar(
    name: String,
    profilePic: String?,
    size: Dp = 40.dp,
    showOnlineRing: Boolean = false,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val resolvedModel: Any? = remember(profilePic) {
        val raw = profilePic?.trim().orEmpty()
        when {
            raw.startsWith("data:image/", ignoreCase = true) && raw.contains(",") -> {
                try {
                    android.util.Base64.decode(raw.substringAfter(","), android.util.Base64.DEFAULT)
                } catch (_: Exception) {
                    null
                }
            }
            else -> EduStrideApp.instance.prefs.resolveAssetUrl(raw)
        }
    }
    var loadFailed by remember(resolvedModel) { mutableStateOf(false) }
    val initials = name.trim().split(" ")
        .filter { it.isNotBlank() }
        .take(2)
        .joinToString("") { it.first().uppercase() }
        .ifBlank { "E" }

    Box(modifier = modifier.size(size)) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(CircleShape)
                .background(c.accentSoft)
                .border(1.5.dp, if (showOnlineRing) c.accent.copy(alpha = 0.7f) else c.borderStrong, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = initials,
                color = c.accent,
                fontWeight = FontWeight.Bold,
                fontSize = (size.value * 0.38f).sp
            )
            if (resolvedModel != null && !loadFailed) {
                AsyncImage(
                    model = resolvedModel,
                    contentDescription = name,
                    contentScale = ContentScale.Crop,
                    onError = { loadFailed = true },
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
        if (showOnlineRing) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .align(Alignment.BottomEnd)
                    .clip(CircleShape)
                    .background(c.success)
                    .border(1.5.dp, c.navSurface, CircleShape)
            )
        }
    }
}

@Composable
fun ThemeTogglePill(
    isDark: Boolean,
    onToggle: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val lightSelected = !isDark
    val lightTint by animateColorAsState(
        targetValue = if (lightSelected) Color.White else c.textMuted,
        animationSpec = tween(durationMillis = 220, easing = FastOutSlowInEasing),
        label = "toggleLightTint"
    )
    val darkTint by animateColorAsState(
        targetValue = if (isDark) Color.White else c.textMuted,
        animationSpec = tween(durationMillis = 220, easing = FastOutSlowInEasing),
        label = "toggleDarkTint"
    )

    BoxWithConstraints(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(c.surfaceMuted)
            .border(1.dp, c.border, RoundedCornerShape(14.dp))
            .padding(3.dp)
    ) {
        val segmentWidth = (maxWidth - 4.dp) / 2f
        val indicatorOffset by animateDpAsState(
            targetValue = if (isDark) segmentWidth + 4.dp else 0.dp,
            animationSpec = spring(dampingRatio = 0.78f, stiffness = 420f),
            label = "themePillSlide"
        )

        Box(
            modifier = Modifier
                .matchParentSize()
        ) {
            Box(
                modifier = Modifier
                    .offset(x = indicatorOffset)
                    .width(segmentWidth)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(11.dp))
                    .background(MaterialTheme.colorScheme.primary)
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(11.dp))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onToggle(false)
                    }
                    .padding(vertical = 8.dp, horizontal = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    Icons.Default.LightMode,
                    contentDescription = "Light",
                    tint = lightTint,
                    modifier = Modifier.size(15.dp)
                )
                Spacer(Modifier.width(5.dp))
                Text(
                    "Light",
                    style = MaterialTheme.typography.labelMedium,
                    color = lightTint,
                    fontWeight = FontWeight.Bold
                )
            }
            Row(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(11.dp))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onToggle(true)
                    }
                    .padding(vertical = 8.dp, horizontal = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    Icons.Default.DarkMode,
                    contentDescription = "Dark",
                    tint = darkTint,
                    modifier = Modifier.size(15.dp)
                )
                Spacer(Modifier.width(5.dp))
                Text(
                    "Dark",
                    style = MaterialTheme.typography.labelMedium,
                    color = darkTint,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
fun SearchInputBar(
    query: String,
    onQueryChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    OutlinedTextField(
        value = query,
        onValueChange = onQueryChange,
        placeholder = { Text(placeholder, color = c.textMuted, style = MaterialTheme.typography.bodyMedium) },
        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = c.accent, modifier = Modifier.size(19.dp)) },
        trailingIcon = {
            if (query.isNotEmpty()) {
                IconButton(onClick = { onQueryChange("") }) {
                    Icon(Icons.Default.Close, contentDescription = "Clear", tint = c.textMuted, modifier = Modifier.size(18.dp))
                }
            }
        },
        singleLine = true,
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = c.surface,
            unfocusedContainerColor = c.surface,
            focusedBorderColor = MaterialTheme.colorScheme.primary,
            unfocusedBorderColor = c.borderStrong,
            focusedTextColor = c.textPrimary,
            unfocusedTextColor = c.textPrimary
        ),
        modifier = modifier.fillMaxWidth()
    )
}

@Composable
fun FilterChipRow(
    items: List<String>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    labelMapper: (String) -> String = { it }
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        items.forEach { item ->
            EduPillChip(
                label = labelMapper(item),
                selected = item == selected,
                onClick = { onSelect(item) }
            )
        }
    }
}

@Composable
fun AnimatedProgressBar(
    progress: Float,
    color: Color,
    modifier: Modifier = Modifier,
    height: Dp = 7.dp
) {
    val c = LocalEduColors.current
    val animProgress by animateFloatAsState(
        targetValue = progress.coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 650, easing = FastOutSlowInEasing),
        label = "progressAnim"
    )
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(50))
            .background(c.surfaceMuted)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(animProgress)
                .fillMaxHeight()
                .clip(RoundedCornerShape(50))
                .background(
                    Brush.horizontalGradient(listOf(color.copy(alpha = 0.85f), color))
                )
        )
    }
}

@Composable
fun ShimmerBox(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 16.dp
) {
    val c = LocalEduColors.current
    val transition = rememberInfiniteTransition(label = "shimmer")
    val fraction by transition.animateFloat(
        initialValue = -0.45f,
        targetValue = 1.45f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "shimmerFrac"
    )
    Canvas(modifier = modifier.clip(RoundedCornerShape(cornerRadius))) {
        val w = size.width.coerceAtLeast(1f)
        val h = size.height.coerceAtLeast(1f)
        val startX = w * fraction
        val bandW = (w * 0.42f).coerceAtLeast(80f)
        drawRect(
            brush = Brush.linearGradient(
                colors = listOf(c.shimmerBase, c.shimmerHighlight, c.shimmerBase),
                start = Offset(startX - bandW * 0.5f, 0f),
                end = Offset(startX + bandW * 0.5f, h * 0.65f)
            )
        )
    }
}

@Composable
fun ShimmerCardList(count: Int = 3) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        repeat(count) {
            ShimmerBox(modifier = Modifier.fillMaxWidth().height(92.dp), cornerRadius = 20.dp)
        }
    }
}

@Composable
fun EmptyStateCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    val c = LocalEduColors.current
    EduCard(modifier = modifier, contentPadding = 26.dp) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(58.dp)
                    .clip(CircleShape)
                    .background(c.accentSoft)
                    .border(1.dp, c.accent.copy(alpha = 0.25f), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = c.accent, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.height(14.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
            Spacer(Modifier.height(4.dp))
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = c.textMuted)
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(16.dp))
                Button(onClick = onAction, shape = RoundedCornerShape(14.dp)) { Text(actionLabel) }
            }
        }
    }
}

@Composable
fun ConfirmActionDialog(
    title: String,
    message: String,
    confirmLabel: String = "Confirm",
    isDestructive: Boolean = false,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    val c = LocalEduColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = c.surface,
        shape = RoundedCornerShape(22.dp),
        title = { Text(title, color = c.textPrimary, fontWeight = FontWeight.Bold) },
        text = { Text(message, color = c.textSecondary) },
        confirmButton = {
            Button(
                onClick = onConfirm,
                shape = RoundedCornerShape(12.dp),
                colors = if (isDestructive) {
                    ButtonDefaults.buttonColors(containerColor = c.danger, contentColor = Color.White)
                } else {
                    ButtonDefaults.buttonColors()
                }
            ) {
                Text(confirmLabel)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel", color = c.textMuted) }
        }
    )
}

// ==========================================
// NATIVE 60FPS ANIMATED COMPOSE CANVAS CHARTS
// ==========================================

data class DonutSlice(val label: String, val value: Float, val color: Color)

val ChartPalette = listOf(
    Color(0xFF6366F1),
    Color(0xFF3B82F6),
    Color(0xFF10B981),
    Color(0xFFF59E0B),
    Color(0xFFEC4899),
    Color(0xFF8B5CF6),
    Color(0xFF06B6D4),
    Color(0xFFF43F5E)
)

@Composable
fun RadialAttendanceGauge(
    percentage: Int,
    tint: Color,
    modifier: Modifier = Modifier,
    size: Dp = 104.dp,
    strokeWidth: Dp = 11.dp
) {
    val c = LocalEduColors.current
    var triggered by remember { mutableStateOf(false) }
    LaunchedEffect(percentage) { triggered = true }
    val sweepAnim by animateFloatAsState(
        targetValue = if (triggered) (percentage.coerceIn(0, 100) / 100f) * 360f else 0f,
        animationSpec = tween(durationMillis = 800, easing = FastOutSlowInEasing),
        label = "radialGauge"
    )

    Box(modifier = modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokePx = strokeWidth.toPx()
            val arcSize = Size(this.size.width - strokePx, this.size.height - strokePx)
            val topLeft = Offset(strokePx / 2f, strokePx / 2f)
            drawArc(
                color = c.surfaceMuted,
                startAngle = 0f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round)
            )
            drawArc(
                color = tint,
                startAngle = -90f,
                sweepAngle = sweepAnim,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round)
            )
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "$percentage%",
                style = MaterialTheme.typography.titleLarge,
                color = tint,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.ExtraBold
            )
            Text("PRESENT", style = MaterialTheme.typography.labelSmall, color = c.textMuted, letterSpacing = 0.6.sp)
        }
    }
}

@Composable
fun DonutChart(
    slices: List<DonutSlice>,
    centerValue: String,
    centerLabel: String,
    modifier: Modifier = Modifier,
    size: Dp = 148.dp,
    strokeWidth: Dp = 20.dp,
    selectedIndex: Int? = null,
    onSelectSlice: ((Int?) -> Unit)? = null
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val total = slices.sumOf { it.value.toDouble() }.toFloat().coerceAtLeast(1f)
    var started by remember { mutableStateOf(false) }
    LaunchedEffect(slices) { started = true }
    val animFactor by animateFloatAsState(
        targetValue = if (started) 1f else 0f,
        animationSpec = tween(durationMillis = 750, easing = FastOutSlowInEasing),
        label = "donutSweep"
    )
    val focusPop by animateFloatAsState(
        targetValue = if (selectedIndex != null) 1f else 0f,
        animationSpec = spring(dampingRatio = 0.62f, stiffness = 360f),
        label = "slicePop"
    )

    Box(
        modifier = modifier
            .size(size)
            .pointerInput(slices, selectedIndex, onSelectSlice) {
                if (onSelectSlice != null) {
                    detectTapGestures { offset ->
                        val cx = this.size.width / 2f
                        val cy = this.size.height / 2f
                        val dx = offset.x - cx
                        val dy = offset.y - cy
                        val dist = kotlin.math.hypot(dx.toDouble(), dy.toDouble()).toFloat()
                        val radius = this.size.width / 2f
                        if (dist < radius * 0.42f) {
                            onSelectSlice(null)
                            return@detectTapGestures
                        }
                        var angle = (Math.toDegrees(atan2(dy.toDouble(), dx.toDouble())).toFloat() + 90f)
                        if (angle < 0f) angle += 360f
                        var acc = 0f
                        var found: Int? = null
                        slices.forEachIndexed { idx, sl ->
                            if (sl.value > 0f) {
                                val sweep = (sl.value / total) * 360f
                                if (angle >= acc && angle < acc + sweep) {
                                    found = idx
                                }
                                acc += sweep
                            }
                        }
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onSelectSlice(if (found == selectedIndex) null else found)
                    }
                }
            },
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val baseStrokePx = strokeWidth.toPx()
            val inset = baseStrokePx * 0.62f + 4.dp.toPx()
            val arcSize = Size(this.size.width - inset * 2f, this.size.height - inset * 2f)
            val topLeft = Offset(inset, inset)
            var startAngle = -90f
            val nonZeroCount = slices.count { it.value > 0f }
            if (nonZeroCount == 0) {
                drawArc(
                    color = c.surfaceMuted,
                    startAngle = 0f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = baseStrokePx, cap = StrokeCap.Butt)
                )
            } else {
                val gap = if (nonZeroCount > 1) 3.5f else 0f
                slices.forEachIndexed { idx, slice ->
                    if (slice.value <= 0f) return@forEachIndexed
                    val rawSweep = (slice.value / total) * 360f * animFactor
                    val sweep = (rawSweep - gap).coerceAtLeast(1f)
                    val isFocused = selectedIndex == idx
                    val dimmed = selectedIndex != null && !isFocused
                    val midRad = ((startAngle + sweep / 2f) * PI / 180.0)
                    val shiftPx = if (isFocused) 5.5.dp.toPx() * focusPop else 0f
                    val shiftOffset = Offset((cos(midRad) * shiftPx).toFloat(), (sin(midRad) * shiftPx).toFloat())
                    val sliceStroke = if (isFocused) baseStrokePx + 4.dp.toPx() * focusPop else baseStrokePx
                    if (isFocused) {
                        drawArc(
                            color = slice.color.copy(alpha = 0.24f * focusPop),
                            startAngle = startAngle,
                            sweepAngle = sweep,
                            useCenter = false,
                            topLeft = topLeft + shiftOffset,
                            size = arcSize,
                            style = Stroke(width = sliceStroke + 8.dp.toPx(), cap = StrokeCap.Butt)
                        )
                    }
                    drawArc(
                        color = slice.color.copy(alpha = if (dimmed) 0.32f else 1f),
                        startAngle = startAngle,
                        sweepAngle = sweep,
                        useCenter = false,
                        topLeft = topLeft + shiftOffset,
                        size = arcSize,
                        style = Stroke(width = sliceStroke, cap = StrokeCap.Butt)
                    )
                    startAngle += rawSweep
                }
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            AnimatedContent(
                targetState = centerValue,
                transitionSpec = { fadeIn(tween(180)) togetherWith fadeOut(tween(120)) },
                label = "donutVal"
            ) { v ->
                Text(
                    v,
                    style = MaterialTheme.typography.headlineMedium,
                    color = c.textPrimary,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.ExtraBold
                )
            }
            Text(
                centerLabel.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = c.textMuted,
                letterSpacing = 0.8.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

data class ChartPoint(val label: String, val value: Float)

@Composable
fun AreaLineChart(
    points: List<ChartPoint>,
    lineColor: Color,
    modifier: Modifier = Modifier,
    height: Dp = 152.dp,
    maxValue: Float = 100f
) {
    val c = LocalEduColors.current
    if (points.isEmpty()) return

    var started by remember { mutableStateOf(false) }
    LaunchedEffect(points) { started = true }
    val animFactor by animateFloatAsState(
        targetValue = if (started) 1f else 0f,
        animationSpec = tween(durationMillis = 700, easing = FastOutSlowInEasing),
        label = "areaAnim"
    )

    Column(modifier = modifier.fillMaxWidth()) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(height)
        ) {
            val padH = 14.dp.toPx()
            val padV = 12.dp.toPx()
            val w = size.width - padH * 2
            val h = size.height - padV * 2

            for (step in 0..3) {
                val y = padV + h * (step / 3f)
                drawLine(
                    color = c.border,
                    start = Offset(padH, y),
                    end = Offset(size.width - padH, y),
                    strokeWidth = 1.dp.toPx()
                )
            }

            val coords = points.mapIndexed { idx, pt ->
                val x = if (points.size == 1) size.width / 2f else padH + (w * idx / (points.size - 1))
                val norm = ((pt.value / maxValue) * animFactor).coerceIn(0f, 1f)
                val y = padV + h * (1f - norm)
                Offset(x, y)
            }

            if (coords.size >= 2) {
                val areaPath = Path().apply {
                    moveTo(coords.first().x, padV + h)
                    coords.forEach { lineTo(it.x, it.y) }
                    lineTo(coords.last().x, padV + h)
                    close()
                }
                drawPath(
                    path = areaPath,
                    brush = Brush.verticalGradient(
                        colors = listOf(lineColor.copy(alpha = 0.30f), lineColor.copy(alpha = 0.01f)),
                        startY = padV,
                        endY = padV + h
                    )
                )

                val strokePath = Path().apply {
                    moveTo(coords.first().x, coords.first().y)
                    for (i in 1 until coords.size) {
                        lineTo(coords[i].x, coords[i].y)
                    }
                }
                drawPath(
                    path = strokePath,
                    color = lineColor,
                    style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
                )
            }

            coords.forEach { pt ->
                drawCircle(color = c.surface, radius = 6.dp.toPx(), center = pt)
                drawCircle(color = lineColor, radius = 4.dp.toPx(), center = pt)
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            points.forEach { pt ->
                Text(
                    pt.label,
                    style = MaterialTheme.typography.labelSmall,
                    color = c.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 56.dp)
                )
            }
        }
    }
}

@Composable
fun SimpleBarChart(
    points: List<ChartPoint>,
    barColor: Color,
    modifier: Modifier = Modifier,
    height: Dp = 140.dp,
    maxValue: Float = 100f
) {
    val c = LocalEduColors.current
    if (points.isEmpty()) return

    var started by remember { mutableStateOf(false) }
    LaunchedEffect(points) { started = true }
    val animFactor by animateFloatAsState(
        targetValue = if (started) 1f else 0f,
        animationSpec = tween(durationMillis = 700, easing = FastOutSlowInEasing),
        label = "barAnim"
    )

    Column(modifier = modifier.fillMaxWidth()) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(height)
        ) {
            val count = points.size
            val slotW = size.width / count
            val barW = (slotW * 0.54f).coerceAtMost(36.dp.toPx())
            val padV = 10.dp.toPx()
            val h = size.height - padV * 2

            points.forEachIndexed { idx, pt ->
                val norm = ((pt.value / maxValue) * animFactor).coerceIn(0f, 1f)
                val barH = (h * norm).coerceAtLeast(4.dp.toPx())
                val left = idx * slotW + (slotW - barW) / 2f
                val top = padV + (h - barH)
                drawRoundRect(
                    brush = Brush.verticalGradient(listOf(barColor, barColor.copy(alpha = 0.68f))),
                    topLeft = Offset(left, top),
                    size = Size(barW, barH),
                    cornerRadius = CornerRadius(9.dp.toPx(), 9.dp.toPx())
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceEvenly
        ) {
            points.forEach { pt ->
                Text(
                    pt.label,
                    style = MaterialTheme.typography.labelSmall,
                    color = c.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

// ==========================================
// FLAGSHIP v3.0 COMPONENTS
// ==========================================

@Composable
fun AmbientMeshBackdrop(modifier: Modifier = Modifier) {
    val c = LocalEduColors.current
    val inf = rememberInfiniteTransition(label = "ambientMesh")
    val drift1 by inf.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 13000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "meshDrift1"
    )
    val drift2 by inf.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 17000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "meshDrift2"
    )
    Canvas(modifier = modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        if (w <= 0f || h <= 0f) return@Canvas
        val scale1 = 0.95f + 0.10f * drift1
        val scale2 = 0.95f + 0.10f * drift2
        // Top-right soft accent aura
        val topRightCenter = Offset(w * (0.88f - 0.10f * drift1), h * (0.08f + 0.04f * drift1))
        val topRightRadius = w * (if (c.isDark) 0.78f else 0.80f) * scale1
        drawCircle(
            brush = Brush.radialGradient(
                colorStops = if (c.isDark) {
                    arrayOf(
                        0f to c.accentSpec.primary500.copy(alpha = 0.16f),
                        0.48f to c.accentSpec.primary500.copy(alpha = 0.06f),
                        1f to Color.Transparent
                    )
                } else {
                    arrayOf(
                        0f to c.accentSpec.primary400.copy(alpha = 0.22f),
                        0.48f to c.accentSpec.primary400.copy(alpha = 0.09f),
                        1f to Color.Transparent
                    )
                },
                center = topRightCenter,
                radius = topRightRadius
            ),
            radius = topRightRadius,
            center = topRightCenter
        )
        // Bottom-left complementary depth aura
        val bottomLeftCenter = Offset(w * (0.12f + 0.12f * drift2), h * (0.86f - 0.06f * drift2))
        val bottomLeftRadius = w * (if (c.isDark) 0.72f else 0.74f) * scale2
        drawCircle(
            brush = Brush.radialGradient(
                colorStops = if (c.isDark) {
                    arrayOf(
                        0f to c.accentSpec.primary600.copy(alpha = 0.11f),
                        0.48f to c.accentSpec.primary600.copy(alpha = 0.04f),
                        1f to Color.Transparent
                    )
                } else {
                    arrayOf(
                        0f to Color(0xFF38BDF8).copy(alpha = 0.15f),
                        0.48f to Color(0xFF38BDF8).copy(alpha = 0.06f),
                        1f to Color.Transparent
                    )
                },
                center = bottomLeftCenter,
                radius = bottomLeftRadius
            ),
            radius = bottomLeftRadius,
            center = bottomLeftCenter
        )
    }
}

@Composable
fun MiniSparkline(
    values: List<Float>,
    tint: Color,
    modifier: Modifier = Modifier
) {
    if (values.size < 2) return
    val maxV = (values.maxOrNull() ?: 1f).coerceAtLeast(1f)
    val minV = (values.minOrNull() ?: 0f)
    val span = (maxV - minV).coerceAtLeast(1f)
    Canvas(modifier = modifier.height(22.dp)) {
        val w = size.width
        val h = size.height
        val pts = values.mapIndexed { idx, v ->
            val x = w * idx / (values.size - 1)
            val norm = ((v - minV) / span).coerceIn(0.1f, 0.95f)
            Offset(x, h * (1f - norm))
        }
        val fill = Path().apply {
            moveTo(pts.first().x, h)
            pts.forEach { lineTo(it.x, it.y) }
            lineTo(pts.last().x, h)
            close()
        }
        drawPath(
            path = fill,
            brush = Brush.verticalGradient(listOf(tint.copy(alpha = 0.28f), Color.Transparent))
        )
        val stroke = Path().apply {
            moveTo(pts.first().x, pts.first().y)
            for (i in 1 until pts.size) lineTo(pts[i].x, pts[i].y)
        }
        drawPath(
            path = stroke,
            color = tint,
            style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
        )
        drawCircle(color = tint, radius = 2.8.dp.toPx(), center = pts.last())
    }
}

private data class ConfettiPiece(
    val xFrac: Float,
    val vx: Float,
    val vy: Float,
    val sizeDp: Float,
    val color: Color,
    val rotSpeed: Float,
    val isCircle: Boolean
)

@Composable
fun ConfettiBurstOverlay(
    triggerKey: Int,
    modifier: Modifier = Modifier
) {
    if (triggerKey <= 0) return
    val progress = remember(triggerKey) { Animatable(0f) }
    val pieces = remember(triggerKey) {
        val rng = Random(triggerKey * 31 + 7)
        val palette = listOf(
            Color(0xFF06B6D4), Color(0xFF10B981), Color(0xFFF59E0B),
            Color(0xFF6366F1), Color(0xFFEC4899), Color(0xFFF43F5E)
        )
        List(44) {
            ConfettiPiece(
                xFrac = 0.25f + rng.nextFloat() * 0.5f,
                vx = (rng.nextFloat() - 0.5f) * 540f,
                vy = -(320f + rng.nextFloat() * 480f),
                sizeDp = 5f + rng.nextFloat() * 6f,
                color = palette[rng.nextInt(palette.size)],
                rotSpeed = (rng.nextFloat() - 0.5f) * 540f,
                isCircle = rng.nextBoolean()
            )
        }
    }

    LaunchedEffect(triggerKey) {
        progress.snapTo(0f)
        progress.animateTo(1f, animationSpec = tween(durationMillis = 1550, easing = LinearEasing))
    }

    val t = progress.value
    if (t >= 0.99f) return

    Canvas(modifier = modifier.fillMaxSize()) {
        val alpha = (1f - ((t - 0.65f) / 0.35f).coerceIn(0f, 1f))
        val gravity = 1480f
        pieces.forEach { p ->
            val sx = size.width * p.xFrac + p.vx * t
            val sy = size.height * 0.32f + p.vy * t + 0.5f * gravity * t * t
            val sz = p.sizeDp.dp.toPx()
            if (p.isCircle) {
                drawCircle(color = p.color.copy(alpha = alpha), radius = sz * 0.5f, center = Offset(sx, sy))
            } else {
                rotate(degrees = p.rotSpeed * t, pivot = Offset(sx, sy)) {
                    drawRoundRect(
                        color = p.color.copy(alpha = alpha),
                        topLeft = Offset(sx - sz / 2f, sy - sz * 0.35f),
                        size = Size(sz, sz * 0.7f),
                        cornerRadius = CornerRadius(2.dp.toPx(), 2.dp.toPx())
                    )
                }
            }
        }
    }
}

@Composable
fun DigitalStudentIdCard(
    name: String,
    classLevel: String,
    rollNumber: String,
    attendancePct: Int,
    status: String,
    guardianName: String?,
    profilePic: String?,
    biometricEnrolled: Boolean = true,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val inf = rememberInfiniteTransition(label = "idCardFoil")
    val sheen by inf.animateFloat(
        initialValue = -0.45f,
        targetValue = 1.45f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 4800, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "foilSheen"
    )
    val barcodeSeed = remember(name, rollNumber, classLevel) {
        val raw = "$classLevel-$rollNumber-$name"
        List(32) { idx ->
            val h = (raw.hashCode() + idx * 97).let { if (it < 0) -it else it }
            (h % 3) + 1
        }
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = Color.Transparent,
        border = BorderStroke(
            1.2.dp,
            Brush.linearGradient(
                listOf(
                    c.accentSpec.primary400.copy(alpha = 0.7f),
                    Color(0x55FFFFFF),
                    c.accentSpec.primary600.copy(alpha = 0.65f)
                )
            )
        ),
        shadowElevation = 10.dp
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        colors = if (c.isDark) {
                            listOf(Color(0xFF0E1629), c.accentSpec.primary600.copy(alpha = 0.55f), Color(0xFF0B101E))
                        } else {
                            listOf(Color(0xFF0F172A), c.accentSpec.primary600, Color(0xFF1E293B))
                        }
                    )
                )
        ) {
            // Animated holographic light foil sweep
            Canvas(modifier = Modifier.matchParentSize()) {
                val w = size.width
                val h = size.height
                if (w <= 0f || h <= 0f) return@Canvas
                val peakAlpha = 0.12f
                val cx = w * sheen
                val cy = h * 0.5f
                val halfX = w * 0.24f
                val halfY = h * 0.34f
                drawRect(
                    brush = Brush.linearGradient(
                        colorStops = arrayOf(
                            0f to Color.Transparent,
                            0.30f to Color.White.copy(alpha = peakAlpha * 0.25f),
                            0.50f to Color.White.copy(alpha = peakAlpha),
                            0.70f to Color.White.copy(alpha = peakAlpha * 0.25f),
                            1f to Color.Transparent
                        ),
                        start = Offset(cx - halfX, cy - halfY),
                        end = Offset(cx + halfX, cy + halfY)
                    )
                )
            }

            Column(modifier = Modifier.fillMaxWidth().padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Icons.Default.Verified, contentDescription = null, tint = c.accentSpec.primary400, modifier = Modifier.size(16.dp))
                        Text(
                            "EDUSTRIDE CAMPUS PASS",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFCBD5E1),
                            letterSpacing = 1.4.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    StatusPill(
                        text = if (biometricEnrolled) "BIO VERIFIED" else status.uppercase(),
                        textColor = Color(0xFF34D399),
                        bgColor = Color(0x2810B981),
                        leadingDot = true
                    )
                }

                Spacer(Modifier.height(14.dp))

                Row(verticalAlignment = Alignment.CenterVertically) {
                    UserAvatar(name = name, profilePic = profilePic, size = 58.dp, showOnlineRing = true)
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            name,
                            style = MaterialTheme.typography.titleLarge,
                            color = Color.White,
                            fontWeight = FontWeight.ExtraBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(Modifier.height(4.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            StatusPill(
                                text = if (rollNumber == "01") "👑 Roll #01" else "Roll #${rollNumber.ifBlank { "--" }}",
                                textColor = Color(0xFFFDE68A),
                                bgColor = Color(0x28F59E0B)
                            )
                            StatusPill(
                                text = "Class $classLevel",
                                textColor = Color(0xFFBAE6FD),
                                bgColor = Color(0x2838BDF8)
                            )
                        }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            "$attendancePct%",
                            style = MaterialTheme.typography.titleLarge,
                            color = if (attendancePct >= 75) Color(0xFF34D399) else Color(0xFFFBBF24),
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Text("ATTENDANCE", style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8), letterSpacing = 0.6.sp)
                    }
                }

                Spacer(Modifier.height(14.dp))

                // Metallic footer with vector barcode strip
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(0x22FFFFFF))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("GUARDIAN", style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8), letterSpacing = 0.7.sp)
                        Text(
                            guardianName.orEmpty().ifBlank { "Registered Student" },
                            style = MaterialTheme.typography.labelMedium,
                            color = Color.White,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Canvas(modifier = Modifier.width(108.dp).height(24.dp)) {
                        var x = 0f
                        val unit = size.width / barcodeSeed.sum().toFloat()
                        barcodeSeed.forEachIndexed { idx, wUnits ->
                            val barW = (wUnits * unit * 0.72f).coerceAtLeast(1.2f)
                            if (idx % 2 == 0) {
                                drawRect(
                                    color = Color.White.copy(alpha = 0.85f),
                                    topLeft = Offset(x, 0f),
                                    size = Size(barW, size.height)
                                )
                            }
                            x += wUnits * unit
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun LiveWaveformCanvas(
    amplitudes: List<Float>,
    tint: Color,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier.height(26.dp)) {
        val count = amplitudes.size.coerceAtLeast(1)
        val slot = size.width / count
        val barW = (slot * 0.56f).coerceIn(2.dp.toPx(), 5.dp.toPx())
        amplitudes.forEachIndexed { idx, amp ->
            val norm = amp.coerceIn(0.15f, 1f)
            val barH = size.height * norm
            val x = idx * slot + (slot - barW) / 2f
            val y = (size.height - barH) / 2f
            drawRoundRect(
                color = tint,
                topLeft = Offset(x, y),
                size = Size(barW, barH),
                cornerRadius = CornerRadius(3.dp.toPx(), 3.dp.toPx())
            )
        }
    }
}

@Composable
fun MediaLightboxDialog(
    imageUrl: String,
    onDownload: (() -> Unit)? = null,
    onDismiss: () -> Unit
) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.96f))
                .pointerInput(Unit) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        val nextScale = (scale * zoom).coerceIn(1f, 4.5f)
                        scale = nextScale
                        offset = if (nextScale > 1.05f) offset + pan else Offset.Zero
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures(
                        onDoubleTap = {
                            if (scale > 1.3f) {
                                scale = 1f
                                offset = Offset.Zero
                            } else {
                                scale = 2.6f
                            }
                        }
                    )
                },
            contentAlignment = Alignment.Center
        ) {
            AsyncImage(
                model = imageUrl,
                contentDescription = "Media Preview",
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                        translationX = offset.x
                        translationY = offset.y
                    }
            )

            // Floating Top Controls Bar
            Row(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = Color(0x88111827),
                    border = BorderStroke(1.dp, Color(0x33FFFFFF))
                ) {
                    Text(
                        "${(scale * 100).toInt()}% • Pinch or double-tap",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (onDownload != null) {
                        Surface(
                            onClick = onDownload,
                            shape = CircleShape,
                            color = Color(0x88111827),
                            border = BorderStroke(1.dp, Color(0x33FFFFFF))
                        ) {
                            Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Download, contentDescription = "Download", tint = Color.White, modifier = Modifier.size(20.dp))
                            }
                        }
                    }
                    Surface(
                        onClick = onDismiss,
                        shape = CircleShape,
                        color = Color(0x88111827),
                        border = BorderStroke(1.dp, Color(0x33FFFFFF))
                    ) {
                        Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                            Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White, modifier = Modifier.size(20.dp))
                        }
                    }
                }
            }
        }
    }
}

// ==========================================
// ATELIER SIGNATURE v3.5 COMPONENTS
// ==========================================

@Composable
fun EditorialCurrencyText(
    amount: Double,
    color: Color = LocalEduColors.current.textPrimary,
    fontSizeSp: Float = 28f,
    modifier: Modifier = Modifier
) {
    val formatted = remember(amount) {
        val nf = java.text.NumberFormat.getIntegerInstance(java.util.Locale("en", "IN"))
        nf.format(amount.toLong())
    }
    val styled = remember(formatted, color, fontSizeSp) {
        buildAnnotatedString {
            withStyle(
                SpanStyle(
                    color = color.copy(alpha = 0.62f),
                    fontSize = (fontSizeSp * 0.56f).sp,
                    fontWeight = FontWeight.SemiBold,
                    baselineShift = BaselineShift(0.24f)
                )
            ) {
                append("₹")
            }
            withStyle(
                SpanStyle(
                    color = color,
                    fontSize = fontSizeSp.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = (-0.8).sp
                )
            ) {
                append(formatted)
            }
        }
    }
    Text(
        text = styled,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier
    )
}

@Composable
fun SegmentedLedProgressBar(
    progress: Float,
    activeColor: Color,
    segments: Int = 24,
    modifier: Modifier = Modifier
) {
    val c = LocalEduColors.current
    val animProgress by animateFloatAsState(
        targetValue = progress.coerceIn(0f, 1f),
        animationSpec = tween(durationMillis = 850, easing = FastOutSlowInEasing),
        label = "ledBar"
    )
    val litCount = (animProgress * segments).toInt().coerceIn(0, segments)
    Row(
        modifier = modifier.fillMaxWidth().height(11.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        repeat(segments) { idx ->
            val isLit = idx < litCount
            val isLead = idx == (litCount - 1) && litCount > 0
            val segColor = when {
                isLead -> activeColor
                isLit -> activeColor.copy(alpha = 0.52f + 0.45f * (idx.toFloat() / litCount.coerceAtLeast(1)))
                else -> if (c.isDark) Color(0x1EFFFFFF) else Color(0x180F172A)
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(if (isLead) 1f else if (isLit) 0.86f else 0.65f)
                    .clip(RoundedCornerShape(3.dp))
                    .background(segColor)
            )
        }
    }
}

val LocalPlatformBannerActive = compositionLocalOf { false }

@Composable
fun topOverlayPadding(): Dp {
    return if (LocalPlatformBannerActive.current) {
        68.dp
    } else {
        WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 68.dp
    }
}

@Composable
fun OrbitalConstellationCanvas(
    accentColor: Color,
    modifier: Modifier = Modifier,
    ringAlpha: Float = 0.14f,
    darkSurface: Boolean = LocalEduColors.current.isDark
) {
    val inf = rememberInfiniteTransition(label = "orbital")
    val angle by inf.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 28000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "orbAngle"
    )
    Canvas(modifier = modifier.fillMaxSize()) {
        val cx = size.width * 0.86f
        val cy = size.height * 0.18f
        val baseR = size.minDimension * 0.34f
        val dash = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 7.dp.toPx()), 0f)

        listOf(1.0f, 1.48f, 1.98f).forEachIndexed { i, mult ->
            val r = baseR * mult
            val strokeColor = if (darkSurface) {
                if (i == 1) accentColor.copy(alpha = (ringAlpha * 1.15f).coerceAtMost(0.24f))
                else Color.White.copy(alpha = ringAlpha * (1f - i * 0.22f))
            } else {
                if (i == 1) Color(0xFF0F172A).copy(alpha = (ringAlpha * 0.65f).coerceAtMost(0.11f))
                else accentColor.copy(alpha = (ringAlpha * 1.35f).coerceAtMost(0.24f) * (1f - i * 0.20f))
            }
            drawCircle(
                color = strokeColor,
                radius = r,
                center = Offset(cx, cy),
                style = Stroke(width = 1.dp.toPx(), pathEffect = if (i == 1) dash else null)
            )
            val rad = Math.toRadians((angle * (if (i % 2 == 0) 1f else -0.7f) + i * 115f).toDouble())
            val nx = cx + (cos(rad) * r).toFloat()
            val ny = cy + (sin(rad) * r).toFloat()
            drawCircle(color = accentColor.copy(alpha = if (darkSurface) 0.22f else 0.18f), radius = 7.dp.toPx(), center = Offset(nx, ny))
            drawCircle(color = accentColor.copy(alpha = if (darkSurface) 0.88f else 0.78f), radius = 2.8.dp.toPx(), center = Offset(nx, ny))
            drawCircle(color = Color.White.copy(alpha = 0.92f), radius = 1.1.dp.toPx(), center = Offset(nx, ny))
        }
    }
}

@Composable
fun AtelierVaultCard(
    modifier: Modifier = Modifier,
    contentPadding: Dp = 20.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    val c = LocalEduColors.current
    val shape = RoundedCornerShape(28.dp)
    val inf = rememberInfiniteTransition(label = "vaultSheen")
    val sheen by inf.animateFloat(
        initialValue = -0.45f,
        targetValue = 1.45f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 5600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "vaultLight"
    )
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = shape,
        color = Color.Transparent,
        border = BorderStroke(
            1.15.dp,
            Brush.linearGradient(
                listOf(
                    c.accentSpec.primary400.copy(alpha = 0.72f),
                    Color(0x38FFFFFF),
                    Color(0xFF10B981).copy(alpha = 0.42f)
                )
            )
        ),
        shadowElevation = if (c.isDark) 10.dp else 16.dp
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        listOf(
                            Color(0xFF0A0F1E),
                            Color(0xFF0F172A),
                            Color(0xFF080C17)
                        )
                    )
                )
        ) {
            // Subtle accent aurora glow + rotating architectural orbital rings + specular foil
            Canvas(modifier = Modifier.matchParentSize()) {
                if (size.width <= 0f || size.height <= 0f) return@Canvas
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(c.accentSpec.primary500.copy(alpha = 0.30f), Color.Transparent),
                        center = Offset(size.width * 0.85f, size.height * 0.15f),
                        radius = size.width * 0.62f
                    ),
                    radius = size.width * 0.62f,
                    center = Offset(size.width * 0.85f, size.height * 0.15f)
                )
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(Color(0xFF10B981).copy(alpha = 0.15f), Color.Transparent),
                        center = Offset(size.width * 0.10f, size.height * 0.92f),
                        radius = size.width * 0.48f
                    ),
                    radius = size.width * 0.48f,
                    center = Offset(size.width * 0.10f, size.height * 0.92f)
                )
                val w = size.width
                val h = size.height
                val peakAlpha = if (c.isDark) 0.085f else 0.11f
                val cx = w * sheen
                val cy = h * 0.5f
                val halfX = w * 0.24f
                val halfY = h * 0.34f
                drawRect(
                    brush = Brush.linearGradient(
                        colorStops = arrayOf(
                            0f to Color.Transparent,
                            0.30f to Color.White.copy(alpha = peakAlpha * 0.25f),
                            0.50f to Color.White.copy(alpha = peakAlpha),
                            0.70f to Color.White.copy(alpha = peakAlpha * 0.25f),
                            1f to Color.Transparent
                        ),
                        start = Offset(cx - halfX, cy - halfY),
                        end = Offset(cx + halfX, cy + halfY)
                    )
                )
            }
            OrbitalConstellationCanvas(
                accentColor = c.accentSpec.primary400,
                ringAlpha = 0.12f,
                darkSurface = true,
                modifier = Modifier.matchParentSize()
            )
            Column(modifier = Modifier.padding(contentPadding), content = content)
        }
    }
}

@Composable
fun AtelierDockTile(
    label: String,
    icon: ImageVector,
    tint: Color,
    onClick: () -> Unit
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.92f else 1f,
        animationSpec = spring(dampingRatio = 0.55f, stiffness = 460f),
        label = "dockTileScale"
    )
    Column(
        modifier = Modifier
            .width(62.dp)
            .scale(scale)
            .clip(RoundedCornerShape(18.dp))
            .clickable(
                interactionSource = interactionSource,
                indication = null
            ) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            }
            .padding(vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            modifier = Modifier
                .size(52.dp)
                .clip(RoundedCornerShape(17.dp))
                .background(
                    Brush.verticalGradient(
                        listOf(
                            if (c.isDark) tint.copy(alpha = 0.22f) else c.surface,
                            if (c.isDark) tint.copy(alpha = 0.08f) else tint.copy(alpha = 0.10f)
                        )
                    )
                )
                .border(
                    1.dp,
                    Brush.verticalGradient(
                        listOf(
                            tint.copy(alpha = if (c.isDark) 0.48f else 0.35f),
                            tint.copy(alpha = 0.12f)
                        )
                    ),
                    RoundedCornerShape(18.dp)
                ),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(23.dp))
        }
        Spacer(Modifier.height(6.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = c.textSecondary,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}
