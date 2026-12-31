package com.edustride.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.StudentDto
import com.edustride.app.data.model.UserDto
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.AppViewModel
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch
import java.security.SecureRandom

@Composable
fun ProvisionScreen(
    session: AppSessionState,
    appViewModel: AppViewModel,
    onBackToLogin: (() -> Unit)? = null
) {
    val c = LocalEduColors.current
    val api = EduStrideApp.instance.apiClient.api
    val scope = rememberCoroutineScope()
    val user = session.user
    val isRootBootstrap = user == null && !session.systemInitialized

    if (user == null && session.systemInitialized) {
        Box(modifier = Modifier.fillMaxSize().padding(20.dp), contentAlignment = Alignment.Center) {
            EmptyStateCard(
                icon = Icons.Default.Lock,
                title = "Self-Registration Disabled",
                subtitle = "This EduStride campus is already initialized. Sign in with an admin or teacher account.",
                actionLabel = "Back to Login",
                onAction = onBackToLogin
            )
        }
        return
    }

    if (user != null && !user.isStaff) {
        Box(modifier = Modifier.fillMaxSize().padding(20.dp), contentAlignment = Alignment.Center) {
            EmptyStateCard(
                icon = Icons.Default.AdminPanelSettings,
                title = "Staff Access Required",
                subtitle = "Only SuperAdmin and Teacher accounts can provision users."
            )
        }
        return
    }

    val isSuperAdmin = user?.isSuperAdmin == true
    val tabs = remember(isRootBootstrap, isSuperAdmin) {
        if (isRootBootstrap) listOf("Root Setup")
        else if (isSuperAdmin) listOf("Provision", "Teachers", "Students", "Classes")
        else listOf("Provision", "Students")
    }
    var selectedTab by remember { mutableIntStateOf(0) }

    var teachers by remember { mutableStateOf<List<UserDto>>(emptyList()) }
    var studentAccounts by remember { mutableStateOf<List<UserDto>>(emptyList()) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var isLoadingLists by remember { mutableStateOf(false) }

    // Provision form state
    var role by remember { mutableStateOf(if (isRootBootstrap) "PlatformAdmin" else "Student") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPwd by remember { mutableStateOf(false) }
    var selectedClass by remember { mutableStateOf(session.classes.firstOrNull() ?: "VII") }
    var rollNumber by remember { mutableStateOf("") }
    var selectedStudentId by remember { mutableStateOf("") }
    var classStudents by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var submitting by remember { mutableStateOf(false) }

    // Filters
    var teacherSearch by remember { mutableStateOf("") }
    var studentSearch by remember { mutableStateOf("") }
    var studentClassFilter by remember { mutableStateOf("ALL") }

    // Classes management state
    var newClassName by remember { mutableStateOf("") }
    var renameTarget by remember { mutableStateOf<String?>(null) }
    var renameValue by remember { mutableStateOf("") }

    // Modals
    var resetTarget by remember { mutableStateOf<UserDto?>(null) }
    var editEmailTarget by remember { mutableStateOf<UserDto?>(null) }
    var deleteTeacherTarget by remember { mutableStateOf<UserDto?>(null) }
    var deleteStudentTarget by remember { mutableStateOf<UserDto?>(null) }
    var deleteClassTarget by remember { mutableStateOf<String?>(null) }

    fun loadAccounts() {
        if (isRootBootstrap) return
        scope.launch {
            isLoadingLists = true
            if (isSuperAdmin) {
                safeApiCall { api.getTeachers() }.onSuccess { teachers = it.data ?: emptyList() }
            }
            safeApiCall { api.getStudentAccounts() }.onSuccess { studentAccounts = it.data ?: emptyList() }
            appViewModel.refreshClasses()
            isLoadingLists = false
        }
    }

    LaunchedEffect(user?.id) { loadAccounts() }
    LaunchedEffect(role, selectedClass, isRootBootstrap) {
        if (!isRootBootstrap && role == "Student" && selectedClass.isNotBlank()) {
            selectedStudentId = ""
            safeApiCall { api.getStudents(classLevel = selectedClass, limit = 500) }
                .onSuccess { classStudents = it.data ?: emptyList() }
        }
    }
    LaunchedEffect(session.classes) {
        if (selectedClass !in session.classes && session.classes.isNotEmpty()) {
            selectedClass = session.classes.first()
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        if (isRootBootstrap && onBackToLogin != null) {
            Row(
                modifier = Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onBackToLogin) {
                    Icon(Icons.Default.ArrowBack, contentDescription = "Back", tint = c.textPrimary)
                }
                Text("Initialize EduStride", style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
            }
        }

        if (tabs.size > 1) {
            ScrollableTabRow(
                selectedTabIndex = selectedTab.coerceIn(0, tabs.lastIndex),
                containerColor = c.surface,
                contentColor = MaterialTheme.colorScheme.primary,
                edgePadding = 16.dp
            ) {
                tabs.forEachIndexed { idx, label ->
                    Tab(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx; feedback = null },
                        text = { Text(label, fontWeight = if (selectedTab == idx) FontWeight.Bold else FontWeight.Medium) }
                    )
                }
            }
        }

        feedback?.let { (isOk, msg) ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (isOk) c.successBg else c.dangerBg)
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    if (isOk) Icons.Default.CheckCircle else Icons.Default.ErrorOutline,
                    contentDescription = null,
                    tint = if (isOk) c.success else c.danger,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(msg, style = MaterialTheme.typography.bodySmall, color = if (isOk) c.success else c.danger, modifier = Modifier.weight(1f))
                IconButton(onClick = { feedback = null }, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = c.textMuted, modifier = Modifier.size(16.dp))
                }
            }
        }

        val currentTabName = tabs.getOrElse(selectedTab) { "Provision" }

        when (currentTabName) {
            "Root Setup", "Provision" -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 104.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    item {
                        EduCard {
                            Text(
                                if (isRootBootstrap) "Create Platform Owner" else "Provision User Account",
                                style = MaterialTheme.typography.titleLarge,
                                color = c.textPrimary
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                if (isRootBootstrap)
                                    "First-time setup: create the primary PlatformAdmin login for this EduStride instance."
                                else
                                    "Create login credentials for Teachers or bind a login to an existing Student profile.",
                                style = MaterialTheme.typography.bodySmall,
                                color = c.textMuted
                            )
                            Spacer(Modifier.height(14.dp))

                            if (!isRootBootstrap) {
                                Text("Account Role", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                                Spacer(Modifier.height(6.dp))
                                val allowedRoles = if (isSuperAdmin) listOf("Student", "Teacher") else listOf("Student")
                                FilterChipRow(items = allowedRoles, selected = role, onSelect = { role = it })
                                Spacer(Modifier.height(12.dp))
                            }

                            OutlinedTextField(
                                value = email,
                                onValueChange = { email = it },
                                label = { Text("Login Email") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(Modifier.height(10.dp))

                            OutlinedTextField(
                                value = password,
                                onValueChange = { password = it },
                                label = { Text("Password (min 6 chars)") },
                                singleLine = true,
                                visualTransformation = if (showPwd) VisualTransformation.None else PasswordVisualTransformation(),
                                trailingIcon = {
                                    IconButton(onClick = { showPwd = !showPwd }) {
                                        Icon(if (showPwd) Icons.Default.VisibilityOff else Icons.Default.Visibility, contentDescription = null)
                                    }
                                },
                                modifier = Modifier.fillMaxWidth()
                            )

                            // Password strength indicator
                            val strength = remember(password) { computePasswordStrength(password) }
                            if (password.isNotEmpty()) {
                                Spacer(Modifier.height(6.dp))
                                LinearProgressIndicator(
                                    progress = strength / 5f,
                                    color = when {
                                        strength <= 2 -> c.danger
                                        strength == 3 -> c.warning
                                        else -> c.success
                                    },
                                    trackColor = c.surfaceMuted,
                                    modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp))
                                )
                            }

                            if (role == "Student" && !isRootBootstrap) {
                                Spacer(Modifier.height(12.dp))
                                Text("Bind to Student Class", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                                Spacer(Modifier.height(6.dp))
                                FilterChipRow(
                                    items = session.classes,
                                    selected = selectedClass,
                                    onSelect = { selectedClass = it },
                                    labelMapper = { "Class $it" }
                                )
                                val linkedIds = remember(studentAccounts) {
                                    studentAccounts.map { it.studentProfileId() }.filter { it.isNotBlank() }.toSet()
                                }
                                val unlinkedStudents = remember(classStudents, linkedIds) {
                                    classStudents.filter { it.id !in linkedIds }
                                }
                                if (unlinkedStudents.isNotEmpty()) {
                                    Spacer(Modifier.height(10.dp))
                                    Text("Select Unlinked Student (${unlinkedStudents.size})", style = MaterialTheme.typography.labelMedium, color = c.textSecondary)
                                    Spacer(Modifier.height(6.dp))
                                    FilterChipRow(
                                        items = listOf("") + unlinkedStudents.map { it.id },
                                        selected = selectedStudentId,
                                        onSelect = { chosenId ->
                                            selectedStudentId = chosenId
                                            val matched = unlinkedStudents.firstOrNull { it.id == chosenId }
                                            if (matched != null) rollNumber = matched.rollNumber
                                        },
                                        labelMapper = { sid ->
                                            if (sid.isBlank()) "Enter Roll Manually"
                                            else {
                                                val st = unlinkedStudents.firstOrNull { it.id == sid }
                                                if (st != null) "#${st.rollNumber} ${st.name}" else sid
                                            }
                                        }
                                    )
                                }
                                if (selectedStudentId.isBlank()) {
                                    Spacer(Modifier.height(10.dp))
                                    OutlinedTextField(
                                        value = rollNumber,
                                        onValueChange = { rollNumber = it },
                                        label = { Text("Student Roll Number (e.g. 01)") },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }

                            Spacer(Modifier.height(16.dp))
                            Button(
                                onClick = {
                                    scope.launch {
                                        submitting = true
                                        feedback = null
                                        val res = appViewModel.register(
                                            email = email,
                                            password = password,
                                            role = if (isRootBootstrap) "PlatformAdmin" else role,
                                            classLevel = selectedClass,
                                            rollNumber = rollNumber,
                                            studentId = selectedStudentId.ifBlank { null },
                                            autoLoginIfRoot = isRootBootstrap
                                        )
                                        res.onSuccess {
                                            feedback = true to "Account created for ${it.email} (${it.role})"
                                            email = ""
                                            password = ""
                                            rollNumber = ""
                                            selectedStudentId = ""
                                            loadAccounts()
                                        }.onFailure {
                                            feedback = false to (it.message ?: "Failed to create account")
                                        }
                                        submitting = false
                                    }
                                },
                                enabled = !submitting && email.isNotBlank() && password.length >= 6,
                                modifier = Modifier.fillMaxWidth().height(48.dp)
                            ) {
                                if (submitting) {
                                    CircularProgressIndicator(modifier = Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp)
                                } else {
                                    Icon(Icons.Default.PersonAdd, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text(if (isRootBootstrap) "Create Platform Owner" else "Create Account")
                                }
                            }
                        }
                    }

                    if (!isRootBootstrap) {
                        item {
                            EduCard {
                                Text("Campus Provisioning Summary", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                                Spacer(Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    KpiCard("Classes", session.classes.size.toString(), icon = Icons.Default.Class, tint = c.accent, modifier = Modifier.weight(1f))
                                    if (isSuperAdmin) {
                                        KpiCard("Teachers", teachers.size.toString(), icon = Icons.Default.School, tint = c.info, modifier = Modifier.weight(1f))
                                    }
                                    KpiCard("Student Logins", studentAccounts.size.toString(), icon = Icons.Default.People, tint = c.success, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
            }

            "Teachers" -> {
                val filtered = teachers.filter {
                    teacherSearch.isBlank() || it.email.contains(teacherSearch, ignoreCase = true)
                }
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 104.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        SearchInputBar(teacherSearch, { teacherSearch = it }, "Search teachers by email...")
                    }
                    if (isLoadingLists) {
                        item { LinearProgressIndicator(modifier = Modifier.fillMaxWidth()) }
                    }
                    if (filtered.isEmpty() && !isLoadingLists) {
                        item {
                            EmptyStateCard(Icons.Default.School, "No Teachers Found", "Provision a teacher account from the Provision tab.")
                        }
                    }
                    items(filtered, key = { it.id }) { t ->
                        EduCard(contentPadding = 14.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                UserAvatar(t.displayName(), t.profilePic, size = 42.dp)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(t.email, style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text("Joined ${IstTime.formatDisplayDate(t.createdAt)}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                                }
                                IconButton(onClick = { resetTarget = t }) {
                                    Icon(Icons.Default.Key, contentDescription = "Reset Password", tint = c.warning)
                                }
                                IconButton(onClick = { deleteTeacherTarget = t }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger)
                                }
                            }
                        }
                    }
                }
            }

            "Students" -> {
                val classFilterList = listOf("ALL") + session.classes + listOf("UNASSIGNED")
                val filtered = studentAccounts.filter { acc ->
                    val sp = acc.studentProfileObj()
                    val matchesClass = when (studentClassFilter) {
                        "ALL" -> true
                        "UNASSIGNED" -> sp == null
                        else -> sp?.classLevel.equals(studentClassFilter, ignoreCase = true)
                    }
                    val q = studentSearch.trim()
                    val matchesSearch = q.isEmpty() ||
                        acc.email.contains(q, ignoreCase = true) ||
                        (sp?.name?.contains(q, ignoreCase = true) == true) ||
                        (sp?.rollNumber?.contains(q, ignoreCase = true) == true)
                    matchesClass && matchesSearch
                }
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 104.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        SearchInputBar(studentSearch, { studentSearch = it }, "Search by name, roll, or email...")
                        Spacer(Modifier.height(8.dp))
                        FilterChipRow(
                            items = classFilterList,
                            selected = studentClassFilter,
                            onSelect = { studentClassFilter = it },
                            labelMapper = { if (it == "ALL") "All" else if (it == "UNASSIGNED") "Unassigned" else "Class $it" }
                        )
                    }
                    if (filtered.isEmpty() && !isLoadingLists) {
                        item { EmptyStateCard(Icons.Default.People, "No Student Logins", "No accounts match the active filter.") }
                    }
                    items(filtered, key = { it.id }) { acc ->
                        val sp = acc.studentProfileObj()
                        EduCard(contentPadding = 14.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                UserAvatar(sp?.name ?: acc.email, acc.profilePic, size = 40.dp)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(sp?.name ?: "Unlinked Account", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text(acc.email, style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                                    if (sp != null) {
                                        Spacer(Modifier.height(4.dp))
                                        StatusPill(
                                            "Class ${sp.classLevel} • Roll ${sp.rollNumber}",
                                            c.accent,
                                            c.accentSoft
                                        )
                                    }
                                }
                                IconButton(onClick = { editEmailTarget = acc }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Edit Email", tint = c.info)
                                }
                                IconButton(onClick = { resetTarget = acc }) {
                                    Icon(Icons.Default.Key, contentDescription = "Reset Password", tint = c.warning)
                                }
                                IconButton(onClick = { deleteStudentTarget = acc }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Revoke Login", tint = c.danger)
                                }
                            }
                        }
                    }
                }
            }

            "Classes" -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 104.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    item {
                        EduCard {
                            Text("Add New Class Level", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Spacer(Modifier.height(8.dp))
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = newClassName,
                                    onValueChange = { newClassName = it },
                                    label = { Text("Class Name (e.g. X SCIENCE)") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                Spacer(Modifier.width(8.dp))
                                Button(
                                    onClick = {
                                        scope.launch {
                                            safeApiCall("Failed to add class") {
                                                api.createClass(mapOf("name" to newClassName.trim()))
                                            }.onSuccess {
                                                newClassName = ""
                                                appViewModel.refreshClasses()
                                                feedback = true to "Class ${it.data} created"
                                            }.onFailure { feedback = false to (it.message ?: "Error") }
                                        }
                                    },
                                    enabled = newClassName.isNotBlank()
                                ) { Text("Add") }
                            }
                        }
                    }
                    itemsIndexed(session.classes, key = { _, cls -> cls }) { index, cls ->
                        EduCard(contentPadding = 12.dp) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                StatusPill("#${index + 1}", c.accent, c.accentSoft)
                                Spacer(Modifier.width(12.dp))
                                Text("Class $cls", style = MaterialTheme.typography.titleMedium, color = c.textPrimary, modifier = Modifier.weight(1f))
                                IconButton(
                                    enabled = index > 0,
                                    onClick = {
                                        val reordered = session.classes.toMutableList()
                                        reordered.removeAt(index)
                                        reordered.add(index - 1, cls)
                                        scope.launch {
                                            safeApiCall { api.reorderClasses(mapOf("order" to reordered)) }
                                                .onSuccess { appViewModel.refreshClasses() }
                                                .onFailure { feedback = false to (it.message ?: "Reorder failed") }
                                        }
                                    }
                                ) { Icon(Icons.Default.ArrowUpward, contentDescription = "Move Up") }
                                IconButton(
                                    enabled = index < session.classes.lastIndex,
                                    onClick = {
                                        val reordered = session.classes.toMutableList()
                                        reordered.removeAt(index)
                                        reordered.add(index + 1, cls)
                                        scope.launch {
                                            safeApiCall { api.reorderClasses(mapOf("order" to reordered)) }
                                                .onSuccess { appViewModel.refreshClasses() }
                                                .onFailure { feedback = false to (it.message ?: "Reorder failed") }
                                        }
                                    }
                                ) { Icon(Icons.Default.ArrowDownward, contentDescription = "Move Down") }
                                IconButton(onClick = { renameTarget = cls; renameValue = cls }) {
                                    Icon(Icons.Default.Edit, contentDescription = "Rename", tint = c.info)
                                }
                                IconButton(onClick = { deleteClassTarget = cls }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Reset Password Modal
    resetTarget?.let { target ->
        var newPwd by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { resetTarget = null },
            containerColor = c.surface,
            title = { Text("Reset Password", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    Text("Override password for ${target.email}", style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = newPwd,
                        onValueChange = { newPwd = it },
                        label = { Text("New Password") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = { newPwd = generateStrongPassword() }) {
                        Icon(Icons.Default.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Auto-Generate Strong Password")
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = newPwd.trim().length >= 6,
                    onClick = {
                        scope.launch {
                            safeApiCall("Reset failed") {
                                api.resetUserPassword(target.id, mapOf("newPassword" to newPwd.trim()))
                            }.onSuccess {
                                feedback = true to (it.message ?: "Password reset for ${target.email}")
                                resetTarget = null
                            }.onFailure { feedback = false to (it.message ?: "Reset failed") }
                        }
                    }
                ) { Text("Reset") }
            },
            dismissButton = { TextButton(onClick = { resetTarget = null }) { Text("Cancel") } }
        )
    }

    // Edit Student Login Email Modal
    editEmailTarget?.let { target ->
        var updatedEmail by remember { mutableStateOf(target.email) }
        AlertDialog(
            onDismissRequest = { editEmailTarget = null },
            containerColor = c.surface,
            title = { Text("Edit Student Login Email", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = updatedEmail,
                    onValueChange = { updatedEmail = it },
                    label = { Text("Login Email") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    enabled = updatedEmail.contains("@"),
                    onClick = {
                        scope.launch {
                            safeApiCall("Update failed") {
                                api.updateStudentEmail(target.id, mapOf("email" to updatedEmail.trim()))
                            }.onSuccess {
                                feedback = true to "Email updated"
                                editEmailTarget = null
                                loadAccounts()
                            }.onFailure { feedback = false to (it.message ?: "Failed") }
                        }
                    }
                ) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { editEmailTarget = null }) { Text("Cancel") } }
        )
    }

    // Rename Class Modal
    renameTarget?.let { oldName ->
        AlertDialog(
            onDismissRequest = { renameTarget = null },
            containerColor = c.surface,
            title = { Text("Rename Class $oldName", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = renameValue,
                    onValueChange = { renameValue = it },
                    label = { Text("New Class Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    enabled = renameValue.trim().isNotEmpty(),
                    onClick = {
                        scope.launch {
                            safeApiCall("Rename failed") {
                                api.renameClass(oldName, mapOf("newName" to renameValue.trim()))
                            }.onSuccess {
                                feedback = true to (it.message ?: "Class renamed")
                                renameTarget = null
                                appViewModel.refreshClasses()
                            }.onFailure { feedback = false to (it.message ?: "Failed") }
                        }
                    }
                ) { Text("Rename") }
            },
            dismissButton = { TextButton(onClick = { renameTarget = null }) { Text("Cancel") } }
        )
    }

    deleteTeacherTarget?.let { target ->
        ConfirmActionDialog(
            title = "Delete Teacher Account",
            message = "Permanently delete teacher login ${target.email}?",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteTeacher(target.id) }
                        .onSuccess { feedback = true to "Teacher deleted"; loadAccounts() }
                        .onFailure { feedback = false to (it.message ?: "Failed") }
                    deleteTeacherTarget = null
                }
            },
            onDismiss = { deleteTeacherTarget = null }
        )
    }

    deleteStudentTarget?.let { target ->
        ConfirmActionDialog(
            title = "Revoke Student Login",
            message = "Delete login ${target.email}? The student's academic profile and records will be preserved.",
            confirmLabel = "Revoke",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteStudentAccount(target.id) }
                        .onSuccess { feedback = true to "Student login revoked"; loadAccounts() }
                        .onFailure { feedback = false to (it.message ?: "Failed") }
                    deleteStudentTarget = null
                }
            },
            onDismiss = { deleteStudentTarget = null }
        )
    }

    deleteClassTarget?.let { cls ->
        ConfirmActionDialog(
            title = "Delete Class $cls",
            message = "Delete class $cls? This only succeeds if no students or study materials belong to it.",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteClass(cls) }
                        .onSuccess { feedback = true to "Class $cls deleted"; appViewModel.refreshClasses() }
                        .onFailure { feedback = false to (it.message ?: "Cannot delete class") }
                    deleteClassTarget = null
                }
            },
            onDismiss = { deleteClassTarget = null }
        )
    }
}

private fun computePasswordStrength(pwd: String): Int {
    var score = 0
    if (pwd.length >= 6) score++
    if (pwd.length >= 10) score++
    if (pwd.any { it.isUpperCase() }) score++
    if (pwd.any { it.isDigit() }) score++
    if (pwd.any { !it.isLetterOrDigit() }) score++
    return score
}

private fun generateStrongPassword(): String {
    val chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$"
    val rnd = SecureRandom()
    return (1..12).map { chars[rnd.nextInt(chars.length)] }.joinToString("")
}
