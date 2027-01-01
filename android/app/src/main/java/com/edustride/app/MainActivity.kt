package com.edustride.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.ui.draw.scale
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.components.ActiveVoiceCallDeckDialog
import com.edustride.app.ui.components.AmbientMeshBackdrop
import com.edustride.app.ui.components.AppUpdateSheet
import com.edustride.app.ui.components.FloatingActiveCallPill
import com.edustride.app.ui.components.IncomingVoiceCallBanner
import com.edustride.app.ui.components.LocalPlatformBannerActive
import com.edustride.app.ui.components.ProfileSettingsDialog
import com.edustride.app.ui.components.SpotlightSearchOverlay
import com.edustride.app.ui.components.StatusPill
import com.edustride.app.ui.components.ThemeTogglePill
import com.edustride.app.ui.components.UserAvatar
import com.edustride.app.ui.components.topOverlayPadding
import com.edustride.app.ui.screens.*
import com.edustride.app.ui.theme.EduStrideTheme
import com.edustride.app.ui.theme.LocalEduColors
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    companion object {
        const val EXTRA_TARGET_ROUTE = "target_route"

        @Volatile
        var isAppInForeground: Boolean = false
    }

    private val appViewModel: AppViewModel by viewModels()

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* Best-effort notification permission on Android 13+ */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)

        splash.setKeepOnScreenCondition {
            appViewModel.state.value.isBootstrapping
        }

        BackgroundSocketService.ensureChannels(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        handleDeepLinkIntent(intent)

        setContent {
            val session by appViewModel.state.collectAsStateWithLifecycle()

            EduStrideTheme(
                darkTheme = session.isDarkMode,
                accentKey = session.effectiveAccent
            ) {
                Surface(modifier = Modifier.fillMaxSize(), color = LocalEduColors.current.canvas) {
                    EduStrideNativeRoot(appViewModel = appViewModel)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLinkIntent(intent)
    }

    private fun handleDeepLinkIntent(intent: Intent?) {
        val raw = intent?.getStringExtra(EXTRA_TARGET_ROUTE)?.trim().orEmpty()
        if (raw.isEmpty()) return
        val mapped = when {
            raw.startsWith("/chats?room=") -> raw.removePrefix("/")
            raw.startsWith("chats?room=") -> raw
            raw.startsWith("/chats") -> "chats"
            raw.startsWith("/lms") -> "lms"
            raw.startsWith("/fees") -> "fees"
            raw.startsWith("/timetable") -> "timetable"
            raw.startsWith("/special-batches") -> "special-batches"
            raw.startsWith("/biometric-gate") -> "biometric-gate"
            raw.startsWith("/automations") -> "automations"
            raw.startsWith("/register") -> "register"
            else -> "dashboard"
        }
        appViewModel.consumeDeepLink(mapped)
    }

    override fun onStart() {
        super.onStart()
        isAppInForeground = true
        BackgroundSocketService.onAppForegroundChanged(true)
    }

    override fun onStop() {
        super.onStop()
        isAppInForeground = false
        appViewModel.ensureBackgroundServiceIfLoggedIn()
        BackgroundSocketService.onAppForegroundChanged(false)
    }
}

private sealed class DrawerEntry {
    data class Header(val title: String) : DrawerEntry()
    data class Item(val route: String, val label: String, val icon: ImageVector) : DrawerEntry()
}

private data class QuickTab(val route: String, val label: String, val icon: ImageVector)

@Composable
private fun EduStrideNativeRoot(appViewModel: AppViewModel) {
    val session by appViewModel.state.collectAsStateWithLifecycle()
    val c = LocalEduColors.current
    val haptic = LocalHapticFeedback.current

    if (session.isBootstrapping) {
        Box(modifier = Modifier.fillMaxSize().background(c.canvas), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    if (session.user == null) {
        var showRootSetup by remember { mutableStateOf(false) }
        if (showRootSetup) {
            ProvisionScreen(
                session = session,
                appViewModel = appViewModel,
                onBackToLogin = { showRootSetup = false }
            )
        } else {
            LoginScreen(
                session = session,
                appViewModel = appViewModel,
                onOpenRegister = { showRootSetup = true }
            )
        }
        if (session.showUpdateSheet && session.availableUpdate != null) {
            AppUpdateSheet(
                updateInfo = session.availableUpdate!!,
                isDownloading = session.isDownloadingUpdate,
                progress = session.updateProgress,
                downloadedApk = session.downloadedUpdateFile,
                errorMsg = session.updateError,
                onStartDownload = { appViewModel.startUpdateDownload() },
                onInstallReadyApk = { appViewModel.installDownloadedApk(it) },
                onClearError = { appViewModel.clearUpdateError() },
                onDismiss = { appViewModel.dismissUpdateSheet() }
            )
        }
        return
    }

    val user = session.user!!
    var showProfileDialog by remember { mutableStateOf(false) }
    if (user.isPlatformAdmin && session.activeInstitutionId.isNullOrBlank()) {
        com.edustride.app.ui.screens.PlatformAdminScreen(
            session = session,
            appViewModel = appViewModel,
            onOpenProfile = { showProfileDialog = true }
        )
        if (showProfileDialog) {
            ProfileSettingsDialog(
                session = session,
                appViewModel = appViewModel,
                onDismiss = { showProfileDialog = false }
            )
        }
        if (session.showUpdateSheet && session.availableUpdate != null) {
            AppUpdateSheet(
                updateInfo = session.availableUpdate!!,
                isDownloading = session.isDownloadingUpdate,
                progress = session.updateProgress,
                downloadedApk = session.downloadedUpdateFile,
                errorMsg = session.updateError,
                onStartDownload = { appViewModel.startUpdateDownload() },
                onInstallReadyApk = { appViewModel.installDownloadedApk(it) },
                onClearError = { appViewModel.clearUpdateError() },
                onDismiss = { appViewModel.dismissUpdateSheet() }
            )
        }
        return
    }
    val instDisplayName = session.institution?.name?.takeIf { it.isNotBlank() } ?: "EduStride"
    val instTagline = session.institution?.tagline?.takeIf { it.isNotBlank() } ?: "NATIVE ERP & LMS"
    val inPlatformMode = user.isPlatformAdmin && !session.activeInstitutionId.isNullOrBlank()
    val context = LocalContext.current
    val callState by appViewModel.callState.collectAsStateWithLifecycle()
    val navController = rememberNavController()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    var showSpotlight by remember { mutableStateOf(false) }
    var pendingCallArgs by remember { mutableStateOf<Triple<String, Boolean, String?>?>(null) }

    val callMicPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val pending = pendingCallArgs
        pendingCallArgs = null
        if (granted && pending != null) {
            appViewModel.callManager.startOrJoinCall(
                room = pending.first,
                asHost = pending.second,
                customRoomLabel = pending.third
            )
        } else if (!granted) {
            Toast.makeText(context, "Microphone permission is required for live voice calls.", Toast.LENGTH_SHORT).show()
        }
    }

    fun requestVoiceCall(room: String, asHost: Boolean, roomLabel: String? = null) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            appViewModel.callManager.startOrJoinCall(room = room, asHost = asHost, customRoomLabel = roomLabel)
        } else {
            pendingCallArgs = Triple(room, asHost, roomLabel)
            callMicPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    LaunchedEffect(callState.errorMessage) {
        val err = callState.errorMessage ?: return@LaunchedEffect
        Toast.makeText(context, err, Toast.LENGTH_SHORT).show()
        appViewModel.callManager.clearError()
    }

    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route ?: "dashboard"

    fun navigateTo(route: String) {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        scope.launch { drawerState.close() }
        try {
            navController.navigate(route) {
                launchSingleTop = true
            }
        } catch (_: IllegalArgumentException) {
            navController.navigate("dashboard") {
                launchSingleTop = true
            }
        }
    }

    LaunchedEffect(session.pendingDeepLinkRoute) {
        val target = session.pendingDeepLinkRoute ?: return@LaunchedEffect
        try {
            navController.navigate(target) { launchSingleTop = true }
        } catch (_: IllegalArgumentException) {
            navController.navigate("dashboard") { launchSingleTop = true }
        }
        appViewModel.consumeDeepLink(null)
    }

    val drawerEntries = remember(user, session.classes) {
        buildList<DrawerEntry> {
            add(DrawerEntry.Header("Overview"))
            add(DrawerEntry.Item("dashboard", "Dashboard", Icons.Default.Dashboard))
            add(DrawerEntry.Item("timetable", "Class Timetable", Icons.Default.CalendarMonth))
            add(DrawerEntry.Item("chats", "Class Chats", Icons.Default.Chat))

            add(DrawerEntry.Header("Academics"))
            if (user.isStaff) {
                session.classes.forEach { cls ->
                    add(DrawerEntry.Item("class/${android.net.Uri.encode(cls)}", "Class $cls", Icons.Default.Groups))
                }
                add(DrawerEntry.Item("special-batches", "Special Batches", Icons.Default.Bolt))
            } else {
                val myClass = user.studentProfileObj()?.classLevel
                if (!myClass.isNullOrBlank()) {
                    add(DrawerEntry.Item("class/${android.net.Uri.encode(myClass)}", "My Class ($myClass)", Icons.Default.Groups))
                }
            }
            add(DrawerEntry.Item("lms", "LMS Center", Icons.Default.MenuBook))

            add(DrawerEntry.Header("Campus & Billing"))
            add(DrawerEntry.Item("fees", "Tuition Fees", Icons.Default.Payments))
            add(DrawerEntry.Item("biometric-gate", if (user.isStaff) "Gate Scanner" else "Gate Logs", Icons.Default.Fingerprint))

            if (user.isStaff) {
                add(DrawerEntry.Header("Administration"))
                add(DrawerEntry.Item("register", "Provision Users", Icons.Default.PersonAdd))
                if (user.isSuperAdmin) {
                    add(DrawerEntry.Item("automations", "Automations", Icons.Default.AutoMode))
                }
            }
        }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                drawerContainerColor = c.surface,
                modifier = Modifier.width(296.dp)
            ) {
                Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 10.dp)) {
                    // Brand header
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .border(1.dp, c.accent.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        ) {
                            Image(
                                painter = painterResource(
                                    id = if (c.isDark) R.drawable.ic_launcher_logo else R.drawable.ic_launcher_logo_light
                                ),
                                contentDescription = "EduStride",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(instDisplayName, style = MaterialTheme.typography.titleMedium, color = c.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(if (session.socketConnected) c.success else c.warning))
                                Spacer(Modifier.width(5.dp))
                                Text(
                                    if (session.socketConnected) "LIVE SYNC" else instTagline.uppercase(),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (session.socketConnected) c.success else c.textMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    letterSpacing = 0.6.sp
                                )
                            }
                        }
                    }

                    if (user.isPlatformAdmin) {
                        Spacer(Modifier.height(6.dp))
                        OutlinedButton(
                            onClick = {
                                scope.launch { drawerState.close() }
                                appViewModel.exitInstitution()
                            },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, c.accent.copy(alpha = 0.45f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Default.AdminPanelSettings, contentDescription = null, tint = c.accent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Platform Console", color = c.accent, fontWeight = FontWeight.Bold)
                        }
                    }

                    HorizontalDivider(color = c.border, modifier = Modifier.padding(vertical = 6.dp))

                    LazyColumn(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        items(drawerEntries) { entry ->
                            when (entry) {
                                is DrawerEntry.Header -> {
                                    Text(
                                        text = entry.title.uppercase(),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted,
                                        letterSpacing = 1.sp,
                                        modifier = Modifier.padding(start = 10.dp, top = 10.dp, bottom = 4.dp)
                                    )
                                }
                                is DrawerEntry.Item -> {
                                    val selected = currentRoute == entry.route ||
                                        (entry.route.startsWith("class/") && currentRoute == "class/{classLevel}" &&
                                            android.net.Uri.encode(backStackEntry?.arguments?.getString("classLevel").orEmpty()) == entry.route.removePrefix("class/")) ||
                                        (entry.route == "chats" && currentRoute.startsWith("chats"))

                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(13.dp))
                                            .background(if (selected) c.accentSoft else Color.Transparent)
                                            .border(
                                                width = if (selected) 1.dp else 0.dp,
                                                color = if (selected) c.accent.copy(alpha = 0.32f) else Color.Transparent,
                                                shape = RoundedCornerShape(13.dp)
                                            )
                                            .clickable { navigateTo(entry.route) }
                                            .padding(horizontal = 10.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        if (selected) {
                                            Box(
                                                Modifier
                                                    .width(3.5.dp)
                                                    .height(18.dp)
                                                    .clip(RoundedCornerShape(4.dp))
                                                    .background(c.accent)
                                            )
                                            Spacer(Modifier.width(9.dp))
                                        }
                                        Icon(
                                            entry.icon,
                                            contentDescription = null,
                                            tint = if (selected) c.accent else c.textMuted,
                                            modifier = Modifier.size(20.dp)
                                        )
                                        Spacer(Modifier.width(12.dp))
                                        Text(
                                            entry.label,
                                            style = MaterialTheme.typography.labelLarge,
                                            color = if (selected) c.accent else c.textSecondary,
                                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    HorizontalDivider(color = c.border, modifier = Modifier.padding(vertical = 8.dp))

                    ThemeTogglePill(isDark = session.isDarkMode, onToggle = { appViewModel.setDarkMode(it) })
                    Spacer(Modifier.height(8.dp))

                    // Sleek Profile Footer Card
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(c.surfaceElevated)
                            .border(1.dp, c.border, RoundedCornerShape(14.dp))
                            .clickable { scope.launch { drawerState.close() }; showProfileDialog = true }
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        UserAvatar(user.displayName(), user.profilePic, size = 36.dp, showOnlineRing = session.socketConnected)
                        Spacer(Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(user.displayName(), style = MaterialTheme.typography.titleSmall, color = c.textPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(user.role, style = MaterialTheme.typography.labelSmall, color = c.accent)
                        }
                        IconButton(
                            onClick = { scope.launch { drawerState.close() }; showProfileDialog = true },
                            modifier = Modifier.size(30.dp)
                        ) {
                            Icon(Icons.Default.Settings, contentDescription = "Settings", tint = c.textMuted, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    ) {
        Column(modifier = Modifier.fillMaxSize().background(c.canvas)) {
            if (user.isPlatformAdmin && !session.activeInstitutionId.isNullOrBlank()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(c.accentSoft)
                        .statusBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.AdminPanelSettings, contentDescription = null, tint = c.accent, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "Platform Mode • ${session.institution?.code.orEmpty()}",
                        style = MaterialTheme.typography.labelMedium,
                        color = c.textPrimary,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        "Exit",
                        style = MaterialTheme.typography.labelMedium,
                        color = c.accent,
                        fontWeight = FontWeight.Black,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { appViewModel.exitInstitution() }
                            .padding(horizontal = 8.dp, vertical = 2.dp)
                    )
                }
            }
            CompositionLocalProvider(LocalPlatformBannerActive provides inPlatformMode) {
            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                AmbientMeshBackdrop()
                NavHost(
                    navController = navController,
                    startDestination = "dashboard",
                enterTransition = { fadeIn(tween(190)) + slideInVertically(tween(190)) { it / 32 } },
                exitTransition = { fadeOut(tween(140)) },
                popEnterTransition = { fadeIn(tween(190)) },
                popExitTransition = { fadeOut(tween(140)) }
            ) {
                composable("dashboard") {
                    DashboardScreen(session = session, onNavigate = { navigateTo(it) })
                }
                composable(
                    route = "class/{classLevel}",
                    arguments = listOf(navArgument("classLevel") { type = NavType.StringType })
                ) { entry ->
                    val cls = entry.arguments?.getString("classLevel").orEmpty()
                    ClassRosterScreen(initialClassLevel = cls, session = session)
                }
                composable("special-batches") {
                    SpecialBatchesScreen(
                        session = session,
                        onOpenChatRoom = { room -> navigateTo("chats?room=${android.net.Uri.encode(room)}") }
                    )
                }
                composable("timetable") {
                    TimetableScreen(session = session)
                }
                composable("fees") {
                    FeeLedgerScreen(session = session)
                }
                composable("lms") {
                    LmsScreen(session = session)
                }
                composable("biometric-gate") {
                    BiometricGateScreen(session = session)
                }
                composable(
                    route = "chats?room={room}",
                    arguments = listOf(navArgument("room") { type = NavType.StringType; nullable = true; defaultValue = null })
                ) { entry ->
                    val room = entry.arguments?.getString("room")
                    Box(modifier = Modifier.fillMaxSize().padding(top = topOverlayPadding())) {
                        ClassChatScreen(
                            initialRoom = room,
                            session = session,
                            onStartOrJoinVoiceCall = { targetRoom, asHost, label ->
                                requestVoiceCall(targetRoom, asHost, label)
                            },
                            onToggleStudentCalls = { nextEnabled ->
                                scope.launch {
                                    appViewModel.setStudentCallsEnabled(nextEnabled)
                                        .onSuccess { enabled ->
                                            Toast.makeText(
                                                context,
                                                if (enabled) "Student voice calls ON" else "Student voice calls OFF",
                                                Toast.LENGTH_SHORT
                                            ).show()
                                        }
                                        .onFailure { err ->
                                            Toast.makeText(
                                                context,
                                                err.message ?: "Failed to update call setting",
                                                Toast.LENGTH_SHORT
                                            ).show()
                                        }
                                }
                            }
                        )
                    }
                }
                composable("register") {
                    Box(modifier = Modifier.fillMaxSize().padding(top = topOverlayPadding())) {
                        ProvisionScreen(session = session, appViewModel = appViewModel)
                    }
                }
                composable("automations") {
                    AutomationsScreen(session = session, appViewModel = appViewModel)
                }
            }

            // TRUE OVERLAY Floating "Campus Pulse" Island Header (zero hard clip line!)
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(
                        androidx.compose.ui.graphics.Brush.verticalGradient(
                            colorStops = arrayOf(
                                0.0f to c.canvas.copy(alpha = 0.96f),
                                0.68f to c.canvas.copy(alpha = 0.84f),
                                1.0f to Color.Transparent
                            )
                        )
                    )
                    .then(if (!inPlatformMode) Modifier.statusBarsPadding() else Modifier)
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                val title = when {
                    currentRoute == "dashboard" -> instDisplayName
                    currentRoute.startsWith("class/") -> "Class ${backStackEntry?.arguments?.getString("classLevel").orEmpty()}"
                    currentRoute == "special-batches" -> "Batches"
                    currentRoute == "timetable" -> "Timetable"
                    currentRoute == "fees" -> "Tuition Fees"
                    currentRoute == "lms" -> "LMS Center"
                    currentRoute == "biometric-gate" -> if (user.isStaff) "Gate Deck" else "Gate Logs"
                    currentRoute.startsWith("chats") -> "Class Chats"
                    currentRoute == "register" -> "Provision"
                    currentRoute == "automations" -> "Automations"
                    else -> "EduStride"
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    // Sculpted Architectural Squircle Menu Trigger (custom staggered bars)
                    Surface(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            scope.launch { drawerState.open() }
                        },
                        shape = RoundedCornerShape(14.dp),
                        color = c.surface.copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, c.borderStrong),
                        shadowElevation = if (c.isDark) 0.dp else 4.dp
                    ) {
                        Column(
                            modifier = Modifier.size(42.dp).padding(horizontal = 11.dp),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.Start
                        ) {
                            Box(Modifier.width(18.dp).height(2.2.dp).clip(CircleShape).background(c.textPrimary))
                            Spacer(Modifier.height(4.5.dp))
                            Box(Modifier.width(12.dp).height(2.2.dp).clip(CircleShape).background(c.accent))
                        }
                    }

                    // Center Interactive "Campus Pulse" Island -> Opens Command Spotlight
                    Surface(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            showSpotlight = true
                        },
                        shape = RoundedCornerShape(50),
                        color = if (c.isDark) Color(0xF50B1120) else c.surface.copy(alpha = 0.96f),
                        border = if (c.isDark) {
                            BorderStroke(
                                1.dp,
                                androidx.compose.ui.graphics.Brush.horizontalGradient(
                                    listOf(
                                        c.accent.copy(alpha = 0.65f),
                                        Color(0x34FFFFFF),
                                        c.accent.copy(alpha = 0.35f)
                                    )
                                )
                            )
                        } else {
                            BorderStroke(1.dp, c.borderStrong)
                        },
                        shadowElevation = if (c.isDark) 10.dp else 4.dp,
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 10.dp)
                            .height(42.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxSize().padding(horizontal = 13.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Box(
                                    Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(if (session.socketConnected) Color(0xFF10B981) else Color(0xFFF59E0B))
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    title,
                                    style = MaterialTheme.typography.titleSmall,
                                    color = if (c.isDark) Color.White else c.textPrimary,
                                    fontWeight = FontWeight.ExtraBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Icon(
                                Icons.Default.Search,
                                contentDescription = "Command Spotlight",
                                tint = if (c.isDark) c.accentSpec.primary400 else c.accent,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }

                    // Paired Glass Action Pill (Theme Toggle + Profile Avatar)
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = c.surface.copy(alpha = 0.95f),
                        border = BorderStroke(1.dp, c.borderStrong),
                        shadowElevation = if (c.isDark) 0.dp else 4.dp
                    ) {
                        Row(
                            modifier = Modifier.height(42.dp).padding(start = 4.dp, end = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .background(c.surfaceElevated)
                                    .clickable {
                                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        appViewModel.setDarkMode(!session.isDarkMode)
                                    },
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    if (session.isDarkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                                    contentDescription = "Toggle Theme",
                                    tint = if (session.isDarkMode) c.warning else c.accent,
                                    modifier = Modifier.size(17.dp)
                                )
                            }
                            Box(
                                modifier = Modifier.clickable {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    showProfileDialog = true
                                }
                            ) {
                                UserAvatar(user.displayName(), user.profilePic, size = 34.dp, showOnlineRing = session.socketConnected)
                            }
                        }
                    }
                }
            }

                // Signature Atelier Obsidian Expanding-Pill Floating Dock
                if (!currentRoute.startsWith("chats")) {
                    val quickTabs = listOf(
                        QuickTab("dashboard", "Home", Icons.Default.Dashboard),
                        QuickTab("timetable", "Schedule", Icons.Default.CalendarMonth),
                        QuickTab("chats", "Chats", Icons.Default.Chat),
                        QuickTab("lms", "LMS", Icons.Default.MenuBook),
                        QuickTab("fees", "Fees", Icons.Default.Payments)
                    )
                    val selectedTabIndex = quickTabs.indexOfFirst { tab ->
                        currentRoute == tab.route || (tab.route == "chats" && currentRoute.startsWith("chats"))
                    }

                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .background(
                                androidx.compose.ui.graphics.Brush.verticalGradient(
                                    colors = listOf(
                                        Color.Transparent,
                                        c.canvas.copy(alpha = 0.65f),
                                        c.canvas.copy(alpha = 0.94f)
                                    )
                                )
                            )
                            .navigationBarsPadding()
                            .padding(horizontal = 18.dp, vertical = 12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(32.dp),
                            color = if (c.isDark) Color(0xF50B101E) else c.surface.copy(alpha = 0.97f),
                            border = if (c.isDark) {
                                BorderStroke(
                                    1.dp,
                                    androidx.compose.ui.graphics.Brush.verticalGradient(
                                        listOf(
                                            Color(0x45FFFFFF),
                                            c.accent.copy(alpha = 0.25f),
                                            Color(0x14FFFFFF)
                                        )
                                    )
                                )
                            } else {
                                BorderStroke(1.dp, c.borderStrong)
                            },
                            shadowElevation = if (c.isDark) 18.dp else 8.dp
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(64.dp)
                                    .padding(horizontal = 8.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                quickTabs.forEachIndexed { idx, tab ->
                                    val isSelected = idx == selectedTabIndex
                                    val iconScale by animateFloatAsState(
                                        targetValue = if (isSelected) 1.08f else 0.96f,
                                        animationSpec = spring(dampingRatio = 0.55f, stiffness = 450f),
                                        label = "dockIcon$idx"
                                    )
                                    Box(
                                        modifier = Modifier
                                            .animateContentSize(
                                                animationSpec = spring(dampingRatio = 0.72f, stiffness = 420f)
                                            )
                                            .fillMaxHeight()
                                            .clip(RoundedCornerShape(24.dp))
                                            .then(
                                                if (isSelected) {
                                                    Modifier
                                                        .background(
                                                            androidx.compose.ui.graphics.Brush.horizontalGradient(
                                                                listOf(c.accentSpec.primary500, c.accentSpec.primary600)
                                                            )
                                                        )
                                                        .border(1.dp, Color(0x55FFFFFF), RoundedCornerShape(24.dp))
                                                } else {
                                                    Modifier.background(Color.Transparent)
                                                }
                                            )
                                            .clickable(
                                                interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
                                                indication = null
                                            ) { navigateTo(tab.route) }
                                            .padding(horizontal = if (isSelected) 16.dp else 13.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.Center
                                        ) {
                                            Icon(
                                                tab.icon,
                                                contentDescription = tab.label,
                                                tint = if (isSelected) Color.White else if (c.isDark) Color(0xFFB4C0D3) else c.textSecondary,
                                                modifier = Modifier.size(21.dp).scale(iconScale)
                                            )
                                            if (isSelected) {
                                                Spacer(Modifier.width(7.dp))
                                                Text(
                                                    tab.label,
                                                    style = MaterialTheme.typography.labelLarge,
                                                    color = Color.White,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    maxLines = 1
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Global Incoming Voice Call Banner (WebRTC Phase 2)
                IncomingVoiceCallBanner(
                    callInfo = if (!callState.isInCall) callState.incomingBanner else null,
                    onJoin = { info ->
                        appViewModel.callManager.dismissIncomingBanner()
                        val label = appViewModel.callManager.formatRoomLabel(info.room)
                        requestVoiceCall(info.room, asHost = false, roomLabel = label)
                        navigateTo("chats?room=${android.net.Uri.encode(info.room)}")
                    },
                    onDismiss = { appViewModel.callManager.dismissIncomingBanner() },
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = topOverlayPadding(), start = 12.dp, end = 12.dp)
                )

                // Minimized Floating Active Voice Call Pill on non-chat screens (ClassChat renders it in-flow with zero header overlap)
                if (!currentRoute.startsWith("chats")) {
                    FloatingActiveCallPill(
                        callState = callState,
                        onExpand = { appViewModel.callManager.setExpanded(true) },
                        onToggleMute = { appViewModel.callManager.toggleMute() },
                        onEndCall = { appViewModel.callManager.leaveOrEndCall(terminateForAll = false) },
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .navigationBarsPadding()
                            .padding(start = 18.dp, end = 18.dp, bottom = 92.dp)
                    )
                }

                // Floating In-App Live Notification Toast Banner
                androidx.compose.animation.AnimatedVisibility(
                    visible = session.activeBanner != null,
                    enter = fadeIn() + slideInVertically { -it },
                    exit = fadeOut() + slideOutVertically { -it },
                    modifier = Modifier.align(Alignment.TopCenter).padding(top = topOverlayPadding(), start = 12.dp, end = 12.dp)
                ) {
                    session.activeBanner?.let { banner ->
                        Surface(
                            onClick = {
                                appViewModel.dismissBanner()
                                navigateTo(banner.targetRoute)
                            },
                            shape = RoundedCornerShape(18.dp),
                            color = c.surface,
                            border = BorderStroke(1.2.dp, c.accent),
                            shadowElevation = 8.dp
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier.size(36.dp).clip(CircleShape).background(c.accentSoft),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.NotificationsActive, contentDescription = null, tint = c.accent, modifier = Modifier.size(18.dp))
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(banner.title, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text(banner.message, style = MaterialTheme.typography.bodySmall, color = c.textSecondary, maxLines = 2)
                                }
                                IconButton(onClick = { appViewModel.dismissBanner() }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Default.Close, contentDescription = "Dismiss", modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
            }
            }
        }

    if (showProfileDialog) {
        ProfileSettingsDialog(
            session = session,
            appViewModel = appViewModel,
            onDismiss = { showProfileDialog = false }
        )
    }

    if (showSpotlight) {
        SpotlightSearchOverlay(
            session = session,
            onNavigate = { navigateTo(it) },
            onToggleTheme = { appViewModel.setDarkMode(!session.isDarkMode) },
            onOpenProfile = { showProfileDialog = true },
            onDismiss = { showSpotlight = false }
        )
    }

    // Expanded Full-Screen Native WebRTC Voice Call Deck
    ActiveVoiceCallDeckDialog(
        callState = callState,
        selfName = user.displayName(),
        selfRole = user.role,
        selfProfilePic = user.profilePic,
        canEndForAll = callState.isHost || user.isStaff,
        onToggleMute = { appViewModel.callManager.toggleMute() },
        onToggleSpeaker = { appViewModel.callManager.toggleSpeaker() },
        onMinimize = { appViewModel.callManager.setExpanded(false) },
        onLeaveCall = { appViewModel.callManager.leaveOrEndCall(terminateForAll = false) },
        onEndForEveryone = { appViewModel.callManager.leaveOrEndCall(terminateForAll = true) }
    )

    if (session.showUpdateSheet && session.availableUpdate != null) {
        AppUpdateSheet(
            updateInfo = session.availableUpdate!!,
            isDownloading = session.isDownloadingUpdate,
            progress = session.updateProgress,
            downloadedApk = session.downloadedUpdateFile,
            errorMsg = session.updateError,
            onStartDownload = { appViewModel.startUpdateDownload() },
            onInstallReadyApk = { appViewModel.installDownloadedApk(it) },
            onClearError = { appViewModel.clearUpdateError() },
            onDismiss = { appViewModel.dismissUpdateSheet() }
        )
    }
}
