package com.edustride.app.data.call

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.util.Log
import com.edustride.app.BuildConfig
import com.edustride.app.data.realtime.CallPeerInfo
import com.edustride.app.data.realtime.RealtimeEvent
import com.edustride.app.data.realtime.RealtimeSocketManager
import com.edustride.app.data.repository.CacheRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule
import java.util.concurrent.Executors

data class CallParticipant(
    val socketId: String,
    val name: String,
    val role: String = "",
    val connectionState: String = "connecting" // connecting | connected | failed
)

data class ActiveRoomCallInfo(
    val room: String,
    val callerName: String,
    val hostEmail: String,
    val startTime: Long = System.currentTimeMillis()
)

data class VoiceCallState(
    val isInCall: Boolean = false,
    val isConnecting: Boolean = false,
    val isExpanded: Boolean = false,
    val room: String = "",
    val roomLabel: String = "",
    val isHost: Boolean = false,
    val isMuted: Boolean = false,
    val isSpeakerOn: Boolean = true,
    val durationSec: Int = 0,
    val participants: List<CallParticipant> = emptyList(),
    val activeRoomCalls: Map<String, ActiveRoomCallInfo> = emptyMap(),
    val incomingBanner: ActiveRoomCallInfo? = null,
    val studentCallsEnabled: Boolean = true,
    val errorMessage: String? = null
)

class NativeVoiceCallManager(
    context: Context,
    private val socketManager: RealtimeSocketManager
) {
    companion object {
        private const val TAG = "NativeVoiceCall"
        private const val LOCAL_AUDIO_TRACK_ID = "edustride_local_audio"
        private const val LOCAL_STREAM_ID = "edustride_audio_stream"
    }

    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val callScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val webrtcExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "EduStride-WebRTC").apply { isDaemon = true }
    }

    private val _state = MutableStateFlow(VoiceCallState())
    val state: StateFlow<VoiceCallState> = _state.asStateFlow()

    // Owned strictly by webrtcExecutor thread
    private var factoryInitialized = false
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var audioDeviceModule: JavaAudioDeviceModule? = null
    private var localAudioSource: AudioSource? = null
    private var localAudioTrack: AudioTrack? = null
    private val peerConnections = mutableMapOf<String, PeerConnection>()
    private val pendingIceCandidates = mutableMapOf<String, MutableList<IceCandidate>>()
    private val peerMetaMap = mutableMapOf<String, CallParticipant>()
    private var activeRoom: String = ""
    private var isCallActiveInternal: Boolean = false
    private var isCallHostInternal: Boolean = false
    private var optimisticallyCreatedRoom: String? = null

    // Audio focus / previous audio mode state
    private var previousAudioMode: Int = AudioManager.MODE_NORMAL
    private var audioFocusRequest: AudioFocusRequest? = null
    private var audioConfigured: Boolean = false

    // User identity synced from AppViewModel
    @Volatile private var currentUserEmail: String = ""
    @Volatile private var currentUserName: String = ""
    @Volatile private var currentUserIsStaff: Boolean = false

    private var durationTimerJob: Job? = null

    init {
        observeSocketEvents()
        observeSocketConnection()
    }

    fun syncUserIdentity(email: String?, displayName: String?, isStaff: Boolean) {
        currentUserEmail = email.orEmpty().trim()
        currentUserName = displayName.orEmpty().trim()
        currentUserIsStaff = isStaff
        if (currentUserEmail.isEmpty()) {
            leaveOrEndCall(terminateForAll = false)
            _state.update {
                it.copy(
                    activeRoomCalls = emptyMap(),
                    incomingBanner = null
                )
            }
        }
    }

    fun resetTenantState() {
        leaveOrEndCall(terminateForAll = false)
        _state.update {
            it.copy(
                activeRoomCalls = emptyMap(),
                incomingBanner = null,
                errorMessage = null
            )
        }
    }

    fun formatRoomLabel(room: String, customLabel: String? = null): String {
        if (!customLabel.isNullOrBlank()) return customLabel
        val trimmed = room.trim()
        return when {
            trimmed.startsWith("BATCH_", ignoreCase = true) -> "Special Batch Call"
            trimmed.isNotEmpty() -> "Class $trimmed Call"
            else -> "EduStride Voice Call"
        }
    }

    fun setExpanded(expanded: Boolean) {
        _state.update { it.copy(isExpanded = expanded && it.isInCall) }
    }

    fun dismissIncomingBanner() {
        _state.update { it.copy(incomingBanner = null) }
    }

    fun clearError() {
        _state.update { it.copy(errorMessage = null) }
    }

    fun setStudentCallsEnabledState(enabled: Boolean) {
        _state.update { it.copy(studentCallsEnabled = enabled) }
    }

    fun startOrJoinCall(
        room: String,
        asHost: Boolean,
        customRoomLabel: String? = null
    ) {
        val normalizedRoom = CacheRepository.normalizeRoomKey(room)
        if (normalizedRoom.isBlank()) return

        if (!socketManager.isConnected.value) {
            _state.update { it.copy(errorMessage = "Cannot start or join a call while reconnecting to server.") }
            return
        }

        val existingRoomCall = _state.value.activeRoomCalls[normalizedRoom]
        val studentAllowed = _state.value.studentCallsEnabled
        val shouldBeHost = (asHost && (currentUserIsStaff || studentAllowed)) ||
            (existingRoomCall != null &&
                currentUserEmail.isNotEmpty() &&
                existingRoomCall.hostEmail.equals(currentUserEmail, ignoreCase = true))

        if (!shouldBeHost && existingRoomCall == null) {
            _state.update {
                it.copy(
                    errorMessage = if (!currentUserIsStaff && !studentAllowed) {
                        "Student voice calls are currently disabled by staff."
                    } else {
                        "No active voice call in this room yet."
                    }
                )
            }
            return
        }

        val resolvedLabel = formatRoomLabel(normalizedRoom, customRoomLabel)

        webrtcExecutor.execute {
            if (isCallActiveInternal && activeRoom == normalizedRoom) {
                _state.update { it.copy(isExpanded = true, incomingBanner = null) }
                return@execute
            }
            if (isCallActiveInternal) {
                teardownCallLocked(notifyServer = true, terminateForAll = false)
            }

            try {
                _state.update {
                    it.copy(
                        isInCall = true,
                        isConnecting = true,
                        isExpanded = true,
                        room = normalizedRoom,
                        roomLabel = resolvedLabel,
                        isHost = shouldBeHost,
                        isMuted = false,
                        isSpeakerOn = true,
                        durationSec = 0,
                        participants = emptyList(),
                        incomingBanner = null,
                        errorMessage = null
                    )
                }

                ensureFactoryLocked()
                configureAudioForCall(speakerOn = true)
                createLocalAudioTrackLocked()

                activeRoom = normalizedRoom
                isCallActiveInternal = true
                isCallHostInternal = shouldBeHost

                val shouldCreateNewCall = existingRoomCall == null && shouldBeHost
                if (shouldCreateNewCall) {
                    val callerName = currentUserName.ifBlank { "Teacher" }
                    optimisticallyCreatedRoom = normalizedRoom
                    socketManager.emitStartCall(
                        room = normalizedRoom,
                        callerName = callerName,
                        hostEmail = currentUserEmail
                    )
                    val info = ActiveRoomCallInfo(
                        room = normalizedRoom,
                        callerName = callerName,
                        hostEmail = currentUserEmail,
                        startTime = System.currentTimeMillis()
                    )
                    _state.update { st ->
                        st.copy(
                            isConnecting = false,
                            activeRoomCalls = st.activeRoomCalls + (normalizedRoom to info)
                        )
                    }
                } else {
                    optimisticallyCreatedRoom = null
                    socketManager.emitJoinCall(normalizedRoom)
                    _state.update { it.copy(isConnecting = false) }
                }

                startDurationTimer()
            } catch (e: Throwable) {
                Log.e(TAG, "Failed to start/join native WebRTC call", e)
                teardownCallLocked(notifyServer = false, terminateForAll = false)
                _state.update {
                    it.copy(
                        isInCall = false,
                        isConnecting = false,
                        isExpanded = false,
                        errorMessage = e.message ?: "Failed to initialize audio call."
                    )
                }
            }
        }
    }

    fun toggleMute() {
        webrtcExecutor.execute {
            if (!isCallActiveInternal) return@execute
            val nextMuted = !_state.value.isMuted
            localAudioTrack?.setEnabled(!nextMuted)
            audioDeviceModule?.setMicrophoneMute(nextMuted)
            _state.update { it.copy(isMuted = nextMuted) }
        }
    }

    fun toggleSpeaker() {
        webrtcExecutor.execute {
            if (!isCallActiveInternal) return@execute
            val nextSpeaker = !_state.value.isSpeakerOn
            applySpeakerRoute(nextSpeaker)
            _state.update { it.copy(isSpeakerOn = nextSpeaker) }
        }
    }

    fun leaveOrEndCall(terminateForAll: Boolean) {
        webrtcExecutor.execute {
            teardownCallLocked(notifyServer = true, terminateForAll = terminateForAll)
        }
    }

    private fun observeSocketConnection() {
        callScope.launch {
            socketManager.isConnected.collect { connected ->
                if (!connected && _state.value.isInCall) {
                    webrtcExecutor.execute {
                        if (isCallActiveInternal) {
                            teardownCallLocked(notifyServer = false, terminateForAll = false)
                            _state.update {
                                it.copy(errorMessage = "Voice call disconnected — server connection interrupted.")
                            }
                        }
                    }
                }
            }
        }
    }

    private fun observeSocketEvents() {
        callScope.launch {
            socketManager.events.collect { ev ->
                when (ev) {
                    is RealtimeEvent.IncomingCall -> handleIncomingCall(ev)
                    is RealtimeEvent.CallEnded -> handleCallEnded(ev)
                    is RealtimeEvent.CallPeers -> webrtcExecutor.execute { handleCallPeersLocked(ev) }
                    is RealtimeEvent.CallPeerJoined -> webrtcExecutor.execute { handlePeerJoinedLocked(ev) }
                    is RealtimeEvent.CallPeerLeft -> webrtcExecutor.execute { handlePeerLeftLocked(ev) }
                    is RealtimeEvent.WebRtcOffer -> webrtcExecutor.execute { handleWebRtcOfferLocked(ev) }
                    is RealtimeEvent.WebRtcAnswer -> webrtcExecutor.execute { handleWebRtcAnswerLocked(ev) }
                    is RealtimeEvent.WebRtcIceCandidate -> webrtcExecutor.execute { handleWebRtcIceLocked(ev) }
                    is RealtimeEvent.CallSettingsUpdated -> {
                        _state.update { it.copy(studentCallsEnabled = ev.studentCallsEnabled) }
                    }
                    is RealtimeEvent.CallError -> {
                        webrtcExecutor.execute {
                            val optRoom = optimisticallyCreatedRoom
                            optimisticallyCreatedRoom = null
                            if (!optRoom.isNullOrBlank()) {
                                _state.update { st ->
                                    st.copy(
                                        activeRoomCalls = st.activeRoomCalls - optRoom,
                                        incomingBanner = if (st.incomingBanner?.room == optRoom) null else st.incomingBanner
                                    )
                                }
                            }
                            if (isCallActiveInternal) {
                                teardownCallLocked(notifyServer = false, terminateForAll = false)
                            }
                        }
                        _state.update { it.copy(errorMessage = ev.message) }
                    }
                    else -> Unit
                }
            }
        }
    }

    private fun handleIncomingCall(ev: RealtimeEvent.IncomingCall) {
        val normRoom = CacheRepository.normalizeRoomKey(ev.room)
        if (normRoom.isBlank()) return
        val info = ActiveRoomCallInfo(
            room = normRoom,
            callerName = ev.callerName,
            hostEmail = ev.hostEmail,
            startTime = ev.startTime
        )
        val isSelfHost = currentUserEmail.isNotEmpty() &&
            ev.hostEmail.equals(currentUserEmail, ignoreCase = true)

        _state.update { st ->
            val updatedMap = st.activeRoomCalls + (normRoom to info)
            val shouldShowBanner = !st.isInCall && !isSelfHost
            st.copy(
                activeRoomCalls = updatedMap,
                incomingBanner = if (shouldShowBanner) info else st.incomingBanner
            )
        }
    }

    private fun handleCallEnded(ev: RealtimeEvent.CallEnded) {
        val normRoom = CacheRepository.normalizeRoomKey(ev.room)
        if (normRoom.isBlank()) return
        _state.update { st ->
            st.copy(
                activeRoomCalls = st.activeRoomCalls - normRoom,
                incomingBanner = if (st.incomingBanner?.room == normRoom) null else st.incomingBanner
            )
        }
        webrtcExecutor.execute {
            if (isCallActiveInternal && activeRoom == normRoom) {
                teardownCallLocked(notifyServer = false, terminateForAll = false)
            }
        }
    }

    private fun handleCallPeersLocked(ev: RealtimeEvent.CallPeers) {
        if (!isCallActiveInternal) return
        val normRoom = CacheRepository.normalizeRoomKey(ev.room).ifBlank { activeRoom }
        if (normRoom != activeRoom) return
        val mySocketId = socketManager.currentSocketId().orEmpty()

        for (peer in ev.peers) {
            if (peer.socketId.isBlank() || peer.socketId == mySocketId) continue
            val pc = createPeerConnectionLocked(peer, normRoom) ?: continue
            val constraints = buildSdpConstraints()
            pc.createOffer(object : SimpleSdpObserver("createOffer") {
                override fun onCreateSuccess(sdp: SessionDescription?) {
                    if (sdp == null) return
                    webrtcExecutor.execute {
                        val currentPc = peerConnections[peer.socketId] ?: return@execute
                        currentPc.setLocalDescription(object : SimpleSdpObserver("setLocalOffer") {
                            override fun onSetSuccess() {
                                socketManager.emitWebRtcOffer(
                                    room = normRoom,
                                    targetSocketId = peer.socketId,
                                    type = sdp.type.canonicalForm(),
                                    sdp = sdp.description
                                )
                            }
                        }, sdp)
                    }
                }
            }, constraints)
        }
    }

    private fun handlePeerJoinedLocked(ev: RealtimeEvent.CallPeerJoined) {
        if (!isCallActiveInternal) return
        val normRoom = CacheRepository.normalizeRoomKey(ev.room).ifBlank { activeRoom }
        if (normRoom != activeRoom) return
        val mySocketId = socketManager.currentSocketId().orEmpty()
        val peer = ev.peer
        if (peer.socketId.isBlank() || peer.socketId == mySocketId) return

        // Register participant metadata immediately; the newly joined peer sends the SDP offer
        if (!peerMetaMap.containsKey(peer.socketId)) {
            peerMetaMap[peer.socketId] = CallParticipant(
                socketId = peer.socketId,
                name = peer.name,
                role = peer.role,
                connectionState = "connecting"
            )
            publishParticipantsLocked()
        }
    }

    private fun handlePeerLeftLocked(ev: RealtimeEvent.CallPeerLeft) {
        if (ev.socketId.isBlank()) return
        closePeerConnectionLocked(ev.socketId, preservePendingIce = false)
    }

    private fun handleWebRtcOfferLocked(ev: RealtimeEvent.WebRtcOffer) {
        if (!isCallActiveInternal) return
        val normRoom = CacheRepository.normalizeRoomKey(ev.room).ifBlank { activeRoom }
        if (normRoom != activeRoom) return

        val mySocketId = socketManager.currentSocketId().orEmpty()
        val existingPc = peerConnections[ev.fromSocketId]
        val hasOfferCollision = existingPc != null &&
            existingPc.signalingState() == PeerConnection.SignalingState.HAVE_LOCAL_OFFER
        val isPolite = mySocketId < ev.fromSocketId
        if (hasOfferCollision && !isPolite) {
            Log.d(TAG, "Ignoring colliding offer from ${ev.fromSocketId} (impolite peer)")
            return
        }

        val peerInfo = CallPeerInfo(
            socketId = ev.fromSocketId,
            name = ev.fromName,
            role = ev.fromRole
        )
        val pc = createPeerConnectionLocked(peerInfo, normRoom) ?: return
        val remoteDesc = SessionDescription(
            SessionDescription.Type.fromCanonicalForm(ev.sdpType.lowercase()),
            ev.sdp
        )

        pc.setRemoteDescription(object : SimpleSdpObserver("setRemoteOffer") {
            override fun onSetSuccess() {
                webrtcExecutor.execute {
                    val currentPc = peerConnections[ev.fromSocketId] ?: return@execute
                    flushPendingIceCandidatesLocked(ev.fromSocketId, currentPc)
                    currentPc.createAnswer(object : SimpleSdpObserver("createAnswer") {
                        override fun onCreateSuccess(answerSdp: SessionDescription?) {
                            if (answerSdp == null) return
                            webrtcExecutor.execute {
                                val pcNow = peerConnections[ev.fromSocketId] ?: return@execute
                                pcNow.setLocalDescription(object : SimpleSdpObserver("setLocalAnswer") {
                                    override fun onSetSuccess() {
                                        socketManager.emitWebRtcAnswer(
                                            room = normRoom,
                                            targetSocketId = ev.fromSocketId,
                                            type = answerSdp.type.canonicalForm(),
                                            sdp = answerSdp.description
                                        )
                                    }
                                }, answerSdp)
                            }
                        }
                    }, buildSdpConstraints())
                }
            }
        }, remoteDesc)
    }

    private fun handleWebRtcAnswerLocked(ev: RealtimeEvent.WebRtcAnswer) {
        if (!isCallActiveInternal) return
        val pc = peerConnections[ev.fromSocketId] ?: return
        val remoteDesc = SessionDescription(
            SessionDescription.Type.fromCanonicalForm(ev.sdpType.lowercase()),
            ev.sdp
        )
        pc.setRemoteDescription(object : SimpleSdpObserver("setRemoteAnswer") {
            override fun onSetSuccess() {
                webrtcExecutor.execute {
                    val currentPc = peerConnections[ev.fromSocketId] ?: return@execute
                    flushPendingIceCandidatesLocked(ev.fromSocketId, currentPc)
                }
            }
        }, remoteDesc)
    }

    private fun handleWebRtcIceLocked(ev: RealtimeEvent.WebRtcIceCandidate) {
        if (!isCallActiveInternal) return
        val candidate = IceCandidate(ev.sdpMid, ev.sdpMLineIndex, ev.candidate)
        val pc = peerConnections[ev.fromSocketId]
        if (pc != null && pc.remoteDescription != null) {
            try {
                pc.addIceCandidate(candidate)
            } catch (e: Exception) {
                Log.w(TAG, "addIceCandidate failed for ${ev.fromSocketId}", e)
            }
        } else {
            val queue = pendingIceCandidates.getOrPut(ev.fromSocketId) { mutableListOf() }
            if (queue.size < 100) {
                queue.add(candidate)
            }
        }
    }

    private fun flushPendingIceCandidatesLocked(socketId: String, pc: PeerConnection) {
        val queued = pendingIceCandidates.remove(socketId) ?: return
        for (cand in queued) {
            try {
                pc.addIceCandidate(cand)
            } catch (e: Exception) {
                Log.w(TAG, "Queued addIceCandidate failed for $socketId", e)
            }
        }
    }

    private fun ensureFactoryLocked() {
        if (peerConnectionFactory != null) return
        if (!factoryInitialized) {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(appContext)
                    .setEnableInternalTracer(false)
                    .createInitializationOptions()
            )
            factoryInitialized = true
        }
        val adm = JavaAudioDeviceModule.builder(appContext)
            .setAudioRecordErrorCallback(object : JavaAudioDeviceModule.AudioRecordErrorCallback {
                override fun onWebRtcAudioRecordInitError(errorMessage: String?) {
                    Log.e(TAG, "AudioRecord init error: $errorMessage")
                }

                override fun onWebRtcAudioRecordStartError(
                    errorCode: JavaAudioDeviceModule.AudioRecordStartErrorCode?,
                    errorMessage: String?
                ) {
                    Log.e(TAG, "AudioRecord start error ($errorCode): $errorMessage")
                }

                override fun onWebRtcAudioRecordError(errorMessage: String?) {
                    Log.e(TAG, "AudioRecord error: $errorMessage")
                }
            })
            .setAudioTrackErrorCallback(object : JavaAudioDeviceModule.AudioTrackErrorCallback {
                override fun onWebRtcAudioTrackInitError(errorMessage: String?) {
                    Log.e(TAG, "AudioTrack init error: $errorMessage")
                }

                override fun onWebRtcAudioTrackStartError(
                    errorCode: JavaAudioDeviceModule.AudioTrackStartErrorCode?,
                    errorMessage: String?
                ) {
                    Log.e(TAG, "AudioTrack start error ($errorCode): $errorMessage")
                }

                override fun onWebRtcAudioTrackError(errorMessage: String?) {
                    Log.e(TAG, "AudioTrack error: $errorMessage")
                }
            })
            .createAudioDeviceModule()
        audioDeviceModule = adm

        peerConnectionFactory = PeerConnectionFactory.builder()
            .setAudioDeviceModule(adm)
            .createPeerConnectionFactory()
    }

    private fun createLocalAudioTrackLocked() {
        val factory = peerConnectionFactory ?: throw IllegalStateException("PeerConnectionFactory unavailable")
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("googEchoCancellation", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googAutoGainControl", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googNoiseSuppression", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googHighpassFilter", "true"))
        }
        localAudioTrack?.dispose()
        localAudioTrack = null
        localAudioSource?.dispose()
        localAudioSource = null
        val source = factory.createAudioSource(constraints)
        val track = factory.createAudioTrack(LOCAL_AUDIO_TRACK_ID, source)
        track.setEnabled(true)
        localAudioSource = source
        localAudioTrack = track
    }

    private fun buildIceServers(): List<PeerConnection.IceServer> {
        val list = mutableListOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer(),
            PeerConnection.IceServer.builder("stun:stun1.l.google.com:19302").createIceServer()
        )
        val turnRaw = BuildConfig.TURN_URL.trim()
        if (turnRaw.isNotEmpty()) {
            val urls = turnRaw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
            if (urls.isNotEmpty()) {
                val builder = PeerConnection.IceServer.builder(urls)
                if (BuildConfig.TURN_USER.isNotBlank()) builder.setUsername(BuildConfig.TURN_USER.trim())
                if (BuildConfig.TURN_PASS.isNotBlank()) builder.setPassword(BuildConfig.TURN_PASS.trim())
                list.add(builder.createIceServer())
            }
        }
        return list
    }

    private fun buildSdpConstraints(): MediaConstraints = MediaConstraints().apply {
        mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
        mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
    }

    private fun createPeerConnectionLocked(peer: CallPeerInfo, room: String): PeerConnection? {
        closePeerConnectionLocked(peer.socketId, preservePendingIce = true)
        val factory = peerConnectionFactory ?: return null

        val rtcConfig = PeerConnection.RTCConfiguration(buildIceServers()).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }

        peerMetaMap[peer.socketId] = CallParticipant(
            socketId = peer.socketId,
            name = peer.name.ifBlank { "Participant" },
            role = peer.role,
            connectionState = "connecting"
        )
        publishParticipantsLocked()

        var createdPc: PeerConnection? = null
        val pc = factory.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
            override fun onIceCandidate(candidate: IceCandidate?) {
                if (candidate == null) return
                socketManager.emitWebRtcIceCandidate(
                    room = room,
                    targetSocketId = peer.socketId,
                    candidate = candidate.sdp,
                    sdpMid = candidate.sdpMid,
                    sdpMLineIndex = candidate.sdpMLineIndex
                )
            }

            override fun onTrack(transceiver: RtpTransceiver?) {
                val track = transceiver?.receiver?.track()
                if (track is AudioTrack) {
                    track.setEnabled(true)
                    track.setVolume(1.0)
                }
            }

            override fun onAddTrack(receiver: RtpReceiver?, mediaStreams: Array<out MediaStream>?) {
                val track = receiver?.track()
                if (track is AudioTrack) {
                    track.setEnabled(true)
                    track.setVolume(1.0)
                }
            }

            override fun onAddStream(stream: MediaStream?) {
                stream?.audioTracks?.forEach { track ->
                    track.setEnabled(true)
                    track.setVolume(1.0)
                }
            }

            override fun onConnectionChange(newState: PeerConnection.PeerConnectionState?) {
                webrtcExecutor.execute {
                    if (createdPc == null || peerConnections[peer.socketId] !== createdPc) return@execute
                    when (newState) {
                        PeerConnection.PeerConnectionState.CONNECTED -> {
                            peerMetaMap[peer.socketId]?.let { cur ->
                                peerMetaMap[peer.socketId] = cur.copy(connectionState = "connected")
                                publishParticipantsLocked()
                            }
                        }
                        PeerConnection.PeerConnectionState.FAILED,
                        PeerConnection.PeerConnectionState.CLOSED -> {
                            closePeerConnectionLocked(peer.socketId, preservePendingIce = false)
                        }
                        else -> Unit
                    }
                }
            }

            override fun onIceConnectionChange(newState: PeerConnection.IceConnectionState?) {
                webrtcExecutor.execute {
                    if (createdPc == null || peerConnections[peer.socketId] !== createdPc) return@execute
                    if (newState == PeerConnection.IceConnectionState.CONNECTED ||
                        newState == PeerConnection.IceConnectionState.COMPLETED
                    ) {
                        peerMetaMap[peer.socketId]?.let { cur ->
                            peerMetaMap[peer.socketId] = cur.copy(connectionState = "connected")
                            publishParticipantsLocked()
                        }
                    } else if (newState == PeerConnection.IceConnectionState.FAILED) {
                        closePeerConnectionLocked(peer.socketId, preservePendingIce = false)
                    }
                }
            }

            override fun onSignalingChange(newState: PeerConnection.SignalingState?) = Unit
            override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
            override fun onIceGatheringChange(newState: PeerConnection.IceGatheringState?) = Unit
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
            override fun onRemoveStream(stream: MediaStream?) = Unit
            override fun onDataChannel(dataChannel: DataChannel?) = Unit
            override fun onRenegotiationNeeded() = Unit
        }) ?: return null

        // Attach local audio track with an explicit MediaStream ID so web browsers receive event.streams[0]
        localAudioTrack?.let { track ->
            pc.addTrack(track, listOf(LOCAL_STREAM_ID))
        }

        createdPc = pc
        peerConnections[peer.socketId] = pc
        return pc
    }

    private fun closePeerConnectionLocked(socketId: String, preservePendingIce: Boolean) {
        val pc = peerConnections.remove(socketId)
        if (pc != null) {
            try {
                pc.close()
                pc.dispose()
            } catch (e: Exception) {
                Log.w(TAG, "Error closing PeerConnection for $socketId", e)
            }
        }
        if (!preservePendingIce) {
            pendingIceCandidates.remove(socketId)
            peerMetaMap.remove(socketId)
            publishParticipantsLocked()
        }
    }

    private fun publishParticipantsLocked() {
        val snapshot = peerMetaMap.values.toList()
        _state.update { it.copy(participants = snapshot) }
    }

    private fun teardownCallLocked(notifyServer: Boolean, terminateForAll: Boolean) {
        val roomToLeave = activeRoom
        val wasActive = isCallActiveInternal
        val wasHost = isCallHostInternal

        stopDurationTimer()

        val peerIds = peerConnections.keys.toList()
        for (id in peerIds) {
            val pc = peerConnections.remove(id)
            try {
                pc?.close()
                pc?.dispose()
            } catch (_: Exception) {
            }
        }
        pendingIceCandidates.clear()
        peerMetaMap.clear()

        try {
            localAudioTrack?.setEnabled(false)
            localAudioTrack?.dispose()
        } catch (_: Exception) {
        }
        localAudioTrack = null

        try {
            localAudioSource?.dispose()
        } catch (_: Exception) {
        }
        localAudioSource = null

        audioDeviceModule?.setMicrophoneMute(false)
        restoreAudioAfterCall()

        if (notifyServer && wasActive && roomToLeave.isNotBlank() && socketManager.isConnected.value) {
            if (terminateForAll && (wasHost || currentUserIsStaff)) {
                socketManager.emitEndCall(roomToLeave)
            } else {
                socketManager.emitLeaveCall(roomToLeave)
            }
        }

        activeRoom = ""
        isCallActiveInternal = false
        isCallHostInternal = false

        _state.update { st ->
            st.copy(
                isInCall = false,
                isConnecting = false,
                isExpanded = false,
                room = "",
                roomLabel = "",
                isHost = false,
                isMuted = false,
                isSpeakerOn = true,
                durationSec = 0,
                participants = emptyList(),
                activeRoomCalls = if (terminateForAll && roomToLeave.isNotBlank()) {
                    st.activeRoomCalls - roomToLeave
                } else {
                    st.activeRoomCalls
                }
            )
        }
    }

    private fun configureAudioForCall(speakerOn: Boolean) {
        try {
            if (!audioConfigured) {
                previousAudioMode = audioManager.mode
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener { }
                    .build()
                audioFocusRequest = req
                audioManager.requestAudioFocus(req)
                audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
                audioConfigured = true
            }
            applySpeakerRoute(speakerOn)
        } catch (e: Exception) {
            Log.w(TAG, "AudioManager configuration warning", e)
        }
    }

    private fun applySpeakerRoute(speakerOn: Boolean) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val devices = audioManager.availableCommunicationDevices
                val target = if (speakerOn) {
                    devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                } else {
                    devices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                            it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                            it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                            it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                    } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
                }
                if (target != null) {
                    audioManager.setCommunicationDevice(target)
                }
            } else {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = speakerOn
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to switch audio route (speaker=$speakerOn)", e)
        }
    }

    private fun restoreAudioAfterCall() {
        if (!audioConfigured) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = false
            }
            audioManager.mode = previousAudioMode
            audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        } catch (e: Exception) {
            Log.w(TAG, "Error restoring AudioManager state", e)
        } finally {
            audioFocusRequest = null
            audioConfigured = false
        }
    }

    private fun startDurationTimer() {
        stopDurationTimer()
        durationTimerJob = callScope.launch {
            while (isActive) {
                delay(1000L)
                _state.update { st ->
                    if (st.isInCall) st.copy(durationSec = st.durationSec + 1) else st
                }
            }
        }
    }

    private fun stopDurationTimer() {
        durationTimerJob?.cancel()
        durationTimerJob = null
    }

    private open class SimpleSdpObserver(private val label: String) : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription?) = Unit
        override fun onSetSuccess() = Unit
        override fun onCreateFailure(error: String?) {
            Log.e(TAG, "SDP $label create failure: $error")
        }

        override fun onSetFailure(error: String?) {
            Log.e(TAG, "SDP $label set failure: $error")
        }
    }
}
