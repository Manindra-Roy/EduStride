package com.edustride.app.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.data.repository.CacheRepository
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.FileUtils
import com.edustride.app.util.IstTime
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

private data class ChatRoomItem(val roomKey: String, val label: String, val isBatch: Boolean)

@Composable
fun ClassChatScreen(
    initialRoom: String?,
    session: AppSessionState,
    onStartOrJoinVoiceCall: (room: String, asHost: Boolean, roomLabel: String?) -> Unit = { _, _, _ -> },
    onToggleStudentCalls: (Boolean) -> Unit = {}
) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val socket = app.socketManager
    val callState by app.callManager.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val user = session.user ?: return

    var batches by remember { mutableStateOf<List<SpecialBatchDto>>(emptyList()) }
    LaunchedEffect(user.id) {
        cache.readList<SpecialBatchDto>("special_batches_list", CacheRepository.listType<SpecialBatchDto>())?.let { batches = it }
        safeApiCall { api.getSpecialBatches() }.onSuccess { resp ->
            batches = resp.data ?: emptyList()
            cache.saveObject("special_batches_list", batches)
        }
    }

    val rooms = remember(session.classes, batches, user) {
        val list = mutableListOf<ChatRoomItem>()
        if (user.isStaff) {
            session.classes.forEach { cls -> list.add(ChatRoomItem(cls.uppercase(), "Class $cls", false)) }
        } else {
            val myClass = user.studentProfileObj()?.classLevel
            if (!myClass.isNullOrBlank()) list.add(ChatRoomItem(myClass.uppercase(), "Class $myClass", false))
        }
        batches.forEach { b -> list.add(ChatRoomItem("BATCH_${b.id}", "⚡ ${b.name}", true)) }
        list
    }

    var activeRoom by remember(initialRoom) {
        mutableStateOf(
            initialRoom?.takeIf { it.isNotBlank() }
                ?: rooms.firstOrNull()?.roomKey
                ?: session.classes.firstOrNull()?.uppercase()
                ?: "VII"
        )
    }
    LaunchedEffect(rooms) {
        if (rooms.isNotEmpty() && rooms.none { it.roomKey.equals(activeRoom, ignoreCase = true) }) {
            activeRoom = rooms.first().roomKey
        }
    }

    var messages by remember { mutableStateOf<List<ChatMessageDto>>(emptyList()) }
    var members by remember { mutableStateOf<List<RoomMemberDto>>(emptyList()) }
    var typingUsers by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var composerText by remember { mutableStateOf("") }
    var replyTarget by remember { mutableStateOf<ChatMessageDto?>(null) }
    var searchMode by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var stealthMode by remember { mutableStateOf(app.prefs.isChatStealth()) }
    var showRosterDialog by remember { mutableStateOf(false) }
    var showEmojiTray by remember { mutableStateOf(false) }
    var lightboxImageUrl by remember { mutableStateOf<String?>(null) }
    var deleteTarget by remember { mutableStateOf<ChatMessageDto?>(null) }
    var reactionTarget by remember { mutableStateOf<ChatMessageDto?>(null) }
    var uploadingAttachment by remember { mutableStateOf(false) }

    // Voice note recording state
    var isRecording by remember { mutableStateOf(false) }
    var recordingSeconds by remember { mutableIntStateOf(0) }
    var recordingAmplitudes by remember { mutableStateOf(List(22) { 0.18f }) }
    var mediaRecorder by remember { mutableStateOf<MediaRecorder?>(null) }
    var recordedFile by remember { mutableStateOf<File?>(null) }

    LaunchedEffect(isRecording) {
        if (isRecording) {
            while (isRecording) {
                val rawAmp = try {
                    mediaRecorder?.maxAmplitude ?: 0
                } catch (_: Exception) {
                    0
                }
                val norm = (rawAmp / 18000f).coerceIn(0.18f, 1f)
                recordingAmplitudes = (recordingAmplitudes.drop(1) + norm)
                kotlinx.coroutines.delay(110L)
            }
        } else {
            recordingAmplitudes = List(22) { 0.18f }
        }
    }

    // Active voice playback state
    var playingMsgId by remember { mutableStateOf<String?>(null) }
    var mediaPlayer by remember { mutableStateOf<MediaPlayer?>(null) }

    val listState = rememberLazyListState()

    fun stopPlayback() {
        val mp = mediaPlayer
        mediaPlayer = null
        playingMsgId = null
        if (mp != null) {
            try { mp.stop() } catch (_: Exception) {}
            finally { try { mp.release() } catch (_: Exception) {} }
        }
    }

    fun togglePlayVoice(msgId: String, url: String) {
        if (playingMsgId == msgId) {
            stopPlayback()
            return
        }
        stopPlayback()
        try {
            val mp = MediaPlayer().apply {
                setDataSource(url)
                setOnPreparedListener { it.start() }
                setOnCompletionListener { stopPlayback() }
                setOnErrorListener { _, _, _ -> stopPlayback(); true }
                prepareAsync()
            }
            mediaPlayer = mp
            playingMsgId = msgId
        } catch (_: Exception) {
            Toast.makeText(context, "Unable to play voice note", Toast.LENGTH_SHORT).show()
            stopPlayback()
        }
    }

    fun startVoiceRecording() {
        var outFile: File? = null
        var rec: MediaRecorder? = null
        try {
            outFile = File(context.cacheDir, "voice_${System.currentTimeMillis()}.m4a")
            rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
            rec.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioSamplingRate(44100)
                setAudioEncodingBitRate(96000)
                setOutputFile(outFile.absolutePath)
                prepare()
                start()
            }
            mediaRecorder = rec
            recordedFile = outFile
            recordingSeconds = 0
            isRecording = true
        } catch (_: Exception) {
            try { rec?.release() } catch (_: Exception) {}
            outFile?.delete()
            mediaRecorder = null
            recordedFile = null
            Toast.makeText(context, "Microphone unavailable", Toast.LENGTH_SHORT).show()
            isRecording = false
        }
    }

    fun stopAndSendVoice(send: Boolean) {
        val file = recordedFile
        val dur = recordingSeconds
        val rec = mediaRecorder
        mediaRecorder = null
        recordedFile = null
        if (rec != null) {
            try { rec.stop() } catch (_: Exception) {}
            finally { try { rec.release() } catch (_: Exception) {} }
        }
        isRecording = false
        recordingSeconds = 0
        if (!send || file == null || !file.exists()) {
            file?.delete()
            return
        }
        scope.launch {
            uploadingAttachment = true
            val part = FileUtils.fileToMultipart(file, "file", "audio/mp4")
            safeApiCall("Voice upload failed") { api.uploadChatAttachment(part) }.onSuccess { resp ->
                val url = resp.url.orEmpty()
                if (url.isNotBlank()) {
                    val json = JSONObject()
                        .put("isAttachment", true)
                        .put("type", "audio")
                        .put("name", resp.fileName ?: file.name)
                        .put("mimeType", "audio/mp4")
                        .put("content", url)
                        .put("durationSec", dur.coerceAtLeast(1))
                        .toString()
                    socket.sendMessage(activeRoom, json, replyTarget?.id)
                    replyTarget = null
                }
            }.onFailure { Toast.makeText(context, it.message ?: "Voice send failed", Toast.LENGTH_SHORT).show() }
            file.delete()
            uploadingAttachment = false
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startVoiceRecording() else Toast.makeText(context, "Microphone permission denied", Toast.LENGTH_SHORT).show()
    }

    val attachmentPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            uploadingAttachment = true
            val part = FileUtils.uriToMultipart(context, uri, "file", 5L * 1024 * 1024).getOrElse {
                Toast.makeText(context, it.message ?: "File too large (max 5MB)", Toast.LENGTH_SHORT).show()
                uploadingAttachment = false
                return@launch
            }
            safeApiCall("Attachment upload failed") { api.uploadChatAttachment(part) }.onSuccess { resp ->
                val url = resp.url.orEmpty()
                val mime = resp.mimeType.orEmpty().lowercase()
                val type = when {
                    mime.startsWith("image/") -> "image"
                    mime.startsWith("audio/") -> "audio"
                    else -> "file"
                }
                val json = JSONObject()
                    .put("isAttachment", true)
                    .put("type", type)
                    .put("name", resp.fileName ?: "Attachment")
                    .put("mimeType", resp.mimeType ?: "application/octet-stream")
                    .put("content", url)
                    .toString()
                socket.sendMessage(activeRoom, json, replyTarget?.id)
                replyTarget = null
            }.onFailure { Toast.makeText(context, it.message ?: "Upload failed", Toast.LENGTH_SHORT).show() }
            uploadingAttachment = false
        }
    }

    LaunchedEffect(isRecording) {
        while (isRecording) {
            delay(1000L)
            recordingSeconds++
            if (recordingSeconds >= 120) stopAndSendVoice(true)
        }
    }

    // Load room history from Room cache + network & join chat presence
    LaunchedEffect(activeRoom) {
        members = emptyList()
        typingUsers = emptyMap()
        replyTarget = null
        val normalized = CacheRepository.normalizeRoomKey(activeRoom)
        messages = cache.getCachedMessages(normalized)
        socket.joinChatRoom(normalized, user.isStaff && stealthMode)
        safeApiCall { api.getChatMessages(normalized) }.onSuccess { resp ->
            val fresh = resp.data ?: emptyList()
            messages = fresh
            cache.replaceRoomMessages(normalized, fresh)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            socket.leaveChatRoom()
            stopPlayback()
            val rec = mediaRecorder
            val file = recordedFile
            mediaRecorder = null
            recordedFile = null
            if (rec != null) {
                try { rec.stop() } catch (_: Exception) {}
                try { rec.release() } catch (_: Exception) {}
            }
            file?.delete()
        }
    }

    // Live Socket.IO stream updates
    LaunchedEffect(activeRoom) {
        val normalized = CacheRepository.normalizeRoomKey(activeRoom)
        socket.events.collect { ev ->
            when (ev) {
                is RealtimeEvent.NewMessage -> {
                    if (CacheRepository.normalizeRoomKey(ev.message.classLevel) == normalized) {
                        if (messages.none { it.id == ev.message.id }) {
                            messages = messages + ev.message
                            cache.upsertChatMessage(normalized, ev.message)
                        }
                    }
                }
                is RealtimeEvent.ReactionUpdated -> {
                    if (CacheRepository.normalizeRoomKey(ev.room) == normalized) {
                        messages = messages.map { m ->
                            if (m.id == ev.messageId) {
                                val updated = m.copy(reactions = ev.reactions)
                                scope.launch { cache.upsertChatMessage(normalized, updated) }
                                updated
                            } else m
                        }
                    }
                }
                is RealtimeEvent.MessageDeleted -> {
                    messages = messages.filterNot { it.id == ev.messageId }
                    cache.deleteChatMessage(ev.messageId)
                }
                is RealtimeEvent.RoomMembers -> {
                    if (CacheRepository.normalizeRoomKey(ev.room) == normalized) {
                        members = ev.members
                    }
                }
                is RealtimeEvent.TypingStatus -> {
                    if (CacheRepository.normalizeRoomKey(ev.room) == normalized && ev.senderId != user.id) {
                        typingUsers = if (ev.isTyping) typingUsers + (ev.senderId to ev.senderName)
                        else typingUsers - ev.senderId
                    }
                }
                else -> Unit
            }
        }
    }

    val visibleMessages = remember(messages, searchQuery) {
        if (searchQuery.isBlank()) messages
        else messages.filter { it.messageText.contains(searchQuery, true) || it.senderName.contains(searchQuery, true) }
    }

    LaunchedEffect(visibleMessages.size) {
        if (visibleMessages.isNotEmpty() && searchQuery.isBlank()) {
            listState.animateScrollToItem(visibleMessages.lastIndex)
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(c.chatBg).imePadding()) {
        // Room Selector Strip + Header Controls
        Surface(color = c.surface, border = androidx.compose.foundation.BorderStroke(0.5.dp, c.border)) {
            Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
                if (rooms.isNotEmpty()) {
                    FilterChipRow(
                        items = rooms.map { it.roomKey },
                        selected = activeRoom,
                        onSelect = { activeRoom = it },
                        labelMapper = { key -> rooms.firstOrNull { it.roomKey == key }?.label ?: key }
                    )
                }
                Spacer(Modifier.height(6.dp))
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Row(
                        modifier = Modifier.clickable { showRosterDialog = true }.weight(1f),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(if (session.socketConnected) c.success else c.warning))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "${members.size} online • Tap for roster",
                            style = MaterialTheme.typography.labelMedium,
                            color = c.textSecondary
                        )
                    }
                    if (user.isStaff) {
                        val stCallsOn = callState.studentCallsEnabled
                        Surface(
                            onClick = { onToggleStudentCalls(!stCallsOn) },
                            shape = RoundedCornerShape(10.dp),
                            color = if (stCallsOn) c.successBg else c.dangerBg,
                            border = androidx.compose.foundation.BorderStroke(
                                0.75.dp,
                                if (stCallsOn) c.success.copy(alpha = 0.4f) else c.danger.copy(alpha = 0.4f)
                            )
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    if (stCallsOn) Icons.Default.Call else Icons.Default.PhoneDisabled,
                                    contentDescription = "Toggle Student Calls",
                                    tint = if (stCallsOn) c.success else c.danger,
                                    modifier = Modifier.size(13.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    if (stCallsOn) "Calls ON" else "Calls OFF",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (stCallsOn) c.success else c.danger,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                        Spacer(Modifier.width(4.dp))
                        IconButton(onClick = {
                            stealthMode = !stealthMode
                            app.prefs.setChatStealth(stealthMode)
                            socket.toggleIncognito(activeRoom, stealthMode)
                            Toast.makeText(context, if (stealthMode) "Stealth Mode ON" else "Stealth Mode OFF", Toast.LENGTH_SHORT).show()
                        }, modifier = Modifier.size(34.dp)) {
                            Icon(
                                if (stealthMode) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = "Stealth Mode",
                                tint = if (stealthMode) c.warning else c.textMuted,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                    IconButton(onClick = { searchMode = !searchMode; if (!searchMode) searchQuery = "" }, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Default.Search, contentDescription = "Search", tint = c.textMuted, modifier = Modifier.size(18.dp))
                    }
                    val normalizedActiveRoom = CacheRepository.normalizeRoomKey(activeRoom)
                    val activeRoomLabel = rooms.firstOrNull { it.roomKey.equals(activeRoom, ignoreCase = true) }?.label
                        ?: app.callManager.formatRoomLabel(normalizedActiveRoom)
                    val roomActiveCall = callState.activeRoomCalls[normalizedActiveRoom]
                    val isInThisCall = callState.isInCall && callState.room == normalizedActiveRoom
                    val canStartCall = user.isStaff || callState.studentCallsEnabled

                    IconButton(onClick = {
                        when {
                            isInThisCall -> app.callManager.setExpanded(true)
                            roomActiveCall != null -> onStartOrJoinVoiceCall(normalizedActiveRoom, false, activeRoomLabel)
                            canStartCall -> onStartOrJoinVoiceCall(normalizedActiveRoom, true, activeRoomLabel)
                            else -> Toast.makeText(
                                context,
                                "Student voice calls are currently disabled by staff.",
                                Toast.LENGTH_SHORT
                            ).show()
                        }
                    }, modifier = Modifier.size(34.dp)) {
                        Icon(
                            when {
                                isInThisCall -> Icons.Default.PhoneInTalk
                                !canStartCall && roomActiveCall == null -> Icons.Default.PhoneDisabled
                                else -> Icons.Default.Call
                            },
                            contentDescription = when {
                                isInThisCall -> "Open Active Call"
                                roomActiveCall != null -> "Join Live Call"
                                canStartCall -> "Start Live Voice Call"
                                else -> "Voice Calls Disabled"
                            },
                            tint = when {
                                isInThisCall || roomActiveCall != null -> c.success
                                canStartCall -> c.accent
                                else -> c.textMuted
                            },
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
                if (searchMode) {
                    Spacer(Modifier.height(6.dp))
                    SearchInputBar(searchQuery, { searchQuery = it }, "Search messages in lounge...")
                }

                // Active Room Live Voice Call Join Strip
                val normalizedRoomForBanner = CacheRepository.normalizeRoomKey(activeRoom)
                val activeCallInThisRoom = callState.activeRoomCalls[normalizedRoomForBanner]
                if (activeCallInThisRoom != null && !(callState.isInCall && callState.room == normalizedRoomForBanner)) {
                    val bannerRoomLabel = rooms.firstOrNull { it.roomKey.equals(activeRoom, ignoreCase = true) }?.label
                        ?: app.callManager.formatRoomLabel(normalizedRoomForBanner)
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(c.successBg)
                            .border(1.dp, c.success.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
                            .clickable { onStartOrJoinVoiceCall(normalizedRoomForBanner, false, bannerRoomLabel) }
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(c.success))
                        Spacer(Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                "Live Voice Call Active",
                                style = MaterialTheme.typography.labelLarge,
                                color = c.success,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                "${activeCallInThisRoom.callerName} is live • Tap to join",
                                style = MaterialTheme.typography.bodySmall,
                                color = c.textSecondary
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = c.success
                        ) {
                            Text(
                                "Join",
                                style = MaterialTheme.typography.labelMedium,
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
            }
        }

        // In-flow Minimized Active Voice Call Pill (zero overlap with room chips, online count, or message composer)
        if (callState.isInCall && !callState.isExpanded) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp)
            ) {
                FloatingActiveCallPill(
                    callState = callState,
                    onExpand = { app.callManager.setExpanded(true) },
                    onToggleMute = { app.callManager.toggleMute() },
                    onEndCall = { app.callManager.leaveOrEndCall(terminateForAll = false) }
                )
            }
        }

        // Messages Stream with subtle dotted chat wallpaper & date dividers
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            androidx.compose.foundation.Canvas(modifier = Modifier.fillMaxSize()) {
                val step = 26.dp.toPx()
                val r = 1.15.dp.toPx()
                var y = step / 2f
                while (y < size.height) {
                    var x = step / 2f
                    while (x < size.width) {
                        drawCircle(color = c.chatDot, radius = r, center = androidx.compose.ui.geometry.Offset(x, y))
                        x += step
                    }
                    y += step
                }
            }

            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (visibleMessages.isEmpty()) {
                    item {
                        EmptyStateCard(
                            icon = Icons.Default.Forum,
                            title = "Start the Conversation",
                            subtitle = "Encrypted TLS channel • Messages sync instantaneously across web & mobile."
                        )
                    }
                }

                items(visibleMessages.indices.toList(), key = { idx ->
                    val m = visibleMessages[idx]
                    m.id.ifBlank { "${idx}_${m.timestamp}_${m.messageText.hashCode()}" }
                }) { idx ->
                    val msg = visibleMessages[idx]
                    val prevDate = if (idx > 0) IstTime.formatDisplayDate(visibleMessages[idx - 1].timestamp) else null
                    val curDate = IstTime.formatDisplayDate(msg.timestamp)
                    if (curDate != "—" && curDate != prevDate) {
                        Box(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            val todayStr = IstTime.formatDisplayDate(IstTime.todayIso())
                            val yestStr = IstTime.formatDisplayDate(IstTime.yesterdayIso())
                            val pillText = when (curDate) {
                                todayStr -> "Today"
                                yestStr -> "Yesterday"
                                else -> curDate
                            }
                            StatusPill(pillText, c.textSecondary, c.surface.copy(alpha = 0.9f))
                        }
                    }

                    val isMine = msg.senderId == user.id
                    val canDelete = isMine || user.isStaff
                    ChatBubbleItem(
                        msg = msg,
                        isMine = isMine,
                        isPlayingVoice = playingMsgId == msg.id,
                        onReply = { replyTarget = msg },
                        onReact = { reactionTarget = msg },
                        onQuickToggleEmoji = { emoji -> socket.toggleReaction(activeRoom, msg.id, emoji) },
                        onDelete = if (canDelete) { { deleteTarget = msg } } else null,
                        onImageClick = { lightboxImageUrl = it },
                        onPlayVoice = { url -> togglePlayVoice(msg.id, url) },
                        onDownloadFile = { url, name -> FileUtils.downloadOrOpenUrl(context, url, name) }
                    )
                }
            }

            // Floating Scroll-to-Latest Glass FAB when scrolled up
            val showScrollFab by remember {
                derivedStateOf {
                    visibleMessages.size > 4 &&
                        (listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) < visibleMessages.lastIndex - 1
                }
            }
            androidx.compose.animation.AnimatedVisibility(
                visible = showScrollFab,
                modifier = Modifier.align(Alignment.BottomEnd).padding(14.dp)
            ) {
                Surface(
                    onClick = { scope.launch { listState.animateScrollToItem(visibleMessages.lastIndex) } },
                    shape = CircleShape,
                    color = c.surface,
                    border = androidx.compose.foundation.BorderStroke(1.dp, c.accent.copy(alpha = 0.45f)),
                    shadowElevation = 6.dp
                ) {
                    Box(modifier = Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                        Icon(Icons.Default.KeyboardArrowDown, contentDescription = "Latest", tint = c.accent)
                    }
                }
            }
        }

        // Animated 3-Dot Typing Indicator Bubble
        if (typingUsers.isNotEmpty()) {
            Box(modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp)) {
                TypingIndicatorBubble("${typingUsers.values.joinToString(", ")} typing")
            }
        }

        // Reply Preview Bar
        replyTarget?.let { rep ->
            Row(
                modifier = Modifier.fillMaxWidth().background(c.surfaceElevated).padding(horizontal = 14.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Default.Reply, contentDescription = null, tint = c.accent, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(8.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("Replying to ${rep.senderName}", style = MaterialTheme.typography.labelSmall, color = c.accent)
                    Text(rep.parsedAttachment()?.displayName ?: rep.messageText.take(60), style = MaterialTheme.typography.bodySmall, color = c.textMuted, maxLines = 1)
                }
                IconButton(onClick = { replyTarget = null }, modifier = Modifier.size(28.dp)) {
                    Icon(Icons.Default.Close, contentDescription = "Cancel reply", modifier = Modifier.size(16.dp))
                }
            }
        }

        // Quick Emoji Tray
        if (showEmojiTray) {
            val emojis = listOf("👍", "❤️", "😂", "🎉", "🔥", "👏", "🙏", "✅", "📚", "💯", "😮", "😢")
            Row(
                modifier = Modifier.fillMaxWidth().background(c.surface).horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                emojis.forEach { e ->
                    Text(e, modifier = Modifier.clip(CircleShape).clickable { composerText += e }.padding(6.dp))
                }
            }
        }

        // Floating Pill Composer Bar
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.Transparent)
                .navigationBarsPadding()
                .padding(horizontal = 10.dp, vertical = 8.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(28.dp),
                color = c.surface,
                border = androidx.compose.foundation.BorderStroke(1.dp, c.borderStrong),
                shadowElevation = if (c.isDark) 4.dp else 6.dp
            ) {
                if (isRecording) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(c.danger))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            "%d:%02d".format(recordingSeconds / 60, recordingSeconds % 60),
                            style = MaterialTheme.typography.titleSmall,
                            color = c.danger,
                            fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace
                        )
                        Spacer(Modifier.width(10.dp))
                        LiveWaveformCanvas(
                            amplitudes = recordingAmplitudes,
                            tint = c.danger,
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(6.dp))
                        TextButton(onClick = { stopAndSendVoice(false) }) { Text("Cancel", color = c.textMuted) }
                        Button(onClick = { stopAndSendVoice(true) }, shape = RoundedCornerShape(20.dp)) { Text("Send") }
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(onClick = { showEmojiTray = !showEmojiTray }, modifier = Modifier.size(38.dp)) {
                            Icon(Icons.Default.EmojiEmotions, contentDescription = "Emoji", tint = if (showEmojiTray) c.accent else c.textMuted)
                        }
                        IconButton(enabled = !uploadingAttachment, onClick = { attachmentPicker.launch("*/*") }, modifier = Modifier.size(38.dp)) {
                            if (uploadingAttachment) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            else Icon(Icons.Default.AttachFile, contentDescription = "Attach", tint = c.textMuted)
                        }
                        androidx.compose.foundation.text.BasicTextField(
                            value = composerText,
                            onValueChange = {
                                composerText = it
                                socket.emitTyping(activeRoom, it.isNotBlank())
                            },
                            textStyle = MaterialTheme.typography.bodyMedium.copy(color = c.textPrimary),
                            cursorBrush = androidx.compose.ui.graphics.SolidColor(c.accent),
                            maxLines = 4,
                            decorationBox = { inner ->
                                Box(modifier = Modifier.padding(horizontal = 6.dp, vertical = 10.dp)) {
                                    if (composerText.isEmpty()) {
                                        Text("Type a message...", style = MaterialTheme.typography.bodyMedium, color = c.textMuted)
                                    }
                                    inner()
                                }
                            },
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(4.dp))
                        val isSend = composerText.isNotBlank()
                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .clip(CircleShape)
                                .background(
                                    androidx.compose.ui.graphics.Brush.linearGradient(
                                        listOf(c.accentSpec.primary500, c.accentSpec.primary600)
                                    )
                                )
                                .clickable {
                                    if (isSend) {
                                        val txt = composerText.trim()
                                        if (txt.isNotEmpty()) {
                                            socket.sendMessage(activeRoom, txt, replyTarget?.id)
                                            socket.emitTyping(activeRoom, false)
                                            composerText = ""
                                            replyTarget = null
                                        }
                                    } else {
                                        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                            startVoiceRecording()
                                        } else {
                                            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                        }
                                    }
                                },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                if (isSend) Icons.Default.Send else Icons.Default.Mic,
                                contentDescription = if (isSend) "Send" else "Record Voice Note",
                                tint = Color.White,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    // Slide-Up Reaction & Message Actions Bottom Sheet
    reactionTarget?.let { msg ->
        val reactions = listOf("👍", "❤️", "😂", "🎉", "🔥", "😢")
        ModalBottomSheet(
            onDismissRequest = { reactionTarget = null },
            containerColor = c.surface,
            shape = RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp)
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(c.surfaceElevated)
                        .padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly
                ) {
                    reactions.forEach { emoji ->
                        Text(
                            emoji,
                            style = MaterialTheme.typography.headlineMedium,
                            modifier = Modifier.clip(CircleShape).clickable {
                                socket.toggleReaction(activeRoom, msg.id, emoji)
                                reactionTarget = null
                            }.padding(6.dp)
                        )
                    }
                }
                OutlinedButton(
                    onClick = { replyTarget = msg; reactionTarget = null },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Icon(Icons.Default.Reply, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Reply to Message", fontWeight = FontWeight.SemiBold)
                }
                if (msg.parsedAttachment() == null) {
                    OutlinedButton(
                        onClick = {
                            FileUtils.copyToClipboard(context, "Message", msg.messageText)
                            reactionTarget = null
                        },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Copy Text", fontWeight = FontWeight.SemiBold)
                    }
                }
                if (msg.senderId == user.id || user.isStaff) {
                    Button(
                        onClick = { deleteTarget = msg; reactionTarget = null },
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = c.danger, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(48.dp)
                    ) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Delete Message", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }

    // Lounge Online Roster Dialog
    if (showRosterDialog) {
        AlertDialog(
            onDismissRequest = { showRosterDialog = false },
            containerColor = c.surface,
            title = { Text("Online in Lounge (${members.size})", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                if (members.isEmpty()) {
                    Text("No active members currently visible.", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        members.forEach { m ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(8.dp).clip(CircleShape).background(c.success))
                                Spacer(Modifier.width(8.dp))
                                Text(m.senderName, style = MaterialTheme.typography.titleSmall, color = c.textPrimary, modifier = Modifier.weight(1f))
                                StatusPill(m.senderRole, c.accent, c.accentSoft)
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showRosterDialog = false }) { Text("Close") } }
        )
    }

    // Cinematic Pinch-to-Zoom Image Lightbox
    lightboxImageUrl?.let { url ->
        MediaLightboxDialog(
            imageUrl = url,
            onDownload = { FileUtils.downloadOrOpenUrl(context, url, "EduStride_Attachment.jpg") },
            onDismiss = { lightboxImageUrl = null }
        )
    }

    deleteTarget?.let { msg ->
        ConfirmActionDialog(
            title = "Delete Message",
            message = "Remove this message from the lounge for everyone?",
            confirmLabel = "Delete",
            isDestructive = true,
            onConfirm = { socket.deleteMessage(activeRoom, msg.id); deleteTarget = null },
            onDismiss = { deleteTarget = null }
        )
    }
}

@Composable
private fun ChatBubbleItem(
    msg: ChatMessageDto,
    isMine: Boolean,
    isPlayingVoice: Boolean,
    onReply: () -> Unit,
    onReact: () -> Unit,
    onQuickToggleEmoji: (String) -> Unit,
    onDelete: (() -> Unit)?,
    onImageClick: (String) -> Unit,
    onPlayVoice: (String) -> Unit,
    onDownloadFile: (String, String) -> Unit
) {
    val c = LocalEduColors.current
    val prefs = EduStrideApp.instance.prefs
    val attachment = remember(msg.messageText) { msg.parsedAttachment() }
    val replyObj = remember(msg.replyTo) { msg.replyMessageObj() }
    val bubbleShape = RoundedCornerShape(
        topStart = 18.dp,
        topEnd = 18.dp,
        bottomStart = if (isMine) 18.dp else 4.dp,
        bottomEnd = if (isMine) 4.dp else 18.dp
    )
    val senderPalette = remember {
        listOf(
            Color(0xFF38BDF8),
            Color(0xFF34D399),
            Color(0xFFFBBF24),
            Color(0xFFA78BFA),
            Color(0xFFFB7185),
            Color(0xFF22D3EE)
        )
    }
    val senderColor = if (c.isDark) {
        senderPalette[(msg.senderName.hashCode().let { if (it < 0) -it else it }) % senderPalette.size]
    } else {
        c.accent
    }
    val textColor = if (isMine) Color.White else c.textPrimary
    val subColor = if (isMine) Color.White.copy(alpha = 0.78f) else c.textMuted

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = if (isMine) Alignment.End else Alignment.Start
    ) {
        Surface(
            modifier = Modifier
                .widthIn(max = 304.dp)
                .clip(bubbleShape)
                .clickable { onReact() },
            shape = bubbleShape,
            color = if (isMine) Color.Transparent else c.incomingBubble,
            border = if (isMine) null else androidx.compose.foundation.BorderStroke(1.dp, c.border),
            shadowElevation = if (c.isDark) 0.dp else 2.dp
        ) {
            Column(
                modifier = Modifier
                    .then(
                        if (isMine) Modifier.background(
                            androidx.compose.ui.graphics.Brush.linearGradient(
                                listOf(c.accentSpec.primary500, c.accentSpec.primary600)
                            )
                        ) else Modifier
                    )
                    .padding(horizontal = 12.dp, vertical = 10.dp)
            ) {
                if (!isMine) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(msg.senderName, style = MaterialTheme.typography.labelLarge, color = senderColor, fontWeight = FontWeight.Bold)
                        if (msg.senderRole != "Student") {
                            StatusPill(msg.senderRole, c.warning, c.warningBg)
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                }

                if (replyObj != null) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (isMine) Color.Black.copy(alpha = 0.18f) else c.surfaceMuted)
                            .padding(horizontal = 8.dp, vertical = 5.dp)
                    ) {
                        Column {
                            Text(replyObj.senderName, style = MaterialTheme.typography.labelSmall, color = if (isMine) Color.White else c.accent)
                            Text(
                                replyObj.parsedAttachment()?.displayName ?: replyObj.messageText.take(60),
                                style = MaterialTheme.typography.labelSmall,
                                color = subColor,
                                maxLines = 1
                            )
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                }

                if (attachment != null) {
                    val url = prefs.resolveAssetUrl(attachment.content)
                    when (attachment.type.lowercase()) {
                        "image" -> {
                            if (url != null) {
                                AsyncImage(
                                    model = url,
                                    contentDescription = attachment.displayName,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(170.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable { onImageClick(url) }
                                )
                            }
                            if (!attachment.caption.isNullOrBlank()) {
                                Spacer(Modifier.height(4.dp))
                                Text(attachment.caption, style = MaterialTheme.typography.bodyMedium, color = textColor)
                            }
                        }
                        "audio" -> {
                            val waveformBars = remember(msg.id) {
                                listOf(0.35f, 0.65f, 0.45f, 0.85f, 0.55f, 0.95f, 0.70f, 0.40f, 0.80f, 0.60f, 0.90f, 0.50f, 0.75f, 0.45f, 0.85f, 0.65f, 0.50f, 0.35f)
                            }
                            val eqPhase = if (isPlayingVoice) {
                                val inf = androidx.compose.animation.core.rememberInfiniteTransition(label = "eq")
                                inf.animateFloat(
                                    initialValue = 0f,
                                    targetValue = 6.28f,
                                    animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                                        androidx.compose.animation.core.tween(900, easing = androidx.compose.animation.core.LinearEasing)
                                    ),
                                    label = "eqPhase"
                                ).value
                            } else 0f
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (isMine) Color.Black.copy(alpha = 0.2f) else c.surfaceMuted)
                                    .clickable(enabled = url != null) { if (url != null) onPlayVoice(url) }
                                    .padding(horizontal = 10.dp, vertical = 8.dp)
                            ) {
                                Icon(
                                    if (isPlayingVoice) Icons.Default.StopCircle else Icons.Default.PlayCircle,
                                    contentDescription = "Play voice note",
                                    tint = if (isMine) Color.White else c.accent,
                                    modifier = Modifier.size(32.dp)
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().height(24.dp),
                                        horizontalArrangement = Arrangement.spacedBy(2.5.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        waveformBars.forEachIndexed { i, h ->
                                            val barHeight = if (isPlayingVoice) {
                                                val wave = (kotlin.math.sin(eqPhase.toDouble() + i * 0.65) * 0.35 + 0.65).toFloat()
                                                (h * wave).coerceIn(0.22f, 1f)
                                            } else h
                                            Box(
                                                modifier = Modifier
                                                    .weight(1f)
                                                    .fillMaxHeight(barHeight)
                                                    .clip(RoundedCornerShape(2.dp))
                                                    .background(
                                                        if (isMine) Color.White.copy(alpha = if (isPlayingVoice) 0.96f else 0.72f)
                                                        else c.accent.copy(alpha = if (isPlayingVoice) 0.96f else 0.65f)
                                                    )
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        if (isPlayingVoice) "Playing voice note..." else "${attachment.durationSec ?: 0}s • Voice Note",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = subColor
                                    )
                                }
                            }
                        }
                        else -> {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isMine) Color.Black.copy(alpha = 0.2f) else c.surfaceMuted)
                                    .clickable(enabled = url != null) { if (url != null) onDownloadFile(url, attachment.displayName) }
                                    .padding(8.dp)
                            ) {
                                Icon(Icons.Default.Description, contentDescription = null, tint = if (isMine) Color.White else c.accent)
                                Spacer(Modifier.width(8.dp))
                                Text(attachment.displayName, style = MaterialTheme.typography.bodySmall, color = textColor, modifier = Modifier.weight(1f))
                                Icon(Icons.Default.Download, contentDescription = "Download", tint = subColor, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                } else {
                    Text(msg.messageText, style = MaterialTheme.typography.bodyMedium, color = textColor)
                }

                Spacer(Modifier.height(4.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    Text(IstTime.formatDisplayTime(msg.timestamp), style = MaterialTheme.typography.labelSmall, color = subColor)
                }
            }
        }

        if (msg.reactions.isNotEmpty()) {
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                msg.reactions.groupBy { it.emoji }.forEach { (emoji, list) ->
                    Surface(
                        onClick = { onQuickToggleEmoji(emoji) },
                        shape = RoundedCornerShape(50),
                        color = c.surface,
                        border = androidx.compose.foundation.BorderStroke(1.dp, c.accent.copy(alpha = 0.35f)),
                        shadowElevation = 2.dp
                    ) {
                        Text(
                            "$emoji ${list.size}",
                            style = MaterialTheme.typography.labelSmall,
                            color = c.textPrimary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                }
            }
        }
    }
}
