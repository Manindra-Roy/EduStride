import React, { useEffect, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { socket } from '../config/socket';
import { useCall, useCallDuration } from '../context/CallContext';
import { getDisplayName } from '../utils/istDate';
import { resolveAssetUrl } from '../utils/url';
import { nativeBridge } from '../utils/nativeBridge';
import { useEscapeKey } from '../utils/useEscapeKey';
import Logo from '../components/Logo';
import ThemeToggle from '../components/ThemeToggle';
import { 
  MessageSquare, 
  Send, 
  Smile, 
  Paperclip, 
  Mic, 
  ArrowLeft, 
  Phone, 
  MoreVertical, 
  CheckCheck, 
  Search,
  Lock,
  Bell,
  X,
  Play,
  Pause,
  Download,
  FileText,
  Image as ImageIcon,
  Trash2,
  GraduationCap,
  PhoneOff,
  MicOff,
  CornerUpLeft,
  Eye,
  EyeOff,
  Menu,
  Zap,
  Minimize2
} from 'lucide-react';

// Custom Voice Message Audio Player Component (EduStride Styling)
const VoicePlayer = ({ src }) => {
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef(null);

  const togglePlay = () => {
    if (audioRef.current) {
      if (playing) {
        audioRef.current.pause();
        setPlaying(false);
      } else {
        setPlaying(true);
        const playPromise = audioRef.current.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setPlaying(false);
          });
        }
      }
    }
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      const handleEnded = () => setPlaying(false);
      audio.addEventListener('ended', handleEnded);
      return () => {
        audio.removeEventListener('ended', handleEnded);
      };
    }
  }, [src]);

  // Curated premium waveform pattern (18 bars)
  const wavePattern = [2, 3, 5, 2, 6, 7, 4, 3, 2, 4, 6, 8, 7, 5, 3, 6, 2, 4];

  return (
    <div className="flex items-center gap-3 bg-dark-950/85 backdrop-blur-md p-3.5 rounded-2xl border border-dark-800/80 w-56 sm:w-64 mt-1.5 select-none shadow-lg shadow-black/20">
      <audio ref={audioRef} src={src} className="hidden" />
      <button 
        type="button" 
        onClick={togglePlay}
        className="w-9 h-9 rounded-xl bg-gradient-to-tr from-primary-650 to-indigo-550 text-white flex items-center justify-center hover:scale-105 hover:shadow-lg hover:shadow-primary-500/10 transition-all duration-300 shrink-0 cursor-pointer active:scale-95 border border-primary-500/20"
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} className="ml-0.5" fill="currentColor" />}
      </button>
      
      {/* Waveform graphic */}
      <div className="flex-1 flex items-center gap-[3px] h-6 justify-center">
        {wavePattern.map((heightVal, idx) => {
          const heights = ['h-2', 'h-3', 'h-4', 'h-5', 'h-6', 'h-7', 'h-8', 'h-9'];
          const barHeight = heights[heightVal - 1] || 'h-3';
          return (
            <span 
              key={idx}
              className={`w-[2.5px] rounded-full transition-all duration-300 ${
                playing 
                  ? `animate-wave bg-gradient-to-t from-primary-500 to-indigo-400 ${barHeight}` 
                  : `bg-slate-700 ${barHeight} opacity-60`
              }`}
              style={playing ? {
                animationDelay: `${idx * 60}ms`,
                animationDuration: '0.8s'
              } : undefined}
            />
          );
        })}
      </div>
      
      <span className="text-[8px] text-slate-500 font-extrabold uppercase tracking-wider font-outfit shrink-0 bg-dark-900 border border-dark-800 px-1.5 py-0.5 rounded-md select-none">Voice</span>
    </div>
  );
};

const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'audio/webm',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);

const ATTACHMENT_ACCEPT_ATTR =
  'image/png,image/jpeg,image/webp,image/gif,audio/webm,audio/mpeg,audio/ogg,audio/mp4,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx';

// Isolated clock badge so 1-second timer updates do NOT re-render the entire ClassChat tree
const CallDurationBadge = ({ formatCallDuration }) => {
  const duration = useCallDuration();
  return (
    <div className="flex items-center gap-2 bg-dark-900/80 border border-dark-800 px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold text-slate-350">
      ⏱  {formatCallDuration(duration)}
    </div>
  );
};

const ClassChat = ({ setAppSidebarOpen }) => {
  const { user, isCampusAdmin, isCampusStaff } = useAuth();
  const myDisplayName = getDisplayName(user);
  const myUserId = user?.id || user?._id || null;
  const {
    activeCall,
    isMuted,
    isCallMinimized,
    setIsCallMinimized,
    studentCallsEnabled,
    toggleStudentCalls,
    incomingCall,
    setIncomingCall,
    activeRoomCall,
    isCallHost,
    currentRoom: callContextRoom,
    setCurrentRoom: setCallContextRoom,
    remoteParticipants,
    handleStartCall,
    joinCallInRoom,
    handleEndCall,
    toggleMute,
    formatCallDuration,
    formatRoomLabel,
    allowOnScreenToasts,
    toggleOnScreenToasts
  } = useCall();
  const location = useLocation();
  const navigate = useNavigate();
  const targetRoomState = location.state?.targetRoom;
  const autoJoinCallState = Boolean(location.state?.autoJoinCall);
  const [currentRoom, setCurrentRoom] = useState(targetRoomState || callContextRoom || user?.studentProfile?.class_level || '');
  const [roomMetadataMap, setRoomMetadataMap] = useState({});

  // Sync current room level with global CallContext
  useEffect(() => {
    setCallContextRoom(currentRoom);
  }, [currentRoom, setCallContextRoom]);

  // Sync external changes in global CallContext back to local room selection
  useEffect(() => {
    if (callContextRoom && callContextRoom !== currentRoom) {
      setCurrentRoom(callContextRoom);
    }
  }, [callContextRoom]);

  useEffect(() => {
    if (targetRoomState) {
      setCurrentRoom(targetRoomState);
      setShowSidebarOnMobile(false);
      if (autoJoinCallState && !activeCall) {
        joinCallInRoom(targetRoomState);
      }
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [targetRoomState, autoJoinCallState, activeCall, joinCallInRoom, navigate, location.pathname]);
  const [messages, setMessages] = useState([]);
  const [typedMessage, setTypedMessage] = useState('');
  const [rooms, setRooms] = useState([]);
  const [showSidebarOnMobile, setShowSidebarOnMobile] = useState(user.role !== 'Student');
  const [searchFilter, setSearchFilter] = useState('');

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordingTimerRef = useRef(null);
  const startingRecordingRef = useRef(false);

  // File Upload states
  const [selectedAttachment, setSelectedAttachment] = useState(null); // { name, type, size, base64 }
  const [attachmentCaption, setAttachmentCaption] = useState('');
  const [showAttachmentPreview, setShowAttachmentPreview] = useState(false);
  const fileInputRef = useRef(null);

  // Image Lightbox preview states
  const [activeLightboxImg, setActiveLightboxImg] = useState(null);

  // Delete Confirmation state
  const [deleteConfirmMsgId, setDeleteConfirmMsgId] = useState(null);
  const [replyToMessage, setReplyToMessage] = useState(null);

  // Chat message search filter states
  const [showSearchInChat, setShowSearchInChat] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');

  // Emoji Tray states
  const [showEmojiTray, setShowEmojiTray] = useState(false);

  useEscapeKey(
    Boolean(showAttachmentPreview || activeLightboxImg || deleteConfirmMsgId),
    () => {
      if (activeLightboxImg) setActiveLightboxImg(null);
      else if (deleteConfirmMsgId) setDeleteConfirmMsgId(null);
      else if (showAttachmentPreview) {
        setShowAttachmentPreview(false);
        setSelectedAttachment(null);
      }
    }
  );
  const emojis = ['😀', '😂', '😍', '👍', '🙏', '🔥', '🎉', '👏', '💔', '😢', '💯', '🤔', '😎', '💡', '✅', '❌', '👀', '📌', '🚀', '⭐'];
  
  const socketRef = useRef(socket);
  const messagesContainerRef = useRef(null);
  const textareaRef = useRef(null);

  const insertFormatting = (prefix, suffix = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = typedMessage.substring(start, end);
    const replacement = `${prefix}${selectedText || 'text'}${suffix}`;
    const newText = typedMessage.substring(0, start) + replacement + typedMessage.substring(end);
    setTypedMessage(newText);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + (selectedText.length || 4));
    }, 10);
  };

  // suggested features states
  const [unreadCounts, setUnreadCounts] = useState({});
  const [typingUsers, setTypingUsers] = useState({});
  const [roomMembers, setRoomMembers] = useState([]);
  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [activeEmojiPickerMsgId, setActiveEmojiPickerMsgId] = useState(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [showSidebarMenu, setShowSidebarMenu] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [isStealthMode, setIsStealthMode] = useState(() => localStorage.getItem('edustride_chat_stealth') === 'true');
  const isStealthModeRef = useRef(isStealthMode);
  useEffect(() => {
    isStealthModeRef.current = isStealthMode;
  }, [isStealthMode]);
  const typingExpiryTimersRef = useRef(new Map());

  const toggleStealthMode = () => {
    const nextVal = !isStealthMode;
    setIsStealthMode(nextVal);
    localStorage.setItem('edustride_chat_stealth', nextVal.toString());

    if (socketRef.current && currentRoom) {
      socketRef.current.emit('toggle_incognito', {
        class_level: currentRoom,
        sender_name: myDisplayName,
        sender_role: user.role,
        is_hidden: nextVal
      });
    }
  };

  const handleChatScroll = () => {
    if (messagesContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
      const isNotAtBottom = scrollHeight - scrollTop - clientHeight > 160;
      setShowScrollToBottom(isNotAtBottom);
    }
  };

  // Close emoji reactions picker and dropdown menus on global click
  useEffect(() => {
    const handleGlobalClick = () => {
      setActiveEmojiPickerMsgId(null);
      setShowSidebarMenu(false);
      setShowHeaderMenu(false);
    };
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  // Custom styling-aware Markdown / link parser
  const renderMessageText = (text) => {
    if (!text) return null;

    // Split by code blocks first
    const codeBlockRegex = /```([\s\S]*?)```/g;
    const parts = text.split(codeBlockRegex);

    return parts.map((part, index) => {
      if (index % 2 === 1) {
        return (
          <pre key={index} className="bg-dark-950 border border-dark-850/60 p-2.5 rounded-xl font-mono text-[10px] text-primary-400 my-1.5 overflow-x-auto whitespace-pre-wrap select-all">
            <code>{part}</code>
          </pre>
        );
      }

      const lines = part.split('\n');

      return (
        <React.Fragment key={index}>
          {lines.map((line, lineIdx) => {
            const isBullet = line.startsWith('- ') || line.startsWith('* ');
            const renderedLine = isBullet ? line.substring(2) : line;
            const inlineParts = parseInlineMarkdown(renderedLine);

            if (isBullet) {
              return (
                <div key={lineIdx} className="flex items-start gap-1.5 ml-2.5 my-1 text-slate-100">
                  <span className="text-primary-400 mt-1 shrink-0 select-none text-xs">•</span>
                  <span className="flex-1">{inlineParts}</span>
                </div>
              );
            }

            return (
              <div key={lineIdx} className={lineIdx > 0 ? "mt-1.5 text-slate-100" : "text-slate-100"}>
                {inlineParts}
              </div>
            );
          })}
        </React.Fragment>
      );
    });
  };

  const parseInlineMarkdown = (line) => {
    if (!line) return '';

    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const urlParts = line.split(urlRegex);

    return urlParts.map((urlPart, idx) => {
      if (idx % 2 === 1) {
        return (
          <a
            key={idx}
            href={urlPart}
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-primary-300 hover:text-primary-200 font-semibold cursor-pointer break-all"
            onClick={(e) => e.stopPropagation()}
          >
            {urlPart}
          </a>
        );
      }

      return parseStyles(urlPart);
    });
  };

  const parseStyles = (text) => {
    if (!text) return '';

    const codeParts = text.split(/`([^`]+)`/g);

    return codeParts.map((codePart, cIdx) => {
      if (cIdx % 2 === 1) {
        return (
          <code key={cIdx} className="bg-dark-950 px-1.5 py-0.5 rounded text-[10px] font-mono border border-dark-850/50 text-indigo-400 font-bold mx-0.5">
            {codePart}
          </code>
        );
      }

      const boldParts = codePart.split(/\*\*([^*]+)\*\*/g);

      return boldParts.map((boldPart, bIdx) => {
        if (bIdx % 2 === 1) {
          return <strong key={bIdx} className="font-extrabold text-white">{boldPart}</strong>;
        }

        const italicParts = boldPart.split(/_([^_]+)_/g);

        return italicParts.map((italicPart, iIdx) => {
          if (iIdx % 2 === 1) {
            return <em key={iIdx} className="italic text-slate-200">{italicPart}</em>;
          }
          return italicPart;
        });
      });
    });
  };

  const isSafeAttachmentUri = (uri) => {
    if (typeof uri !== 'string') return false;
    const trimmed = uri.trim();
    if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) return true;
    if (/^https?:\/\//i.test(trimmed)) return true;
    const dataMatch = trimmed.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?,/i);
    if (dataMatch) {
      return ALLOWED_ATTACHMENT_MIMES.has(dataMatch[1].toLowerCase());
    }
    return false;
  };

  const resolveAttachmentSrc = (uri) => {
    if (!uri || typeof uri !== 'string') return '';
    if (/^data:/i.test(uri.trim())) return uri.trim();
    return resolveAssetUrl(uri);
  };

  const handleDownloadAttachment = (uri, filename = 'attachment') => {
    if (!isSafeAttachmentUri(uri)) return;
    if (/^data:/i.test(uri)) {
      const mimeMatch = uri.match(/^data:([^;]+)/i);
      const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
      // Android WebView does not support blob: downloads — route directly to the trusted native saver
      if (nativeBridge.saveBase64Attachment(uri, filename, mime)) {
        return;
      }
      try {
        const [header, dataPart] = uri.split(',');
        const isBase64 = /;base64$/i.test(header);
        let blob;
        if (isBase64) {
          const binary = atob(dataPart);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          blob = new Blob([bytes], { type: mime });
        } else {
          blob = new Blob([decodeURIComponent(dataPart)], { type: mime });
        }
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      } catch (err) {
        console.error('Failed to download attachment:', err);
      }
      return;
    }
    const link = document.createElement('a');
    link.href = resolveAttachmentSrc(uri);
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const parseMessage = (text) => {
    if (typeof text === 'string' && text.startsWith('{"isAttachment":true')) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && parsed.isAttachment && !isSafeAttachmentUri(parsed.content)) {
          return { isAttachment: false, text: '[Blocked unsafe attachment]' };
        }
        return parsed;
      } catch {
        return { isAttachment: false, text };
      }
    }
    return { isAttachment: false, text: text || '' };
  };

  const getLastMessagePreview = (roomName) => {
    if (roomName === currentRoom && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      const parsed = parseMessage(lastMsg.message_text);
      
      let msgSummary = '';
      if (parsed.isAttachment) {
        if (parsed.type === 'image') msgSummary = '📷 Photo';
        else if (parsed.type === 'audio') msgSummary = '🎤 Voice Note';
        else msgSummary = '📄 File: ' + parsed.name;
        
        if (parsed.caption) {
          msgSummary += ` - ${parsed.caption}`;
        }
      } else {
        msgSummary = parsed.text;
      }
      return `${lastMsg.sender_name}: ${msgSummary}`;
    }
    return 'No messages yet';
  };

  const getLastMessageTime = (roomName) => {
    if (roomName === currentRoom && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      const date = new Date(lastMsg.created_at || lastMsg.timestamp || Date.now());
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return '';
  };

  // Fetch rooms on mount (Classes + Special Batches)
  useEffect(() => {
    const fetchRooms = async () => {
      try {
        const [classesRes, batchesRes] = await Promise.all([
          axios.get('/api/classes'),
          axios.get('/api/special-batches')
        ]);

        const classRooms = classesRes.data.success && Array.isArray(classesRes.data.data) ? classesRes.data.data : [];
        const batchList = batchesRes.data.success && Array.isArray(batchesRes.data.data) ? batchesRes.data.data : [];

        const metaMap = {};
        classRooms.forEach(c => {
          metaMap[c] = { name: `Class ${c} Lounge`, isBatch: false };
        });

        const batchRooms = [];
        batchList.forEach(b => {
          const roomId = `BATCH_${b._id}`;
          batchRooms.push(roomId);
          metaMap[roomId] = { 
            name: `⚡ ${b.name}`, 
            subject: b.subject, 
            isBatch: true, 
            enrolled: b.students?.some(s => s && (s._id || s).toString() === user.studentProfile?._id?.toString()) 
          };
        });

        setRoomMetadataMap(metaMap);
        const combined = [...classRooms, ...batchRooms];
        setRooms(combined);

        const studentClass = user.role === 'Student' ? user.studentProfile?.class_level?.trim().toUpperCase() : null;
        const isCurrentAuthorizedForStudent =
          user.role !== 'Student' ||
          currentRoom === studentClass ||
          (currentRoom && currentRoom.startsWith('BATCH_') && metaMap[currentRoom]?.enrolled);

        if (targetRoomState) {
          setCurrentRoom(targetRoomState);
          setShowSidebarOnMobile(false);
        } else if (activeCall?.room && combined.includes(activeCall.room)) {
          setCurrentRoom(activeCall.room);
          setShowSidebarOnMobile(false);
        } else if (!currentRoom || !combined.includes(currentRoom) || !isCurrentAuthorizedForStudent) {
          if (studentClass && combined.includes(studentClass)) {
            setCurrentRoom(studentClass);
            setShowSidebarOnMobile(false);
          } else if (combined.length > 0) {
            setCurrentRoom(combined[0]);
          }
        }
      } catch (err) {
        console.error('Failed to fetch chat rooms:', err);
      }
    };
    fetchRooms();
  }, [user?.id, user?.role, user?.studentProfile?._id, user?.studentProfile?.class_level]);

  // Fetch chat history from DB (merges safely with any messages received mid-fetch)
  const fetchChatHistory = async (room, isStillActive = () => true) => {
    if (!room) return;
    try {
      const res = await axios.get(`/api/chats/${room}`);
      if (res.data.success && isStillActive()) {
        const fetched = Array.isArray(res.data.data) ? res.data.data : [];
        setMessages((prev) => {
          const roomPrev = prev.filter((m) => m.class_level === room);
          const mergedMap = new Map();
          fetched.forEach((m) => mergedMap.set(m._id, m));
          roomPrev.forEach((m) => {
            if (!mergedMap.has(m._id)) mergedMap.set(m._id, m);
          });
          return Array.from(mergedMap.values());
        });
      }
    } catch (err) {
      console.error('Failed to load chat history:', err);
    }
  };

  // Reference the global socket singleton
  useEffect(() => {
    if (!socket.connected) {
      socket.connect();
    }
  }, []);

  // Handle room switching, presence join, and real-time socket events
  useEffect(() => {
    if (!currentRoom || !socketRef.current) return;
    const sock = socketRef.current;
    let isActive = true;
    const normalizeRoomKey = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/^batch_[0-9a-fA-F]{24}$/i.test(s)) return `BATCH_${s.slice(6)}`;
      return s.toUpperCase();
    };
    const activeRoomKey = normalizeRoomKey(currentRoom);

    const emitJoinPresence = () => {
      sock.emit('join_room_chat', {
        class_level: currentRoom,
        sender_name: myDisplayName,
        sender_role: user?.role,
        is_hidden: isCampusStaff && isStealthModeRef.current
      });
    };

    emitJoinPresence();

    // Clear unread counts when entering the active room (both raw and normalized key)
    setUnreadCounts((prev) => ({ ...prev, [currentRoom]: 0, [activeRoomKey]: 0 }));

    // Global message listener (handles active stream and unread badges)
    const handleNewMessageGlobal = (msg) => {
      const msgRoomKey = normalizeRoomKey(msg.class_level);
      if (msgRoomKey === activeRoomKey) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === msg._id)) return prev;
          const next = [...prev, msg];
          return next.length > 200 ? next.slice(-200) : next;
        });
      } else {
        setUnreadCounts((prev) => ({
          ...prev,
          [msgRoomKey]: (prev[msgRoomKey] || 0) + 1
        }));
      }
    };

    const handleMessageDeleted = (msgId) => {
      setMessages((prev) => prev.filter((msg) => msg._id !== msgId));
    };

    const handleReactionUpdated = (data) => {
      const { message_id, reactions } = data;
      setMessages((prev) =>
        prev.map((msg) =>
          msg._id === message_id ? { ...msg, reactions } : msg
        )
      );
    };

    const handleTypingStatus = (data) => {
      const { class_level, sender_id, sender_name, is_typing } = data || {};
      if (class_level && normalizeRoomKey(class_level) !== activeRoomKey) return;
      if (sender_id && myUserId && String(sender_id) === String(myUserId)) return;
      if (!sender_id && sender_name === myDisplayName) return;
      if (!sender_name) return;

      const existingTimer = typingExpiryTimersRef.current.get(sender_name);
      if (existingTimer) {
        clearTimeout(existingTimer);
        typingExpiryTimersRef.current.delete(sender_name);
      }

      if (is_typing) {
        const t = setTimeout(() => {
          typingExpiryTimersRef.current.delete(sender_name);
          setTypingUsers((prev) => ({ ...prev, [sender_name]: false }));
        }, 5000);
        typingExpiryTimersRef.current.set(sender_name, t);
      }

      setTypingUsers((prev) => ({
        ...prev,
        [sender_name]: Boolean(is_typing)
      }));
    };

    const handleRoomMembers = (payload) => {
      if (Array.isArray(payload)) {
        setRoomMembers(payload);
        return;
      }
      if (!payload || !Array.isArray(payload.members)) return;
      if (payload.class_level && normalizeRoomKey(payload.class_level) !== activeRoomKey) return;
      setRoomMembers(payload.members);
    };

    const handleSocketReconnect = () => {
      emitJoinPresence();
    };

    sock.on('connect', handleSocketReconnect);
    sock.on('new_message', handleNewMessageGlobal);
    sock.on('message_deleted', handleMessageDeleted);
    sock.on('message_reaction_updated', handleReactionUpdated);
    sock.on('typing_status', handleTypingStatus);
    sock.on('room_members', handleRoomMembers);

    // Reset view states and fetch lounge messages
    setChatSearchQuery('');
    setShowSearchInChat(false);
    setTypingUsers({});
    setMessages([]);
    prevLastMsgIdRef.current = null;
    prevMessagesLenRef.current = 0;
    fetchChatHistory(currentRoom, () => isActive);

    return () => {
      isActive = false;
      for (const t of typingExpiryTimersRef.current.values()) clearTimeout(t);
      typingExpiryTimersRef.current.clear();
      sock.emit('leave_room_chat');
      sock.off('connect', handleSocketReconnect);
      sock.off('new_message', handleNewMessageGlobal);
      sock.off('message_deleted', handleMessageDeleted);
      sock.off('message_reaction_updated', handleReactionUpdated);
      sock.off('typing_status', handleTypingStatus);
      sock.off('room_members', handleRoomMembers);
    };
  }, [currentRoom]);

  // Handle typing triggers cleanly without firing is_typing:false on every keystroke
  const isTypingRef = useRef(false);
  const typingTimeoutRef = useRef(null);

  const stopTypingStatus = (roomOverride = currentRoom) => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      if (socketRef.current && roomOverride) {
        socketRef.current.emit('typing_status', {
          class_level: roomOverride,
          sender_name: myDisplayName,
          is_typing: false
        });
      }
    }
  };

  const handleTypingActivity = (nextText) => {
    if (!socketRef.current || !currentRoom) return;
    if (!nextText.trim()) {
      stopTypingStatus(currentRoom);
      return;
    }
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      socketRef.current.emit('typing_status', {
        class_level: currentRoom,
        sender_name: myDisplayName,
        is_typing: true
      });
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    const roomForTimer = currentRoom;
    typingTimeoutRef.current = setTimeout(() => {
      typingTimeoutRef.current = null;
      if (isTypingRef.current) {
        isTypingRef.current = false;
        socketRef.current?.emit('typing_status', {
          class_level: roomForTimer,
          sender_name: myDisplayName,
          is_typing: false
        });
      }
    }, 2000);
  };

  useEffect(() => {
    const roomAtMount = currentRoom;
    return () => {
      stopTypingStatus(roomAtMount);
    };
  }, [currentRoom]);

  const handleReactToMessage = (messageId, emoji) => {
    if (socketRef.current) {
      socketRef.current.emit('add_reaction', {
        message_id: messageId,
        class_level: currentRoom,
        emoji,
        sender_name: myDisplayName
      });
    }
  };

  const scrollTimeoutRef = useRef(null);
  const prevMessagesLenRef = useRef(0);
  const prevLastMsgIdRef = useRef(null);

  const scrollToBottom = (behavior = 'smooth') => {
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    scrollTimeoutRef.current = setTimeout(() => {
      scrollTimeoutRef.current = null;
      if (messagesContainerRef.current) {
        messagesContainerRef.current.scrollTo({
          top: messagesContainerRef.current.scrollHeight,
          behavior
        });
      }
    }, 50);
  };

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  // Only auto-scroll when a new message is appended and user is near bottom (or on initial room load / own message)
  useEffect(() => {
    const prevLen = prevMessagesLenRef.current;
    const prevLastId = prevLastMsgIdRef.current;
    const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastId = lastMsg?._id || null;

    const isInitialLoad = prevLen === 0 && messages.length > 0;
    const isNewAppend = messages.length > prevLen && lastId !== prevLastId;

    prevMessagesLenRef.current = messages.length;
    prevLastMsgIdRef.current = lastId;

    if (!isInitialLoad && !isNewAppend) return;

    const lastIsMe = Boolean(
      lastMsg &&
      ((lastMsg.sender_id && myUserId && String(lastMsg.sender_id) === String(myUserId)) ||
        (!lastMsg.sender_id && lastMsg.sender_name === myDisplayName))
    );

    const container = messagesContainerRef.current;
    const isNearBottom = !container || (container.scrollHeight - container.scrollTop - container.clientHeight < 180);

    if (isInitialLoad) {
      scrollToBottom('auto');
    } else if (isNearBottom || lastIsMe) {
      scrollToBottom('smooth');
    }
  }, [messages, myUserId, myDisplayName]);

  // Scroll to bottom on viewport resize (e.g. mobile keyboard opens)
  useEffect(() => {
    if (!window.visualViewport) return;

    const handleResize = () => {
      scrollToBottom('smooth');
    };

    window.visualViewport.addEventListener('resize', handleResize);
    return () => {
      window.visualViewport.removeEventListener('resize', handleResize);
    };
  }, []);

  // Clean recording timers and active microphone stream on unmount
  const isMountedRef = useRef(true);
  const recordingStreamRef = useRef(null);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (recordingStreamRef.current) {
        recordingStreamRef.current.getTracks().forEach(track => track.stop());
        recordingStreamRef.current = null;
      }
    };
  }, []);

  const handleSendMessage = (e) => {
    if (e) e.preventDefault();

    // Check if standard text message
    if (!typedMessage.trim()) return;

    const messageData = {
      class_level: currentRoom,
      sender_name: myDisplayName,
      sender_role: user?.role,
      message_text: typedMessage,
      reply_to: replyToMessage ? replyToMessage._id : null
    };

    if (socketRef.current) {
      socketRef.current.emit('send_message', messageData);
      stopTypingStatus(currentRoom);
    }
    setTypedMessage('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setReplyToMessage(null);
    setShowEmojiTray(false);
  };

  const handleDeleteMessage = (messageId) => {
    setDeleteConfirmMsgId(messageId);
  };

  // Voice Recording Functions (re-entrancy safe, Safari/iOS MIME aware, 120s / 4.5MB capped)
  const startRecording = async () => {
    if (startingRecordingRef.current || isRecording) return;
    startingRecordingRef.current = true;
    try {
      const targetRoomAtStart = currentRoom;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      recordingStreamRef.current = stream;
      audioChunksRef.current = [];
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      const detectedMime = mediaRecorder.mimeType || 'audio/webm';
      const fileExt = detectedMime.includes('mp4') ? 'm4a' : (detectedMime.includes('ogg') ? 'ogg' : 'webm');
      
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: detectedMime });
        stream.getTracks().forEach(track => track.stop());
        if (recordingStreamRef.current === stream) {
          recordingStreamRef.current = null;
        }
        if (audioBlob.size > 4.5 * 1024 * 1024) {
          alert('Voice note exceeded the 4.5 MB size limit. Please keep recordings under 2 minutes.');
          return;
        }
        const voiceFilename = `VoiceNote-${Date.now()}.${fileExt}`;
        let contentRef = null;
        try {
          const formData = new FormData();
          formData.append('file', audioBlob, voiceFilename);
          const uploadRes = await axios.post('/api/chats/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
          });
          if (uploadRes.data?.success && uploadRes.data?.url) {
            contentRef = uploadRes.data.url;
          }
        } catch (uploadErr) {
          console.warn('Voice note multipart upload failed, falling back to inline data URI:', uploadErr?.message);
        }

        const emitVoiceMsg = (contentValue) => {
          const msgPayload = JSON.stringify({
            isAttachment: true,
            type: 'audio',
            name: voiceFilename,
            content: contentValue
          });
          if (socketRef.current) {
            socketRef.current.emit('send_message', {
              class_level: targetRoomAtStart,
              sender_name: myDisplayName,
              sender_role: user?.role,
              message_text: msgPayload
            });
          }
        };

        if (contentRef) {
          emitVoiceMsg(contentRef);
        } else {
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = () => emitVoiceMsg(reader.result);
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingDuration(0);
      let elapsedSeconds = 0;
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        elapsedSeconds += 1;
        setRecordingDuration(elapsedSeconds);
        if (elapsedSeconds >= 120) {
          stopRecording(true);
        }
      }, 1000);
    } catch (err) {
      console.error('Microphone access denied:', err);
      alert('Microphone access is required to record voice notes.');
    } finally {
      startingRecordingRef.current = false;
    }
  };

  const stopRecording = (shouldSend = true) => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      setIsRecording(false);
      if (shouldSend) {
        mediaRecorderRef.current.stop();
      } else {
        // Cancel recording, discard tracks & clear stream ref cleanly
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
        const stream = mediaRecorderRef.current.stream;
        if (stream) {
          stream.getTracks().forEach(track => track.stop());
        }
        recordingStreamRef.current = null;
      }
    } else {
      setIsRecording(false);
    }
  };

  const formatDuration = (sec) => {
    const min = Math.floor(sec / 60);
    const remaining = sec % 60;
    return `${min}:${remaining < 10 ? '0' : ''}${remaining}`;
  };

  // Attachment File handlers
  const handleAttachmentClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!ALLOWED_ATTACHMENT_MIMES.has((file.type || '').toLowerCase())) {
      alert('Unsupported file type. Allowed: PNG, JPEG, WebP, GIF, MP3/OGG/WebM/MP4 audio, PDF, TXT, and Office documents.');
      e.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert('File size exceeds the 5MB limit for chat attachments.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = () => {
      setSelectedAttachment({
        file,
        name: file.name,
        type: file.type.startsWith('image/') ? 'image' : (file.type.startsWith('audio/') ? 'audio' : 'document'),
        rawType: file.type,
        size: file.size,
        base64: reader.result
      });
      setAttachmentCaption('');
      setShowAttachmentPreview(true);
    };

    e.target.value = '';
  };

  const sendAttachment = async () => {
    if (!selectedAttachment) return;

    const attachmentToSend = selectedAttachment;
    const captionToSend = attachmentCaption.trim();
    const replyIdToSend = replyToMessage ? replyToMessage._id : null;
    const targetRoom = currentRoom;

    setReplyToMessage(null);
    setSelectedAttachment(null);
    setShowAttachmentPreview(false);

    let contentRef = attachmentToSend.base64;
    if (attachmentToSend.file) {
      try {
        const formData = new FormData();
        formData.append('file', attachmentToSend.file);
        const uploadRes = await axios.post('/api/chats/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        if (uploadRes.data?.success && uploadRes.data?.url) {
          contentRef = uploadRes.data.url;
        }
      } catch (uploadErr) {
        console.warn('Chat multipart upload failed, falling back to inline attachment:', uploadErr?.message);
      }
    }

    const payload = JSON.stringify({
      isAttachment: true,
      type: attachmentToSend.type,
      name: attachmentToSend.name,
      content: contentRef,
      caption: captionToSend
    });

    const messageData = {
      class_level: targetRoom,
      sender_name: myDisplayName,
      sender_role: user?.role,
      message_text: payload,
      reply_to: replyIdToSend
    };

    if (socketRef.current) {
      socketRef.current.emit('send_message', messageData);
    }
  };

  const handleEmojiClick = (emoji) => {
    setTypedMessage(prev => prev + emoji);
  };

  const getNameColor = (name) => {
    const safeName = typeof name === 'string' && name.length > 0 ? name : 'User';
    const colors = [
      'text-indigo-400',
      'text-violet-400',
      'text-sky-400',
      'text-rose-400',
      'text-emerald-400',
      'text-amber-400',
      'text-cyan-400',
      'text-purple-400'
    ];
    let hash = 0;
    for (let i = 0; i < safeName.length; i++) {
      hash += safeName.charCodeAt(i);
    }
    return colors[hash % colors.length];
  };

  const filteredRooms = rooms.filter(room => {
    const label = roomMetadataMap[room]?.name || `Class ${room} Lounge`;
    return label.toLowerCase().includes(searchFilter.toLowerCase());
  });

  // Search filter for chat messages stream
  const searchedMessages = messages.filter(msg => {
    if (!chatSearchQuery) return true;
    const parsed = parseMessage(msg.message_text);
    const content = parsed.isAttachment 
      ? `${parsed.caption || ''} ${parsed.name || ''}` 
      : (parsed.text || '');
    return content.toLowerCase().includes(chatSearchQuery.toLowerCase());
  });

  return (
    <div className="glass-panel rounded-none md:rounded-2xl border-t md:border border-dark-800/80 flex h-full overflow-hidden shadow-2xl relative">
      {/* Hidden File Input */}
      <input 
        type="file" 
        ref={fileInputRef} 
        accept={ATTACHMENT_ACCEPT_ATTR}
        onChange={handleFileChange} 
        className="hidden" 
      />

      {/* Sidebar - Chat Room selection */}
      <div className={`w-full md:w-80 flex-col bg-dark-950/80 border-r border-dark-800/80 ${
        showSidebarOnMobile ? 'flex' : 'hidden md:flex'
      }`}>
        {/* Sidebar Header */}
        <div className="p-4 bg-dark-900/40 border-b border-dark-800/80 flex justify-between items-center text-slate-100 shrink-0">
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setAppSidebarOpen && setAppSidebarOpen(true)}
              className="p-1.5 rounded-lg bg-dark-900 border border-dark-800 text-slate-350 hover:text-white lg:hidden cursor-pointer shrink-0"
              title="Open Navigation"
            >
              <Menu size={16} />
            </button>
            {user?.profile_pic ? (
              <img 
                src={resolveAssetUrl(user.profile_pic)} 
                alt="Avatar" 
                className="w-10 h-10 rounded-xl object-cover border border-primary-500/20 shadow-sm"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-primary-600 to-indigo-500 flex items-center justify-center font-bold text-white text-base shadow-sm shrink-0">
                {(user?.email?.[0] || 'U').toUpperCase()}
              </div>
            )}
            <div className="overflow-hidden">
              <h3 className="text-sm font-bold font-outfit truncate">{isCampusAdmin ? 'System Admin' : user?.role}</h3>
              <span className="text-[10px] text-slate-400 font-medium leading-none block mt-0.5">My Chats</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-slate-400">
            <ThemeToggle variant="icon" className="!p-1.5 !bg-transparent !border-transparent hover:!bg-dark-900/60" />
            <button 
              onClick={toggleOnScreenToasts}
              className={`p-1.5 rounded-xl transition cursor-pointer relative ${
                allowOnScreenToasts ? 'hover:bg-dark-900/60 text-amber-400' : 'hover:bg-dark-900/60 text-slate-500 opacity-60'
              }`}
              title={allowOnScreenToasts ? "On-Screen Banners Enabled (Click to disable)" : "On-Screen Banners Disabled (Click to enable)"}
            >
              <Bell size={16} />
              {!allowOnScreenToasts && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-rose-500" />
              )}
            </button>
            <div className="relative inline-block">
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  setShowSidebarMenu(!showSidebarMenu);
                }}
                className={`p-1.5 rounded-xl hover:bg-dark-900/60 transition cursor-pointer ${showSidebarMenu ? 'bg-primary-600/10 text-primary-400' : ''}`}
                title="Sidebar Options"
              >
                <MoreVertical size={16} />
              </button>
              {showSidebarMenu && (
                <div className="absolute right-0 top-full mt-2 w-52 bg-dark-900/95 border border-dark-800 backdrop-blur-md rounded-2xl shadow-2xl z-50 p-1.5 flex flex-col gap-1 text-xs animate-scaleUp">
                  <button 
                    onClick={() => {
                      toggleOnScreenToasts();
                      setShowSidebarMenu(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Bell size={14} className={allowOnScreenToasts ? "text-amber-400" : "text-slate-500"} />
                    <span>{allowOnScreenToasts ? "Disable On-Screen Banners" : "Enable On-Screen Banners"}</span>
                  </button>
                  <button 
                    onClick={() => {
                      setShowMembersPanel(prev => !prev);
                      setShowSidebarMenu(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <GraduationCap size={14} className="text-primary-400" />
                    <span>Lounge Roster</span>
                  </button>
                  <button 
                    onClick={() => {
                      setSearchFilter('');
                      setShowSidebarMenu(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Search size={14} className="text-slate-400" />
                    <span>Reset Search Filter</span>
                  </button>
                  <button 
                    onClick={() => {
                      if (socket.connected) {
                        socket.disconnect();
                      }
                      socket.connect();
                      setShowSidebarMenu(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                  >
                    <Bell size={14} className="text-amber-400" />
                    <span>Re-sync Chat Socket</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="p-2.5 bg-dark-950/20 border-b border-dark-800/80 flex items-center shrink-0">
          <div className="bg-dark-900/40 w-full rounded-xl px-3 py-1.5 flex items-center gap-3 border border-dark-800/60 focus-within:border-primary-500/40">
            <Search size={14} className="text-slate-500" />
            <input 
              type="text" 
              placeholder="Search..." 
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="bg-transparent border-none outline-none w-full text-xs text-slate-200 placeholder-slate-555"
            />
          </div>
        </div>

        {/* Rooms List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {filteredRooms.map((room) => {
            const isBatch = room.startsWith('BATCH_');
            const meta = roomMetadataMap[room];
            const isDisabled = user.role === 'Student' && (isBatch ? !meta?.enrolled : user.studentProfile?.class_level !== room);
            const isSelected = currentRoom === room;
            const roomDisplayName = meta?.name || (isBatch ? 'Special Batch Room' : `Class ${room} Lounge`);
            
            return (
              <div
                key={room}
                onClick={() => {
                  if (!isDisabled) {
                    setCurrentRoom(room);
                    setShowSidebarOnMobile(false);
                  }
                }}
                className={`
                  p-3 flex items-center gap-3.5 cursor-pointer transition-all duration-200 select-none border-l-4 rounded-xl
                  ${isSelected 
                    ? 'bg-primary-600/10 text-primary-400 border-primary-500 font-semibold shadow-inner' 
                    : 'text-slate-400 hover:bg-dark-900/40 hover:text-slate-200 border-transparent'}
                  ${isDisabled ? 'opacity-40 cursor-not-allowed' : ''}
                `}
              >
                {/* Avatar */}
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-md ${
                  isBatch ? 'bg-gradient-to-tr from-amber-500 to-primary-600 shadow-amber-500/10' : 'bg-gradient-to-tr from-primary-600 to-indigo-500 shadow-primary-500/10'
                }`}>
                  {isBatch ? <Zap size={18} /> : <GraduationCap size={18} />}
                </div>

                {/* Details */}
                <div className="flex-1 overflow-hidden">
                  <div className="flex justify-between items-baseline">
                    <h4 className="text-xs font-bold text-white truncate font-outfit">{roomDisplayName}</h4>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="text-[9px] text-slate-500 font-mono">{getLastMessageTime(room)}</span>
                      {unreadCounts[room] > 0 && (
                        <span className="bg-gradient-to-r from-primary-600 to-indigo-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full font-mono shadow-md shadow-primary-500/10 select-none">
                          {unreadCounts[room]}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center mt-1">
                    <p className="text-[11px] text-slate-400 truncate flex-1 pr-2">
                      {getLastMessagePreview(room)}
                    </p>
                    {isDisabled && (
                      <span className="text-[7px] tracking-wider uppercase bg-rose-950/40 text-rose-455 border border-rose-900/30 px-1 py-0.5 rounded font-extrabold flex items-center gap-0.5 shrink-0">
                        <Lock size={8} /> Locked
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {filteredRooms.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-500">
              No channels found
            </div>
          )}
        </div>
      </div>

      {/* Main chat interface */}
      <div className={`flex-1 flex-col bg-dark-950/40 overflow-hidden ${
        !showSidebarOnMobile ? 'flex' : 'hidden md:flex'
      }`}>
        {currentRoom ? (
          <>
            {/* Chat Header */}
            <div className="p-3.5 bg-dark-900/40 border-b border-dark-800/80 flex justify-between items-center text-slate-100 shrink-0 z-20 backdrop-blur-md">
              <div className="flex items-center gap-3">
                {/* Mobile Navigation Toggle */}
                {user.role === 'Student' ? (
                  <div className="flex items-center gap-1 mr-1">
                    <button 
                      onClick={() => setAppSidebarOpen && setAppSidebarOpen(true)}
                      className="p-1.5 rounded-xl hover:bg-dark-900/60 text-slate-400 transition lg:hidden cursor-pointer"
                      title="Open Navigation"
                    >
                      <Menu size={18} />
                    </button>
                    {rooms.length > 1 && (
                      <button
                        onClick={() => setShowSidebarOnMobile(true)}
                        className="p-1.5 rounded-xl hover:bg-dark-900/60 text-slate-400 transition md:hidden cursor-pointer"
                        title="Switch Chat Room"
                      >
                        <ArrowLeft size={18} />
                      </button>
                    )}
                  </div>
                ) : (
                  <button 
                    onClick={() => setShowSidebarOnMobile(true)}
                    className="p-1.5 rounded-xl hover:bg-dark-900/60 text-slate-400 transition md:hidden mr-1 cursor-pointer"
                    title="Back to Chats"
                  >
                    <ArrowLeft size={18} />
                  </button>
                )}
                
                {/* Active chat avatar */}
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-md ${
                  currentRoom.startsWith('BATCH_') ? 'bg-gradient-to-tr from-amber-500 to-primary-600 shadow-amber-500/10' : 'bg-gradient-to-tr from-primary-600 to-indigo-500 shadow-primary-500/10'
                }`}>
                  {currentRoom.startsWith('BATCH_') ? <Zap size={18} /> : <GraduationCap size={18} />}
                </div>
                
                <div 
                  onClick={() => setShowMembersPanel(prev => !prev)}
                  className="cursor-pointer hover:opacity-85 active:scale-95 transition"
                  title="Click to view online lounge roster"
                >
                  <h3 className="text-xs font-bold text-white font-outfit flex items-center gap-2">
                    {roomMetadataMap[currentRoom]?.name || (currentRoom.startsWith('BATCH_') ? 'Special Batch Lounge' : `Class ${currentRoom} Lounge`)}
                    <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-extrabold px-1.5 py-0.5 rounded-full font-mono flex items-center gap-1.5 shrink-0 shadow-sm shadow-emerald-500/5 select-none">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                      </span>
                      <span>{roomMembers.length} active</span>
                    </span>
                  </h3>
                  <span className="text-[9px] text-primary-400 flex items-center gap-1 mt-0.5 font-medium leading-none">
                    Click to view online roster
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 text-slate-400">
                {user.role !== 'Student' && (
                  <>
                    <button 
                      onClick={toggleStudentCalls}
                      className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer shrink-0 select-none ${
                        studentCallsEnabled
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20'
                          : 'bg-rose-500/10 border-rose-500/25 text-rose-400 hover:bg-rose-500/20'
                      }`}
                      title={studentCallsEnabled ? 'Students can start voice calls (click to turn OFF)' : 'Student voice calls are OFF (click to turn ON)'}
                    >
                      {studentCallsEnabled ? <Phone size={12} /> : <PhoneOff size={12} />}
                      <span>Student Calls: {studentCallsEnabled ? 'ON' : 'OFF'}</span>
                    </button>
                    <button 
                      onClick={toggleStealthMode}
                      className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer shrink-0 select-none ${
                        isStealthMode 
                          ? 'bg-slate-500/10 border-slate-500/20 text-slate-400 hover:bg-slate-500/20' 
                          : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20'
                      }`}
                      title={isStealthMode ? "Stealth mode active: You are hidden from online roster" : "Active mode: You are visible in online roster"}
                    >
                      {isStealthMode ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{isStealthMode ? 'Stealth Mode (Hidden)' : 'Active Status'}</span>
                    </button>
                  </>
                )}

                <button 
                  onClick={() => {
                    setShowSearchInChat(!showSearchInChat);
                    setChatSearchQuery('');
                  }}
                  className={`p-2 rounded-xl hover:bg-dark-900/60 transition cursor-pointer ${showSearchInChat ? 'bg-primary-600/10 text-primary-400' : ''}`} 
                  title="Search message history"
                >
                  <Search size={16} />
                </button>
                {/* Voice Call button */}
                {activeCall ? (
                  <button
                    onClick={() => setIsCallMinimized(false)}
                    className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 transition cursor-pointer relative animate-pulse"
                    title="Expand active voice call"
                  >
                    <Phone size={16} />
                    <span className="absolute top-1 right-1 flex h-1.5 w-1.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                    </span>
                  </button>
                ) : activeRoomCall ? (
                  <button 
                    onClick={() => handleStartCall(false)}
                    className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300 transition cursor-pointer relative animate-pulse"
                    title="Join active voice call"
                  >
                    <Phone size={16} />
                    <span className="absolute top-1 right-1 flex h-1.5 w-1.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                    </span>
                  </button>
                ) : (
                  <button 
                    onClick={() => handleStartCall(true)}
                    className={`p-2 rounded-xl transition cursor-pointer ${
                      user.role === 'Student' && !studentCallsEnabled
                        ? 'opacity-45 text-slate-500 hover:bg-dark-900/40'
                        : 'hover:bg-dark-900/60 text-slate-400 hover:text-white'
                    }`}
                    title={
                      user.role === 'Student' && !studentCallsEnabled
                        ? 'Student voice calls are currently disabled by staff'
                        : 'Start voice call'
                    }
                  >
                    {user.role === 'Student' && !studentCallsEnabled ? <PhoneOff size={16} /> : <Phone size={16} />}
                  </button>
                )}
                <div className="relative inline-block">
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowHeaderMenu(!showHeaderMenu);
                    }}
                    className={`p-2 rounded-xl hover:bg-dark-900/60 transition cursor-pointer ${showHeaderMenu ? 'bg-primary-600/10 text-primary-400' : ''}`}
                    title="More Options"
                  >
                    <MoreVertical size={16} />
                  </button>
                  {showHeaderMenu && (
                    <div className="absolute right-0 top-full mt-2 w-60 bg-dark-900/95 border border-dark-800 backdrop-blur-md rounded-2xl shadow-2xl z-50 p-1.5 flex flex-col gap-1 text-xs animate-scaleUp">
                      {user.role !== 'Student' && (
                        <>
                          <button 
                            onClick={() => {
                              toggleStudentCalls();
                              setShowHeaderMenu(false);
                            }}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              {studentCallsEnabled ? <Phone size={14} className="text-emerald-400" /> : <PhoneOff size={14} className="text-rose-400" />}
                              <span>Student Calls</span>
                            </span>
                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${studentCallsEnabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                              {studentCallsEnabled ? 'ON' : 'OFF'}
                            </span>
                          </button>
                          <button 
                            onClick={() => {
                              toggleStealthMode();
                              setShowHeaderMenu(false);
                            }}
                            className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                          >
                            {isStealthMode ? <Eye size={14} className="text-emerald-400" /> : <EyeOff size={14} className="text-slate-400" />}
                            <span>{isStealthMode ? 'Show Active Status' : 'Hide Active Status (Stealth)'}</span>
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => {
                          setShowMembersPanel(prev => !prev);
                          setShowHeaderMenu(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                      >
                        <GraduationCap size={14} className="text-primary-400" />
                        <span>View Online Roster ({roomMembers.length})</span>
                      </button>
                      <button 
                        onClick={() => {
                          setShowSearchInChat(!showSearchInChat);
                          setShowHeaderMenu(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                      >
                        <Search size={14} className="text-slate-400" />
                        <span>Search Lounge Messages</span>
                      </button>
                      <button 
                        onClick={() => {
                          scrollToBottom('smooth');
                          setShowHeaderMenu(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-dark-800 text-slate-200 hover:text-white transition cursor-pointer"
                      >
                        <ArrowLeft size={14} className="-rotate-90 text-indigo-400" />
                        <span>Jump to Latest Message</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Inline Message Search Bar */}
            {showSearchInChat && (
              <div className="p-2.5 bg-dark-900/60 border-b border-dark-800/80 flex items-center gap-2 shrink-0 animate-fadeIn">
                <div className="bg-dark-950 flex-1 rounded-xl px-3 py-1 flex items-center gap-2.5 border border-dark-850 focus-within:border-primary-500/40">
                  <Search size={12} className="text-slate-500" />
                  <input
                    type="text"
                    placeholder="Search..."
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    className="bg-transparent border-none outline-none w-full text-xs text-slate-200 placeholder-slate-600 py-1"
                  />
                  {chatSearchQuery && (
                    <button onClick={() => setChatSearchQuery('')} className="text-slate-500 hover:text-white cursor-pointer">
                      <X size={14} />
                    </button>
                  )}
                </div>
                <button 
                  onClick={() => {
                    setShowSearchInChat(false);
                    setChatSearchQuery('');
                  }}
                  className="text-xs text-slate-400 hover:text-white px-2 py-1 cursor-pointer font-semibold"
                >
                  Close
                </button>
              </div>
            )}

            {/* Incoming Call Notification Banner */}
            {incomingCall && !activeCall && (() => {
              const targetCallRoom = incomingCall.class_level;
              const targetCallLabel =
                roomMetadataMap[targetCallRoom]?.name ||
                (targetCallRoom === 'ALL'
                  ? 'All Campus'
                  : String(targetCallRoom || '').startsWith('BATCH_')
                    ? 'Special Batch'
                    : `Class ${targetCallRoom}`);
              return (
                <div className="mx-4 mt-3 bg-dark-900/90 backdrop-blur-md border border-primary-500/30 p-4 rounded-2xl flex items-center justify-between gap-4 animate-scaleUp z-30 shadow-2xl shadow-primary-950/20">
                  <div className="flex items-center gap-3">
                    <div className="p-3.5 rounded-xl bg-primary-600/10 text-primary-400 border border-primary-500/10 relative">
                      <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                      </span>
                      <Phone size={20} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white font-outfit">Active Voice Call</h4>
                      <p className="text-[11px] text-slate-400 mt-0.5 font-medium leading-none">
                        {incomingCall.caller_name} is broadcasting in {targetCallLabel} Lounge.
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIncomingCall(null)}
                      className="px-3 py-1.5 rounded-lg bg-transparent hover:bg-dark-950 text-xs font-semibold text-slate-400 hover:text-white border border-dark-850 transition cursor-pointer"
                    >
                      Dismiss
                    </button>
                    <button
                      onClick={() => {
                        joinCallInRoom(targetCallRoom);
                        setIncomingCall(null);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1.5 shadow-md shadow-emerald-950/20 transition cursor-pointer"
                    >
                      Join Call
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Message Stream with Wallpaper */}
            <div 
              ref={messagesContainerRef} 
              onScroll={handleChatScroll}
              className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5 edustride-chat-bg flex flex-col relative overscroll-contain"
            >
              <div className="self-center bg-dark-900/80 backdrop-blur border border-dark-800 text-slate-400 text-[10px] font-medium px-3.5 py-1 rounded-full shadow-sm mb-3 select-none flex items-center gap-1.5 font-outfit">
                <Lock size={10} className="text-primary-400" />
                <span>TLS-encrypted institutional channel</span>
              </div>

              {searchedMessages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-500 py-20 text-xs gap-2 select-none">
                  <MessageSquare size={36} className="text-dark-800" />
                  <span>
                    {chatSearchQuery 
                      ? 'No matching messages found in history.' 
                      : 'No messages posted in this lounge yet. Say hello!'}
                  </span>
                </div>
              ) : (
                searchedMessages.map((msg, index) => {
                  const prevMsg = index > 0 ? searchedMessages[index - 1] : null;
                  const isSameSender = Boolean(
                    prevMsg &&
                    ((prevMsg.sender_id && msg.sender_id)
                      ? String(prevMsg.sender_id) === String(msg.sender_id)
                      : prevMsg.sender_name === msg.sender_name)
                  );
                  const isMe = Boolean(
                    (msg.sender_id && myUserId && String(msg.sender_id) === String(myUserId)) ||
                    (!msg.sender_id && msg.sender_name === myDisplayName)
                  );
                  const time = new Date(msg.created_at || msg.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const parsed = parseMessage(msg.message_text);
                  const canDelete = isMe || isCampusStaff;

                  return (
                    <div 
                      key={msg._id || index} 
                      className={`flex gap-2.5 items-end max-w-[85%] sm:max-w-[70%] ${
                        isMe ? 'self-end flex-row-reverse' : 'self-start flex-row'
                      } ${isSameSender ? 'mt-1' : 'mt-3.5'} group relative`}
                    >
                      {/* Avatar for other senders */}
                      {!isMe && (
                        <div className="w-8 shrink-0 flex justify-center">
                          {!isSameSender ? (
                            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-primary-650 to-indigo-500 flex items-center justify-center font-bold text-white text-xs shadow-md shadow-primary-500/10 select-none">
                              {(msg.sender_name?.[0] || '?').toUpperCase()}
                            </div>
                          ) : null}
                        </div>
                      )}

                      {/* Message Bubble */}
                      <div className={`
                        px-3.5 py-2 rounded-2xl text-xs leading-relaxed shadow-md flex flex-col relative
                        ${isMe 
                          ? `bg-gradient-to-tr from-primary-600 to-indigo-650 text-white border border-primary-500/20 shadow-lg shadow-primary-650/5 ${isSameSender ? 'rounded-br-2xl' : 'rounded-br-none'}` 
                          : `bg-dark-900/90 text-slate-100 border border-dark-800/80 shadow-md ${isSameSender ? 'rounded-bl-2xl' : 'rounded-bl-none'}`}
                      `}>
                        {/* Reply Preview inside Message Bubble */}
                        {msg.reply_to && (
                          <div className={`
                            mb-1.5 p-2 rounded-lg border-l-2 text-[10px] leading-snug max-w-full truncate
                            ${isMe 
                              ? 'bg-primary-950/20 border-primary-300 text-primary-200' 
                              : 'bg-dark-950/50 border-primary-500/60 text-slate-350'}
                          `}>
                            <span className="font-bold block text-[9px] mb-0.5 opacity-90">
                              {msg.reply_to.sender_name}
                            </span>
                            <span className="italic block truncate">
                              {typeof msg.reply_to?.message_text === 'string' && msg.reply_to.message_text.startsWith('{') && msg.reply_to.message_text.includes('"isAttachment"') 
                                ? '📎 Attachment' 
                                : (msg.reply_to?.message_text || 'Message unavailable')}
                            </span>
                          </div>
                        )}
                        
                        {/* Sender name for other users */}
                        {!isMe && !isSameSender && (
                          <span className={`text-[10px] font-extrabold mb-1.5 flex items-center gap-1.5 leading-none ${getNameColor(msg.sender_name)}`}>
                            {msg.sender_name} 
                            <span className={`text-[7px] font-extrabold px-1.5 py-0.5 rounded uppercase font-mono tracking-wider ${
                              msg.sender_role === 'SuperAdmin' || msg.sender_role === 'PlatformAdmin' || msg.sender_role === 'Admin'
                                ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-550/20'
                                : msg.sender_role === 'Teacher'
                                  ? 'bg-amber-500/15 text-amber-400 border border-amber-500/20'
                                  : 'bg-primary-500/15 text-primary-400 border border-primary-550/20'
                            }`}>
                              {msg.sender_role === 'SuperAdmin' || msg.sender_role === 'PlatformAdmin' ? 'Admin' : msg.sender_role}
                            </span>
                          </span>
                        )}
                        
                        {/* Rich Content Renderers */}
                        {parsed.isAttachment ? (
                          <div className="space-y-1.5 pt-0.5 pb-1">
                            {parsed.type === 'image' && (
                              <div className="relative group cursor-zoom-in rounded-lg overflow-hidden border border-dark-800 max-w-full">
                                <img 
                                  src={resolveAttachmentSrc(parsed.content)} 
                                  alt={parsed.name} 
                                  onClick={() => setActiveLightboxImg(resolveAttachmentSrc(parsed.content))}
                                  className="max-h-60 max-w-full object-cover hover:scale-[1.02] transition-transform duration-250"
                                />
                              </div>
                            )}

                            {parsed.type === 'audio' && (
                              <VoicePlayer src={resolveAttachmentSrc(parsed.content)} />
                            )}

                            {parsed.type === 'document' && (
                              <div className="flex items-center gap-3 p-3 rounded-xl bg-dark-950/70 border border-dark-800 w-52 sm:w-60">
                                <div className="p-2 rounded bg-rose-600/20 text-rose-455 border border-rose-500/10 shrink-0">
                                  <FileText size={18} />
                                </div>
                                <div className="flex-1 overflow-hidden">
                                  <p className="text-xs font-bold text-white truncate leading-snug font-outfit">{parsed.name}</p>
                                  <span className="text-[9px] text-slate-500 uppercase tracking-wider font-bold">Document</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAttachment(parsed.content, parsed.name)}
                                  className="p-1.5 rounded-lg bg-dark-900 border border-dark-800 hover:bg-dark-850 text-primary-400 transition cursor-pointer"
                                  title="Download handout file"
                                >
                                  <Download size={12} />
                                </button>
                              </div>
                            )}

                            {/* Caption if exists */}
                            {parsed.caption && (
                              <div className="whitespace-pre-wrap text-[12px] pt-1 text-slate-100">
                                {renderMessageText(parsed.caption)}
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Text Content (Markdown enabled) */
                          <div className="whitespace-pre-wrap break-words text-[12px] pb-0.5 text-slate-100">
                            {renderMessageText(parsed.text)}
                          </div>
                        )}

                        {/* Reactions Pills */}
                        {msg.reactions && msg.reactions.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5 mb-1 select-none">
                            {Object.entries(
                              msg.reactions.reduce((acc, r) => {
                                acc[r.emoji] = acc[r.emoji] || [];
                                acc[r.emoji].push(r);
                                return acc;
                              }, {})
                            ).map(([emoji, reactionItems]) => {
                              const userNames = reactionItems.map(r => r.sender_name);
                              const didIReact = reactionItems.some(r =>
                                (r.sender_id && myUserId && String(r.sender_id) === String(myUserId)) ||
                                (!r.sender_id && r.sender_name === myDisplayName)
                              );
                              return (
                                <button
                                  key={emoji}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleReactToMessage(msg._id, emoji);
                                  }}
                                  title={`Reacted by: ${userNames.join(', ')}`}
                                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[9px] border transition cursor-pointer active:scale-90 ${
                                    isMe
                                      ? (didIReact
                                          ? 'bg-white/25 border-white/45 text-white font-extrabold shadow-sm'
                                          : 'bg-black/25 border-white/25 text-white hover:bg-black/35')
                                      : (didIReact
                                          ? 'bg-primary-500/20 border-primary-550/40 text-primary-300 font-extrabold shadow-sm'
                                          : 'bg-dark-950/40 border-dark-800 text-slate-400 hover:text-white')
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  <span className="font-mono text-[8px]">{reactionItems.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        
                        {/* Time & inline action tools */}
                        <div className={`flex items-center justify-end gap-1.5 mt-1 select-none text-[8.5px] font-mono leading-none align-self-end ${
                          isMe ? 'text-primary-200/85' : 'text-slate-500/85'
                        }`}>
                          {msg._id && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReplyToMessage(msg);
                              }}
                              className={`opacity-60 md:opacity-0 md:group-hover:opacity-100 hover:scale-110 active:scale-90 transition-all cursor-pointer mr-1 ${
                                isMe ? 'text-primary-200 hover:text-white' : 'text-slate-500 hover:text-primary-400'
                              }`}
                              title="Reply to message"
                            >
                              <CornerUpLeft size={10} />
                            </button>
                          )}
                          {msg._id && (
                            <div className="relative inline-flex items-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveEmojiPickerMsgId(activeEmojiPickerMsgId === msg._id ? null : msg._id);
                                }}
                                className={`opacity-60 md:opacity-0 md:group-hover:opacity-100 hover:scale-110 active:scale-90 transition-all cursor-pointer mr-1 ${
                                  isMe ? 'text-primary-200 hover:text-white' : 'text-slate-500 hover:text-primary-400'
                                }`}
                                title="React"
                              >
                                <Smile size={10} />
                              </button>
                              {/* Reactions popover */}
                              {activeEmojiPickerMsgId === msg._id && (
                                <div className={`absolute bottom-full ${isMe ? 'right-0' : 'left-0'} mb-2 flex bg-dark-900/95 backdrop-blur-md border border-dark-800/80 p-1.5 rounded-full shadow-2xl gap-2 z-40 animate-scaleUp border-primary-500/20 select-none`}>
                                  {['👍', '❤️', '😂', '🎉', '😢'].map(emoji => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleReactToMessage(msg._id, emoji);
                                        setActiveEmojiPickerMsgId(null);
                                      }}
                                      className="text-sm hover:bg-dark-800 p-1 rounded-full transition-all duration-200 hover:scale-125 active:scale-90 cursor-pointer"
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          {canDelete && msg._id && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteMessage(msg._id);
                              }}
                              className={`opacity-60 md:opacity-0 md:group-hover:opacity-100 hover:scale-110 active:scale-90 transition-all cursor-pointer mr-1 ${
                                isMe ? 'text-primary-200 hover:text-rose-300' : 'text-slate-500 hover:text-rose-455'
                              }`}
                              title="Delete message"
                            >
                              <Trash2 size={10} />
                            </button>
                          )}
                          <span>{time}</span>
                          {isMe && <CheckCheck size={11} className="text-primary-300" />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {/* Typing Indicators */}
              {Object.entries(typingUsers)
                .filter(([name, typing]) => typing && name !== myDisplayName)
                .map(([name]) => (
                  <div key={name} className="flex items-center gap-2 text-slate-450 text-[10px] pl-4 py-1 select-none animate-fadeIn">
                    <div className="flex items-center gap-1 bg-dark-900/60 border border-dark-800/85 px-3 py-1.5 rounded-full rounded-tl-none">
                      <span className="font-bold text-primary-455">{name}</span>
                      <span className="text-slate-400">is typing</span>
                      <span className="flex gap-0.5 ml-1 items-center h-2">
                        <span className="w-1.5 h-1.5 bg-primary-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 bg-primary-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 bg-primary-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                    </div>
                  </div>
                ))}
              {/* End of message list */}
            </div>

            {/* Floating Jump to Latest Button */}
            {showScrollToBottom && (
              <div className="absolute bottom-20 right-6 z-30 animate-fadeIn">
                <button
                  type="button"
                  onClick={() => {
                    scrollToBottom('smooth');
                    setShowScrollToBottom(false);
                  }}
                  className="px-3 py-1.5 rounded-full bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-500 hover:to-indigo-500 text-white font-bold text-[10px] font-outfit shadow-2xl shadow-primary-950/50 border border-primary-400/30 flex items-center gap-1.5 cursor-pointer animate-bounce hover:scale-105 active:scale-95 transition-all select-none"
                >
                  <ArrowLeft className="-rotate-90" size={12} />
                  <span>Latest Messages</span>
                </button>
              </div>
            )}

            {/* Input Bar */}
            <div className="relative shrink-0">
              {/* Emoji Tray Overlay */}
              {showEmojiTray && (
                <div className="absolute bottom-full left-3 w-64 max-w-[calc(100%-1.5rem)] bg-dark-900/95 border border-dark-800 backdrop-blur-lg p-3 rounded-2xl shadow-2xl z-40 grid grid-cols-5 gap-2 animate-scaleUp mb-2">
                  <div className="col-span-5 flex justify-between items-center pb-1.5 border-b border-dark-800 mb-1.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 font-outfit">Popular Emojis</span>
                    <button onClick={() => setShowEmojiTray(false)} className="text-slate-500 hover:text-white cursor-pointer">
                      <X size={12} />
                    </button>
                  </div>
                  {emojis.map(e => (
                    <button 
                      key={e} 
                      type="button" 
                      onClick={() => handleEmojiClick(e)}
                      className="text-lg p-1 hover:bg-dark-800 rounded-lg transition active:scale-90 cursor-pointer"
                    >
                      {e}
                    </button>
                  ))}
                </div>
              )}

              {/* Main controls form */}
              <form 
                onSubmit={handleSendMessage} 
                className="p-3 bg-dark-900/40 border-t border-dark-800/80 flex flex-col gap-2.5"
              >
                {replyToMessage && (
                  <div className="flex items-center justify-between bg-dark-950/80 border border-dark-800/80 px-3 py-2 rounded-xl text-xs gap-3 border-l-2 border-l-primary-500 select-none animate-fadeIn">
                    <div className="flex-1 overflow-hidden">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="font-extrabold text-primary-400">Replying to {replyToMessage.sender_name}</span>
                        <span className={`text-[7px] font-extrabold px-1.5 py-0.5 rounded uppercase font-mono tracking-wider ${
                          replyToMessage.sender_role === 'SuperAdmin' || replyToMessage.sender_role === 'PlatformAdmin' || replyToMessage.sender_role === 'Admin'
                            ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-550/20'
                            : replyToMessage.sender_role === 'Teacher'
                              ? 'bg-amber-500/15 text-amber-400 border border-amber-500/20'
                              : 'bg-primary-500/15 text-primary-400 border border-primary-550/20'
                        }`}>
                          {replyToMessage.sender_role === 'SuperAdmin' || replyToMessage.sender_role === 'PlatformAdmin' ? 'Admin' : replyToMessage.sender_role}
                        </span>
                      </div>
                      <p className="text-slate-400 truncate italic">
                        {typeof replyToMessage?.message_text === 'string' && replyToMessage.message_text.startsWith('{') && replyToMessage.message_text.includes('"isAttachment"') 
                          ? '📎 Attachment' 
                          : (replyToMessage?.message_text || '')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyToMessage(null)}
                      className="p-1 rounded-lg hover:bg-dark-800 text-slate-400 hover:text-white transition cursor-pointer shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                <div className="flex gap-2.5 items-center w-full">
                  {isRecording ? (
                    /* Audio recording active control bar */
                    <div className="flex-1 bg-dark-955 border border-red-500/20 rounded-xl px-4 py-2 flex justify-between items-center gap-3 animate-fadeIn">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 bg-red-500 rounded-full animate-ping shrink-0" />
                        <span className="text-xs font-bold text-red-500 font-mono">Recording {formatDuration(recordingDuration)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button 
                          type="button" 
                          onClick={() => stopRecording(false)}
                          className="px-3.5 py-1.5 rounded-xl bg-dark-900 border border-dark-800 hover:bg-dark-850 text-slate-400 hover:text-white text-xs font-semibold transition active:scale-95 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          type="button" 
                          onClick={() => stopRecording(true)}
                          className="px-3.5 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-bold text-xs transition active:scale-95 flex items-center gap-1.5 cursor-pointer shadow-md shadow-primary-500/15"
                        >
                          <Send size={10} fill="currentColor" /> Send Voice
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Standard Input Bar controls */
                    <>
                      <div className="flex-1 bg-dark-950/85 border border-dark-850 rounded-2xl px-3.5 py-1.5 flex items-center gap-2 focus-within:border-slate-700/80 transition-all duration-200 shadow-inner">
                        <button 
                          type="button" 
                          onClick={() => setShowEmojiTray(!showEmojiTray)}
                          className={`p-1.5 rounded-xl hover:bg-dark-900/60 transition cursor-pointer shrink-0 ${showEmojiTray ? 'text-primary-400 bg-primary-500/10' : 'text-slate-400 hover:text-slate-200'}`} 
                          title="Toggle emoji selector tray"
                        >
                          <Smile size={18} />
                        </button>
                        <button 
                          type="button" 
                          onClick={handleAttachmentClick}
                          className="p-1.5 rounded-xl hover:bg-dark-900/60 text-slate-400 hover:text-slate-200 transition cursor-pointer shrink-0" 
                          title="Upload file handout or photo"
                        >
                          <Paperclip size={18} />
                        </button>

                        {/* Formatting Tools */}
                        <div className="hidden sm:flex items-center gap-1 shrink-0 border-r border-dark-800/80 pr-1.5 mr-1">
                          <button 
                            type="button" 
                            onClick={() => insertFormatting('**', '**')}
                            className="px-1.5 py-0.5 rounded-md hover:bg-dark-900 text-[10px] font-extrabold text-slate-400 hover:text-white transition cursor-pointer font-outfit"
                            title="Bold text (**text**)"
                          >
                            B
                          </button>
                          <button 
                            type="button" 
                            onClick={() => insertFormatting('_', '_')}
                            className="px-1.5 py-0.5 rounded-md hover:bg-dark-900 text-[10px] italic text-slate-400 hover:text-white transition cursor-pointer font-serif"
                            title="Italic text (_text_)"
                          >
                            I
                          </button>
                          <button 
                            type="button" 
                            onClick={() => insertFormatting('`', '`')}
                            className="px-1.5 py-0.5 rounded-md hover:bg-dark-900 text-[9px] font-mono text-slate-400 hover:text-indigo-400 transition cursor-pointer"
                            title="Inline Code (`code`)"
                          >
                            &lt;/&gt;
                          </button>
                        </div>

                        <textarea
                          ref={textareaRef}
                          rows={1}
                          placeholder="Type a message..."
                          value={typedMessage}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTypedMessage(val);
                            handleTypingActivity(val);
                            e.target.style.height = 'auto';
                            e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleSendMessage(e);
                              if (textareaRef.current) {
                                textareaRef.current.style.height = 'auto';
                              }
                            }
                          }}
                          onFocus={() => {
                            scrollToBottom('smooth');
                          }}
                          className="flex-1 bg-transparent border-none outline-none py-1 text-xs text-slate-100 placeholder-slate-555 resize-none max-h-28 overflow-y-auto leading-relaxed"
                        />
                      </div>
                      
                      {/* Voice/Send Morph button */}
                      {typedMessage.trim() ? (
                        <button
                          type="submit"
                          className="w-10 h-10 rounded-xl bg-primary-600 hover:bg-primary-500 text-white transition flex items-center justify-center shrink-0 shadow-lg shadow-primary-500/15 active:scale-95 cursor-pointer"
                          title="Send text message"
                        >
                          <Send size={16} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startRecording}
                          className="w-10 h-10 rounded-xl bg-primary-600 hover:bg-primary-500 text-white transition flex items-center justify-center shrink-0 shadow-lg shadow-primary-500/15 active:scale-95 cursor-pointer"
                          title="Press to record voice message"
                        >
                          <Mic size={16} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center select-none relative overflow-hidden bg-dark-900/10">
            {/* Ambient Background Glow */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 rounded-full bg-primary-650/5 blur-[120px] pointer-events-none" />
            
            <div className="glass-card p-8 rounded-2xl max-w-sm border border-dark-800/80 shadow-2xl relative overflow-hidden flex flex-col items-center glow-indigo animate-scaleUp">
              <Logo className="border border-primary-500/25 rounded-xl bg-dark-950/40 glow-indigo mb-4 p-1.5" size={44} />
              
              <h3 className="text-base font-bold text-white font-outfit tracking-tight">
                EduStride Lounge Channels
              </h3>
              <p className="text-[11px] leading-relaxed text-slate-400 mt-2">
                Audit and participate in real-time encrypted conversations. Select a classroom channel from the roster list to begin.
              </p>
              
              {/* Feature highlights list */}
              <div className="w-full mt-6 pt-4 border-t border-dark-800/60 space-y-2.5 text-[10px] text-left">
                <div className="flex items-center gap-2 text-slate-350">
                  <span className="w-1.5 h-1.5 rounded bg-primary-500 shrink-0" />
                  <span>Secure TLS-Encrypted Lounge Channels</span>
                </div>
                <div className="flex items-center gap-2 text-slate-350">
                  <span className="w-1.5 h-1.5 rounded bg-primary-500 shrink-0" />
                  <span>Real-Time Voice Notes & Waveform Players</span>
                </div>
                <div className="flex items-center gap-2 text-slate-350">
                  <span className="w-1.5 h-1.5 rounded bg-primary-500 shrink-0" />
                  <span>Interactive Handout & Attachment Previews</span>
                </div>
                <div className="flex items-center gap-2 text-slate-350">
                  <span className="w-1.5 h-1.5 rounded bg-primary-500 shrink-0" />
                  <span>Message Delete & Recall Broadcasts</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Lounge Members Sidebar */}
      {showMembersPanel && (
        <>
          {/* Mobile backdrop overlay */}
          <div 
            onClick={() => setShowMembersPanel(false)}
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px] md:hidden z-20"
          />
          <div className="w-64 max-w-[85vw] bg-dark-950 border-l border-dark-800/80 flex flex-col shrink-0 z-30 absolute right-0 top-0 bottom-0 md:relative h-full animate-fadeIn shadow-2xl">
            <div className="p-4 bg-dark-900/40 border-b border-dark-800/80 flex justify-between items-center text-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold font-outfit uppercase tracking-wider text-slate-300">Lounge Roster</span>
                <span className="bg-primary-500/10 text-primary-400 text-[8px] font-bold px-1.5 py-0.5 rounded-full font-mono">
                  {roomMembers.length}
                </span>
              </div>
              <button 
                onClick={() => setShowMembersPanel(false)} 
                className="text-slate-500 hover:text-white cursor-pointer transition"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
              {roomMembers.map((member, idx) => (
                <div key={idx} className="flex items-center gap-2.5 p-2 rounded-xl bg-dark-900/20 border border-dark-850/30 hover:border-dark-800 transition">
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-primary-600 to-indigo-500 flex items-center justify-center font-bold text-white text-xs shrink-0 relative">
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 border border-dark-950"></span>
                    </span>
                    {(member.sender_name?.[0] || '?').toUpperCase()}
                  </div>
                  <div className="overflow-hidden flex-1">
                    <p className="text-[11px] font-bold text-white truncate leading-tight font-outfit">{member.sender_name}</p>
                    <span className={`text-[7px] font-extrabold px-1 py-0.5 rounded uppercase font-mono tracking-wider leading-none mt-0.5 inline-block ${
                      member.sender_role === 'SuperAdmin' || member.sender_role === 'PlatformAdmin' || member.sender_role === 'Admin'
                        ? 'bg-indigo-500/10 text-indigo-400'
                        : member.sender_role === 'Teacher'
                          ? 'bg-amber-500/10 text-amber-400'
                          : 'bg-primary-500/10 text-primary-400'
                    }`}>
                      {member.sender_role === 'SuperAdmin' || member.sender_role === 'PlatformAdmin' ? 'Admin' : member.sender_role}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* --- ATTACHMENT PREVIEW MODAL --- */}
      {showAttachmentPreview && selectedAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
          <div className="glass-panel w-full max-w-md rounded-2xl overflow-hidden shadow-2xl relative animate-scaleUp border border-dark-800/80 bg-dark-900/95">
            <div className="p-6 border-b border-dark-800 flex justify-between items-center text-white">
              <h3 className="text-base font-bold font-outfit">Send Attachment</h3>
              <button 
                onClick={() => {
                  setSelectedAttachment(null);
                  setShowAttachmentPreview(false);
                }} 
                className="text-slate-500 hover:text-white transition cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 flex flex-col items-center gap-4">
              {selectedAttachment.type === 'image' ? (
                <img 
                  src={selectedAttachment.base64} 
                  alt="Attachment preview" 
                  className="max-h-56 max-w-full rounded-xl object-contain border border-dark-800" 
                />
              ) : (
                <div className="p-4 rounded-xl bg-dark-950 border border-dark-850 flex items-center gap-3 w-full">
                  <div className="p-3 rounded bg-rose-600/20 text-rose-450 border border-rose-500/10 shrink-0">
                    <FileText size={28} />
                  </div>
                  <div className="overflow-hidden flex-1">
                    <p className="text-sm font-bold text-white truncate font-outfit">{selectedAttachment.name}</p>
                    <span className="text-xs text-slate-500 font-mono">{(selectedAttachment.size / 1024).toFixed(1)} KB</span>
                  </div>
                </div>
              )}

              {/* Caption Input */}
              <div className="w-full">
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 font-outfit">Add a caption (optional)</label>
                <input 
                  type="text"
                  placeholder="Add caption..."
                  value={attachmentCaption}
                  onChange={(e) => setAttachmentCaption(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 text-white placeholder-slate-500 outline-none text-xs focus:border-primary-500 transition"
                />
              </div>
            </div>

            <div className="p-4 bg-dark-950 border-t border-dark-800/80 flex justify-end gap-2.5">
              <button
                onClick={() => {
                  setSelectedAttachment(null);
                  setShowAttachmentPreview(false);
                }}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-transparent hover:bg-dark-900 border border-dark-850 text-slate-400 hover:text-white transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={sendAttachment}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-primary-600 hover:bg-primary-500 text-white transition cursor-pointer shadow-md shadow-primary-500/10"
              >
                Send File
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- IMAGE LIGHTBOX FULLSCREEN OVERLAY --- */}
      {activeLightboxImg && (
        <div 
          onClick={() => setActiveLightboxImg(null)}
          className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-md flex flex-col justify-between p-4 cursor-zoom-out select-none animate-fadeIn"
        >
          <div className="flex justify-end pt-2 pr-2">
            <button 
              onClick={() => setActiveLightboxImg(null)}
              className="p-2 rounded-full bg-dark-900/60 hover:bg-dark-800 text-white transition pointer-events-auto cursor-pointer"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-4">
            <img 
              src={activeLightboxImg} 
              alt="Fullscreen preview" 
              className="max-w-full max-h-[85vh] rounded-lg object-contain shadow-2xl" 
            />
          </div>
          <div className="text-center text-[10px] text-slate-500 font-mono pb-2">
            Tap anywhere to return to class chat
          </div>
        </div>
      )}

      {/* --- CUSTOM DELETE CONFIRMATION MODAL --- */}
      {deleteConfirmMsgId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="glass-panel w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl relative animate-scaleUp border border-dark-800/80 bg-dark-900/95 p-6">
            <div className="flex flex-col items-center text-center gap-4">
              <div className="p-3.5 rounded-xl bg-rose-600/10 text-rose-500 border border-rose-500/10 shadow-inner">
                <Trash2 size={24} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-outfit">Delete message?</h3>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Are you sure you want to delete this message? This action is permanent and cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex gap-2.5 mt-6 justify-end">
              <button
                onClick={() => setDeleteConfirmMsgId(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-transparent hover:bg-dark-900 border border-dark-850 text-slate-400 hover:text-white transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (socketRef.current) {
                    socketRef.current.emit('delete_message', {
                      message_id: deleteConfirmMsgId,
                      class_level: currentRoom
                    });
                  }
                  setDeleteConfirmMsgId(null);
                }}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer shadow-md shadow-rose-500/10"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- PREMIUM CALLING OVERLAY SCREEN --- */}
      {activeCall && !isCallMinimized && (
        <div className="fixed inset-0 z-[120] bg-dark-950/[0.98] backdrop-blur-lg flex flex-col justify-between p-6 animate-fadeIn text-slate-100 select-none">
          {/* Ambient Background Glow */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full bg-primary-650/10 blur-[150px] pointer-events-none z-0" />

          {/* Call Header */}
          <div className="flex justify-between items-center gap-3 z-10">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsCallMinimized(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-dark-900/90 border border-dark-800 hover:bg-dark-800 text-slate-200 hover:text-white text-xs font-bold transition active:scale-95 cursor-pointer"
                title="Minimize call and keep chatting"
              >
                <Minimize2 size={14} />
                <span>Minimize</span>
              </button>
              <div className="hidden sm:flex items-center gap-2 bg-dark-900/80 border border-dark-800 px-3.5 py-2 rounded-xl text-[10px] text-emerald-400 font-extrabold tracking-wide font-outfit">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                🔒 SECURE INSTITUTIONAL AUDIO STREAM
              </div>
            </div>
            
            <CallDurationBadge formatCallDuration={formatCallDuration} />
          </div>

          {/* Call Central Window */}
          <div className="flex-1 flex items-center justify-center z-10 my-8 relative">
            {/* Voice call display */}
            <div className="flex flex-col items-center justify-center gap-6">
              <div className="relative flex items-center justify-center">
                <span className="animate-ping absolute inline-flex h-36 w-36 rounded-full bg-primary-500/10 opacity-75"></span>
                <span className="animate-pulse absolute inline-flex h-28 w-28 rounded-full bg-primary-500/20 opacity-90"></span>
                <div className="w-24 h-24 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-500 flex items-center justify-center font-bold text-white text-2xl shadow-xl relative z-10 border border-primary-500/30">
                  <GraduationCap size={40} />
                </div>
              </div>
              
              <div className="text-center">
                <h2 className="text-base font-bold text-white font-outfit">{roomMetadataMap[activeCall.room || currentRoom]?.name || formatRoomLabel(activeCall.room || currentRoom)} Lounge Call</h2>
                <p className="text-xs text-primary-400 font-semibold mt-1.5">
                  {remoteParticipants > 0
                    ? `Live Audio • ${remoteParticipants + 1} participants connected`
                    : 'Connected • Waiting for participants to join...'}
                </p>
              </div>
            </div>
          </div>

          {/* Call Controls Bar */}
          <div className="flex justify-center items-center gap-4 z-10">
            <button
              onClick={toggleMute}
              className={`w-12 h-12 rounded-xl flex items-center justify-center border transition active:scale-95 cursor-pointer ${
                isMuted 
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-400' 
                  : 'bg-dark-900/80 border-dark-800 text-slate-300 hover:bg-dark-850 hover:text-white'
              }`}
              title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
            </button>

            {isCallHost || user.role !== 'Student' ? (
              <div className="flex items-center gap-3">
                <button
                  onClick={() => handleEndCall(false)}
                  className="px-4 py-2 rounded-xl bg-dark-900 border border-dark-800 hover:bg-dark-850 hover:text-white text-slate-300 font-semibold text-xs transition active:scale-95 cursor-pointer flex items-center gap-1.5 h-12"
                  title="Leave call locally"
                >
                  <PhoneOff size={16} /> Leave
                </button>
                <button
                  onClick={() => handleEndCall(true)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition active:scale-95 cursor-pointer shadow-lg shadow-rose-500/20 flex items-center gap-1.5 h-12"
                  title="Terminate call for everyone"
                >
                  <X size={16} /> End for All
                </button>
              </div>
            ) : (
              <button
                onClick={() => handleEndCall(false)}
                className="w-12 h-12 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-500/20 transition active:scale-95 cursor-pointer"
                title="Hang up call"
              >
                <PhoneOff size={20} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ClassChat;
