package com.edustride.app.ui.screens

import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.edustride.app.BuildConfig
import com.edustride.app.EduStrideApp
import com.edustride.app.R
import com.edustride.app.data.model.LoginInstitutionOption
import com.edustride.app.data.model.LoginResult
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.components.EduCard
import com.edustride.app.ui.components.EduPrimaryButton
import com.edustride.app.ui.components.OrbitalConstellationCanvas
import com.edustride.app.ui.components.StatusPill
import com.edustride.app.ui.components.ThemeTogglePill
import com.edustride.app.ui.theme.LocalEduColors
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(
    session: AppSessionState,
    appViewModel: AppViewModel,
    onOpenRegister: () -> Unit
) {
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    var institutionCode by remember { mutableStateOf(EduStrideApp.instance.prefs.getLastInstitutionCode()) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var isSubmitting by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showServerDialog by remember { mutableStateOf(false) }
    var disambiguationOptions by remember { mutableStateOf<List<LoginInstitutionOption>?>(null) }

    val pulse = rememberInfiniteTransition(label = "logoGlow")
    val glowAlpha by pulse.animateFloat(
        initialValue = 0.25f,
        targetValue = 0.65f,
        animationSpec = infiniteRepeatable(tween(2400, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "glowAlpha"
    )
    val bgDriftA by pulse.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(12000, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "bgDriftA"
    )
    val bgDriftB by pulse.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(15500, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "bgDriftB"
    )

    fun submit(codeOverride: String? = null) {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        if (email.isBlank() || password.isBlank()) {
            errorMsg = "Please enter both email and password."
            return
        }
        val targetCode = codeOverride ?: institutionCode
        scope.launch {
            isSubmitting = true
            errorMsg = null
            when (val res = appViewModel.login(email, password, targetCode.ifBlank { null })) {
                is LoginResult.Success -> {
                    disambiguationOptions = null
                }
                is LoginResult.RequiresInstitutionCode -> {
                    errorMsg = res.message
                    disambiguationOptions = res.institutions
                }
                is LoginResult.Failure -> {
                    errorMsg = res.message
                }
            }
            isSubmitting = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(c.canvas)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Ambient radial mesh glow background (existing 2-circle glow, smoothly drifting)
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            if (w <= 0f || h <= 0f) return@Canvas
            val topCenter = Offset(w * (0.46f + 0.08f * bgDriftA), h * (0.16f + 0.04f * bgDriftA))
            val topRadius = w * (0.82f + 0.06f * bgDriftA)
            drawCircle(
                brush = Brush.radialGradient(
                    colorStops = if (c.isDark) {
                        arrayOf(
                            0f to c.accentSpec.primary500.copy(alpha = 0.18f),
                            0.5f to c.accentSpec.primary500.copy(alpha = 0.06f),
                            1f to Color.Transparent
                        )
                    } else {
                        arrayOf(
                            0f to c.accentSpec.primary400.copy(alpha = 0.24f),
                            0.5f to c.accentSpec.primary400.copy(alpha = 0.09f),
                            1f to Color.Transparent
                        )
                    },
                    center = topCenter,
                    radius = topRadius
                ),
                radius = topRadius,
                center = topCenter
            )
            val bottomCenter = Offset(w * (0.88f - 0.10f * bgDriftB), h * (0.86f - 0.05f * bgDriftB))
            val bottomRadius = w * (0.66f + 0.06f * bgDriftB)
            drawCircle(
                brush = Brush.radialGradient(
                    colorStops = if (c.isDark) {
                        arrayOf(
                            0f to Color(0xFF10B981).copy(alpha = 0.11f),
                            0.5f to Color(0xFF10B981).copy(alpha = 0.04f),
                            1f to Color.Transparent
                        )
                    } else {
                        arrayOf(
                            0f to Color(0xFF10B981).copy(alpha = 0.13f),
                            0.5f to Color(0xFF10B981).copy(alpha = 0.05f),
                            1f to Color.Transparent
                        )
                    },
                    center = bottomCenter,
                    radius = bottomRadius
                ),
                radius = bottomRadius,
                center = bottomCenter
            )
        }
        OrbitalConstellationCanvas(
            accentColor = c.accent,
            ringAlpha = if (c.isDark) 0.15f else 0.16f
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    onClick = { showServerDialog = true },
                    shape = RoundedCornerShape(12.dp),
                    color = c.surface,
                    border = BorderStroke(1.dp, c.borderStrong)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.Dns, contentDescription = "Server URL", tint = c.accent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Server", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                    }
                }

                ThemeTogglePill(
                    isDark = session.isDarkMode,
                    onToggle = { appViewModel.setDarkMode(it) },
                    modifier = Modifier.width(152.dp)
                )
            }

            Spacer(Modifier.height(34.dp))

            // Glowing Brand Emblem
            Box(
                modifier = Modifier
                    .size(84.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(c.accentSpec.primary500.copy(alpha = glowAlpha * 0.22f))
                    .padding(5.dp),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    painter = painterResource(
                        id = if (c.isDark) R.drawable.ic_launcher_logo else R.drawable.ic_launcher_logo_light
                    ),
                    contentDescription = "EduStride Logo",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(19.dp))
                        .border(1.5.dp, c.accent.copy(alpha = glowAlpha), RoundedCornerShape(19.dp))
                )
            }

            Spacer(Modifier.height(14.dp))
            Text("EduStride", style = MaterialTheme.typography.headlineLarge, color = c.textPrimary)
            Spacer(Modifier.height(4.dp))
            StatusPill("NATIVE ERP & LMS SUITE", c.accent, c.accentSoft, leadingDot = true)

            Spacer(Modifier.height(26.dp))

            EduCard(
                modifier = Modifier.widthIn(max = 460.dp),
                contentPadding = 22.dp,
                cornerRadius = 24.dp,
                borderColor = c.borderStrong
            ) {
                Text("Welcome back", style = MaterialTheme.typography.headlineSmall, color = c.textPrimary)
                Spacer(Modifier.height(4.dp))
                Text(
                    "Sign in for real-time classes, live chats, tuition ledgers & biometric attendance.",
                    style = MaterialTheme.typography.bodySmall,
                    color = c.textMuted
                )

                Spacer(Modifier.height(18.dp))

                if (!errorMsg.isNullOrBlank()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(c.dangerBg)
                            .border(1.dp, c.danger.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = c.danger, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = c.danger, fontWeight = FontWeight.Medium)
                    }
                    Spacer(Modifier.height(14.dp))
                }

                OutlinedTextField(
                    value = institutionCode,
                    onValueChange = { raw ->
                        institutionCode = raw.uppercase().filter { it.isLetterOrDigit() || it == '_' || it == '-' }.take(24)
                        errorMsg = null
                    },
                    label = { Text("Institution Code (Optional)") },
                    placeholder = { Text("Leave blank if single campus") },
                    leadingIcon = { Icon(Icons.Default.Apartment, contentDescription = null, tint = c.accent) },
                    trailingIcon = if (institutionCode.isNotEmpty()) {
                        {
                            IconButton(onClick = { institutionCode = ""; errorMsg = null }) {
                                Icon(Icons.Default.Close, contentDescription = "Clear institution code", tint = c.textMuted)
                            }
                        }
                    } else null,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(12.dp))

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it; errorMsg = null },
                    label = { Text("Email Address") },
                    leadingIcon = { Icon(Icons.Default.Email, contentDescription = null, tint = c.accent) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(12.dp))

                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it; errorMsg = null },
                    label = { Text("Password") },
                    leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = c.accent) },
                    trailingIcon = {
                        IconButton(onClick = { passwordVisible = !passwordVisible }) {
                            Icon(
                                if (passwordVisible) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = "Toggle password"
                            )
                        }
                    },
                    singleLine = true,
                    visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { submit() }),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(20.dp))

                EduPrimaryButton(
                    text = if (isSubmitting) "Signing in..." else "Sign In",
                    icon = Icons.Default.Login,
                    enabled = !isSubmitting,
                    loading = isSubmitting,
                    onClick = { submit() },
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(14.dp))

                if (!session.systemInitialized) {
                    OutlinedButton(
                        onClick = onOpenRegister,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.AdminPanelSettings, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Initialize Platform Owner Account")
                    }
                } else {
                    Text(
                        "Forgot your password? Ask your campus Admin or Teacher to reset it from Provision Users.",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textMuted
                    )
                }
            }

            Spacer(Modifier.height(18.dp))
            Text(
                "v${BuildConfig.VERSION_NAME} Native • ${session.serverUrl.removePrefix("https://").removePrefix("http://")}",
                style = MaterialTheme.typography.labelSmall,
                color = c.textMuted
            )
        }
    }

    if (!disambiguationOptions.isNullOrEmpty()) {
        AlertDialog(
            onDismissRequest = { disambiguationOptions = null },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Select Your Institution", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        "Multiple campuses match this email and password. Choose which institution to open:",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textSecondary
                    )
                    Spacer(Modifier.height(4.dp))
                    disambiguationOptions!!.forEach { opt ->
                        Surface(
                            onClick = {
                                institutionCode = opt.code
                                disambiguationOptions = null
                                submit(opt.code)
                            },
                            shape = RoundedCornerShape(14.dp),
                            color = c.surfaceElevated,
                            border = BorderStroke(1.dp, c.accent.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Apartment, contentDescription = null, tint = c.accent, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(opt.name, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text(opt.code, style = MaterialTheme.typography.labelSmall, color = c.accent)
                                }
                                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = c.textMuted)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { disambiguationOptions = null }) {
                    Text("Cancel", color = c.textMuted)
                }
            }
        )
    }

    if (showServerDialog) {
        var urlInput by remember { mutableStateOf(session.serverUrl) }
        var urlError by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { showServerDialog = false },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Backend Server URL", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    Text(
                        if (BuildConfig.DEBUG)
                            "Set your EduStride API server (https://... or http://10.0.2.2:5000 for local dev)."
                        else
                            "Set your EduStride HTTPS API server URL (e.g. https://api.edustride.in).",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textSecondary
                    )
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it; urlError = null },
                        label = { Text("API Base URL") },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (urlError != null) {
                        Spacer(Modifier.height(6.dp))
                        Text(urlError!!, color = c.danger, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    if (appViewModel.updateServerUrl(urlInput)) {
                        showServerDialog = false
                    } else {
                        urlError = if (BuildConfig.DEBUG) "Enter a valid http:// or https:// URL" else "Release builds require an https:// URL"
                    }
                }) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = {
                    appViewModel.updateServerUrl("")
                    showServerDialog = false
                }) { Text("Reset Default", color = c.textMuted) }
            }
        )
    }
}
