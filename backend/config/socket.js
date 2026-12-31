import path from 'path';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import ChatMessage from '../models/ChatMessage.js';
import ClassLevel from '../models/ClassLevel.js';
import Institution from '../models/Institution.js';
import User from '../models/User.js';
import SpecialBatch from '../models/SpecialBatch.js';
import SystemSetting from '../models/SystemSetting.js';
import { isValidChatAttachmentContent } from '../utils/fileValidation.js';
import { deleteFromCloud } from '../services/cloudStorage.js';
import { createLogger } from '../utils/logger.js';

const socketLog = createLogger('SOCKET');
const callLog = createLogger('CALL');

const extractOwnedChatAttachmentUrl = (messageText) => {
  if (typeof messageText !== 'string') return null;
  const trimmed = messageText.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    const content = parsed?.isAttachment === true ? String(parsed.content || '').trim() : '';
    if (!content || content.includes('\0') || content.includes('\\')) return null;

    if (content.startsWith('/uploads/chat/')) {
      const normalized = path.posix.normalize(content);
      return normalized.startsWith('/uploads/chat/') ? normalized : null;
    }

    if (/^https:\/\//i.test(content)) {
      const parsedUrl = new URL(content);
      if (
        parsedUrl.hostname.toLowerCase() === 'res.cloudinary.com' &&
        !parsedUrl.pathname.includes('..') &&
        /\/(?:image|video|raw)\/upload\/(?:v\d+\/)?aether_portal\/chat_attachments\//i.test(parsedUrl.pathname)
      ) {
        return content;
      }
    }
  } catch {
    return null;
  }
  return null;
};

const escapeRegexLiteral = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const activeCalls = new Map(); // scopedRoom -> callDetails
const callParticipants = new Map(); // scopedRoom -> Map<socketId, { socketId, name, role, userId }>
const roomMembers = new Map(); // scopedRoom -> Map<socketId, { sender_id, sender_name, sender_role }>
let ioInstance = null;
const studentCallsCache = new Map(); // instId -> { value: boolean, at: number }
const CALL_SETTINGS_TTL_MS = 20 * 1000;

export const normalizeRoom = (rawRoom) => {
  if (rawRoom === null || rawRoom === undefined) return '';
  const trimmed = String(rawRoom).trim();
  if (!trimmed) return '';
  if (/^batch_[0-9a-fA-F]{24}$/i.test(trimmed)) {
    return `BATCH_${trimmed.slice(6)}`;
  }
  if (/^user_[0-9a-fA-F]{24}$/i.test(trimmed)) {
    return `USER_${trimmed.slice(5)}`;
  }
  return trimmed.toUpperCase();
};

export const scopeRoom = (institutionId, rawRoom) => {
  if (!institutionId) return '';
  const norm = normalizeRoom(rawRoom);
  if (!norm) return '';
  return `INST_${String(institutionId)}:${norm}`;
};

const unscopeRoom = (scopedRoom) => {
  if (!scopedRoom || typeof scopedRoom !== 'string') return '';
  const idx = scopedRoom.indexOf(':');
  return idx >= 0 ? scopedRoom.slice(idx + 1) : scopedRoom;
};

export const getStudentCallsEnabled = async (institutionId = null) => {
  if (!institutionId) return true;
  const key = String(institutionId);
  const cached = studentCallsCache.get(key);
  if (cached && (Date.now() - cached.at < CALL_SETTINGS_TTL_MS)) {
    return cached.value;
  }
  try {
    const setting = await SystemSetting.findOne({ institution: institutionId, key: 'student_calls_enabled' }).lean();
    let value;
    if (setting !== null && setting !== undefined) {
      value = Boolean(setting.value);
    } else {
      const inst = await Institution.findById(institutionId).select('settings.student_calls_enabled').lean();
      value = inst?.settings?.student_calls_enabled !== false;
    }
    studentCallsCache.set(key, { value, at: Date.now() });
    return value;
  } catch (err) {
    socketLog.error('Call settings read error', { err, instId: key });
    return cached ? cached.value : true;
  }
};

export const setStudentCallsEnabledCache = (institutionId, enabled) => {
  if (!institutionId) return;
  const key = String(institutionId);
  const val = Boolean(enabled);
  studentCallsCache.set(key, { value: val, at: Date.now() });
  if (ioInstance) {
    ioInstance.to(scopeRoom(key, 'ALL')).emit('call_settings_updated', { student_calls_enabled: val });
  }
};

export const emitToInstitutionRoom = (institutionId, rooms, event, payload) => {
  if (!ioInstance || !institutionId) return false;
  const list = (Array.isArray(rooms) ? rooms : [rooms])
    .map(r => scopeRoom(institutionId, r))
    .filter(Boolean);
  if (list.length === 0) return false;
  let emitter = ioInstance.to(list[0]);
  for (let i = 1; i < list.length; i++) {
    emitter = emitter.to(list[i]);
  }
  emitter.emit(event, payload);
  return true;
};

export const getIO = () => ioInstance;

export const closeSocket = async () => {
  if (!ioInstance) return;
  try {
    await new Promise((resolve) => ioInstance.close(() => resolve()));
  } catch (err) {
    socketLog.error('Socket close error', { err });
  } finally {
    ioInstance = null;
  }
};

export const disconnectUserSockets = (userId) => {
  try {
    if (!ioInstance || !userId) return;
    ioInstance.in(`AUTH_USER_${String(userId)}`).disconnectSockets(true);
  } catch (err) {
    socketLog.error('Socket disconnect user error', { err });
  }
};

export const disconnectInstitutionSockets = (institutionId) => {
  try {
    if (!ioInstance || !institutionId) return;
    ioInstance.in(`AUTH_INST_${String(institutionId)}`).disconnectSockets(true);
  } catch (err) {
    socketLog.error('Socket disconnect institution error', { err });
  }
};

const MAX_PLAIN_MESSAGE_LEN = 4000;
const MAX_ATTACHMENT_MESSAGE_LEN = 6.5 * 1024 * 1024;
const MAX_EMOJI_LEN = 16;
const MAX_REACTIONS_PER_MESSAGE = 200;

const allowSocketEvent = (socket, bucket, limit, windowMs) => {
  if (!socket.data.rateBuckets) socket.data.rateBuckets = new Map();
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (socket.data.rateBuckets.get(bucket) || []).filter(ts => ts > cutoff);
  if (recent.length >= limit) {
    socket.data.rateBuckets.set(bucket, recent);
    return false;
  }
  recent.push(now);
  socket.data.rateBuckets.set(bucket, recent);
  return true;
};

const isStaffUser = (user) => Boolean(user && (user.role === 'PlatformAdmin' || user.role === 'SuperAdmin' || user.role === 'Teacher'));

const getSocketSender = (user) => ({
  sender_id: String(user._id),
  sender_role: user.role === 'PlatformAdmin' ? 'SuperAdmin' : user.role,
  sender_name:
    user.studentProfile?.name ||
    (user.role === 'PlatformAdmin' ? 'Platform Owner' : (user.role === 'SuperAdmin' ? 'Admin' : (user.email ? user.email.split('@')[0] : 'Teacher')))
});

export const initSocket = (server) => {
  const allowedOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
    : (process.env.NODE_ENV === 'production'
      ? ['https://edustride.in', 'https://www.edustride.in']
      : '*');

  const io = new Server(server, {
    maxHttpBufferSize: 8 * 1024 * 1024, // 8 MB for chat/attachment payloads
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST']
    }
  });
  ioInstance = io;

  // Enforce JWT authentication + institution isolation on every Socket.IO connection
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : null;
      const token = socket.handshake.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(String(token), process.env.JWT_SECRET);
      const user = await User.findById(decoded.id)
        .select('-password')
        .populate('studentProfile', 'class_level name status institution')
        .populate('institution', 'name code status settings');
      if (!user) {
        return next(new Error('User not found'));
      }
      if ((decoded.tv ?? 0) !== (user.tokenVersion || 0)) {
        return next(new Error('Session invalidated'));
      }

      if (user.role === 'PlatformAdmin') {
        const rawTargetInstId = socket.handshake.auth?.institutionId;
        if (rawTargetInstId && /^[0-9a-fA-F]{24}$/.test(String(rawTargetInstId))) {
          const targetInst = await Institution.findById(rawTargetInstId).select('_id status').lean();
          if (!targetInst) {
            return next(new Error('Target institution not found'));
          }
          socket.institutionId = String(targetInst._id);
        } else {
          socket.institutionId = null;
        }
        socket.user = user;
        return next();
      }

      if (!user.institution || !user.institution._id) {
        return next(new Error('Account is not linked to an institution'));
      }
      if (user.institution.status !== 'Active') {
        return next(new Error('Institution is currently suspended'));
      }

      if (
        user.role === 'Student' &&
        (!user.studentProfile ||
          user.studentProfile.status !== 'Active' ||
          String(user.studentProfile.institution) !== String(user.institution._id))
      ) {
        return next(new Error('Student account is inactive or graduated'));
      }

      socket.institutionId = String(user.institution._id);
      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Invalid or expired authentication token'));
    }
  });

  const canJoinRoom = async (user, instId, rawRoom) => {
    if (!user || !instId || !rawRoom) return false;
    const room = normalizeRoom(rawRoom);
    if (!room) return false;

    // Never allow any client (including staff) to manually join internal AUTH_* or cross-tenant rooms
    if (room.startsWith('AUTH_USER_') || room.startsWith('AUTH_INST_') || room.startsWith('INST_')) return false;

    if (isStaffUser(user)) {
      if (room === 'ALL' || room === 'GATE_MONITOR') return true;
      if (room.startsWith('USER_')) {
        return /^[0-9a-fA-F]{24}$/.test(room.slice(5));
      }
      if (room.startsWith('BATCH_')) {
        const batchId = room.slice(6);
        if (!/^[0-9a-fA-F]{24}$/.test(batchId)) return false;
        return Boolean(await SpecialBatch.exists({ _id: batchId, institution: instId }));
      }
      return Boolean(await ClassLevel.exists({ institution: instId, name: room }));
    }

    // Restricted staff-only rooms
    if (room === 'GATE_MONITOR') return false;

    const ownStudentId = user.studentProfile?._id?.toString() || user.studentProfile?.toString() || '';

    // Personal student room: only the owning student may join
    if (room.startsWith('USER_')) {
      const targetStudentId = room.slice(5);
      return Boolean(ownStudentId && targetStudentId === ownStudentId);
    }

    // Broadcast room
    if (room === 'ALL') return true;

    // Special batch room: verify student enrollment in SpecialBatch inside same institution
    if (room.startsWith('BATCH_')) {
      const batchId = room.slice(6);
      if (!ownStudentId || !/^[0-9a-fA-F]{24}$/.test(batchId)) {
        return false;
      }
      const enrolled = await SpecialBatch.exists({ _id: batchId, institution: instId, students: ownStudentId });
      return Boolean(enrolled);
    }

    // Standard class room: only the student's own class
    const ownClass = user.studentProfile?.class_level?.trim().toUpperCase();
    return Boolean(ownClass && room === ownClass);
  };

  const canAccessChatRoom = async (user, instId, room) => {
    if (!user || !instId || !room) return false;
    if (room === 'GATE_MONITOR' || room.startsWith('USER_') || room.startsWith('AUTH_') || room.startsWith('INST_')) return false;
    if (room === 'ALL' && !isStaffUser(user)) return false;
    return canJoinRoom(user, instId, room);
  };

  const sendMembersList = (scopedRoomKey) => {
    const membersMap = roomMembers.get(scopedRoomKey);
    const membersList = membersMap ? Array.from(membersMap.values()) : [];

    // De-duplicate members by sender_id
    const uniqueMembers = [];
    const seen = new Set();
    for (const m of membersList) {
      if (!seen.has(m.sender_id)) {
        seen.add(m.sender_id);
        uniqueMembers.push(m);
      }
    }
    io.to(scopedRoomKey).emit('room_members', {
      class_level: unscopeRoom(scopedRoomKey),
      members: uniqueMembers
    });
  };

  const removeUserFromRooms = (socketId) => {
    for (const [scopedRoomKey, members] of roomMembers.entries()) {
      if (members.has(socketId)) {
        members.delete(socketId);
        sendMembersList(scopedRoomKey);
        if (members.size === 0) {
          roomMembers.delete(scopedRoomKey);
        }
      }
    }
  };

  const removeSocketFromCall = (scopedRoomKey, socketId, { immediateHostEnd = false } = {}) => {
    const rawRoom = unscopeRoom(scopedRoomKey);
    const participants = callParticipants.get(scopedRoomKey);
    if (participants && participants.has(socketId)) {
      participants.delete(socketId);
      for (const peer of participants.values()) {
        io.to(peer.socketId).emit('call_peer_left', {
          class_level: rawRoom,
          socketId
        });
      }
      if (participants.size === 0) {
        callParticipants.delete(scopedRoomKey);
      }
    }

    const currentCall = activeCalls.get(scopedRoomKey);
    if (!currentCall) return;

    const remaining = callParticipants.get(scopedRoomKey);
    const isEmpty = !remaining || remaining.size === 0;
    const isHostLeaving = immediateHostEnd && currentCall.hostSocketId === socketId;

    if (isEmpty) {
      activeCalls.delete(scopedRoomKey);
      callParticipants.delete(scopedRoomKey);
      io.to(scopedRoomKey).emit('call_ended', { class_level: rawRoom });
      return;
    }

    if (isHostLeaving && remaining && remaining.size > 0) {
      // Promote next participant (preferring staff) instead of terminating the call for everyone
      const peers = Array.from(remaining.values());
      const nextHost = peers.find(p => p.role === 'SuperAdmin' || p.role === 'Teacher') || peers[0];
      currentCall.hostSocketId = nextHost.socketId;
      currentCall.hostUserId = nextHost.userId || null;
      currentCall.hostName = nextHost.name || currentCall.hostName;
      io.to(scopedRoomKey).emit('call_started', { ...currentCall });
    }
  };

  io.on('connection', (socket) => {
    const instId = socket.institutionId;
    const pendingJoinedRooms = new Set();
    let roomJoinFlushTimer = null;
    const flushRoomJoinLog = () => {
      if (pendingJoinedRooms.size === 0) return;
      const roomsList = Array.from(pendingJoinedRooms);
      pendingJoinedRooms.clear();
      socketLog.info(`Joined ${roomsList.length} room(s)`, {
        sid: socket.id,
        user: socket.user?.email || 'unknown',
        inst: instId || 'platform',
        rooms: roomsList.length <= 6
          ? roomsList.join(',')
          : `${roomsList.slice(0, 5).join(',')},+${roomsList.length - 5}`
      });
    };

    socketLog.info('Connected', {
      sid: socket.id,
      user: socket.user?.email || 'unknown',
      role: socket.user?.role || 'unknown',
      inst: instId || 'platform',
      clients: io.sockets.sockets.size
    });
    if (socket.user?._id) {
      socket.join(`AUTH_USER_${String(socket.user._id)}`);
    }
    if (instId) {
      socket.join(`AUTH_INST_${instId}`);
      getStudentCallsEnabled(instId)
        .then((enabled) => {
          socket.emit('call_settings_updated', { student_calls_enabled: enabled });
        })
        .catch(() => {});
    }

    // Listen for join_room (with strict RBAC + tenant authorization)
    socket.on('join_room', async (class_level) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'join_room', 60, 10000)) return;
        const room = normalizeRoom(class_level);
        if (!room) return;

        if (!(await canJoinRoom(socket.user, instId, room))) {
          socketLog.warn('Blocked unauthorized room join', {
            sid: socket.id,
            user: socket.user?.email,
            role: socket.user?.role,
            inst: instId,
            room
          });
          return;
        }

        const scoped = scopeRoom(instId, room);
        const alreadyInRoom = socket.rooms.has(scoped);
        if (!alreadyInRoom) {
          socket.join(scoped);
          if (room !== 'GATE_MONITOR' && !room.startsWith('USER_')) {
            socket.join(scopeRoom(instId, 'ALL'));
          }
          socketLog.debug('Joined room', { sid: socket.id, inst: instId, room });
          pendingJoinedRooms.add(room);
          if (!roomJoinFlushTimer) {
            roomJoinFlushTimer = setTimeout(() => {
              roomJoinFlushTimer = null;
              flushRoomJoinLog();
            }, 500);
            roomJoinFlushTimer.unref?.();
          }
        }

        // Immediately notify the user if there is an active call in this room
        if (activeCalls.has(scoped)) {
          socket.emit('incoming_call', activeCalls.get(scoped));
        }
      } catch (error) {
        socketLog.error('Error in join_room', { err: error });
      }
    });

    // Listen for chat presence room joining
    socket.on('join_room_chat', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'join_room_chat', 40, 10000)) return;
        const { class_level, is_hidden } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canAccessChatRoom(socket.user, instId, room))) {
          return;
        }

        const scoped = scopeRoom(instId, room);
        const sender = getSocketSender(socket.user);
        const hidden = isStaffUser(socket.user) && Boolean(is_hidden);

        socket.join(scoped);
        removeUserFromRooms(socket.id);

        if (!hidden) {
          if (!roomMembers.has(scoped)) {
            roomMembers.set(scoped, new Map());
          }
          roomMembers.get(scoped).set(socket.id, sender);
          socketLog.debug('Joined chat presence', { user: sender.sender_name, role: sender.sender_role, inst: instId, room });
        } else {
          socketLog.debug('Joined chat presence (stealth)', { user: sender.sender_name, role: sender.sender_role, inst: instId, room });
        }

        sendMembersList(scoped);

        if (activeCalls.has(scoped)) {
          socket.emit('incoming_call', activeCalls.get(scoped));
        }
      } catch (error) {
        socketLog.error('Error in join_room_chat', { err: error });
      }
    });

    // Listen for toggle_incognito status changes
    socket.on('toggle_incognito', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'toggle_incognito', 10, 10000)) return;
        const { class_level, is_hidden } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canAccessChatRoom(socket.user, instId, room))) return;

        const scoped = scopeRoom(instId, room);
        const sender = getSocketSender(socket.user);
        const hidden = isStaffUser(socket.user) && Boolean(is_hidden);

        removeUserFromRooms(socket.id);

        if (!hidden) {
          if (!roomMembers.has(scoped)) {
            roomMembers.set(scoped, new Map());
          }
          roomMembers.get(scoped).set(socket.id, sender);
        }

        sendMembersList(scoped);
      } catch (error) {
        socketLog.error('Error in toggle_incognito', { err: error });
      }
    });

    // Listen for leaving chat room presence
    socket.on('leave_room_chat', () => {
      removeUserFromRooms(socket.id);
    });

    // Listen for typing indicators
    socket.on('typing_status', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'typing', 40, 10000)) return;
        const { class_level, is_typing } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canAccessChatRoom(socket.user, instId, room))) return;

        const scoped = scopeRoom(instId, room);
        const sender = getSocketSender(socket.user);
        socket.to(scoped).emit('typing_status', {
          class_level: room,
          sender_id: sender.sender_id,
          sender_name: sender.sender_name,
          is_typing: Boolean(is_typing)
        });
      } catch (error) {
        socketLog.error('Error in typing_status', { err: error });
      }
    });

    // Listen for message reactions (tenant-scoped + bounded emoji/count + VersionError retry)
    socket.on('add_reaction', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'reaction', 30, 10000)) return;
        const { message_id, class_level, emoji } = data || {};
        const room = normalizeRoom(class_level);
        if (!message_id || !room || typeof emoji !== 'string' || !emoji.trim()) return;
        const cleanEmoji = emoji.trim();
        if (cleanEmoji.length > MAX_EMOJI_LEN) return;
        if (!(await canAccessChatRoom(socket.user, instId, room))) return;

        const scoped = scopeRoom(instId, room);
        const sender = getSocketSender(socket.user);
        for (let attempt = 0; attempt < 3; attempt++) {
          const message = await ChatMessage.findOne({ _id: message_id, institution: instId });
          if (!message) return;
          if (normalizeRoom(message.class_level) !== room) return;

          const existingIndex = message.reactions.findIndex((r) => {
            if (r.emoji !== cleanEmoji) return false;
            if (r.sender_id) return r.sender_id === sender.sender_id;
            return r.sender_name === sender.sender_name;
          });

          if (existingIndex > -1) {
            message.reactions.splice(existingIndex, 1);
          } else {
            if (message.reactions.length >= MAX_REACTIONS_PER_MESSAGE) return;
            message.reactions.push({
              emoji: cleanEmoji,
              sender_name: sender.sender_name,
              sender_id: sender.sender_id
            });
          }

          try {
            await message.save();
            io.to(scoped).emit('message_reaction_updated', {
              class_level: room,
              message_id,
              reactions: message.reactions
            });
            return;
          } catch (saveErr) {
            if (saveErr?.name === 'VersionError' && attempt < 2) continue;
            throw saveErr;
          }
        }
      } catch (error) {
        socketLog.error('Error in add_reaction', { err: error });
      }
    });

    // Listen for send_message (tenant-scoped + same-room reply_to validation + size caps)
    socket.on('send_message', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'message', 20, 10000)) return;
        const { class_level, message_text, reply_to } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canAccessChatRoom(socket.user, instId, room))) return;

        if (typeof message_text !== 'string' || message_text.trim().length === 0) {
          return;
        }

        let isAttachmentPayload = false;
        const trimmedMessage = message_text.trim();
        if (trimmedMessage.startsWith('{')) {
          try {
            const parsed = JSON.parse(trimmedMessage);
            if (parsed && parsed.isAttachment === true) {
              if (typeof parsed.content !== 'string' || !isValidChatAttachmentContent(parsed.content)) {
                return;
              }
              isAttachmentPayload = true;
            }
          } catch (_) {
            isAttachmentPayload = false;
          }
        }

        if (isAttachmentPayload) {
          if (!allowSocketEvent(socket, 'attachment', 4, 10000)) return;
          if (message_text.length > MAX_ATTACHMENT_MESSAGE_LEN) return;
        } else if (message_text.length > MAX_PLAIN_MESSAGE_LEN) {
          return;
        }

        // Prevent cross-room & cross-tenant IDOR on reply_to
        let validReplyTo = null;
        if (reply_to && /^[0-9a-fA-F]{24}$/.test(String(reply_to))) {
          const replyTarget = await ChatMessage.findOne({ _id: reply_to, institution: instId }).select('class_level').lean();
          if (replyTarget && normalizeRoom(replyTarget.class_level) === room) {
            validReplyTo = replyTarget._id;
          }
        }

        const sender = getSocketSender(socket.user);

        let chatMsg = await ChatMessage.create({
          institution: instId,
          class_level: room,
          sender_id: socket.user._id,
          sender_name: sender.sender_name,
          sender_role: sender.sender_role,
          message_text,
          reply_to: validReplyTo
        });

        if (validReplyTo) {
          chatMsg = await ChatMessage.findById(chatMsg._id).populate('reply_to');
        }

        io.to(scopeRoom(instId, room)).emit('new_message', chatMsg);
      } catch (error) {
        socketLog.error('Error in send_message', { err: error });
      }
    });

    // Listen for delete_message (tenant-scoped)
    socket.on('delete_message', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'delete_message', 30, 10000)) return;
        const { message_id, class_level } = data || {};
        const room = normalizeRoom(class_level);
        if (!message_id || !room || !(await canAccessChatRoom(socket.user, instId, room))) return;

        const existingMsg = await ChatMessage.findOne({ _id: message_id, institution: instId });
        if (!existingMsg) return;
        if (normalizeRoom(existingMsg.class_level) !== room) return;

        const sender = getSocketSender(socket.user);
        const canDelete =
          isStaffUser(socket.user) ||
          (existingMsg.sender_id && String(existingMsg.sender_id) === String(socket.user._id)) ||
          (!existingMsg.sender_id && existingMsg.sender_name === sender.sender_name);

        if (!canDelete) return;

        await ChatMessage.findOneAndDelete({ _id: message_id, institution: instId });
        const attachmentUrl = extractOwnedChatAttachmentUrl(existingMsg.message_text);
        if (attachmentUrl) {
          const stillReferenced = await ChatMessage.exists({
            message_text: { $regex: escapeRegexLiteral(attachmentUrl) }
          });
          if (!stillReferenced) {
            deleteFromCloud(attachmentUrl, { allowedLocalSubdir: 'chat' }).catch(() => {});
          }
        }

        io.to(scopeRoom(instId, room)).emit('message_deleted', message_id);
      } catch (error) {
        socketLog.error('Error in delete_message', { err: error });
      }
    });

    // =========================================================================
    // Real WebRTC Voice Call Signaling (strictly tenant-scoped)
    // =========================================================================

    socket.on('start_call', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'call_ctrl', 15, 10000)) return;
        const staff = isStaffUser(socket.user);
        if (!staff) {
          const studentCallsAllowed = await getStudentCallsEnabled(instId);
          if (!studentCallsAllowed) {
            socket.emit('call_error', {
              message: 'Student voice calls are currently disabled by staff.'
            });
            return;
          }
        }
        const { class_level } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || room === 'GATE_MONITOR' || room.startsWith('USER_') || !(await canJoinRoom(socket.user, instId, room))) return;

        if (room === 'ALL' && !staff) {
          socket.emit('call_error', {
            message: 'Only staff members can start a campus-wide voice call.'
          });
          return;
        }

        const scoped = scopeRoom(instId, room);
        if (activeCalls.has(scoped)) {
          socket.emit('call_error', {
            message: 'A voice call is already active in this room.'
          });
          return;
        }

        const sender = getSocketSender(socket.user);
        const callData = {
          class_level: room,
          caller_name: sender.sender_name,
          hostEmail: socket.user?.email || '',
          hostUserId: String(socket.user._id),
          hostSocketId: socket.id,
          startTime: Date.now()
        };

        activeCalls.set(scoped, callData);

        if (!callParticipants.has(scoped)) {
          callParticipants.set(scoped, new Map());
        }
        callParticipants.get(scoped).set(socket.id, {
          socketId: socket.id,
          name: sender.sender_name,
          role: sender.sender_role,
          userId: sender.sender_id
        });

        socket.to(scoped).emit('incoming_call', callData);
        callLog.info('Call started', { inst: instId, room, host: sender.sender_name, email: callData.hostEmail });
      } catch (error) {
        callLog.error('Error in start_call', { err: error });
      }
    });

    socket.on('join_call', async (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'call_ctrl', 20, 10000)) return;
        const { class_level } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canJoinRoom(socket.user, instId, room))) return;

        const scoped = scopeRoom(instId, room);
        if (!activeCalls.has(scoped)) {
          socket.emit('call_ended', { class_level: room, reason: 'This voice call has already ended.' });
          return;
        }

        const activeCall = activeCalls.get(scoped);
        if (activeCall?.hostUserId && activeCall.hostUserId === String(socket.user._id)) {
          activeCall.hostSocketId = socket.id;
        }

        const sender = getSocketSender(socket.user);
        if (!callParticipants.has(scoped)) {
          callParticipants.set(scoped, new Map());
        }
        const participantsMap = callParticipants.get(scoped);
        const existingPeers = Array.from(participantsMap.values()).filter(p => p.socketId !== socket.id);

        const joiner = {
          socketId: socket.id,
          name: sender.sender_name,
          role: sender.sender_role,
          userId: sender.sender_id
        };

        participantsMap.set(socket.id, joiner);

        socket.emit('call_peers', {
          class_level: room,
          peers: existingPeers
        });

        for (const peer of existingPeers) {
          io.to(peer.socketId).emit('call_peer_joined', {
            class_level: room,
            peer: joiner
          });
        }
      } catch (error) {
        callLog.error('Error in join_call', { err: error });
      }
    });

    socket.on('leave_call', (data) => {
      try {
        if (!instId) return;
        const { class_level } = data || {};
        const room = normalizeRoom(class_level);
        if (!room) return;
        removeSocketFromCall(scopeRoom(instId, room), socket.id, { immediateHostEnd: true });
      } catch (error) {
        callLog.error('Error in leave_call', { err: error });
      }
    });

    socket.on('webrtc_offer', (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'webrtc_signal', 60, 10000)) return;
        const { class_level, targetSocketId, offer } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !targetSocketId || !offer) return;

        const scoped = scopeRoom(instId, room);
        const participants = callParticipants.get(scoped);
        if (!participants || !participants.has(socket.id) || !participants.has(targetSocketId)) return;

        const sender = getSocketSender(socket.user);
        io.to(targetSocketId).emit('webrtc_offer', {
          class_level: room,
          fromSocketId: socket.id,
          fromName: sender.sender_name,
          fromRole: sender.sender_role,
          offer
        });
      } catch (error) {
        callLog.error('Error in webrtc_offer', { err: error });
      }
    });

    socket.on('webrtc_answer', (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'webrtc_signal', 60, 10000)) return;
        const { class_level, targetSocketId, answer } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !targetSocketId || !answer) return;

        const scoped = scopeRoom(instId, room);
        const participants = callParticipants.get(scoped);
        if (!participants || !participants.has(socket.id) || !participants.has(targetSocketId)) return;

        const sender = getSocketSender(socket.user);
        io.to(targetSocketId).emit('webrtc_answer', {
          class_level: room,
          fromSocketId: socket.id,
          fromName: sender.sender_name,
          fromRole: sender.sender_role,
          answer
        });
      } catch (error) {
        callLog.error('Error in webrtc_answer', { err: error });
      }
    });

    socket.on('webrtc_ice_candidate', (data) => {
      try {
        if (!instId || !allowSocketEvent(socket, 'webrtc_ice', 200, 10000)) return;
        const { class_level, targetSocketId, candidate } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !targetSocketId || !candidate) return;

        const scoped = scopeRoom(instId, room);
        const participants = callParticipants.get(scoped);
        if (!participants || !participants.has(socket.id) || !participants.has(targetSocketId)) return;

        const sender = getSocketSender(socket.user);
        io.to(targetSocketId).emit('webrtc_ice_candidate', {
          class_level: room,
          fromSocketId: socket.id,
          fromName: sender.sender_name,
          fromRole: sender.sender_role,
          candidate
        });
      } catch (error) {
        callLog.error('Error in webrtc_ice_candidate', { err: error });
      }
    });

    socket.on('end_call', async (data) => {
      try {
        if (!instId) return;
        const { class_level } = data || {};
        const room = normalizeRoom(class_level);
        if (!room || !(await canJoinRoom(socket.user, instId, room))) return;

        const scoped = scopeRoom(instId, room);
        const currentCall = activeCalls.get(scoped);
        const canEnd = isStaffUser(socket.user) || (currentCall && currentCall.hostSocketId === socket.id);
        if (!canEnd) return;

        activeCalls.delete(scoped);
        callParticipants.delete(scoped);
        io.to(scoped).emit('call_ended', { class_level: room });
        callLog.info('Call ended', { inst: instId, room, by: socket.user?.email });
      } catch (error) {
        callLog.error('Error in end_call', { err: error });
      }
    });

    socket.on('disconnect', (reason) => {
      if (roomJoinFlushTimer) {
        clearTimeout(roomJoinFlushTimer);
        roomJoinFlushTimer = null;
      }
      pendingJoinedRooms.clear();
      socketLog.info('Disconnected', {
        sid: socket.id,
        user: socket.user?.email || 'unknown',
        role: socket.user?.role || 'unknown',
        inst: instId || 'platform',
        reason,
        clients: io.sockets.sockets.size
      });
      removeUserFromRooms(socket.id);

      for (const scopedRoomKey of Array.from(callParticipants.keys())) {
        removeSocketFromCall(scopedRoomKey, socket.id);
      }

      for (const [scopedRoomKey, callData] of activeCalls.entries()) {
        if (callData.hostSocketId === socket.id) {
          const graceTimer = setTimeout(() => {
            const currentCall = activeCalls.get(scopedRoomKey);
            if (currentCall && currentCall.hostSocketId === socket.id) {
              activeCalls.delete(scopedRoomKey);
              callParticipants.delete(scopedRoomKey);
              io.to(scopedRoomKey).emit('call_ended', { class_level: unscopeRoom(scopedRoomKey) });
              callLog.info('Host disconnect grace expired; call ended', { room: scopedRoomKey });
            }
          }, 5000);
          graceTimer.unref?.();
        }
      }
    });
  });

  return io;
};
