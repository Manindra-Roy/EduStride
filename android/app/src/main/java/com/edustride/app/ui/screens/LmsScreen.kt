package com.edustride.app.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.StudyMaterialDto
import com.edustride.app.data.model.SubjectDto
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.FileUtils.toPlainRequestBody
import com.edustride.app.util.IstTime
import kotlinx.coroutines.launch

@Composable
fun LmsScreen(session: AppSessionState) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    var selectedClass by remember {
        mutableStateOf(if (user.isStudent) user.studentProfileObj()?.classLevel.orEmpty() else "ALL")
    }
    var selectedSubject by remember { mutableStateOf("ALL") }
    var materials by remember { mutableStateOf<List<StudyMaterialDto>>(emptyList()) }
    var subjects by remember { mutableStateOf<List<SubjectDto>>(emptyList()) }
    var showUploadModal by remember { mutableStateOf(false) }
    var deleteTarget by remember { mutableStateOf<StudyMaterialDto?>(null) }
    var statusTarget by remember { mutableStateOf<StudyMaterialDto?>(null) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    fun loadData() {
        scope.launch {
            cache.readList<StudyMaterialDto>("lms_materials_$selectedClass", CacheRepository.listType<StudyMaterialDto>())
                ?.takeIf { materials.isEmpty() }?.let { materials = it }

            val classParam = if (selectedClass == "ALL") null else selectedClass
            safeApiCall("Failed to load materials") { api.getStudyMaterials(classLevel = classParam) }.onSuccess { resp ->
                val list = resp.data ?: emptyList()
                materials = list
                cache.saveObject("lms_materials_$selectedClass", list)
            }
            safeApiCall { api.getSubjects(classLevel = classParam) }.onSuccess { subjects = it.data ?: emptyList() }
        }
    }

    LaunchedEffect(selectedClass) {
        selectedSubject = "ALL"
        loadData()
    }

    val subjectNames = remember(subjects, materials) {
        (subjects.map { it.name } + materials.map { it.subject }).distinct().sorted()
    }
    val filtered = remember(materials, selectedSubject) {
        materials.filter { selectedSubject == "ALL" || it.subject.equals(selectedSubject, true) }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            SectionHeader(
                title = "LMS Center",
                subtitle = "Study handouts, chapter notes & assignments",
                trailing = {
                    if (user.isStaff) {
                        Button(onClick = { showUploadModal = true }) {
                            Icon(Icons.Default.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Upload")
                        }
                    }
                }
            )
        }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        if (user.isStaff) {
            item {
                FilterChipRow(
                    items = listOf("ALL") + session.classes,
                    selected = selectedClass,
                    onSelect = { selectedClass = it },
                    labelMapper = { if (it == "ALL") "All Classes" else "Class $it" }
                )
            }
        }

        if (subjectNames.isNotEmpty()) {
            item {
                FilterChipRow(
                    items = listOf("ALL") + subjectNames,
                    selected = selectedSubject,
                    onSelect = { selectedSubject = it },
                    labelMapper = { if (it == "ALL") "All Subjects" else it }
                )
            }
        }

        if (filtered.isEmpty()) {
            item {
                EmptyStateCard(
                    icon = Icons.Default.MenuBook,
                    title = "No Study Materials",
                    subtitle = if (user.isStaff) "Tap Upload to publish notes or assignments." else "No published handouts for this subject yet."
                )
            }
        }

        items(filtered, key = { it.id }) { mat ->
            val resolvedUrl = app.prefs.resolveAssetUrl(mat.fileUrl)
            val (stTint, stBg) = when (mat.status) {
                "Notes Distributed" -> c.success to c.successBg
                "Assignment Assigned" -> c.warning to c.warningBg
                "Revised" -> c.info to c.infoBg
                else -> c.textMuted to c.surfaceMuted
            }
            EduCard(contentPadding = 14.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            StatusPill("Class ${mat.classLevel}", c.accent, c.accentSoft)
                            StatusPill(mat.subject, c.info, c.infoBg)
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(mat.chapterName, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Text("${mat.fileName} • ${IstTime.formatDisplayDate(mat.uploadedAt ?: mat.createdAt)}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                        Spacer(Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusPill(mat.status, stTint, stBg)
                            if (user.isStaff) {
                                TextButton(onClick = { statusTarget = mat }, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)) {
                                    Text("Change Stage", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                        }
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        if (resolvedUrl != null) {
                            IconButton(onClick = { FileUtils.downloadOrOpenUrl(context, resolvedUrl, mat.fileName) }) {
                                Icon(Icons.Default.Download, contentDescription = "Download", tint = c.accent)
                            }
                        }
                        if (user.isStaff) {
                            IconButton(onClick = { deleteTarget = mat }) {
                                Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = c.danger)
                            }
                        }
                    }
                }
            }
        }
    }

    // Upload Study Material Dialog
    if (showUploadModal && user.isStaff) {
        var uploadClass by remember { mutableStateOf(if (selectedClass != "ALL") selectedClass else session.classes.firstOrNull() ?: "VII") }
        var uploadSubject by remember { mutableStateOf(subjectNames.firstOrNull().orEmpty()) }
        var chapter by remember { mutableStateOf("") }
        var stage by remember { mutableStateOf("Notes Distributed") }
        var fileUri by remember { mutableStateOf<Uri?>(null) }
        var uploading by remember { mutableStateOf(false) }
        var err by remember { mutableStateOf<String?>(null) }

        val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> fileUri = uri }

        AlertDialog(
            onDismissRequest = { showUploadModal = false },
            containerColor = c.surface,
            title = { Text("Publish Study Material", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    err?.let { Text(it, color = c.danger, style = MaterialTheme.typography.bodySmall) }
                    FilterChipRow(session.classes, uploadClass, { uploadClass = it }, labelMapper = { "Class $it" })
                    OutlinedTextField(uploadSubject, { uploadSubject = it }, label = { Text("Subject *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(chapter, { chapter = it }, label = { Text("Chapter Title *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    FilterChipRow(listOf("Drafting", "Notes Distributed", "Assignment Assigned", "Revised"), stage, { stage = it })
                    OutlinedButton(onClick = { picker.launch("*/*") }, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Default.AttachFile, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(if (fileUri != null) "File Ready (Tap to change)" else "Select File (PDF/Doc/Img, max 10MB)")
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !uploading && uploadSubject.isNotBlank() && chapter.isNotBlank() && fileUri != null,
                    onClick = {
                        scope.launch {
                            uploading = true
                            err = null
                            val part = FileUtils.uriToMultipart(context, fileUri!!, "file", 10L * 1024 * 1024).getOrElse {
                                err = it.message
                                uploading = false
                                return@launch
                            }
                            safeApiCall("Upload failed") {
                                api.uploadStudyMaterial(
                                    file = part,
                                    classLevel = uploadClass.toPlainRequestBody(),
                                    subject = uploadSubject.trim().toPlainRequestBody(),
                                    chapterName = chapter.trim().toPlainRequestBody(),
                                    status = stage.toPlainRequestBody()
                                )
                            }.onSuccess {
                                showUploadModal = false
                                feedback = true to "Material uploaded"
                                loadData()
                            }.onFailure { err = it.message }
                            uploading = false
                        }
                    }
                ) { Text(if (uploading) "Uploading..." else "Publish") }
            },
            dismissButton = { TextButton(onClick = { showUploadModal = false }) { Text("Cancel") } }
        )
    }

    // Update Workflow Stage Dialog
    statusTarget?.let { mat ->
        val stages = listOf("Drafting", "Notes Distributed", "Assignment Assigned", "Revised")
        var picked by remember { mutableStateOf(mat.status) }
        AlertDialog(
            onDismissRequest = { statusTarget = null },
            containerColor = c.surface,
            title = { Text("Delivery Pipeline Stage", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = { FilterChipRow(stages, picked, { picked = it }) },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        safeApiCall("Update failed") { api.updateStudyMaterial(mat.id, mapOf("status" to picked)) }
                            .onSuccess { statusTarget = null; feedback = true to "Updated to $picked"; loadData() }
                            .onFailure { feedback = false to (it.message ?: "Error") }
                    }
                }) { Text("Update") }
            },
            dismissButton = { TextButton(onClick = { statusTarget = null }) { Text("Cancel") } }
        )
    }

    deleteTarget?.let { mat ->
        ConfirmActionDialog(
            title = "Delete Study Material",
            message = "Delete '${mat.chapterName}' (${mat.fileName})?",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = {
                scope.launch {
                    safeApiCall("Delete failed") { api.deleteStudyMaterial(mat.id) }
                        .onSuccess { feedback = true to "Material deleted"; loadData() }
                        .onFailure { feedback = false to (it.message ?: "Error") }
                    deleteTarget = null
                }
            },
            onDismiss = { deleteTarget = null }
        )
    }
}
