package com.edustride.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Login
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.PlatformInstitutionDto
import com.edustride.app.data.model.PlatformOverviewDto
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import kotlinx.coroutines.launch

@Composable
fun PlatformAdminScreen(
    session: AppSessionState,
    appViewModel: AppViewModel,
    onOpenProfile: () -> Unit = {}
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()

    var overview by remember { mutableStateOf<PlatformOverviewDto?>(null) }
    var institutions by remember { mutableStateOf<List<PlatformInstitutionDto>>(emptyList()) }
    var isLoading by remember { mutableStateOf(true) }
    var search by remember { mutableStateOf("") }
    var banner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    var showCreateDialog by remember { mutableStateOf(false) }
    var editTarget by remember { mutableStateOf<PlatformInstitutionDto?>(null) }
    var resetTarget by remember { mutableStateOf<PlatformInstitutionDto?>(null) }
    var deleteTarget by remember { mutableStateOf<PlatformInstitutionDto?>(null) }

    fun loadAll() {
        scope.launch {
            isLoading = true
            safeApiCall { api.getPlatformOverview() }
                .onSuccess { overview = it.data }
                .onFailure { banner = false to (it.message ?: "Failed to load overview") }
            safeApiCall { api.getPlatformInstitutions() }
                .onSuccess { institutions = it.data ?: emptyList() }
                .onFailure { banner = false to (it.message ?: "Failed to load institutions") }
            isLoading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    val filtered = remember(institutions, search) {
        val q = search.trim().lowercase()
        if (q.isEmpty()) institutions
        else institutions.filter {
            it.name.lowercase().contains(q) ||
                it.code.lowercase().contains(q) ||
                it.superAdminEmail.lowercase().contains(q) ||
                it.plan.lowercase().contains(q)
        }
    }

    Scaffold(
        containerColor = c.canvas,
        contentWindowInsets = WindowInsets.navigationBars,
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = { showCreateDialog = true },
                containerColor = c.accent,
                contentColor = Color.White,
                icon = { Icon(Icons.Default.AddBusiness, contentDescription = null) },
                text = { Text("New Campus", fontWeight = FontWeight.Bold) }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            // Top bar (owns status bar padding cleanly once)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(c.surface)
                    .statusBarsPadding()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(c.accentSoft)
                        .border(1.dp, c.accent.copy(alpha = 0.35f), RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.AdminPanelSettings, contentDescription = null, tint = c.accent, modifier = Modifier.size(20.dp))
                }
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("EduStride Platform", style = MaterialTheme.typography.titleMedium, color = c.textPrimary, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(session.user?.email.orEmpty(), style = MaterialTheme.typography.labelSmall, color = c.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(onClick = { loadAll() }, enabled = !isLoading) {
                    Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = c.textSecondary)
                }
                IconButton(onClick = onOpenProfile) {
                    Icon(Icons.Default.Settings, contentDescription = "Settings", tint = c.textSecondary)
                }
                IconButton(onClick = { appViewModel.logout() }) {
                    Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Sign out", tint = c.danger)
                }
            }
            HorizontalDivider(color = c.border)

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (banner != null) {
                    item {
                        val (ok, msg) = banner!!
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (ok) c.successBg else c.dangerBg)
                                .border(1.dp, (if (ok) c.success else c.danger).copy(alpha = 0.3f), RoundedCornerShape(14.dp))
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(msg, style = MaterialTheme.typography.bodySmall, color = if (ok) c.success else c.danger, modifier = Modifier.weight(1f))
                            IconButton(onClick = { banner = null }, modifier = Modifier.size(24.dp)) {
                                Icon(Icons.Default.Close, contentDescription = null, tint = c.textMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }

                // KPI Cards
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        KpiCard(
                            title = "Institutions",
                            value = (overview?.totalInstitutions ?: institutions.size).toString(),
                            icon = Icons.Default.Apartment,
                            tint = c.accent,
                            modifier = Modifier.weight(1f)
                        )
                        KpiCard(
                            title = "Students",
                            value = (overview?.totalStudents ?: 0).toString(),
                            icon = Icons.Default.School,
                            tint = c.success,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        KpiCard(
                            title = "Teachers",
                            value = (overview?.totalTeachers ?: 0).toString(),
                            icon = Icons.Default.Groups,
                            tint = c.warning,
                            modifier = Modifier.weight(1f)
                        )
                        KpiCard(
                            title = "Devices",
                            value = (overview?.totalDevices ?: 0).toString(),
                            icon = Icons.Default.Fingerprint,
                            tint = c.info,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                item {
                    SearchInputBar(
                        query = search,
                        onQueryChange = { search = it },
                        placeholder = "Search campuses by name, code, or admin..."
                    )
                }

                if (isLoading) {
                    item { LinearProgressIndicator(modifier = Modifier.fillMaxWidth()) }
                }

                if (!isLoading && filtered.isEmpty()) {
                    item {
                        EmptyStateCard(
                            icon = Icons.Default.Apartment,
                            title = if (search.isBlank()) "No Institutions Yet" else "No Matching Campuses",
                            subtitle = if (search.isBlank()) "Tap 'New Campus' to provision your first institution." else "Try a different name, code, or admin email.",
                            actionLabel = if (search.isBlank()) "New Campus" else "Clear Search",
                            onAction = {
                                if (search.isBlank()) showCreateDialog = true else search = ""
                            }
                        )
                    }
                }

                items(filtered, key = { it.id }) { inst ->
                    val isActive = inst.status.equals("Active", ignoreCase = true)
                    EduCard(contentPadding = 16.dp, cornerRadius = 20.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(13.dp))
                                    .background(c.accentSoft)
                                    .border(1.dp, c.accent.copy(alpha = 0.3f), RoundedCornerShape(13.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    inst.code.take(2),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Black,
                                    color = c.accent
                                )
                            }
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(inst.name, style = MaterialTheme.typography.titleMedium, color = c.textPrimary, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${inst.code} • ${inst.plan} • ${inst.settings.feeBillingMode}", style = MaterialTheme.typography.labelSmall, color = c.textMuted)
                            }
                            StatusPill(
                                text = inst.status,
                                textColor = if (isActive) c.success else c.danger,
                                bgColor = if (isActive) c.successBg else c.dangerBg,
                                leadingDot = true
                            )
                        }

                        Spacer(Modifier.height(12.dp))

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MiniStat("Students", "${inst.stats.studentCount}/${inst.limits.maxStudents}", Modifier.weight(1f))
                            MiniStat("Teachers", "${inst.stats.teacherCount}/${inst.limits.maxTeachers}", Modifier.weight(1f))
                            MiniStat("Devices", "${inst.stats.deviceCount}/${inst.limits.maxDevices}", Modifier.weight(1f))
                        }

                        if (inst.superAdminEmail.isNotBlank()) {
                            Spacer(Modifier.height(8.dp))
                            Text("Admin: ${inst.superAdminEmail}", style = MaterialTheme.typography.bodySmall, color = c.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }

                        Spacer(Modifier.height(12.dp))

                        Button(
                            onClick = { appViewModel.enterInstitution(inst.toInstitutionDto()) },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Login, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Enter Campus", maxLines = 1, softWrap = false, fontWeight = FontWeight.Bold)
                        }

                        Spacer(Modifier.height(8.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedIconButton(
                                onClick = { editTarget = inst },
                                border = BorderStroke(1.dp, c.borderStrong),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(Icons.Default.Edit, contentDescription = "Edit institution", tint = c.textSecondary, modifier = Modifier.size(18.dp))
                            }
                            OutlinedIconButton(
                                onClick = {
                                    scope.launch {
                                        val nextStatus = if (isActive) "Suspended" else "Active"
                                        safeApiCall { api.updatePlatformInstitution(inst.id, mapOf("status" to nextStatus)) }
                                            .onSuccess {
                                                banner = true to "${inst.name} is now $nextStatus."
                                                loadAll()
                                            }
                                            .onFailure { banner = false to (it.message ?: "Failed to update status") }
                                    }
                                },
                                border = BorderStroke(1.dp, (if (isActive) c.warning else c.success).copy(alpha = 0.5f)),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(
                                    if (isActive) Icons.Default.PauseCircle else Icons.Default.PlayCircle,
                                    contentDescription = if (isActive) "Suspend" else "Activate",
                                    tint = if (isActive) c.warning else c.success,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                            OutlinedIconButton(
                                onClick = { resetTarget = inst },
                                border = BorderStroke(1.dp, c.info.copy(alpha = 0.45f)),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(Icons.Default.Key, contentDescription = "Reset Admin Password", tint = c.info, modifier = Modifier.size(18.dp))
                            }
                            OutlinedIconButton(
                                onClick = { deleteTarget = inst },
                                border = BorderStroke(1.dp, c.danger.copy(alpha = 0.45f)),
                                modifier = Modifier.size(40.dp)
                            ) {
                                Icon(Icons.Default.DeleteOutline, contentDescription = "Delete institution", tint = c.danger, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreateDialog) {
        var code by remember { mutableStateOf("") }
        var name by remember { mutableStateOf("") }
        var tagline by remember { mutableStateOf("Institutional Intranet Portal") }
        var adminEmail by remember { mutableStateOf("") }
        var adminPassword by remember { mutableStateOf("") }
        var starterClasses by remember { mutableStateOf("IX, X, XI, XII") }
        var createErr by remember { mutableStateOf<String?>(null) }
        var saving by remember { mutableStateOf(false) }

        val validCode = code.length in 2..24 && code.first().isLetterOrDigit()

        AlertDialog(
            onDismissRequest = { if (!saving) showCreateDialog = false },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Provision New Institution", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!createErr.isNullOrBlank()) {
                        Text(createErr!!, color = c.danger, style = MaterialTheme.typography.bodySmall)
                    }
                    OutlinedTextField(
                        value = code,
                        onValueChange = { code = it.uppercase().filter { ch -> ch.isLetterOrDigit() || ch == '_' || ch == '-' }.take(24) },
                        label = { Text("Code (e.g. ALPHA)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Institution Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = tagline, onValueChange = { tagline = it }, label = { Text("Tagline") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = starterClasses, onValueChange = { starterClasses = it }, label = { Text("Starter Classes (comma-sep)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    HorizontalDivider(color = c.border)
                    OutlinedTextField(value = adminEmail, onValueChange = { adminEmail = it }, label = { Text("Initial SuperAdmin Email") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = adminPassword,
                        onValueChange = { adminPassword = it },
                        label = { Text("Initial SuperAdmin Password") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !saving && validCode && name.isNotBlank() && adminEmail.contains("@") && adminPassword.trim().length >= 6,
                    onClick = {
                        scope.launch {
                            saving = true
                            createErr = null
                            val classes = starterClasses.split(",").map { it.trim().uppercase() }.filter { it.isNotEmpty() }
                            val body = mapOf(
                                "code" to code.trim().uppercase(),
                                "name" to name.trim(),
                                "tagline" to tagline.trim(),
                                "admin_email" to adminEmail.trim(),
                                "admin_password" to adminPassword,
                                "starter_classes" to classes
                            )
                            safeApiCall { api.createPlatformInstitution(body) }
                                .onSuccess {
                                    showCreateDialog = false
                                    banner = true to (it.message ?: "Institution provisioned.")
                                    loadAll()
                                }
                                .onFailure { createErr = it.message ?: "Failed to create institution." }
                            saving = false
                        }
                    }
                ) { Text(if (saving) "Creating..." else "Create") }
            },
            dismissButton = {
                TextButton(enabled = !saving, onClick = { showCreateDialog = false }) { Text("Cancel", color = c.textMuted) }
            }
        )
    }

    if (editTarget != null) {
        val target = editTarget!!
        var name by remember(target.id) { mutableStateOf(target.name) }
        var tagline by remember(target.id) { mutableStateOf(target.tagline) }
        var plan by remember(target.id) { mutableStateOf(target.plan) }
        var billingMode by remember(target.id) { mutableStateOf(target.settings.feeBillingMode) }
        var editErr by remember { mutableStateOf<String?>(null) }
        var saving by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { if (!saving) editTarget = null },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Edit ${target.code}", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!editErr.isNullOrBlank()) {
                        Text(editErr!!, color = c.danger, style = MaterialTheme.typography.bodySmall)
                    }
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Institution Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = tagline, onValueChange = { tagline = it }, label = { Text("Tagline") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Text("Plan", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                    FilterChipRow(items = listOf("Free", "Pro", "Enterprise"), selected = plan, onSelect = { plan = it })
                    Text("Billing Mode", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                    FilterChipRow(items = listOf("prepaid", "postpaid"), selected = billingMode, onSelect = { billingMode = it }, labelMapper = { it.replaceFirstChar(Char::uppercase) })
                }
            },
            confirmButton = {
                Button(
                    enabled = !saving && name.isNotBlank(),
                    onClick = {
                        scope.launch {
                            saving = true
                            editErr = null
                            val body = mapOf(
                                "name" to name.trim(),
                                "tagline" to tagline.trim(),
                                "plan" to plan,
                                "settings" to mapOf("fee_billing_mode" to billingMode)
                            )
                            safeApiCall { api.updatePlatformInstitution(target.id, body) }
                                .onSuccess {
                                    editTarget = null
                                    banner = true to "Updated ${name.trim()}."
                                    loadAll()
                                }
                                .onFailure { editErr = it.message ?: "Failed to update institution." }
                            saving = false
                        }
                    }
                ) { Text(if (saving) "Saving..." else "Save") }
            },
            dismissButton = {
                TextButton(enabled = !saving, onClick = { editTarget = null }) { Text("Cancel", color = c.textMuted) }
            }
        )
    }

    if (resetTarget != null) {
        val target = resetTarget!!
        var newPwd by remember { mutableStateOf("") }
        var resetErr by remember { mutableStateOf<String?>(null) }
        var resetting by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { if (!resetting) resetTarget = null },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Reset Admin Password", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Reset password for ${target.superAdminEmail.ifBlank { target.code }} (${target.name}).",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textSecondary
                    )
                    if (!resetErr.isNullOrBlank()) {
                        Text(resetErr!!, color = c.danger, style = MaterialTheme.typography.bodySmall)
                    }
                    OutlinedTextField(
                        value = newPwd,
                        onValueChange = { newPwd = it },
                        label = { Text("New Password (min 6 chars)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !resetting && newPwd.trim().length >= 6,
                    onClick = {
                        scope.launch {
                            resetting = true
                            resetErr = null
                            safeApiCall { api.resetInstitutionAdminPassword(target.id, mapOf("new_password" to newPwd)) }
                                .onSuccess {
                                    resetTarget = null
                                    banner = true to (it.message ?: "Admin password reset.")
                                }
                                .onFailure { resetErr = it.message ?: "Password reset failed." }
                            resetting = false
                        }
                    }
                ) { Text(if (resetting) "Resetting..." else "Reset") }
            },
            dismissButton = {
                TextButton(enabled = !resetting, onClick = { resetTarget = null }) { Text("Cancel", color = c.textMuted) }
            }
        )
    }

    if (deleteTarget != null) {
        val target = deleteTarget!!
        var confirmCode by remember(target.id) { mutableStateOf("") }
        var delErr by remember { mutableStateOf<String?>(null) }
        var deleting by remember { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { if (!deleting) deleteTarget = null },
            containerColor = c.surface,
            shape = RoundedCornerShape(22.dp),
            title = { Text("Delete Institution", color = c.danger, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Permanently delete ${target.name} and ALL its students, teachers, attendance, fee ledgers, devices, and chats. Type ${target.code} to confirm:",
                        style = MaterialTheme.typography.bodySmall,
                        color = c.textSecondary
                    )
                    if (!delErr.isNullOrBlank()) {
                        Text(delErr!!, color = c.danger, style = MaterialTheme.typography.bodySmall)
                    }
                    OutlinedTextField(
                        value = confirmCode,
                        onValueChange = { confirmCode = it.uppercase().trim() },
                        label = { Text(target.code) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !deleting && confirmCode == target.code,
                    colors = ButtonDefaults.buttonColors(containerColor = c.danger, contentColor = Color.White),
                    onClick = {
                        scope.launch {
                            deleting = true
                            delErr = null
                            safeApiCall { api.deletePlatformInstitution(target.id, confirmCode) }
                                .onSuccess {
                                    deleteTarget = null
                                    banner = true to (it.message ?: "Institution deleted.")
                                    loadAll()
                                }
                                .onFailure { delErr = it.message ?: "Delete failed." }
                            deleting = false
                        }
                    }
                ) { Text(if (deleting) "Deleting..." else "Delete Forever") }
            },
            dismissButton = {
                TextButton(enabled = !deleting, onClick = { deleteTarget = null }) { Text("Cancel", color = c.textMuted) }
            }
        )
    }
}

@Composable
private fun MiniStat(label: String, value: String, modifier: Modifier = Modifier) {
    val c = LocalEduColors.current
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(c.surfaceElevated)
            .border(1.dp, c.border, RoundedCornerShape(12.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp)
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = c.textMuted)
        Text(value, style = MaterialTheme.typography.labelLarge, color = c.textPrimary, fontWeight = FontWeight.Bold)
    }
}
