import { useState, useLayoutEffect, useRef, useMemo } from 'react';
import {
  MessageSquare,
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
  Ban,
  Reply,
  X,
  BellRing,
  FileText,
  Download,
  Copy,
  Forward,
  Pin,
  Star,
  CheckSquare,
  Square,
  Trash2,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  sendAttachmentMessage,
  editTextMessage,
  forwardMessages,
  toggleMessagePin,
  toggleMessagesStar,
  type SenderIdentity,
} from '../../services/chatService';
import {
  toMessageDate,
  getLocalDateKey,
  formatWhatsAppDateDivider,
  formatBubbleTime,
  formatFullDateTimeTooltip,
} from '../../utils/dateFormat';
import { getOtherUid, getChatName, getChatAvatar } from '../../utils/chatHelpers';
import UserAvatar from '../common/UserAvatar';
import MessageContextMenu from './MessageContextMenu';
import {
  MessageInfoModal,
  AskSutraaAiModal,
  ForwardMessageModal,
  DeleteMessageModal,
  ImageLightbox,
} from './MessageModals';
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

interface ChatWindowProps {
  activeChat: ChatRoom | null;
  allChats?: ChatRoom[];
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
  onShowNotice?: (msg: string) => void;
}

export default function ChatWindow({
  activeChat,
  allChats = [],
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
  onShowNotice,
}: ChatWindowProps) {
  const [newMessage, setNewMessage] = useState('');
  const [replyingTo, setReplyingTo] = useState<ReplyPreview | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [showScrollDownBtn, setShowScrollDownBtn] = useState(false);

  // Context Menu & Modal States
  const [contextMenu, setContextMenu] = useState<{ msg: Message; x: number; y: number } | null>(null);
  const [infoModalMsg, setInfoModalMsg] = useState<Message | null>(null);
  const [aiModalMsg, setAiModalMsg] = useState<Message | null>(null);
  const [deleteTargetMsgs, setDeleteTargetMsgs] = useState<Message[] | null>(null);
  const [forwardSourceMsgs, setForwardSourceMsgs] = useState<Message[] | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Multi-Select State
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Record<string, boolean>>({});

  // Popovers, Search, Unread Anchor & Toast
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<{ peer: CallPeer; type: 'audio' | 'video' } | null>(null);
  const [toastText, setToastText] = useState('');
  const [firstUnreadMsgId, setFirstUnreadMsgId] = useState<string | null>(null);
  const [sessionUnreadCount, setSessionUnreadCount] = useState(0);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const checkedUnreadChatIdRef = useRef<string | null>(null);
  const scrolledToUnreadChatIdRef = useRef<string | null>(null);
  const initialUnreadCountRef = useRef(0);
  const initialMsgCountRef = useRef<number | null>(null);

  const triggerToast = (label: string) => {
    setToastText(label);
    window.setTimeout(() => setToastText((prev) => (prev === label ? '' : prev)), 2400);
  };

  const senderIdentity: SenderIdentity | null = currentUserId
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

  const typingParticipantNames = activeChat
    ? activeChat.participants
        .filter((uid) => uid !== currentUserId && activeChat.typingUsers?.[uid])
        .map((uid) => activeChat.participantDetails?.[uid]?.displayName || 'Someone')
    : [];
  const isSomeoneTyping = typingParticipantNames.length > 0;

  const activePinnedMsg = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].pinned && !messages[i].isDeleted) return messages[i];
    }
    return undefined;
  }, [messages]);

  // Reset UI state when switching chats
  useLayoutEffect(() => {
    setReplyingTo(null);
    setEditingMsg(null);
    setContextMenu(null);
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
    setShowScrollDownBtn(false);
    setFirstUnreadMsgId(null);

    checkedUnreadChatIdRef.current = null;
    scrolledToUnreadChatIdRef.current = null;
    initialMsgCountRef.current = null;

    const unreadOnOpen = (currentUserId && activeChat?.unreadCounts?.[currentUserId]) || 0;
    initialUnreadCountRef.current = unreadOnOpen;
    setSessionUnreadCount(unreadOnOpen);
  }, [activeChat?.id]);

  // Locate genuine unread message when opening an unread chat
  useLayoutEffect(() => {
    if (!activeChat?.id || messages.length === 0) return;
    if (initialMsgCountRef.current === null) initialMsgCountRef.current = messages.length;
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
      if (unreadCandidates[startIdx]) setFirstUnreadMsgId(unreadCandidates[startIdx].id);
    }
  }, [messages, activeChat?.id, currentUserId]);

  useLayoutEffect(() => {
    if (!firstUnreadMsgId || !activeChat?.id) return;
    if (scrolledToUnreadChatIdRef.current === activeChat.id) return;

    const targetEl = document.getElementById(`msg-${firstUnreadMsgId}`);
    if (targetEl) {
      scrolledToUnreadChatIdRef.current = activeChat.id;
      targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }, [firstUnreadMsgId, activeChat?.id]);

  const openContextMenu = (msg: Message, clientX: number, clientY: number) => {
    if (isSelectMode) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const clampedX = Math.min(Math.max(8, clientX - 148), Math.max(8, vw - 304));
    const clampedY = Math.min(Math.max(60, clientY), Math.max(60, vh - 482));
    setContextMenu({ msg, x: clampedX, y: clampedY });
  };

  const handleTouchStartMsg = (e: React.TouchEvent, msg: Message) => {
    if (isSelectMode) return;
    const touch = e.touches[0];
    if (!touch) return;
    const { clientX, clientY } = touch;
    longPressTimerRef.current = window.setTimeout(() => {
      openContextMenu(msg, clientX, clientY);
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
    setShowScrollDownBtn(Math.abs(container.scrollTop) > 240);
  };

  const scrollToLatest = () => {
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setShowScrollDownBtn(false);
  };

  const jumpToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => setHighlightedMsgId((prev) => (prev === msgId ? null : prev)), 1800);
  };

  const triggerReply = (msg: Message) => {
    const fallback =
      msg.fileType === 'image' ? '📷 Photo' : msg.fileName ? `📎 ${msg.fileName}` : '';
    setEditingMsg(null);
    setReplyingTo({
      id: msg.id,
      senderName: msg.senderId === currentUserId ? 'You' : msg.senderName,
      text: msg.text || fallback,
    });
    inputRef.current?.focus();
  };

  const handleCopyMessages = async (msgsToCopy: Message[]) => {
    const text = msgsToCopy
      .filter((m) => !m.isDeleted)
      .map((m) => m.text || m.fileName || m.fileUrl || '')
      .filter(Boolean)
      .join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      triggerToast(
        msgsToCopy.length > 1 ? `${msgsToCopy.length} messages copied` : 'Copied to clipboard'
      );
    } catch {
      triggerToast('Unable to copy');
    }
  };

  const handleTogglePin = async (msg: Message) => {
    if (!activeChat) return;
    try {
      const nextPinned = !msg.pinned;
      await toggleMessagePin(activeChat.id, msg.id, nextPinned);
      triggerToast(nextPinned ? 'Message pinned' : 'Message unpinned');
    } catch {
      triggerToast('Failed to update pin');
    }
  };

  const handleToggleStar = async (msgsToStar: Message[]) => {
    if (!activeChat || !currentUserId) return;
    try {
      const allStarred = msgsToStar.every((m) => Boolean(m.starredBy?.[currentUserId]));
      const nextStar = !allStarred;
      await toggleMessagesStar(
        activeChat.id,
        msgsToStar.map((m) => m.id),
        currentUserId,
        nextStar
      );
      triggerToast(nextStar ? 'Starred' : 'Removed from starred');
    } catch {
      triggerToast('Failed to update star');
    }
  };

  const startEditMessage = (msg: Message) => {
    if (msg.isDeleted || !msg.text) return;
    setReplyingTo(null);
    setEditingMsg(msg);
    setNewMessage(msg.text);
    inputRef.current?.focus();
  };

  const handleConfirmForward = async (targetChatIds: string[]) => {
    if (!forwardSourceMsgs || !senderIdentity) return;
    const rooms = allChats.length > 0 ? allChats : activeChat ? [activeChat] : [];
    const count = await forwardMessages(forwardSourceMsgs, targetChatIds, rooms, senderIdentity);
    triggerToast(`Forwarded to ${count} ${count === 1 ? 'chat' : 'chats'}`);
    setIsSelectMode(false);
    setSelectedMsgIds({});
  };

  const handleInputChange = (val: string) => {
    setNewMessage(val);
    if (!editingMsg) onTyping(val.trim().length > 0);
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
        const isLast = messages[messages.length - 1]?.id === target.id;
        await editTextMessage(activeChat.id, target.id, trimmed, isLast);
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
    scrollToLatest();
    await onSendMessage(trimmed, replyPayload);
  };

  const handleSendAttachment = async (payload: ChatAttachmentPayload) => {
    if (!activeChat || !senderIdentity) return;
    setFirstUnreadMsgId(null);
    scrollToLatest();
    const res = await sendAttachmentMessage(activeChat, senderIdentity, payload);
    if (!res.ok) {
      onShowNotice?.(res.reason);
    }
  };

  const handleStartCall = async (type: 'audio' | 'video') => {
    if (!activeChat || !currentUserId) return;
    if (activeChat.isGroup) {
      onShowNotice?.('1-on-1 calls are supported in direct chats.');
      return;
    }

    const peerUid = getOtherUid(activeChat, currentUserId);
    if (!peerUid) return;

    const peerDetails = activeChat.participantDetails?.[peerUid];
    setOutgoingCall({
      type,
      peer: {
        uid: peerUid,
        displayName: peerDetails?.displayName || getChatName(activeChat, currentUserId),
        photoURL: peerDetails?.photoURL || '',
      },
    });

    await onSendMessage(type === 'video' ? '📹 Video call' : '📞 Voice call', null);
  };

  const resolveMessageStatus = (msg: Message, isLastMessage: boolean): MessageStatus => {
    if (msg.status === 'read') return 'read';
    if (isLastMessage && activeChat?.lastMessageStatus === 'read') return 'read';
    if (msg.status === 'delivered') return 'delivered';
    if (isLastMessage && activeChat?.lastMessageStatus === 'delivered') return 'delivered';
    return 'sent';
  };

  const renderTickIcon = (status: MessageStatus) => {
    if (status === 'read') return <CheckCheck size={14} className="text-[#38BDF8]" />;
    if (status === 'delivered') return <CheckCheck size={14} className="text-gray-400" />;
    return <Check size={14} className="text-gray-400" />;
  };

  const renderPresenceSubtitle = (chat: ChatRoom) => {
    if (isSomeoneTyping) {
      return (
        <p className="text-[11.5px] text-[#00FF85] font-semibold leading-tight mt-0.5 truncate animate-pulse">
          {chat.isGroup ? `${typingParticipantNames[0]} is typing...` : 'typing...'}
        </p>
      );
    }

    if (chat.isGroup) {
      const onlineCount = chat.participants.filter(
        (uid) => uid !== currentUserId && presenceMap[uid]?.isOnline
      ).length;
      return (
        <p className="text-[11.5px] text-gray-400 leading-tight mt-0.5 truncate">
          {chat.participants.length} members
          {onlineCount > 0 && <span className="text-[#00FF85]"> • {onlineCount} online</span>}
        </p>
      );
    }

    const otherUid = getOtherUid(chat, currentUserId);
    const presence = otherUid ? presenceMap[otherUid] : undefined;
    if (presence?.isOnline) {
      return (
        <p className="text-[11.5px] text-[#00FF85] font-medium leading-tight mt-0.5 truncate">
          online
        </p>
      );
    }
    return (
      <p className="text-[11.5px] text-gray-400 leading-tight mt-0.5 truncate">
        {presence?.statusText || 'last seen recently'}
      </p>
    );
  };

  const searchableMessages = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        text: m.text,
        fileName: m.fileName,
        deleted: m.isDeleted,
      })),
    [messages]
  );

  const selectedMessagesList = useMemo(
    () => messages.filter((m) => selectedMsgIds[m.id]),
    [messages, selectedMsgIds]
  );

  const otherUid = activeChat ? getOtherUid(activeChat, currentUserId) : undefined;
  const isOtherOnline = otherUid ? Boolean(presenceMap[otherUid]?.isOnline) : false;

  return (
    <>
      <CallModal
        currentUser={senderIdentity}
        outgoingCall={outgoingCall}
        onCloseCall={() => setOutgoingCall(null)}
      />

      {toastText && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[120] max-w-[90vw] px-4 py-2 rounded-full bg-[#0E241C] border border-[#00FF85]/35 text-xs font-medium text-[#00FF85] shadow-2xl truncate">
          {toastText}
        </div>
      )}

      <MessageContextMenu
        msg={contextMenu?.msg || null}
        x={contextMenu?.x || 0}
        y={contextMenu?.y || 0}
        currentUserId={currentUserId}
        onClose={() => setContextMenu(null)}
        onToggleReaction={onToggleReaction}
        onMessageInfo={setInfoModalMsg}
        onReply={triggerReply}
        onCopy={(m) => handleCopyMessages([m])}
        onForward={(m) => setForwardSourceMsgs([m])}
        onTogglePin={handleTogglePin}
        onAskAi={setAiModalMsg}
        onToggleStar={(m) => handleToggleStar([m])}
        onEdit={startEditMessage}
        onSelect={(m) => {
          setIsSelectMode(true);
          setSelectedMsgIds({ [m.id]: true });
        }}
        onDelete={(m) => setDeleteTargetMsgs([m])}
      />

      <MessageInfoModal
        msg={infoModalMsg}
        activeChat={activeChat}
        currentUserId={currentUserId}
        onClose={() => setInfoModalMsg(null)}
      />

      <AskSutraaAiModal
        msg={aiModalMsg}
        onSelectSuggestion={(text) => {
          setNewMessage(text);
          inputRef.current?.focus();
        }}
        onClose={() => setAiModalMsg(null)}
      />

      <ForwardMessageModal
        sourceMessages={forwardSourceMsgs}
        chats={allChats.length > 0 ? allChats : activeChat ? [activeChat] : []}
        currentUserId={currentUserId}
        onConfirmForward={handleConfirmForward}
        onClose={() => setForwardSourceMsgs(null)}
      />

      <DeleteMessageModal
        targetMessages={deleteTargetMsgs}
        currentUserId={currentUserId}
        onDeleteForEveryone={async (targets) => {
          setIsSelectMode(false);
          setSelectedMsgIds({});
          for (const m of targets) await onDeleteForEveryone(m.id);
        }}
        onDeleteForMe={async (targets) => {
          setIsSelectMode(false);
          setSelectedMsgIds({});
          for (const m of targets) await onDeleteForMe(m.id);
        }}
        onClose={() => setDeleteTargetMsgs(null)}
      />

      <ImageLightbox imageUrl={previewImageUrl} onClose={() => setPreviewImageUrl(null)} />

      <main
        className={`flex-1 flex-col bg-[#050C0A] relative min-w-0 h-full overflow-hidden ${
          activeChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {/* Notification Permission Banner */}
        {notificationPermission === 'default' && onRequestNotificationPermission && (
          <div className="px-3 sm:px-4 py-2 bg-[#0B221A] border-b border-[#00FF85]/20 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs text-gray-200 min-w-0">
              <BellRing size={15} className="text-[#00FF85] shrink-0" />
              <span className="truncate">Turn on notifications for instant message alerts.</span>
            </div>
            <button
              type="button"
              onClick={onRequestNotificationPermission}
              className="px-3 py-1 rounded-full bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold shrink-0 transition"
            >
              Enable
            </button>
          </div>
        )}

        {activeChat ? (
          <>
            {/* Header */}
            {isSelectMode ? (
              <header className="h-[60px] sm:h-[64px] px-3 sm:px-6 border-b border-white/10 bg-[#0B221A] flex items-center justify-between gap-2 shrink-0 z-10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSelectMode(false);
                      setSelectedMsgIds({});
                    }}
                    className="p-2 rounded-full hover:bg-white/10 text-gray-200 transition shrink-0"
                  >
                    <X size={20} />
                  </button>
                  <span className="text-sm font-bold text-white truncate">
                    {selectedMessagesList.length} selected
                  </span>
                </div>
                <div className="flex items-center gap-0.5 sm:gap-1 text-gray-200 shrink-0">
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => handleToggleStar(selectedMessagesList)}
                    title="Star selected"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Star size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => handleCopyMessages(selectedMessagesList)}
                    title="Copy selected"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Copy size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => setForwardSourceMsgs(selectedMessagesList)}
                    title="Forward selected"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 disabled:opacity-40 transition"
                  >
                    <Forward size={18} />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMessagesList.length === 0}
                    onClick={() => setDeleteTargetMsgs(selectedMessagesList)}
                    title="Delete selected"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-red-500/20 text-red-400 disabled:opacity-40 transition"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </header>
            ) : (
              <header className="h-[60px] sm:h-[64px] px-2.5 sm:px-6 border-b border-white/10 bg-[#07110E]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0 z-10">
                <div
                  onClick={onToggleRightPanel}
                  className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 cursor-pointer"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onBack();
                    }}
                    className="md:hidden p-1.5 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition shrink-0"
                  >
                    <ArrowLeft size={20} />
                  </button>

                  <UserAvatar
                    name={getChatName(activeChat, currentUserId)}
                    src={getChatAvatar(activeChat, currentUserId)}
                    isGroup={activeChat.isGroup}
                    isOnline={isOtherOnline}
                    size="md"
                  />

                  <div className="min-w-0 flex-1">
                    <h2 className="text-[14.5px] sm:text-[15px] font-semibold text-white leading-tight truncate">
                      {getChatName(activeChat, currentUserId)}
                    </h2>
                    {renderPresenceSubtitle(activeChat)}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1.5 text-gray-400 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleStartCall('video')}
                    title="Video Call"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition-colors"
                  >
                    <Video size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartCall('audio')}
                    title="Voice Call"
                    className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition-colors"
                  >
                    <Phone size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChatSearch((prev) => !prev)}
                    title="Search in Chat"
                    className={`p-2 sm:p-2.5 rounded-full transition-colors ${
                      showChatSearch
                        ? 'bg-[#00FF85]/15 text-[#00FF85]'
                        : 'hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Search size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={onToggleRightPanel}
                    title="Chat Info"
                    className={`p-2 sm:p-2.5 rounded-full transition-colors ${
                      showRightPanel
                        ? 'bg-[#00FF85]/15 text-[#00FF85]'
                        : 'hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Info size={17} />
                  </button>
                </div>
              </header>
            )}

            {/* Pinned Message Banner */}
            {activePinnedMsg && !isSelectMode && (
              <div
                onClick={() => jumpToMessage(activePinnedMsg.id)}
                className="px-3.5 sm:px-6 py-2 bg-[#091A15] border-b border-white/10 flex items-center justify-between gap-2 cursor-pointer hover:bg-[#0D231C] transition shrink-0"
              >
                <div className="flex items-center gap-2 min-w-0">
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

            <ChatSearchBar
              isOpen={showChatSearch}
              messages={searchableMessages}
              onClose={() => setShowChatSearch(false)}
              onHighlightMessage={setHighlightedMsgId}
            />

            {/* Messages Timeline */}
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              style={{
                backgroundImage: 'radial-gradient(rgba(0, 255, 133, 0.04) 1px, transparent 1px)',
                backgroundSize: '22px 22px',
              }}
              className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col-reverse ${slimScrollbar}`}
            >
              <div className="px-3.5 sm:px-8 lg:px-12 pt-5 pb-6 flex flex-col min-w-0">
                {messages.length === 0 && (
                  <div className="my-6 text-center">
                    <p className="inline-block px-4 py-2 rounded-xl bg-[#0B1915] border border-white/5 text-xs text-gray-400">
                      Messages are private. Say hello to start the conversation!
                    </p>
                  </div>
                )}

                {messages.map((msg, idx) => {
                  const isMe = msg.senderId === currentUserId;
                  const msgDate = toMessageDate(msg.createdAt);
                  const currentDateKey = getLocalDateKey(msgDate);

                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const prevDateKey = prevMsg
                    ? getLocalDateKey(toMessageDate(prevMsg.createdAt))
                    : null;
                  const isNewDay = currentDateKey !== prevDateKey;
                  const dateDividerLabel = isNewDay ? formatWhatsAppDateDivider(msgDate) : null;

                  const isSameSenderAsPrev = !isNewDay && prevMsg?.senderId === msg.senderId;
                  const isLastMessage = idx === messages.length - 1;
                  const status = resolveMessageStatus(msg, isLastMessage);
                  const isHighlighted = highlightedMsgId === msg.id;
                  const isFirstUnread = firstUnreadMsgId === msg.id;
                  const isStarred = Boolean(currentUserId && msg.starredBy?.[currentUserId]);
                  const isChecked = Boolean(selectedMsgIds[msg.id]);

                  const reactionEntries = msg.reactions ? Object.entries(msg.reactions) : [];
                  const hasReactions = reactionEntries.length > 0 && !msg.isDeleted;

                  return (
                    <div key={msg.id} className="flex flex-col min-w-0">
                      {dateDividerLabel && (
                        <div className={`${idx === 0 ? 'mb-3.5' : 'my-4'} flex justify-center`}>
                          <span className="px-3.5 py-1 rounded-lg bg-[#0B1915]/95 backdrop-blur-sm text-[11.5px] font-medium text-gray-300 border border-white/[0.08] shadow-sm tracking-wide">
                            {dateDividerLabel}
                          </span>
                        </div>
                      )}

                      {isFirstUnread && (
                        <div className="my-3.5 flex items-center gap-3">
                          <div className="h-px flex-1 bg-[#00FF85]/25" />
                          <span className="px-3.5 py-1 rounded-full bg-[#0C261D] border border-[#00FF85]/35 text-[11px] font-semibold text-[#00FF85] shadow-sm shrink-0">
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
                          if (!isSelectMode) return;
                          setSelectedMsgIds((prev) => {
                            const next = { ...prev, [msg.id]: !prev[msg.id] };
                            if (!next[msg.id]) delete next[msg.id];
                            return next;
                          });
                        }}
                        className={`flex items-center gap-1.5 group relative min-w-0 ${
                          isSelectMode
                            ? `cursor-pointer rounded-xl px-2 py-0.5 ${isChecked ? 'bg-[#00FF85]/10' : ''}`
                            : ''
                        } ${isMe ? 'justify-end' : 'justify-start'} ${
                          isSameSenderAsPrev && !isFirstUnread ? 'mt-1.5' : 'mt-3'
                        } ${hasReactions ? 'mb-3.5' : ''}`}
                      >
                        {isSelectMode && (
                          <span className="mr-auto text-[#00FF85] shrink-0">
                            {isChecked ? (
                              <CheckSquare size={18} />
                            ) : (
                              <Square size={18} className="text-gray-500" />
                            )}
                          </span>
                        )}

                        {!isSelectMode && isMe && !msg.isDeleted && (
                          <div className="hidden sm:flex opacity-0 group-hover:opacity-100 items-center gap-0.5 transition-opacity duration-150 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openContextMenu(msg, rect.left, rect.top - 52);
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

                        {/* Message Bubble */}
                        <div
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openContextMenu(msg, e.clientX, e.clientY - 56);
                          }}
                          onTouchStart={(e) => handleTouchStartMsg(e, msg)}
                          onTouchEnd={clearLongPress}
                          onTouchMove={clearLongPress}
                          className={`relative max-w-[85%] sm:max-w-[68%] min-w-0 pl-3.5 pr-7 py-2 shadow-sm transition-colors ${
                            isMe
                              ? `bg-[#0D2E23] border border-[#00FF85]/20 text-gray-100 rounded-2xl ${
                                  !isSameSenderAsPrev ? 'rounded-tr-sm' : ''
                                }`
                              : `bg-[#101E1A] border border-white/[0.06] text-gray-100 rounded-2xl ${
                                  !isSameSenderAsPrev || isFirstUnread ? 'rounded-tl-sm' : ''
                                }`
                          } ${isHighlighted ? 'ring-2 ring-[#00FF85]' : ''}`}
                        >
                          {!isSelectMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openContextMenu(msg, rect.left, rect.top - 48);
                              }}
                              title="Message options"
                              className="absolute top-1.5 right-1.5 p-1 rounded-full transition-opacity duration-150 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 bg-black/30 text-gray-300 hover:text-white"
                            >
                              <ChevronDown size={13} />
                            </button>
                          )}

                          {msg.forwarded && !msg.isDeleted && (
                            <p className="inline-flex items-center gap-1 text-[11px] italic text-gray-400 mb-1">
                              <Forward size={11} />
                              <span>Forwarded</span>
                            </p>
                          )}

                          {msg.replyTo && !msg.isDeleted && (
                            <div className="mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/25 border-l-2 border-[#00FF85] text-xs min-w-0">
                              <p className="font-semibold text-[#00FF85] text-[11px] truncate">
                                {msg.replyTo.senderName}
                              </p>
                              <p className="text-gray-300 truncate">{msg.replyTo.text}</p>
                            </div>
                          )}

                          {!isMe && activeChat.isGroup && (!isSameSenderAsPrev || isFirstUnread) && (
                            <p className="text-[11px] font-semibold text-[#00FF85] mb-0.5 truncate">
                              {msg.senderName}
                            </p>
                          )}

                          {!msg.isDeleted && msg.fileType === 'image' && msg.fileUrl && (
                            <div className="mb-1.5 pt-0.5">
                              <img
                                src={msg.fileUrl}
                                alt={msg.fileName || 'Shared photo'}
                                onClick={(e) => {
                                  if (isSelectMode) return;
                                  e.stopPropagation();
                                  setPreviewImageUrl(msg.fileUrl!);
                                }}
                                className="max-h-60 max-w-full w-auto rounded-xl object-cover cursor-pointer border border-white/10 hover:opacity-95 transition"
                              />
                            </div>
                          )}

                          {!msg.isDeleted && msg.fileType === 'document' && msg.fileUrl && (
                            <a
                              href={msg.fileUrl}
                              download={msg.fileName || 'document'}
                              onClick={(e) => {
                                if (isSelectMode) e.preventDefault();
                              }}
                              className="flex items-center gap-2.5 p-2.5 mb-1.5 rounded-xl bg-black/25 border border-white/10 hover:border-[#00FF85]/40 transition min-w-0"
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

                          <div className="flex flex-wrap items-end gap-x-2 min-w-0">
                            {msg.isDeleted ? (
                              <span className="inline-flex items-center gap-1.5 text-[13px] italic text-gray-400">
                                <Ban size={13} className="shrink-0" />
                                This message was deleted
                              </span>
                            ) : (
                              msg.text && (
                                <span className="text-[14px] leading-[1.42] [overflow-wrap:anywhere] whitespace-pre-wrap min-w-0">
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

                          {hasReactions && (
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                const myEmoji = currentUserId
                                  ? msg.reactions?.[currentUserId]
                                  : undefined;
                                if (myEmoji) onToggleReaction(msg.id, myEmoji);
                              }}
                              title="Click to remove your reaction"
                              className={`absolute -bottom-3 ${
                                isMe ? 'right-2' : 'left-2'
                              } px-1.5 py-0.5 rounded-full bg-[#0B1915] border border-white/15 text-xs flex items-center gap-1 shadow-md cursor-pointer transition hover:scale-105`}
                            >
                              {Array.from(new Set(reactionEntries.map(([, emoji]) => emoji))).map(
                                (em) => (
                                  <span key={em}>{em}</span>
                                )
                              )}
                              {reactionEntries.length > 1 && (
                                <span className="text-[10px] text-gray-300 font-semibold">
                                  {reactionEntries.length}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {!isSelectMode && !isMe && !msg.isDeleted && (
                          <div className="hidden sm:flex opacity-0 group-hover:opacity-100 items-center gap-0.5 transition-opacity duration-150 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openContextMenu(msg, rect.left, rect.top - 52);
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

                {isSomeoneTyping && (
                  <div className="flex justify-start mt-3">
                    <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-[#101E1A] border border-white/[0.06] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00FF85] animate-bounce" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Scroll-to-Bottom Button */}
            {showScrollDownBtn && (
              <button
                type="button"
                onClick={scrollToLatest}
                title="Scroll to latest message"
                className="absolute bottom-20 right-4 sm:right-6 z-20 p-2.5 rounded-full bg-[#0B1915] hover:bg-[#112620] border border-white/15 text-[#00FF85] shadow-xl transition-all duration-200 hover:scale-105"
              >
                <ArrowDown size={18} />
              </button>
            )}

            {/* Reply / Edit Preview Bar */}
            {(replyingTo || editingMsg) && (
              <div className="px-4 sm:px-5 py-2 bg-[#091713] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="pl-2.5 border-l-2 border-[#00FF85] min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#00FF85] truncate">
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
                  className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition shrink-0"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {/* Message Composer */}
            <div className="relative shrink-0 pb-[env(safe-area-inset-bottom)]">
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
                className="px-2.5 sm:px-6 py-2.5 sm:py-3 bg-[#07110E] border-t border-white/10"
              >
                <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker((prev) => !prev);
                      setShowAttachMenu(false);
                    }}
                    title="Insert Emoji"
                    className={`p-2 rounded-full transition-colors shrink-0 ${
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
                    className={`p-2 rounded-full transition-colors shrink-0 ${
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
                    className="flex-1 bg-[#0C1B17] text-sm text-white placeholder-gray-500 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-full border border-white/10 focus:outline-none focus:border-[#00FF85]/50 transition-colors min-w-0"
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