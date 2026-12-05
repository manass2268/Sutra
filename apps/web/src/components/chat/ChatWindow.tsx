import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  getDocs,
  query,
  where,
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
  Copy,
  Forward,
  Pin,
  Sparkles,
  Star,
  Pencil,
  CheckSquare,
  Square,
  Plus,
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

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EXTRA_REACTIONS = ['🔥', '👏', '🎉', '💯', '😍', '🤝', '🤔', '😎', '🥳', '💔', '✨', '👌'];

type ExtendedMessage = Message & {
  fileUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'document';
  fileSize?: string;
  pinned?: boolean;
  starredBy?: Record<string, boolean>;
  editedAt?: any;
  forwarded?: boolean;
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

function toMessageDate(timestamp: any): Date {
  if (!timestamp) return new Date();
  if (typeof timestamp.toDate === 'function') return timestamp.toDate();
  if (typeof timestamp.seconds === 'number') return new Date(timestamp.seconds * 1000);
  if (timestamp instanceof Date) return timestamp;
  return new Date();
}

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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
  const [replyingTo, setReplyingTo] = useState<ReplyPreview | null>(null);
  const [editingMsg, setEditingMsg] = useState<ExtendedMessage | null>(null);
  const [showScrollDownBtn, setShowScrollDownBtn] = useState(false);

  // WhatsApp-style Unified Context Menu + Reaction Pill State
  const [contextMenu, setContextMenu] = useState<{
    msg: ExtendedMessage;
    x: number;
    y: number;
  } | null>(null);
  const [showMoreReactions, setShowMoreReactions] = useState(false);

  // Feature Modals & Multi-Select State
  const [infoModalMsg, setInfoModalMsg] = useState<ExtendedMessage | null>(null);
  const [aiModalMsg, setAiModalMsg] = useState<ExtendedMessage | null>(null);
  const [deleteTargetMsgs, setDeleteTargetMsgs] = useState<ExtendedMessage[] | null>(null);
  const [forwardSourceMsgs, setForwardSourceMsgs] = useState<ExtendedMessage[] | null>(null);
  const [forwardChats, setForwardChats] = useState<ChatRoom[]>([]);
  const [selectedForwardChatIds, setSelectedForwardChatIds] = useState<Record<string, boolean>>({});
  const [forwardSearch, setForwardSearch] = useState('');
  const [isForwarding, setIsForwarding] = useState(false);

  // Multi-Select Mode State
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Record<string, boolean>>({});

  // Toast Feedback
  const [toastText, setToastText] = useState('');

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
  const longPressTimerRef = useRef<number | null>(null);
  const checkedUnreadChatIdRef = useRef<string | null>(null);
  const scrolledToUnreadChatIdRef = useRef<string | null>(null);
  const initialUnreadCountRef = useRef(0);
  const isNearBottomRef = useRef(true);
  const initialMsgCountRef = useRef<number | null>(null);

  const triggerToast = (label: string) => {
    setToastText(label);
    window.setTimeout(() => {
      setToastText((prev) => (prev === label ? '' : prev));
    }, 2400);
  };

  const typingParticipantNames = activeChat
    ? activeChat.participants
        .filter((uid) => uid !== currentUserId && activeChat.typingUsers?.[uid])
        .map((uid) => activeChat.participantDetails?.[uid]?.displayName || 'Someone')
    : [];

  const isSomeoneTyping = typingParticipantNames.length > 0;

  // Latest active pinned message in this chat
  const activePinnedMsg = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i] as ExtendedMessage;
      if (m.pinned && !m.isDeleted) return m;
    }
    return undefined;
  }, [messages]);

  // Step 1: Reset state on chat switch
  useLayoutEffect(() => {
    setReplyingTo(null);
    setEditingMsg(null);
    setContextMenu(null);
    setShowMoreReactions(false);
    setInfoModalMsg(null);
    setAiModalMsg(null);
    setDeleteTargetMsgs(null);
    setForwardSourceMsgs(null);
    setIsSelectMode(false);
    setSelectedMsgIds({});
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

  // Step 2: Locate genuine unread message if unreadCount > 0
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

  // Step 3: Instant jump to first unread message
  useLayoutEffect(() => {
    if (!firstUnreadMsgId || !activeChat?.id) return;
    if (scrolledToUnreadChatIdRef.current === activeChat.id) return;

    const targetEl = document.getElementById(`msg-${firstUnreadMsgId}`);
    if (targetEl) {
      scrolledToUnreadChatIdRef.current = activeChat.id;
      targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }, [firstUnreadMsgId, activeChat?.id]);

  // Close context menu on Escape
  useEffect(() => {
    if (!contextMenu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setShowMoreReactions(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [contextMenu]);

  const openWhatsAppContextMenu = (
    msg: ExtendedMessage,
    clientX: number,
    clientY: number
  ) => {
    if (isSelectMode) return;
    const menuWidth = 235;
    const menuHeight = 460;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

    const clampedX = Math.min(Math.max(12, clientX - menuWidth / 2), vw - menuWidth - 12);
    const clampedY = Math.min(Math.max(68, clientY), vh - menuHeight - 16);

    setShowMoreReactions(false);
    setContextMenu({ msg, x: clampedX, y: clampedY });
  };

  const handleTouchStartMsg = (
    e: React.TouchEvent,
    msg: ExtendedMessage
  ) => {
    if (isSelectMode) return;
    const touch = e.touches[0];
    if (!touch) return;
    const { clientX, clientY } = touch;
    longPressTimerRef.current = window.setTimeout(() => {
      openWhatsAppContextMenu(msg, clientX, clientY);
    }, 450);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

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

  const jumpToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
    }, 1800);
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

  // --- CONTEXT MENU FEATURE HANDLERS ---

  const triggerReply = (msg: ExtendedMessage) => {
    const fallbackLabel =
      msg.fileType === 'image'
        ? '📷 Photo'
        : msg.fileName
        ? `📎 ${msg.fileName}`
        : '';
    setEditingMsg(null);
    setReplyingTo({
      id: msg.id,
      senderName: msg.senderId === currentUserId ? 'You' : msg.senderName,
      text: msg.text || fallbackLabel,
    });
    inputRef.current?.focus();
  };

  const handleCopyMessages = async (msgsToCopy: ExtendedMessage[]) => {
    const text = msgsToCopy
      .filter((m) => !m.isDeleted)
      .map((m) => m.text || m.fileName || m.fileUrl || '')
      .filter(Boolean)
      .join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      triggerToast(msgsToCopy.length > 1 ? `${msgsToCopy.length} messages copied` : 'Copied to clipboard');
    } catch {
      triggerToast('Unable to copy');
    }
  };

  const handleTogglePin = async (msg: ExtendedMessage) => {
    if (!activeChat) return;
    try {
      const nextPinned = !msg.pinned;
      await updateDoc(doc(db, 'chats', activeChat.id, 'messages', msg.id), {
        pinned: nextPinned,
      });
      triggerToast(nextPinned ? 'Message pinned' : 'Message unpinned');
    } catch {
      triggerToast('Failed to update pin');
    }
  };

  const handleToggleStar = async (msgsToStar: ExtendedMessage[]) => {
    if (!activeChat || !currentUserId) return;
    try {
      const allAlreadyStarred = msgsToStar.every((m) => Boolean(m.starredBy?.[currentUserId]));
      const nextStar = !allAlreadyStarred;
      await Promise.all(
        msgsToStar.map((m) =>
          updateDoc(doc(db, 'chats', activeChat.id, 'messages', m.id), {
            [`starredBy.${currentUserId}`]: nextStar,
          })
        )
      );
      triggerToast(nextStar ? 'Starred' : 'Removed from starred');
    } catch {
      triggerToast('Failed to update star');
    }
  };

  const startEditMessage = (msg: ExtendedMessage) => {
    if (msg.isDeleted || !msg.text) return;
    setReplyingTo(null);
    setEditingMsg(msg);
    setNewMessage(msg.text);
    inputRef.current?.focus();
  };

  const openForwardDialog = async (msgsToForward: ExtendedMessage[]) => {
    if (!currentUserId) return;
    setForwardSourceMsgs(msgsToForward);
    setSelectedForwardChatIds({});
    setForwardSearch('');
    try {
      const snap = await getDocs(
        query(collection(db, 'chats'), where('participants', 'array-contains', currentUserId))
      );
      const rooms = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ChatRoom));
      setForwardChats(rooms);
    } catch {
      setForwardChats(activeChat ? [activeChat] : []);
    }
  };

  const executeForwardMessages = async () => {
    if (!forwardSourceMsgs || !currentUserId || isForwarding) return;
    const targetIds = Object.keys(selectedForwardChatIds).filter(
      (id) => selectedForwardChatIds[id]
    );
    if (targetIds.length === 0) return;

    setIsForwarding(true);
    try {
      const myName =
        activeChat?.participantDetails?.[currentUserId]?.displayName ||
        auth.currentUser?.displayName ||
        'SUTRAA User';
      const myPhoto =
        activeChat?.participantDetails?.[currentUserId]?.photoURL ||
        auth.currentUser?.photoURL ||
        '';

      for (const chatId of targetIds) {
        const targetRoom = forwardChats.find((c) => c.id === chatId);
        let lastSummary = 'Forwarded message';

        for (const src of forwardSourceMsgs) {
          if (src.isDeleted) continue;
          const payload: Record<string, any> = {
            text: src.text || '',
            senderId: currentUserId,
            senderName: myName,
            senderPhoto: myPhoto,
            status: 'sent',
            forwarded: true,
            createdAt: serverTimestamp(),
          };
          if (src.fileUrl) {
            payload.fileUrl = src.fileUrl;
            payload.fileName = src.fileName || 'Attachment';
            payload.fileType = src.fileType || 'document';
            payload.fileSize = src.fileSize || '';
          }
          await addDoc(collection(db, 'chats', chatId, 'messages'), payload);
          lastSummary =
            src.text ||
            (src.fileType === 'image' ? '📷 Photo' : `📎 ${src.fileName || 'Attachment'}`);
        }

        const chatUpdate: Record<string, any> = {
          lastMessage: lastSummary,
          lastSenderId: currentUserId,
          lastMessageStatus: 'sent',
          updatedAt: serverTimestamp(),
          [`unreadCounts.${currentUserId}`]: 0,
        };
        targetRoom?.participants?.forEach((uid) => {
          if (uid !== currentUserId) {
            chatUpdate[`unreadCounts.${uid}`] = increment(1);
          }
        });
        await updateDoc(doc(db, 'chats', chatId), chatUpdate);
      }

      triggerToast(
        `Forwarded to ${targetIds.length} ${targetIds.length === 1 ? 'chat' : 'chats'}`
      );
      setForwardSourceMsgs(null);
      setIsSelectMode(false);
      setSelectedMsgIds({});
    } catch {
      triggerToast('Failed to forward');
    } finally {
      setIsForwarding(false);
    }
  };

  const toggleSelectMessage = (msgId: string) => {
    setSelectedMsgIds((prev) => {
      const next = { ...prev, [msgId]: !prev[msgId] };
      if (!next[msgId]) delete next[msgId];
      return next;
    });
  };

  const selectedMessagesList = useMemo(
    () =>
      messages.filter((m) => selectedMsgIds[m.id]) as ExtendedMessage[],
    [messages, selectedMsgIds]
  );

  // --- INPUT SUBMIT (NEW MESSAGE OR EDIT MESSAGE) ---

  const handleInputChange = (val: string) => {
    setNewMessage(val);
    if (!editingMsg) {
      onTyping(val.trim().length > 0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMessage.trim();
    if (!trimmed) return;

    if (editingMsg && activeChat) {
      const target = editingMsg;
      setEditingMsg(null);
      setNewMessage('');
      try {
        await updateDoc(doc(db, 'chats', activeChat.id, 'messages', target.id), {
          text: trimmed,
          editedAt: serverTimestamp(),
        });
        const isLast = messages[messages.length - 1]?.id === target.id;
        if (isLast) {
          await updateDoc(doc(db, 'chats', activeChat.id), {
            lastMessage: trimmed,
          });
        }
        triggerToast('Message edited');
      } catch {
        triggerToast('Unable to edit message');
      }
      return;
    }

    const replyPayload = replyingTo;
    setNewMessage('');
    setReplyingTo(null);
    setShowEmojiPicker(false);
    setFirstUnreadMsgId(null);
    isNearBottomRef.current = true;
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    await onSendMessage(trimmed, replyPayload);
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

  const canDeleteForEveryone = Boolean(
    deleteTargetMsgs &&
      deleteTargetMsgs.length > 0 &&
      deleteTargetMsgs.every((m) => m.senderId === currentUserId && !m.isDeleted)
  );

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
        @keyframes sutraMenuPop {
          0% {
            opacity: 0;
            transform: scale(0.94) translateY(6px);
          }
          100% {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        .sutra-menu-pop {
          animation: sutraMenuPop 0.14s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
      `}</style>

      {/* Global Real-Time Voice & Video Call Modal + Incoming Call Listener */}
      <CallModal
        currentUser={callerProfile}
        outgoingCall={outgoingCall}
        onCloseCall={() => setOutgoingCall(null)}
      />

      {/* Toast Notification Pill */}
      {toastText && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-[#0E241C] border border-[#00FF85]/35 text-xs font-medium text-[#00FF85] shadow-2xl">
          {toastText}
        </div>
      )}

      {/* WHATSAPP-STYLE FLOATING REACTION BAR + VERTICAL CONTEXT MENU */}
      {contextMenu && (
        <div
          onClick={() => {
            setContextMenu(null);
            setShowMoreReactions(false);
          }}
          className="fixed inset-0 z-[90] bg-black/35 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
            className="fixed z-[95] flex flex-col items-center gap-2 sutra-menu-pop"
          >
            {/* 1. Top Floating Emoji Reaction Pill */}
            {!contextMenu.msg.isDeleted && (
              <div className="flex flex-col items-center">
                <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#182220] border border-white/15 shadow-2xl">
                  {QUICK_REACTIONS.map((emoji) => {
                    const isSelected =
                      currentUserId && contextMenu.msg.reactions?.[currentUserId] === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          const targetId = contextMenu.msg.id;
                          setContextMenu(null);
                          onToggleReaction(targetId, emoji);
                        }}
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-lg hover:scale-125 transition-transform ${
                          isSelected ? 'bg-[#00FF85]/20 ring-1 ring-[#00FF85]/50' : ''
                        }`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setShowMoreReactions((prev) => !prev)}
                    title="More reactions"
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-200 flex items-center justify-center transition"
                  >
                    <Plus size={16} />
                  </button>
                </div>

                {/* Extended Emoji Grid on '+' */}
                {showMoreReactions && (
                  <div className="mt-1.5 p-2 rounded-2xl bg-[#182220] border border-white/15 shadow-2xl grid grid-cols-6 gap-1">
                    {EXTRA_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          const targetId = contextMenu.msg.id;
                          setContextMenu(null);
                          setShowMoreReactions(false);
                          onToggleReaction(targetId, emoji);
                        }}
                        className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-base transition"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. Vertical Action Menu Card */}
            <div className="w-[232px] rounded-2xl bg-[#182220] border border-white/12 shadow-[0_18px_50px_rgba(0,0,0,0.65)] py-1.5 text-[13.5px] text-gray-100 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.msg;
                  setContextMenu(null);
                  setInfoModalMsg(target);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Info size={16} className="text-gray-300 shrink-0" />
                <span>Message info</span>
              </button>

              {!contextMenu.msg.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    triggerReply(target);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Reply size={16} className="text-gray-300 shrink-0" />
                  <span>Reply</span>
                </button>
              )}

              {!contextMenu.msg.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    handleCopyMessages([target]);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Copy size={16} className="text-gray-300 shrink-0" />
                  <span>Copy</span>
                </button>
              )}

              {!contextMenu.msg.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    openForwardDialog([target]);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Forward size={16} className="text-gray-300 shrink-0" />
                  <span>Forward</span>
                </button>
              )}

              {!contextMenu.msg.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    handleTogglePin(target);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Pin size={16} className="text-gray-300 shrink-0" />
                  <span>{contextMenu.msg.pinned ? 'Unpin' : 'Pin'}</span>
                </button>
              )}

              {!contextMenu.msg.isDeleted && contextMenu.msg.text && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    setAiModalMsg(target);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Sparkles size={16} className="text-[#00FF85] shrink-0" />
                  <span>Ask Sutraa AI</span>
                </button>
              )}

              {!contextMenu.msg.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.msg;
                    setContextMenu(null);
                    handleToggleStar([target]);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Star size={16} className="text-gray-300 shrink-0" />
                  <span>
                    {currentUserId && contextMenu.msg.starredBy?.[currentUserId]
                      ? 'Unstar'
                      : 'Star'}
                  </span>
                </button>
              )}

              {contextMenu.msg.senderId === currentUserId &&
                !contextMenu.msg.isDeleted &&
                Boolean(contextMenu.msg.text) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMenu.msg;
                      setContextMenu(null);
                      startEditMessage(target);
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                  >
                    <Pencil size={16} className="text-gray-300 shrink-0" />
                    <span>Edit</span>
                  </button>
                )}

              <div className="my-1 border-t border-white/10" />

              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.msg;
                  setContextMenu(null);
                  setIsSelectMode(true);
                  setSelectedMsgIds({ [target.id]: true });
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <CheckSquare size={16} className="text-gray-300 shrink-0" />
                <span>Select</span>
              </button>

              <div className="my-1 border-t border-white/10" />

              <button
                type="button"
                onClick={() => {
                  const target = contextMenu.msg;
                  setContextMenu(null);
                  setDeleteTargetMsgs([target]);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-red-500/15 text-red-400 transition text-left"
              >
                <Trash2 size={16} className="shrink-0" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MESSAGE INFO MODAL */}
      {infoModalMsg && activeChat && (
        <div
          onClick={() => setInfoModalMsg(null)}
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="text-base font-bold text-white">Message info</h3>
              <button
                type="button"
                onClick={() => setInfoModalMsg(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="my-4 p-3 rounded-xl bg-[#0D2E23] border border-[#00FF85]/20 text-sm text-gray-100">
              <p className="break-words">
                {infoModalMsg.isDeleted
                  ? 'This message was deleted'
                  : infoModalMsg.text || infoModalMsg.fileName || 'Media attachment'}
              </p>
              <p className="text-[11px] text-gray-400 mt-1 text-right">
                {formatFullDateTimeTooltip(toMessageDate(infoModalMsg.createdAt))}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04]">
                <span className="inline-flex items-center gap-2 text-gray-300">
                  <CheckCheck size={15} className="text-[#38BDF8]" />
                  Read / Seen
                </span>
                <span className="text-gray-400">
                  {infoModalMsg.status === 'read' || activeChat.lastMessageStatus === 'read'
                    ? 'Seen'
                    : 'Pending'}
                </span>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04]">
                <span className="inline-flex items-center gap-2 text-gray-300">
                  <CheckCheck size={15} className="text-gray-400" />
                  Delivered
                </span>
                <span className="text-gray-400">
                  {formatFullDateTimeTooltip(toMessageDate(infoModalMsg.createdAt))}
                </span>
              </div>

              {infoModalMsg.reactions && Object.keys(infoModalMsg.reactions).length > 0 && (
                <div className="pt-2 border-t border-white/10">
                  <p className="text-gray-400 font-semibold mb-2">Reactions</p>
                  <div className="space-y-1.5">
                    {Object.entries(infoModalMsg.reactions).map(([uid, emoji]) => (
                      <div key={uid} className="flex items-center justify-between px-2 py-1">
                        <span className="text-gray-200">
                          {uid === currentUserId
                            ? 'You'
                            : activeChat.participantDetails?.[uid]?.displayName || 'Member'}
                        </span>
                        <span className="text-base">{emoji}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ASK SUTRAA AI MODAL */}
      {aiModalMsg && (
        <div
          onClick={() => setAiModalMsg(null)}
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B1915] border border-[#00FF85]/30 p-5 shadow-2xl text-gray-100"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-[#00FF85]" />
                <h3 className="text-base font-bold text-white">Ask Sutraa AI</h3>
              </div>
              <button
                type="button"
                onClick={() => setAiModalMsg(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="my-3.5 p-3 rounded-xl bg-black/30 border border-white/10 text-xs text-gray-300">
              “{aiModalMsg.text}”
            </div>

            <p className="text-xs text-gray-400 mb-2.5">Quick Smart Replies (tap to insert):</p>
            <div className="space-y-2">
              {[
                `Haan bilkul, "${aiModalMsg.text.slice(0, 32)}${aiModalMsg.text.length > 32 ? '...' : ''}" par update karta hoon.`,
                'Thik hai, main check karke abhi batata hoon 👍',
                'Got it, thanks for sharing!',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    setNewMessage(suggestion);
                    setAiModalMsg(null);
                    inputRef.current?.focus();
                  }}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#0F261E] hover:bg-[#14352A] border border-[#00FF85]/20 text-xs text-gray-100 transition"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* FORWARD MESSAGE MODAL */}
      {forwardSourceMsgs && (
        <div
          onClick={() => setForwardSourceMsgs(null)}
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100 flex flex-col max-h-[82vh]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="text-base font-bold text-white">
                Forward {forwardSourceMsgs.length > 1 ? `${forwardSourceMsgs.length} messages` : 'message'} to...
              </h3>
              <button
                type="button"
                onClick={() => setForwardSourceMsgs(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <input
              type="text"
              value={forwardSearch}
              onChange={(e) => setForwardSearch(e.target.value)}
              placeholder="Search chats..."
              className="mt-3 mb-2 w-full bg-[#050C0A] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]/50"
            />

            <div className={`flex-1 overflow-y-auto space-y-1 my-2 ${slimScrollbar}`}>
              {forwardChats
                .filter((c) =>
                  getChatName(c).toLowerCase().includes(forwardSearch.toLowerCase())
                )
                .map((chat) => {
                  const checked = Boolean(selectedForwardChatIds[chat.id]);
                  return (
                    <button
                      key={chat.id}
                      type="button"
                      onClick={() =>
                        setSelectedForwardChatIds((prev) => ({
                          ...prev,
                          [chat.id]: !prev[chat.id],
                        }))
                      }
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition ${
                        checked ? 'bg-[#0F261E] border border-[#00FF85]/30' : 'hover:bg-white/5'
                      }`}
                    >
                      <span className="text-sm font-medium text-white truncate">
                        {getChatName(chat)}
                      </span>
                      {checked ? (
                        <CheckSquare size={18} className="text-[#00FF85] shrink-0" />
                      ) : (
                        <Square size={18} className="text-gray-500 shrink-0" />
                      )}
                    </button>
                  );
                })}
            </div>

            <button
              type="button"
              disabled={
                isForwarding ||
                Object.values(selectedForwardChatIds).filter(Boolean).length === 0
              }
              onClick={executeForwardMessages}
              className="mt-2 w-full py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-xs font-bold transition flex items-center justify-center gap-2"
            >
              <Send size={14} />
              <span>{isForwarding ? 'Forwarding...' : 'Send Forwarded'}</span>
            </button>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteTargetMsgs && (
        <div
          onClick={() => setDeleteTargetMsgs(null)}
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100"
          >
            <h3 className="text-base font-bold text-white mb-1">
              Delete {deleteTargetMsgs.length > 1 ? `${deleteTargetMsgs.length} messages` : 'message'}?
            </h3>
            <p className="text-xs text-gray-400 mb-4">
              Choose whether to remove it only from your view or for everyone in this chat.
            </p>

            <div className="flex flex-col gap-2">
              {canDeleteForEveryone && (
                <button
                  type="button"
                  onClick={async () => {
                    const targets = deleteTargetMsgs;
                    setDeleteTargetMsgs(null);
                    setIsSelectMode(false);
                    setSelectedMsgIds({});
                    for (const m of targets) {
                      await onDeleteForEveryone(m.id);
                    }
                  }}
                  className="w-full py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-xs font-semibold transition"
                >
                  Delete for everyone
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const targets = deleteTargetMsgs;
                  setDeleteTargetMsgs(null);
                  setIsSelectMode(false);
                  setSelectedMsgIds({});
                  for (const m of targets) {
                    await onDeleteForMe(m.id);
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-100 text-xs font-semibold transition"
              >
                Delete for me
              </button>
              <button
                type="button"
                onClick={() => setDeleteTargetMsgs(null)}
                className="w-full py-2 rounded-xl text-gray-400 hover:text-white text-xs transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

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
            {/* Header (Switches to Multi-Select Header when Select Mode is active) */}
            {isSelectMode ? (
              <header className="h-[64px] px-4 sm:px-6 border-b border-white/10 bg-[#0B221A] flex items-center justify-between shrink-0 z-10">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSelectMode(false);
                      setSelectedMsgIds({});
                    }}
                    className="p-2 rounded-full hover:bg-white/10 text-gray-200 transition"
                  >
                    <X size={20} />
                  </button>
                  <span className="text-sm font-bold text-white">
                    {selectedMessagesList.length} selected
                  </span>
                </div>
                <div className="flex items-center gap-1 text-gray-200">
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => handleToggleStar(selectedMessagesList)}
                    title="Star selected"
                    className="p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Star size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => handleCopyMessages(selectedMessagesList)}
                    title="Copy selected"
                    className="p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Copy size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => openForwardDialog(selectedMessagesList)}
                    title="Forward selected"
                    className="p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Forward size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => setDeleteTargetMsgs(selectedMessagesList)}
                    title="Delete selected"
                    className="p-2.5 rounded-full hover:bg-red-500/20 text-red-400 disabled:opacity-40 transition"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </header>
            ) : (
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
                      <img
                        src={getChatAvatar(activeChat)!}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover"
                      />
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
            )}

            {/* Pinned Message Banner (WhatsApp Style) */}
            {activePinnedMsg && !isSelectMode && (
              <div
                onClick={() => jumpToMessage(activePinnedMsg.id)}
                className="px-4 sm:px-6 py-2 bg-[#091A15] border-b border-white/10 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#0D231C] transition shrink-0"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Pin size={14} className="text-[#00FF85] shrink-0" />
                  <p className="text-xs text-gray-200 truncate">
                    {activePinnedMsg.text ||
                      (activePinnedMsg.fileType === 'image'
                        ? '📷 Pinned photo'
                        : `📎 ${activePinnedMsg.fileName || 'Pinned file'}`)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePin(activePinnedMsg);
                  }}
                  title="Unpin"
                  className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white shrink-0"
                >
                  <X size={14} />
                </button>
              </div>
            )}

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

            {/* Messages Area */}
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

                  const isSameSenderAsPrev = !isNewDay && prevMsg?.senderId === msg.senderId;
                  const isLastMessage = idx === messages.length - 1;
                  const status = resolveMessageStatus(msg, isLastMessage);
                  const isHighlighted = highlightedMsgId === msg.id;
                  const isFirstUnread = firstUnreadMsgId === msg.id;
                  const isStarred = Boolean(currentUserId && msg.starredBy?.[currentUserId]);
                  const isChecked = Boolean(selectedMsgIds[msg.id]);
                  const isNewlyArrived =
                    initialMsgCountRef.current !== null && idx >= initialMsgCountRef.current;

                  const reactionEntries = msg.reactions ? Object.entries(msg.reactions) : [];
                  const hasReactions = reactionEntries.length > 0 && !msg.isDeleted;

                  return (
                    <div key={msg.id} className="flex flex-col">
                      {/* WhatsApp-Style Date Separator Pill */}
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
                        onClick={() => {
                          if (isSelectMode) toggleSelectMessage(msg.id);
                        }}
                        className={`${isNewlyArrived ? 'sutra-msg-enter' : ''} flex items-center gap-2 group relative ${
                          isSelectMode
                            ? `cursor-pointer rounded-xl px-2 py-0.5 ${isChecked ? 'bg-[#00FF85]/10' : ''}`
                            : ''
                        } ${isMe ? 'justify-end' : 'justify-start'} ${
                          isSameSenderAsPrev && !isFirstUnread ? 'mt-1.5' : 'mt-3'
                        } ${hasReactions ? 'mb-3.5' : ''}`}
                      >
                        {/* Multi-Select Checkbox */}
                        {isSelectMode && (
                          <span className="mr-auto text-[#00FF85] shrink-0">
                            {isChecked ? <CheckSquare size={18} /> : <Square size={18} className="text-gray-500" />}
                          </span>
                        )}

                        {/* Hover Quick Actions (Left side for Sent messages) */}
                        {!isSelectMode && isMe && !msg.isDeleted && (
                          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity duration-150">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openWhatsAppContextMenu(msg, rect.left, rect.top - 52);
                              }}
                              title="React & Actions"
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

                        {/* Message Bubble (Right-click or Long-press opens WhatsApp Menu) */}
                        <div
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openWhatsAppContextMenu(msg, e.clientX, e.clientY - 56);
                          }}
                          onTouchStart={(e) => handleTouchStartMsg(e, msg)}
                          onTouchEnd={clearLongPress}
                          onTouchMove={clearLongPress}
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
                          {/* Dropdown Arrow Trigger (Opens WhatsApp Floating Reaction + Action Menu) */}
                          {!isSelectMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openWhatsAppContextMenu(msg, rect.left, rect.top - 48);
                              }}
                              title="Message options"
                              className="absolute top-1.5 right-1.5 p-1 rounded-full transition-opacity duration-150 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 bg-black/30 text-gray-300 hover:text-white"
                            >
                              <ChevronDown size={14} />
                            </button>
                          )}

                          {/* Forwarded Tag */}
                          {msg.forwarded && !msg.isDeleted && (
                            <p className="inline-flex items-center gap-1 text-[11px] italic text-gray-400 mb-1">
                              <Forward size={11} />
                              <span>Forwarded</span>
                            </p>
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
                                onClick={(e) => {
                                  if (isSelectMode) return;
                                  e.stopPropagation();
                                  setPreviewImageUrl(msg.fileUrl!);
                                }}
                                className="max-h-60 w-auto rounded-xl object-cover cursor-pointer border border-white/10 hover:opacity-95 transition"
                              />
                            </div>
                          )}

                          {/* Document Attachment Card */}
                          {!msg.isDeleted && msg.fileType === 'document' && msg.fileUrl && (
                            <a
                              href={msg.fileUrl}
                              download={msg.fileName || 'document'}
                              onClick={(e) => {
                                if (isSelectMode) e.preventDefault();
                              }}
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
                              {msg.pinned && !msg.isDeleted && (
                                <Pin size={10} className="text-[#00FF85]" />
                              )}
                              {isStarred && !msg.isDeleted && (
                                <Star size={10} className="text-amber-400 fill-amber-400" />
                              )}
                              {msg.editedAt && !msg.isDeleted && (
                                <span className="italic opacity-80">edited</span>
                              )}
                              {formatBubbleTime(msgDate)}
                              {isMe && !msg.isDeleted && renderTickIcon(status)}
                            </span>
                          </div>

                          {/* Reaction Pill Badge */}
                          {hasReactions && (
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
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
                        {!isSelectMode && !isMe && !msg.isDeleted && (
                          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity duration-150">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openWhatsAppContextMenu(msg, rect.left, rect.top - 52);
                              }}
                              title="React & Actions"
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

            {/* Reply / Edit Preview Bar */}
            {(replyingTo || editingMsg) && (
              <div className="px-5 py-2.5 bg-[#091713] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="pl-2.5 border-l-2 border-[#00FF85] min-w-0">
                  <p className="text-xs font-semibold text-[#00FF85]">
                    {editingMsg ? 'Editing message' : `Replying to ${replyingTo?.senderName}`}
                  </p>
                  <p className="text-xs text-gray-400 truncate">
                    {editingMsg ? editingMsg.text : replyingTo?.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    if (editingMsg) {
                      setEditingMsg(null);
                      setNewMessage('');
                    }
                  }}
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
                    placeholder={editingMsg ? 'Edit your message...' : 'Type a message...'}
                    className="flex-1 bg-[#0C1B17] text-sm text-white placeholder-gray-500 px-4 py-2.5 rounded-full border border-white/10 focus:outline-none focus:border-[#00FF85]/50 transition-colors min-w-0"
                  />

                  <button
                    type="submit"
                    disabled={!newMessage.trim()}
                    title={editingMsg ? 'Save Edit' : 'Send Message'}
                    className="p-2.5 rounded-full bg-[#00FF85] hover:bg-[#00e677] active:scale-95 disabled:opacity-40 text-[#040B0A] flex items-center justify-center transition-all duration-150 shadow-md shadow-[#00FF85]/15 shrink-0"
                  >
                    {editingMsg ? <Check size={17} /> : <Send size={17} />}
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