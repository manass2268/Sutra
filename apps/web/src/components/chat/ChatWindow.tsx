import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import {
  MessageSquare,
  Users,
  Video,
  Phone,
  Search,
  Info,
  ArrowLeft,
  Smile,
  Paperclip,
  Send,
  Check,
  CheckCheck,
  ChevronDown,
  ArrowDown,
  Trash2,
  Ban,
  Reply,
  X,
  BellRing,
  FileText,
  Download,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import EmojiPickerPopover from './EmojiPickerPopover';
import AttachmentMenu, { type ChatAttachmentPayload } from './AttachmentMenu';
import ChatSearchBar from './ChatSearchBar';
import CallModal, { type CallPeer } from './CallModal';
import {
  type ChatRoom,
  type Message,
  type MessageStatus,
  type UserPresenceInfo,
  type ReplyPreview,
  slimScrollbar,
} from '../../types/chat';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

type ExtendedMessage = Message & {
  fileUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'document';
  fileSize?: string;
};

interface ChatWindowProps {
  activeChat: ChatRoom | null;
  messages: Message[];
  currentUserId?: string;
  presenceMap: Record<string, UserPresenceInfo>;
  showRightPanel: boolean;
  notificationPermission?: NotificationPermission;
  onRequestNotificationPermission?: () => void;
  onToggleRightPanel: () => void;
  onBack: () => void;
  onTyping: (isTyping: boolean) => void;
  onSendMessage: (text: string, replyTo?: ReplyPreview | null) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onDeleteForMe: (messageId: string) => Promise<void>;
  onDeleteForEveryone: (messageId: string) => Promise<void>;
  onOpenNewChat: () => void;
}

// Convert Firestore Timestamp / Date / pending serverTimestamp to valid Date
function toMessageDate(timestamp: any): Date {
  if (!timestamp) return new Date();
  if (typeof timestamp.toDate === 'function') return timestamp.toDate();
  if (typeof timestamp.seconds === 'number') return new Date(timestamp.seconds * 1000);
  if (timestamp instanceof Date) return timestamp;
  return new Date();
}

// Unique YYYY-MM-DD key per local calendar day
function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// WhatsApp-style centered date divider pill label
function formatWhatsAppDateDivider(date: Date): string {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const msgDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((todayStart - msgDayStart) / 86400000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString('en-IN', { weekday: 'long' });
  }
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function ChatWindow({
  activeChat,
  messages,
  currentUserId,
  presenceMap,
  showRightPanel,
  notificationPermission,
  onRequestNotificationPermission,
  onToggleRightPanel,
  onBack,
  onTyping,
  onSendMessage,
  onToggleReaction,
  onDeleteForMe,
  onDeleteForEveryone,
  onOpenNewChat,
}: ChatWindowProps) {
  const [newMessage, setNewMessage] = useState('');
  const [openMenu, setOpenMenu] = useState<{ id: string; openUpward: boolean } | null>(null);
  const [reactPicker, setReactPicker] = useState<{ id: string; openDownward: boolean } | null>(null);
  const [replyingTo, setReplyingTo] = useState<ReplyPreview | null>(null);
  const [showScrollDownBtn, setShowScrollDownBtn] = useState(false);

  // Genuine Unread Anchor State
  const [firstUnreadMsgId, setFirstUnreadMsgId] = useState<string | null>(null);
  const [sessionUnreadCount, setSessionUnreadCount] = useState(0);

  // Interactive Features State
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<{ peer: CallPeer; type: 'audio' | 'video' } | null>(null);
  const [callNotice, setCallNotice] = useState('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const checkedUnreadChatIdRef = useRef<string | null>(null);
  const scrolledToUnreadChatIdRef = useRef<string | null>(null);
  const initialUnreadCountRef = useRef(0);
  const isNearBottomRef = useRef(true);
  const initialMsgCountRef = useRef<number | null>(null);

  const typingParticipantNames = activeChat
    ? activeChat.participants
        .filter((uid) => uid !== currentUserId && activeChat.typingUsers?.[uid])
        .map((uid) => activeChat.participantDetails?.[uid]?.displayName || 'Someone')
    : [];

  const isSomeoneTyping = typingParticipantNames.length > 0;

  // Step 1: Chat switch hote hi state reset aur genuine unread count capture karein
  useLayoutEffect(() => {
    setReplyingTo(null);
    setOpenMenu(null);
    setReactPicker(null);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setShowChatSearch(false);
    setHighlightedMsgId(null);
    setCallNotice('');
    setShowScrollDownBtn(false);
    setFirstUnreadMsgId(null);

    isNearBottomRef.current = true;
    checkedUnreadChatIdRef.current = null;
    scrolledToUnreadChatIdRef.current = null;
    initialMsgCountRef.current = null;

    const unreadOnOpen =
      (currentUserId && activeChat?.unreadCounts?.[currentUserId]) || 0;
    initialUnreadCountRef.current = unreadOnOpen;
    setSessionUnreadCount(unreadOnOpen);

    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = 0;
    }
  }, [activeChat?.id]);

  // Step 2: Sirf tabhi unread message locate karein jab unreadCount > 0 ho
  useLayoutEffect(() => {
    if (!activeChat?.id || messages.length === 0) return;

    if (initialMsgCountRef.current === null) {
      initialMsgCountRef.current = messages.length;
    }

    if (checkedUnreadChatIdRef.current === activeChat.id) return;
    checkedUnreadChatIdRef.current = activeChat.id;

    const unreadCount = initialUnreadCountRef.current;
    if (unreadCount <= 0) return;

    let lastMyMsgIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].senderId === currentUserId) {
        lastMyMsgIdx = i;
        break;
      }
    }

    const unreadCandidates = messages
      .slice(lastMyMsgIdx + 1)
      .filter((m) => m.senderId !== currentUserId && !m.isDeleted);

    if (unreadCandidates.length > 0) {
      const startIdx = Math.max(0, unreadCandidates.length - unreadCount);
      const targetMsg = unreadCandidates[startIdx];
      if (targetMsg) {
        setFirstUnreadMsgId(targetMsg.id);
      }
    }
  }, [messages, activeChat?.id, currentUserId]);

  // Step 3: Agar genuine unread message hai toh seedha us par instant jump karein
  useLayoutEffect(() => {
    if (!firstUnreadMsgId || !activeChat?.id) return;
    if (scrolledToUnreadChatIdRef.current === activeChat.id) return;

    const targetEl = document.getElementById(`msg-${firstUnreadMsgId}`);
    if (targetEl) {
      scrolledToUnreadChatIdRef.current = activeChat.id;
      targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }, [firstUnreadMsgId, activeChat?.id]);

  useEffect(() => {
    if (!openMenu && !reactPicker) return;
    const handleOutsideClick = () => {
      setOpenMenu(null);
      setReactPicker(null);
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openMenu, reactPicker]);

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const distanceFromBottom = Math.abs(container.scrollTop);
    isNearBottomRef.current = distanceFromBottom < 140;
    setShowScrollDownBtn(distanceFromBottom > 240);
  };

  const scrollToLatest = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
    setShowScrollDownBtn(false);
  };

  const getOtherUid = (chat: ChatRoom) => {
    if (chat.isGroup) return undefined;
    return chat.participants.find((id) => id !== currentUserId);
  };

  const getChatName = (chat: ChatRoom) => {
    if (chat.isGroup) return chat.name || 'Unnamed Group';
    const otherUid = getOtherUid(chat);
    return (otherUid && chat.participantDetails?.[otherUid]?.displayName) || 'Direct Chat';
  };

  const getChatAvatar = (chat: ChatRoom) => {
    if (chat.isGroup) return null;
    const otherUid = getOtherUid(chat);
    return (otherUid && chat.participantDetails?.[otherUid]?.photoURL) || null;
  };

  const renderPresenceSubtitle = (chat: ChatRoom) => {
    if (isSomeoneTyping) {
      return (
        <p className="text-[12px] text-[#00FF85] font-semibold leading-tight mt-0.5 truncate animate-pulse">
          {chat.isGroup ? `${typingParticipantNames[0]} is typing...` : 'typing...'}
        </p>
      );
    }

    if (chat.isGroup) {
      const onlineCount = chat.participants.filter(
        (uid) => uid !== currentUserId && presenceMap[uid]?.isOnline
      ).length;
      return (
        <p className="text-[12px] text-gray-400 leading-tight mt-0.5 truncate">
          {chat.participants.length} members
          {onlineCount > 0 && <span className="text-[#00FF85]"> • {onlineCount} online</span>}
        </p>
      );
    }

    const otherUid = getOtherUid(chat);
    const presence = otherUid ? presenceMap[otherUid] : undefined;

    if (presence?.isOnline) {
      return (
        <p className="text-[12px] text-[#00FF85] font-medium leading-tight mt-0.5 truncate">
          online
        </p>
      );
    }

    return (
      <p className="text-[12px] text-gray-400 leading-tight mt-0.5 truncate">
        {presence?.statusText || 'last seen recently'}
      </p>
    );
  };

  const formatBubbleTime = (date: Date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const formatFullDateTimeTooltip = (date: Date) => {
    return date.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const resolveMessageStatus = (msg: Message, isLastMessage: boolean): MessageStatus => {
    if (msg.status === 'read') return 'read';
    if (isLastMessage && activeChat?.lastMessageStatus === 'read') return 'read';
    if (msg.status === 'delivered') return 'delivered';
    if (isLastMessage && activeChat?.lastMessageStatus === 'delivered') return 'delivered';
    return 'sent';
  };

  const renderTickIcon = (status: MessageStatus) => {
    if (status === 'read') {
      return (
        <span title="Seen" className="inline-flex items-center">
          <CheckCheck size={14} className="text-[#38BDF8]" />
        </span>
      );
    }
    if (status === 'delivered') {
      return (
        <span title="Delivered" className="inline-flex items-center">
          <CheckCheck size={14} className="text-gray-400" />
        </span>
      );
    }
    return (
      <span title="Sent" className="inline-flex items-center">
        <Check size={14} className="text-gray-400" />
      </span>
    );
  };

  const handleInputChange = (val: string) => {
    setNewMessage(val);
    onTyping(val.trim().length > 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim()) return;
    const text = newMessage.trim();
    const replyPayload = replyingTo;
    setNewMessage('');
    setReplyingTo(null);
    setShowEmojiPicker(false);
    setFirstUnreadMsgId(null);
    isNearBottomRef.current = true;
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    await onSendMessage(text, replyPayload);
  };

  const handleSendAttachment = async (payload: ChatAttachmentPayload) => {
    if (!activeChat || !currentUserId) return;

    const myDetails = activeChat.participantDetails?.[currentUserId];
    const senderName =
      myDetails?.displayName || auth.currentUser?.displayName || 'SUTRAA User';
    const senderPhoto =
      myDetails?.photoURL || auth.currentUser?.photoURL || '';

    setFirstUnreadMsgId(null);
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    await addDoc(collection(db, 'chats', activeChat.id, 'messages'), {
      text: '',
      fileUrl: payload.fileUrl,
      fileName: payload.fileName,
      fileType: payload.fileType,
      fileSize: payload.fileSize,
      senderId: currentUserId,
      senderName,
      senderPhoto,
      status: 'sent',
      createdAt: serverTimestamp(),
    });

    const summaryLabel =
      payload.fileType === 'image' ? '📷 Photo' : `📎 ${payload.fileName}`;

    const updatePayload: Record<string, any> = {
      lastMessage: summaryLabel,
      lastSenderId: currentUserId,
      lastMessageStatus: 'sent',
      updatedAt: serverTimestamp(),
      [`unreadCounts.${currentUserId}`]: 0,
    };

    activeChat.participants.forEach((uid) => {
      if (uid !== currentUserId) {
        updatePayload[`unreadCounts.${uid}`] = increment(1);
      }
    });

    await updateDoc(doc(db, 'chats', activeChat.id), updatePayload);
    isNearBottomRef.current = true;
  };

  const handleStartCall = async (type: 'audio' | 'video') => {
    if (!activeChat || !currentUserId) return;
    if (activeChat.isGroup) {
      setCallNotice('1-on-1 calls are supported in direct chats.');
      setTimeout(() => setCallNotice(''), 4000);
      return;
    }

    const peerUid = getOtherUid(activeChat);
    if (!peerUid) return;

    const peerDetails = activeChat.participantDetails?.[peerUid];
    setOutgoingCall({
      type,
      peer: {
        uid: peerUid,
        displayName: peerDetails?.displayName || getChatName(activeChat),
        photoURL: peerDetails?.photoURL || '',
      },
    });

    const callLabel = type === 'video' ? '📹 Video call' : '📞 Voice call';
    await onSendMessage(callLabel, null);
  };

  const triggerReply = (msg: ExtendedMessage) => {
    const fallbackLabel =
      msg.fileType === 'image'
        ? '📷 Photo'
        : msg.fileName
        ? `📎 ${msg.fileName}`
        : '';
    setReplyingTo({
      id: msg.id,
      senderName: msg.senderId === currentUserId ? 'You' : msg.senderName,
      text: msg.text || fallbackLabel,
    });
    inputRef.current?.focus();
  };

  const searchableMessages = useMemo(
    () =>
      messages.map((m) => {
        const ext = m as ExtendedMessage;
        return {
          id: m.id,
          text: m.text,
          fileName: ext.fileName,
          deleted: m.isDeleted,
        };
      }),
    [messages]
  );

  const callerProfile: CallPeer | null = currentUserId
    ? {
        uid: currentUserId,
        displayName:
          activeChat?.participantDetails?.[currentUserId]?.displayName ||
          auth.currentUser?.displayName ||
          'SUTRAA User',
        photoURL:
          activeChat?.participantDetails?.[currentUserId]?.photoURL ||
          auth.currentUser?.photoURL ||
          '',
      }
    : null;

  const otherUid = activeChat ? getOtherUid(activeChat) : undefined;
  const isOtherOnline = otherUid ? Boolean(presenceMap[otherUid]?.isOnline) : false;

  return (
    <>
      <style>{`
        @keyframes sutraMsgSlideIn {
          0% {
            opacity: 0;
            transform: translateY(6px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .sutra-msg-enter {
          animation: sutraMsgSlideIn 0.16s ease-out both;
        }
      `}</style>

      {/* Global Real-Time Voice & Video Call Modal + Incoming Call Listener */}
      <CallModal
        currentUser={callerProfile}
        outgoingCall={outgoingCall}
        onCloseCall={() => setOutgoingCall(null)}
      />

      {/* Fullscreen Image Lightbox */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-5 right-5 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20 transition"
          >
            <X size={20} />
          </button>
          <img
            src={previewImageUrl}
            alt="Preview"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-[92vw] rounded-2xl object-contain border border-white/10 shadow-2xl"
          />
        </div>
      )}

      <main
        className={`flex-1 flex-col bg-[#050C0A] relative min-w-0 h-full overflow-hidden ${
          activeChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {/* Chrome Desktop Notification Opt-In Bar */}
        {notificationPermission === 'default' && onRequestNotificationPermission && (
          <div className="px-4 py-2 bg-[#0B221A] border-b border-[#00FF85]/20 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-gray-200">
              <BellRing size={15} className="text-[#00FF85] shrink-0" />
              <span>Turn on Chrome desktop notifications to get instant message alerts.</span>
            </div>
            <button
              type="button"
              onClick={onRequestNotificationPermission}
              className="px-3 py-1 rounded-full bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold shrink-0 transition"
            >
              Enable Alerts
            </button>
          </div>
        )}

        {activeChat ? (
          <>
            {/* Header */}
            <header className="h-[64px] px-4 sm:px-6 border-b border-white/10 bg-[#07110E]/95 backdrop-blur-md flex items-center justify-between shrink-0 z-10">
              <div onClick={onToggleRightPanel} className="flex items-center gap-3 min-w-0 cursor-pointer">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onBack();
                  }}
                  className="md:hidden p-1.5 -ml-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition"
                >
                  <ArrowLeft size={20} />
                </button>

                <div className="relative shrink-0">
                  {activeChat.isGroup ? (
                    <div className="w-10 h-10 rounded-full bg-[#00FF85]/15 flex items-center justify-center text-[#00FF85]">
                      <Users size={18} />
                    </div>
                  ) : getChatAvatar(activeChat) ? (
                    <img src={getChatAvatar(activeChat)!} alt="" className="w-10 h-10 rounded-full object-cover" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#0F2E22] border border-[#00FF85]/25 text-[#00FF85] flex items-center justify-center font-bold">
                      {getChatName(activeChat).charAt(0).toUpperCase()}
                    </div>
                  )}
                  {!activeChat.isGroup && isOtherOnline && (
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-[#00FF85] border-2 border-[#07110E] rounded-full" />
                  )}
                </div>

                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-white leading-tight truncate">
                    {getChatName(activeChat)}
                  </h2>
                  {renderPresenceSubtitle(activeChat)}
                </div>
              </div>

              {/* Header Action Icons */}
              <div className="flex items-center gap-1 sm:gap-1.5 text-gray-400">
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  title="Video Call"
                  className="p-2.5 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition-colors"
                >
                  <Video size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('audio')}
                  title="Voice Call"
                  className="p-2.5 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition-colors"
                >
                  <Phone size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowChatSearch((prev) => !prev)}
                  title="Search in Chat"
                  className={`p-2.5 rounded-full transition-colors ${
                    showChatSearch
                      ? 'bg-[#00FF85]/15 text-[#00FF85]'
                      : 'hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Search size={17} />
                </button>
                <button
                  type="button"
                  onClick={onToggleRightPanel}
                  title="Chat Info"
                  className={`p-2.5 rounded-full transition-colors ${
                    showRightPanel ? 'bg-[#00FF85]/15 text-[#00FF85]' : 'hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Info size={18} />
                </button>
              </div>
            </header>

            {/* In-Chat Search Bar */}
            <ChatSearchBar
              isOpen={showChatSearch}
              messages={searchableMessages}
              onClose={() => setShowChatSearch(false)}
              onHighlightMessage={setHighlightedMsgId}
            />

            {/* Group Call Notice Banner */}
            {callNotice && (
              <div className="px-4 py-2 bg-[#0F241D] border-b border-[#00FF85]/30 text-xs text-[#00FF85] flex items-center justify-between shrink-0">
                <span>{callNotice}</span>
                <button type="button" onClick={() => setCallNotice('')}>
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Messages Area: flex-col-reverse anchors scroll natively at the bottom on frame 1 */}
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              style={{
                backgroundImage: 'radial-gradient(rgba(0, 255, 133, 0.04) 1px, transparent 1px)',
                backgroundSize: '22px 22px',
              }}
              className={`flex-1 overflow-y-auto flex flex-col-reverse ${slimScrollbar}`}
            >
              <div className="px-5 sm:px-9 lg:px-14 pt-5 pb-6 flex flex-col">
                {messages.length === 0 && (
                  <div className="my-6 text-center">
                    <p className="inline-block px-4 py-2 rounded-xl bg-[#0B1915] border border-white/5 text-xs text-gray-400">
                      Messages are private. Say hello to start the conversation!
                    </p>
                  </div>
                )}

                {messages.map((rawMsg, idx) => {
                  const msg = rawMsg as ExtendedMessage;
                  const isMe = msg.senderId === currentUserId;
                  const msgDate = toMessageDate(msg.createdAt);
                  const currentDateKey = getLocalDateKey(msgDate);

                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const prevDateKey = prevMsg ? getLocalDateKey(toMessageDate(prevMsg.createdAt)) : null;
                  const isNewDay = currentDateKey !== prevDateKey;
                  const dateDividerLabel = isNewDay ? formatWhatsAppDateDivider(msgDate) : null;

                  // Reset grouping on a new calendar day so the first bubble gets its speech tail
                  const isSameSenderAsPrev = !isNewDay && prevMsg?.senderId === msg.senderId;
                  const isLastMessage = idx === messages.length - 1;
                  const status = resolveMessageStatus(msg, isLastMessage);
                  const isMenuOpen = openMenu?.id === msg.id;
                  const isReactOpen = reactPicker?.id === msg.id;
                  const isHighlighted = highlightedMsgId === msg.id;
                  const isFirstUnread = firstUnreadMsgId === msg.id;
                  const isNewlyArrived =
                    initialMsgCountRef.current !== null && idx >= initialMsgCountRef.current;

                  const reactionEntries = msg.reactions ? Object.entries(msg.reactions) : [];
                  const hasReactions = reactionEntries.length > 0 && !msg.isDeleted;

                  return (
                    <div key={msg.id} className="flex flex-col">
                      {/* WhatsApp-Style Date Separator Pill (Today / Yesterday / Day / Full Date) */}
                      {dateDividerLabel && (
                        <div className={`${idx === 0 ? 'mb-3.5' : 'my-4'} flex justify-center`}>
                          <span className="px-3.5 py-1 rounded-lg bg-[#0B1915]/95 backdrop-blur-sm text-[11.5px] font-medium text-gray-300 border border-white/[0.08] shadow-sm tracking-wide">
                            {dateDividerLabel}
                          </span>
                        </div>
                      )}

                      {/* Genuine Unread Messages Banner */}
                      {isFirstUnread && (
                        <div className="my-3.5 flex items-center gap-3">
                          <div className="h-px flex-1 bg-[#00FF85]/25" />
                          <span className="px-3.5 py-1 rounded-full bg-[#0C261D] border border-[#00FF85]/35 text-[11px] font-semibold text-[#00FF85] shadow-sm">
                            {sessionUnreadCount > 1
                              ? `${sessionUnreadCount} Unread Messages`
                              : 'Unread Messages'}
                          </span>
                          <div className="h-px flex-1 bg-[#00FF85]/25" />
                        </div>
                      )}

                      <div
                        id={`msg-${msg.id}`}
                        className={`${isNewlyArrived ? 'sutra-msg-enter' : ''} flex items-center gap-1.5 group relative ${
                          isMenuOpen || isReactOpen ? 'z-30' : ''
                        } ${isMe ? 'justify-end' : 'justify-start'} ${
                          isSameSenderAsPrev && !isFirstUnread ? 'mt-1.5' : 'mt-3'
                        } ${hasReactions ? 'mb-3.5' : ''}`}
                      >
                        {/* Hover Quick Actions (Left side for Sent messages) */}
                        {isMe && !msg.isDeleted && (
                          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity duration-150">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(null);
                                if (isReactOpen) {
                                  setReactPicker(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const containerTop =
                                  messagesContainerRef.current?.getBoundingClientRect().top ?? 0;
                                setReactPicker({
                                  id: msg.id,
                                  openDownward: rect.top - containerTop < 65,
                                });
                              }}
                              title="React"
                              className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition"
                            >
                              <Smile size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerReply(msg)}
                              title="Reply"
                              className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition"
                            >
                              <Reply size={15} />
                            </button>
                          </div>
                        )}

                        {/* Message Bubble */}
                        <div
                          className={`relative max-w-[82%] sm:max-w-[65%] px-4 py-2.5 shadow-sm transition-colors ${
                            isMe
                              ? `bg-[#0D2E23] border border-[#00FF85]/20 text-gray-100 rounded-2xl ${
                                  !isSameSenderAsPrev ? 'rounded-tr-sm' : ''
                                }`
                              : `bg-[#101E1A] border border-white/[0.06] text-gray-100 rounded-2xl ${
                                  !isSameSenderAsPrev || isFirstUnread ? 'rounded-tl-sm' : ''
                                }`
                          } ${isHighlighted ? 'ring-2 ring-[#00FF85]' : ''}`}
                        >
                          {/* Emoji Reaction Picker Popover */}
                          {isReactOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute ${
                                reactPicker?.openDownward ? 'top-9' : '-top-11'
                              } ${
                                isMe ? 'right-0' : 'left-0'
                              } z-40 flex items-center gap-1 px-2 py-1 rounded-full bg-[#0B1915] border border-white/15 shadow-2xl`}
                            >
                              {QUICK_REACTIONS.map((emoji) => {
                                const mySelected = currentUserId && msg.reactions?.[currentUserId] === emoji;
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => {
                                      setReactPicker(null);
                                      onToggleReaction(msg.id, emoji);
                                    }}
                                    className={`w-7 h-7 rounded-full flex items-center justify-center text-base hover:scale-125 transition-transform ${
                                      mySelected ? 'bg-[#00FF85]/20' : ''
                                    }`}
                                  >
                                    {emoji}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Dropdown Arrow Trigger */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReactPicker(null);
                              if (isMenuOpen) {
                                setOpenMenu(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const containerBottom =
                                messagesContainerRef.current?.getBoundingClientRect().bottom ??
                                window.innerHeight;
                              setOpenMenu({
                                id: msg.id,
                                openUpward: containerBottom - rect.bottom < 165,
                              });
                            }}
                            title="Message options"
                            className={`absolute top-1.5 right-1.5 p-1 rounded-full transition-opacity duration-150 ${
                              isMenuOpen
                                ? 'opacity-100 bg-black/40 text-white'
                                : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100 bg-black/30 text-gray-300 hover:text-white'
                            }`}
                          >
                            <ChevronDown size={14} />
                          </button>

                          {/* Options Dropdown */}
                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute ${
                                openMenu?.openUpward ? 'bottom-8' : 'top-7'
                              } ${
                                isMe ? 'right-1' : 'left-1'
                              } z-40 w-44 bg-[#0B1915] border border-white/15 rounded-xl shadow-2xl py-1 text-xs`}
                            >
                              {!msg.isDeleted && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenu(null);
                                    triggerReply(msg);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-gray-200 hover:bg-white/10 flex items-center gap-2 transition"
                                >
                                  <Reply size={13} className="text-[#00FF85]" />
                                  <span>Reply</span>
                                </button>
                              )}
                              {isMe && !msg.isDeleted && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenu(null);
                                    onDeleteForEveryone(msg.id);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-red-400 hover:bg-red-500/10 flex items-center gap-2 transition"
                                >
                                  <Trash2 size={13} />
                                  <span>Delete for everyone</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenu(null);
                                  onDeleteForMe(msg.id);
                                }}
                                className="w-full px-3.5 py-2 text-left text-gray-200 hover:bg-white/10 flex items-center gap-2 transition"
                              >
                                <Trash2 size={13} className="text-gray-400" />
                                <span>Delete for me</span>
                              </button>
                            </div>
                          )}

                          {/* Quoted Reply Block */}
                          {msg.replyTo && !msg.isDeleted && (
                            <div className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/25 border-l-2 border-[#00FF85] text-xs">
                              <p className="font-semibold text-[#00FF85] text-[11px]">
                                {msg.replyTo.senderName}
                              </p>
                              <p className="text-gray-300 truncate max-w-[240px]">{msg.replyTo.text}</p>
                            </div>
                          )}

                          {!isMe && activeChat.isGroup && (!isSameSenderAsPrev || isFirstUnread) && (
                            <p className="text-[11px] font-semibold text-[#00FF85] mb-0.5 pr-4">
                              {msg.senderName}
                            </p>
                          )}

                          {/* Image Attachment Preview */}
                          {!msg.isDeleted && msg.fileType === 'image' && msg.fileUrl && (
                            <div className="mb-1.5 pt-0.5 pr-3">
                              <img
                                src={msg.fileUrl}
                                alt={msg.fileName || 'Shared photo'}
                                onClick={() => setPreviewImageUrl(msg.fileUrl!)}
                                className="max-h-60 w-auto rounded-xl object-cover cursor-pointer border border-white/10 hover:opacity-95 transition"
                              />
                            </div>
                          )}

                          {/* Document Attachment Card */}
                          {!msg.isDeleted && msg.fileType === 'document' && msg.fileUrl && (
                            <a
                              href={msg.fileUrl}
                              download={msg.fileName || 'document'}
                              className="flex items-center gap-2.5 p-2.5 mb-1.5 mr-3 rounded-xl bg-black/25 border border-white/10 hover:border-[#00FF85]/40 transition"
                            >
                              <div className="w-8 h-8 rounded-lg bg-[#00FF85]/15 text-[#00FF85] flex items-center justify-center shrink-0">
                                <FileText size={16} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-white truncate">
                                  {msg.fileName || 'Attachment'}
                                </p>
                                {msg.fileSize && (
                                  <p className="text-[10px] text-gray-400">{msg.fileSize}</p>
                                )}
                              </div>
                              <Download size={14} className="text-[#00FF85] shrink-0" />
                            </a>
                          )}

                          <div className="flex flex-wrap items-end gap-x-2.5 pr-4">
                            {msg.isDeleted ? (
                              <span className="inline-flex items-center gap-1.5 text-[13px] italic text-gray-400">
                                <Ban size={13} className="shrink-0" />
                                This message was deleted
                              </span>
                            ) : (
                              msg.text && (
                                <span className="text-[14px] leading-[1.42] break-words whitespace-pre-wrap">
                                  {msg.text}
                                </span>
                              )
                            )}

                            <span
                              title={formatFullDateTimeTooltip(msgDate)}
                              className={`inline-flex items-center gap-1 text-[10px] tabular-nums ml-auto pt-1 shrink-0 select-none ${
                                isMe ? 'text-gray-300/75' : 'text-gray-400/80'
                              }`}
                            >
                              {formatBubbleTime(msgDate)}
                              {isMe && !msg.isDeleted && renderTickIcon(status)}
                            </span>
                          </div>

                          {/* Reaction Pill Badge */}
                          {hasReactions && (
                            <div
                              onClick={() => {
                                const myEmoji = currentUserId ? msg.reactions?.[currentUserId] : undefined;
                                if (myEmoji) onToggleReaction(msg.id, myEmoji);
                              }}
                              title="Click to remove your reaction"
                              className={`absolute -bottom-3 ${
                                isMe ? 'right-2' : 'left-2'
                              } px-1.5 py-0.5 rounded-full bg-[#0B1915] border border-white/15 text-xs flex items-center gap-1 shadow-md cursor-pointer transition hover:scale-105`}
                            >
                              {Array.from(new Set(reactionEntries.map(([, emoji]) => emoji))).map((em) => (
                                <span key={em}>{em}</span>
                              ))}
                              {reactionEntries.length > 1 && (
                                <span className="text-[10px] text-gray-300 font-semibold">
                                  {reactionEntries.length}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Hover Quick Actions (Right side for Received messages) */}
                        {!isMe && !msg.isDeleted && (
                          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity duration-150">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenu(null);
                                if (isReactOpen) {
                                  setReactPicker(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const containerTop =
                                  messagesContainerRef.current?.getBoundingClientRect().top ?? 0;
                                setReactPicker({
                                  id: msg.id,
                                  openDownward: rect.top - containerTop < 65,
                                });
                              }}
                              title="React"
                              className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition"
                            >
                              <Smile size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerReply(msg)}
                              title="Reply"
                              className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition"
                            >
                              <Reply size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Live Animated Typing Bubble */}
                {isSomeoneTyping && (
                  <div className="sutra-msg-enter flex justify-start mt-3">
                    <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-[#101E1A] border border-white/[0.06] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Floating Scroll-to-Bottom Button */}
            {showScrollDownBtn && (
              <button
                type="button"
                onClick={scrollToLatest}
                title="Scroll to latest message"
                className="absolute bottom-20 right-6 z-20 p-2.5 rounded-full bg-[#0B1915] hover:bg-[#112620] border border-white/15 text-[#00FF85] shadow-xl transition-all duration-200 hover:scale-105"
              >
                <ArrowDown size={18} />
              </button>
            )}

            {/* Reply Preview Bar */}
            {replyingTo && (
              <div className="px-5 py-2.5 bg-[#091713] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="pl-2.5 border-l-2 border-[#00FF85] min-w-0">
                  <p className="text-xs font-semibold text-[#00FF85]">
                    Replying to {replyingTo.senderName}
                  </p>
                  <p className="text-xs text-gray-400 truncate">{replyingTo.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {/* Input Bar */}
            <div className="relative shrink-0">
              <EmojiPickerPopover
                isOpen={showEmojiPicker}
                onClose={() => setShowEmojiPicker(false)}
                onSelect={(emoji) => {
                  handleInputChange(newMessage + emoji);
                  inputRef.current?.focus();
                }}
              />

              <AttachmentMenu
                isOpen={showAttachMenu}
                onClose={() => setShowAttachMenu(false)}
                onAttach={handleSendAttachment}
              />

              <form
                onSubmit={handleSubmit}
                className="px-4 sm:px-6 py-3 bg-[#07110E] border-t border-white/10"
              >
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker((prev) => !prev);
                      setShowAttachMenu(false);
                    }}
                    title="Insert Emoji"
                    className={`p-2 rounded-full transition-colors ${
                      showEmojiPicker
                        ? 'bg-[#00FF85]/15 text-[#00FF85]'
                        : 'text-gray-400 hover:bg-white/5 hover:text-[#00FF85]'
                    }`}
                  >
                    <Smile size={20} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu((prev) => !prev);
                      setShowEmojiPicker(false);
                    }}
                    title="Attach Photo or Document"
                    className={`p-2 rounded-full transition-colors ${
                      showAttachMenu
                        ? 'bg-[#00FF85]/15 text-[#00FF85]'
                        : 'text-gray-400 hover:bg-white/5 hover:text-[#00FF85]'
                    }`}
                  >
                    <Paperclip size={19} />
                  </button>

                  <input
                    ref={inputRef}
                    type="text"
                    value={newMessage}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 bg-[#0C1B17] text-sm text-white placeholder-gray-500 px-4 py-2.5 rounded-full border border-white/10 focus:outline-none focus:border-[#00FF85]/50 transition-colors min-w-0"
                  />

                  <button
                    type="submit"
                    disabled={!newMessage.trim()}
                    title="Send Message"
                    className="p-2.5 rounded-full bg-[#00FF85] hover:bg-[#00e677] active:scale-95 disabled:opacity-40 text-[#040B0A] flex items-center justify-center transition-all duration-150 shadow-md shadow-[#00FF85]/15 shrink-0"
                  >
                    <Send size={17} />
                  </button>
                </div>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
            <div className="w-16 h-16 rounded-2xl bg-[#00FF85]/10 border border-[#00FF85]/20 flex items-center justify-center mb-4">
              <MessageSquare size={30} className="text-[#00FF85]" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1.5">Sutraa Web</h2>
            <p className="text-sm text-gray-400 max-w-sm mb-6">
              Send and receive real-time private messages using exact @usernames.
            </p>
            <button
              onClick={onOpenNewChat}
              className="px-5 py-2.5 rounded-full bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-sm font-bold transition"
            >
              + New Conversation
            </button>
          </div>
        )}
      </main>
    </>
  );
}