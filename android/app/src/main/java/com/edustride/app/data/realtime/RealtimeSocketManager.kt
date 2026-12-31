package com.edustride.app.data.realtime

import android.content.Context
import android.util.Log
import com.edustride.app.SecureTokenStore
import com.edustride.app.data.local.AppPreferences
import com.edustride.app.data.model.*
import io.socket.client.IO
import io.socket.client.Socket
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

data class CallPeerInfo(
    val socketId: String,
    val name: String,
    val role: String = "",
    val userId: String = ""
)

sealed class RealtimeEvent {
    data class NewMessage(val message: ChatMessageDto) : RealtimeEvent()
    data class ReactionUpdated(val room: String, val messageId: String, val reactions: List<ChatReactionDto>) : RealtimeEvent()
    data class MessageDeleted(val messageId: String) : RealtimeEvent()
    data class RoomMembers(val room: String, val members: List<RoomMemberDto>) : RealtimeEvent()
    data class TypingStatus(val room: String, val senderId: String, val senderName: String, val isTyping: Boolean) : RealtimeEvent()
    data class NewStudyMaterial(val title: String, val body: String, val classLevel: String, val isSpecialBatch: Boolean) : RealtimeEvent()
    data class NewNotice(val subject: String, val body: String, val classLevel: String) : RealtimeEvent()
    data class AttendanceUpdated(val classLevel: String, val date: String, val sessionName: String, val source: String) : RealtimeEvent()
    data class GateScan(val log: GateEntryLogDto) : RealtimeEvent()
    data class SessionPromoted(
        val oldClass: String = "",
        val newClass: String = "",
        val academicYear: Int = 0,
        val count: Int = 0,
        val rollback: Boolean = false
    ) : RealtimeEvent()
    data class GateDeviceUpdated(val device: BiometricDeviceDto) : RealtimeEvent()
    data class GateCommandUpdate(
        val deviceId: String,
        val commandId: String,
        val action: String,
        val slotId: Int?,
        val status: String,
        val step: String,
        val progress: Int,
        val message: String,
        val studentId: String?,
        val studentName: String,
        val fingerIndex: Int,
        val fingerLabel: String,
        val duplicateStudentName: String,
        val enrolledCount: Int?,
        val queueLength: Int
    ) : RealtimeEvent()
    data class IncomingCall(
        val room: String,
        val callerName: String,
        val hostEmail: String,
        val hostSocketId: String = "",
        val startTime: Long = System.currentTimeMillis()
    ) : RealtimeEvent()
    data class CallEnded(val room: String) : RealtimeEvent()
    data class CallPeers(val room: String, val peers: List<CallPeerInfo>) : RealtimeEvent()
    data class CallPeerJoined(val room: String, val peer: CallPeerInfo) : RealtimeEvent()
    data class CallPeerLeft(val room: String, val socketId: String) : RealtimeEvent()
    data class WebRtcOffer(
        val room: String,
        val fromSocketId: String,
        val fromName: String,
        val fromRole: String,
        val sdpType: String,
        val sdp: String
    ) : RealtimeEvent()
    data class WebRtcAnswer(
        val room: String,
        val fromSocketId: String,
        val fromName: String,
        val fromRole: String,
        val sdpType: String,
        val sdp: String
    ) : RealtimeEvent()
    data class WebRtcIceCandidate(
        val room: String,
        val fromSocketId: String,
        val fromName: String,
        val fromRole: String,
        val candidate: String,
        val sdpMid: String,
        val sdpMLineIndex: Int
    ) : RealtimeEvent()
    data class CallSettingsUpdated(val studentCallsEnabled: Boolean) : RealtimeEvent()
    data class CallError(val message: String) : RealtimeEvent()
}

class RealtimeSocketManager(
    private val context: Context,
    private val prefs: AppPreferences
) {
    companion object {
        private const val TAG = "RealtimeSocket"
    }

    private fun JSONObject.optCleanString(key: String, fallback: String = ""): String {
        if (!has(key) || isNull(key)) return fallback
        val v = optString(key, fallback)
        return if (v == "null") fallback else v
    }

    private val lock = Any()
    private var socket: Socket? = null
    private var currentToken: String = ""
    private var currentServerUrl: String = ""
    private var currentInstitutionId: String = ""
    private var joinedRooms: Set<String> = emptySet()
    private var activeChatRoom: String? = null
    private var activeChatHidden: Boolean = false

    private val _isConnected = MutableStateFlow(false)
    val isConnected = _isConnected.asStateFlow()

    private val _events = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 256)
    val events = _events.asSharedFlow()

    fun currentSocketId(): String? = synchronized(lock) { socket?.id() }

    fun connect(rooms: Collection<String>) {
        val token = SecureTokenStore.readToken(context)
        val serverUrl = prefs.getApiBaseUrl()
        val instId = prefs.getActiveInstitutionId()
        if (token.isEmpty() || serverUrl.isEmpty()) return

        synchronized(lock) {
            joinedRooms = rooms.map { it.trim() }.filter { it.isNotEmpty() }.toSet()
            if (socket?.connected() == true &&
                currentToken == token &&
                currentServerUrl == serverUrl &&
                currentInstitutionId == instId
            ) {
                emitRoomJoins(socket!!, joinedRooms)
                return
            }
            disconnectLocked()
            currentToken = token
            currentServerUrl = serverUrl
            currentInstitutionId = instId

            try {
                val opts = IO.Options().apply {
                    transports = arrayOf("polling", "websocket")
                    reconnection = true
                    reconnectionDelay = 2000L
                    reconnectionDelayMax = 15000L
                    timeout = 20000L
                    auth = buildMap {
                        put("token", token)
                        if (instId.isNotBlank()) put("institutionId", instId)
                    }
                }
                val s = IO.socket(serverUrl, opts)
                socket = s
                registerListeners(s)
                s.connect()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to initialize Socket.IO client", e)
            }
        }
    }

    fun updateRooms(rooms: Collection<String>) {
        synchronized(lock) {
            joinedRooms = rooms.map { it.trim() }.filter { it.isNotEmpty() }.toSet()
            socket?.takeIf { it.connected() }?.let { emitRoomJoins(it, joinedRooms) }
        }
    }

    fun disconnect() {
        synchronized(lock) {
            activeChatRoom = null
            disconnectLocked()
        }
    }

    private fun disconnectLocked() {
        socket?.off()
        socket?.disconnect()
        socket = null
        currentToken = ""
        currentServerUrl = ""
        currentInstitutionId = ""
        _isConnected.value = false
    }

    private fun emitRoomJoins(s: Socket, rooms: Set<String>) {
        val unique = linkedSetOf<String>()
        for (r in rooms) {
            unique.add(r)
            if (!r.startsWith("BATCH_", true) && !r.startsWith("USER_", true)) {
                unique.add(r.uppercase())
            }
        }
        unique.add("ALL")
        for (r in unique) {
            s.emit("join_room", r)
        }
        activeChatRoom?.let { room ->
            s.emit("join_room_chat", JSONObject().put("class_level", room).put("is_hidden", activeChatHidden))
        }
    }

    fun joinChatRoom(room: String, isHidden: Boolean) {
        synchronized(lock) {
            activeChatRoom = room
            activeChatHidden = isHidden
            socket?.emit("join_room_chat", JSONObject().put("class_level", room).put("is_hidden", isHidden))
        }
    }

    fun leaveChatRoom() {
        synchronized(lock) {
            activeChatRoom = null
            socket?.emit("leave_room_chat")
        }
    }

    fun isViewingChatRoom(room: String): Boolean {
        val active = synchronized(lock) { activeChatRoom } ?: return false
        return active.trim().equals(room.trim(), ignoreCase = true)
    }

    fun toggleIncognito(room: String, isHidden: Boolean) {
        synchronized(lock) {
            activeChatHidden = isHidden
            socket?.emit("toggle_incognito", JSONObject().put("class_level", room).put("is_hidden", isHidden))
        }
    }

    fun emitTyping(room: String, isTyping: Boolean) {
        socket?.emit("typing_status", JSONObject().put("class_level", room).put("is_typing", isTyping))
    }

    fun sendMessage(room: String, messageText: String, replyToId: String? = null) {
        val payload = JSONObject()
            .put("class_level", room)
            .put("message_text", messageText)
        if (!replyToId.isNullOrBlank()) {
            payload.put("reply_to", replyToId)
        }
        socket?.emit("send_message", payload)
    }

    fun toggleReaction(room: String, messageId: String, emoji: String) {
        socket?.emit(
            "add_reaction",
            JSONObject()
                .put("class_level", room)
                .put("message_id", messageId)
                .put("emoji", emoji)
        )
    }

    fun deleteMessage(room: String, messageId: String) {
        socket?.emit(
            "delete_message",
            JSONObject()
                .put("class_level", room)
                .put("message_id", messageId)
        )
    }

    // =========================================================================
    // WebRTC Voice Call Signaling Emitters (1:1 compatible with Web & Backend)
    // =========================================================================

    fun emitStartCall(room: String, callerName: String, hostEmail: String) {
        socket?.emit(
            "start_call",
            JSONObject()
                .put("class_level", room)
                .put("caller_name", callerName)
                .put("hostEmail", hostEmail)
        )
    }

    fun emitJoinCall(room: String) {
        socket?.emit("join_call", JSONObject().put("class_level", room))
    }

    fun emitLeaveCall(room: String) {
        socket?.emit("leave_call", JSONObject().put("class_level", room))
    }

    fun emitEndCall(room: String) {
        socket?.emit("end_call", JSONObject().put("class_level", room))
    }

    fun emitWebRtcOffer(room: String, targetSocketId: String, type: String, sdp: String) {
        val offerObj = JSONObject()
            .put("type", type.lowercase())
            .put("sdp", sdp)
        socket?.emit(
            "webrtc_offer",
            JSONObject()
                .put("class_level", room)
                .put("targetSocketId", targetSocketId)
                .put("offer", offerObj)
        )
    }

    fun emitWebRtcAnswer(room: String, targetSocketId: String, type: String, sdp: String) {
        val answerObj = JSONObject()
            .put("type", type.lowercase())
            .put("sdp", sdp)
        socket?.emit(
            "webrtc_answer",
            JSONObject()
                .put("class_level", room)
                .put("targetSocketId", targetSocketId)
                .put("answer", answerObj)
        )
    }

    fun emitWebRtcIceCandidate(
        room: String,
        targetSocketId: String,
        candidate: String,
        sdpMid: String?,
        sdpMLineIndex: Int
    ) {
        val candObj = JSONObject()
            .put("candidate", candidate)
            .put("sdpMid", sdpMid ?: "")
            .put("sdpMLineIndex", sdpMLineIndex)
        socket?.emit(
            "webrtc_ice_candidate",
            JSONObject()
                .put("class_level", room)
                .put("targetSocketId", targetSocketId)
                .put("candidate", candObj)
        )
    }

    private fun registerListeners(s: Socket) {
        s.on(Socket.EVENT_CONNECT) {
            if (socket !== s) return@on
            _isConnected.value = true
            synchronized(lock) { emitRoomJoins(s, joinedRooms) }
        }

        s.on(Socket.EVENT_DISCONNECT) {
            if (socket !== s) return@on
            _isConnected.value = false
        }

        s.on(Socket.EVENT_CONNECT_ERROR) { args ->
            if (socket !== s) return@on
            _isConnected.value = false
            val rawErr = args.firstOrNull()?.toString().orEmpty()
            Log.w(TAG, "Socket error: $rawErr")
            val lower = rawErr.lowercase()
            if (lower.contains("invalid") ||
                lower.contains("expired") ||
                lower.contains("authentication") ||
                lower.contains("inactive") ||
                lower.contains("invalidated") ||
                lower.contains("suspended") ||
                lower.contains("not found") ||
                lower.contains("not linked")
            ) {
                s.disconnect()
            }
        }

        s.on("new_message") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val msg = SharedGson.fromJson(obj.toString(), ChatMessageDto::class.java)
                _events.tryEmit(RealtimeEvent.NewMessage(msg))
            } catch (e: Exception) {
                Log.e(TAG, "parse new_message", e)
            }
        }

        s.on("message_reaction_updated") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val room = obj.optString("class_level")
                val msgId = obj.optString("message_id")
                val arr = obj.optJSONArray("reactions")
                val list = mutableListOf<ChatReactionDto>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val rObj = arr.optJSONObject(i) ?: continue
                        list.add(
                            ChatReactionDto(
                                id = rObj.optString("_id"),
                                emoji = rObj.optString("emoji"),
                                senderName = rObj.optString("sender_name"),
                                senderId = rObj.optString("sender_id")
                            )
                        )
                    }
                }
                _events.tryEmit(RealtimeEvent.ReactionUpdated(room, msgId, list))
            } catch (e: Exception) {
                Log.e(TAG, "parse message_reaction_updated", e)
            }
        }

        s.on("message_deleted") { args ->
            val msgId = args.firstOrNull()?.toString()?.trim().orEmpty()
            if (msgId.isNotEmpty()) {
                _events.tryEmit(RealtimeEvent.MessageDeleted(msgId))
            }
        }

        s.on("room_members") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val room = obj.optString("class_level")
                val arr = obj.optJSONArray("members")
                val members = mutableListOf<RoomMemberDto>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val m = arr.optJSONObject(i) ?: continue
                        members.add(
                            RoomMemberDto(
                                senderId = m.optString("sender_id"),
                                senderRole = m.optString("sender_role"),
                                senderName = m.optString("sender_name")
                            )
                        )
                    }
                }
                _events.tryEmit(RealtimeEvent.RoomMembers(room, members))
            } catch (e: Exception) {
                Log.e(TAG, "parse room_members", e)
            }
        }

        s.on("typing_status") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.TypingStatus(
                    room = obj.optString("class_level"),
                    senderId = obj.optString("sender_id"),
                    senderName = obj.optString("sender_name"),
                    isTyping = obj.optBoolean("is_typing", false)
                )
            )
        }

        s.on("new_study_material") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            val isBatch = obj.optBoolean("isSpecialBatch", false) || obj.optString("batchId").isNotBlank()
            val subject = obj.optString("subject")
            val chapter = obj.optString("chapter_name").ifBlank { obj.optString("title") }
            val title = if (isBatch) {
                "New Batch Notes: ${obj.optString("batch_name").ifBlank { "Special Batch" }}"
            } else {
                "New Study Material (Class ${obj.optString("class_level")})"
            }
            val body = listOf(subject, chapter).filter { it.isNotBlank() }.joinToString(" • ").ifBlank { "New handout uploaded" }
            _events.tryEmit(RealtimeEvent.NewStudyMaterial(title, body, obj.optString("class_level"), isBatch))
        }

        s.on("new_notice") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.NewNotice(
                    subject = obj.optString("subject").ifBlank { "EduStride Notice" },
                    body = obj.optString("body"),
                    classLevel = obj.optString("class_level")
                )
            )
        }

        s.on("attendance_updated") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.AttendanceUpdated(
                    classLevel = obj.optString("class_level"),
                    date = obj.optString("date"),
                    sessionName = obj.optString("session_name"),
                    source = obj.optString("source")
                )
            )
        }

        s.on("session_promoted") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.SessionPromoted(
                    oldClass = obj.optString("oldClass"),
                    newClass = obj.optString("newClass"),
                    academicYear = obj.optInt("academicYear", 0),
                    count = obj.optInt("count", 0),
                    rollback = obj.optBoolean("rollback", false)
                )
            )
        }

        s.on("gate_scan_event") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val log = SharedGson.fromJson(obj.toString(), GateEntryLogDto::class.java)
                _events.tryEmit(RealtimeEvent.GateScan(log))
            } catch (e: Exception) {
                Log.e(TAG, "parse gate_scan_event", e)
            }
        }

        s.on("gate_device_updated") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val dev = SharedGson.fromJson(obj.toString(), BiometricDeviceDto::class.java)
                _events.tryEmit(RealtimeEvent.GateDeviceUpdated(dev))
            } catch (e: Exception) {
                Log.e(TAG, "parse gate_device_updated", e)
            }
        }

        s.on("gate_command_update") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.GateCommandUpdate(
                    deviceId = obj.optString("device_id"),
                    commandId = obj.optString("command_id"),
                    action = obj.optString("action"),
                    slotId = if (obj.has("slot_id") && !obj.isNull("slot_id")) obj.optInt("slot_id") else null,
                    status = obj.optString("status"),
                    step = obj.optString("step"),
                    progress = obj.optInt("progress", 0),
                    message = obj.optString("message"),
                    studentId = obj.optCleanString("student_id").takeIf { it.isNotBlank() },
                    studentName = obj.optCleanString("student_name"),
                    fingerIndex = obj.optInt("finger_index", 1),
                    fingerLabel = obj.optCleanString("finger_label"),
                    duplicateStudentName = obj.optCleanString("duplicate_student_name"),
                    enrolledCount = if (obj.has("enrolled_count") && !obj.isNull("enrolled_count")) obj.optInt("enrolled_count") else null,
                    queueLength = obj.optInt("queue_length", 0)
                )
            )
        }

        s.on("incoming_call") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(
                RealtimeEvent.IncomingCall(
                    room = obj.optCleanString("class_level"),
                    callerName = obj.optCleanString("caller_name").ifBlank { "Someone" },
                    hostEmail = obj.optCleanString("hostEmail"),
                    hostSocketId = obj.optCleanString("hostSocketId"),
                    startTime = obj.optLong("startTime", System.currentTimeMillis())
                )
            )
        }

        s.on("call_ended") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            _events.tryEmit(RealtimeEvent.CallEnded(obj.optString("class_level")))
        }

        s.on("call_settings_updated") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            if (obj.has("student_calls_enabled")) {
                _events.tryEmit(RealtimeEvent.CallSettingsUpdated(obj.optBoolean("student_calls_enabled", true)))
            }
        }

        s.on("call_error") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            val msg = obj.optString("message").trim()
            if (msg.isNotEmpty()) {
                _events.tryEmit(RealtimeEvent.CallError(msg))
            }
        }

        s.on("call_peers") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val room = obj.optString("class_level")
                val arr = obj.optJSONArray("peers")
                val peers = mutableListOf<CallPeerInfo>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val p = arr.optJSONObject(i) ?: continue
                        val sid = p.optString("socketId").trim()
                        if (sid.isNotEmpty()) {
                            peers.add(
                                CallPeerInfo(
                                    socketId = sid,
                                    name = p.optString("name").ifBlank { "Participant" },
                                    role = p.optString("role"),
                                    userId = p.optString("userId")
                                )
                            )
                        }
                    }
                }
                _events.tryEmit(RealtimeEvent.CallPeers(room, peers))
            } catch (e: Exception) {
                Log.e(TAG, "parse call_peers", e)
            }
        }

        s.on("call_peer_joined") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val room = obj.optString("class_level")
                val p = obj.optJSONObject("peer") ?: return@on
                val sid = p.optString("socketId").trim()
                if (sid.isNotEmpty()) {
                    _events.tryEmit(
                        RealtimeEvent.CallPeerJoined(
                            room = room,
                            peer = CallPeerInfo(
                                socketId = sid,
                                name = p.optString("name").ifBlank { "Participant" },
                                role = p.optString("role"),
                                userId = p.optString("userId")
                            )
                        )
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, "parse call_peer_joined", e)
            }
        }

        s.on("call_peer_left") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            val room = obj.optString("class_level")
            val sid = obj.optString("socketId").trim()
            if (sid.isNotEmpty()) {
                _events.tryEmit(RealtimeEvent.CallPeerLeft(room, sid))
            }
        }

        s.on("webrtc_offer") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val offerObj = obj.optJSONObject("offer") ?: return@on
                val fromSocketId = obj.optString("fromSocketId").trim()
                val sdp = offerObj.optString("sdp")
                val sdpType = offerObj.optString("type", "offer")
                if (fromSocketId.isNotEmpty() && sdp.isNotEmpty()) {
                    _events.tryEmit(
                        RealtimeEvent.WebRtcOffer(
                            room = obj.optString("class_level"),
                            fromSocketId = fromSocketId,
                            fromName = obj.optString("fromName").ifBlank { "Participant" },
                            fromRole = obj.optString("fromRole"),
                            sdpType = sdpType,
                            sdp = sdp
                        )
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, "parse webrtc_offer", e)
            }
        }

        s.on("webrtc_answer") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val answerObj = obj.optJSONObject("answer") ?: return@on
                val fromSocketId = obj.optString("fromSocketId").trim()
                val sdp = answerObj.optString("sdp")
                val sdpType = answerObj.optString("type", "answer")
                if (fromSocketId.isNotEmpty() && sdp.isNotEmpty()) {
                    _events.tryEmit(
                        RealtimeEvent.WebRtcAnswer(
                            room = obj.optString("class_level"),
                            fromSocketId = fromSocketId,
                            fromName = obj.optString("fromName").ifBlank { "Participant" },
                            fromRole = obj.optString("fromRole"),
                            sdpType = sdpType,
                            sdp = sdp
                        )
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, "parse webrtc_answer", e)
            }
        }

        s.on("webrtc_ice_candidate") { args ->
            val obj = args.firstOrNull() as? JSONObject ?: return@on
            try {
                val candObj = obj.optJSONObject("candidate") ?: return@on
                val fromSocketId = obj.optString("fromSocketId").trim()
                val candidate = candObj.optString("candidate")
                if (fromSocketId.isNotEmpty() && candidate.isNotEmpty()) {
                    _events.tryEmit(
                        RealtimeEvent.WebRtcIceCandidate(
                            room = obj.optString("class_level"),
                            fromSocketId = fromSocketId,
                            fromName = obj.optString("fromName").ifBlank { "Participant" },
                            fromRole = obj.optString("fromRole"),
                            candidate = candidate,
                            sdpMid = candObj.optCleanString("sdpMid"),
                            sdpMLineIndex = candObj.optInt("sdpMLineIndex", 0)
                        )
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, "parse webrtc_ice_candidate", e)
            }
        }
    }
}
