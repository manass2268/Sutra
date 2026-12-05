import { useState, useEffect, useRef, useMemo, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  serverTimestamp,
  doc,
  updateDoc,
  getDocs,
  increment,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import {
  enableMobilePushNotifications,
  showPwaNotification,
} from '../../lib/notifications';
import EmojiPickerPopover from '../../components/chat/EmojiPickerPopover';
import AttachmentMenu, { type ChatAttachmentPayload } from '../../components/chat/AttachmentMenu';
import ChatSearchBar from '../../components/chat/ChatSearchBar';
import CallModal, { type CallPeer } from '../../components/chat/CallModal';
import {
  MessageSquare,
  Users,
  Phone,
  Settings,
  Search,
  Plus,
  MoreVertical,
  Video,
  Paperclip,
  Smile,
  Send,
  UserPlus,
  Image as ImageIcon,
  Pin,
  FileText,
  ChevronRight,
  CheckCheck,
  X,
  ArrowLeft,
  Info,
  Download,
  Bell,
  BellOff,
  BellRing,
  Trash2,
} from 'lucide-react';

interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  username?: string;
  photoURL?: string;
}

interface ChatRoom {
  id: string;
  name?: string;
  isGroup: boolean;
  participants: string[];
  participantDetails?: Record<string, { displayName: string; photoURL?: string; email?: string }>;
  lastMessage?: string;
  lastSenderId?: string;
  unreadCounts?: Record<string, number>;
  updatedAt?: any;
  createdBy?: string;
  isPinned?: boolean;
}

interface Message {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  createdAt?: any;
  fileUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'document';
  fileSize?: string;
  pinned?: boolean;
  deleted?: boolean;
}

const slimScrollbar =
  '[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-white/20';

function toDateObj(timestamp: any): Date {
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

function formatWhatsAppSidebarDate(timestamp: any): string {
  const date = toDateObj(timestamp);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const msgDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((todayStart - msgDayStart) / 86400000);

  if (diffDays === 0) {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export default function DashboardPage() {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [chats, setChats] = useState<ChatRoom[]>([]);
  const [activeChat, setActiveChat] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'All' | 'Unread' | 'Groups' | 'Pinned'>('All');
  const [showRightPanel, setShowRightPanel] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  // Mobile PWA Notification Permission State
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied'
  );
  const [dismissedNotifBanner, setDismissedNotifBanner] = useState(false);

  // Interactive Chat Features State
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<{ peer: CallPeer; type: 'audio' | 'video' } | null>(null);
  const [callNotice, setCallNotice] = useState('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [mutedChatIds, setMutedChatIds] = useState<Record<string, boolean>>({});
  const [expandedInfoSection, setExpandedInfoSection] = useState<
    'media' | 'pinned' | 'docs' | 'settings' | null
  >(null);
  const [isClearingChat, setIsClearingChat] = useState(false);

  // Refs for real-time notification tracking without re-subscribing Firestore
  const activeChatIdRef = useRef<string | null>(null);
  activeChatIdRef.current = activeChat?.id || null;

  const mutedChatIdsRef = useRef<Record<string, boolean>>({});
  mutedChatIdsRef.current = mutedChatIds;

  const isInitialChatsSnapshotRef = useRef(true);
  const lastNotifiedSecRef = useRef<Record<string, number>>({});

  // Resizable Chats Sidebar State
  const [chatListWidth, setChatListWidth] = useState(340);
  const isResizingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);

  // New Chat / Group Modal State
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [usernameQuery, setUsernameQuery] = useState('');
  const [matchedUser, setMatchedUser] = useState<AppUser | null>(null);
  const [searchError, setSearchError] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedUsers, setSelectedUsers] = useState<AppUser[]>([]);

  const navigate = useNavigate();

  // Viewport-aware drag-to-resize handler: ensures conversation pane always keeps >= 380px
  useEffect(() => {
    const getMaxAllowedWidth = () => {
      if (!containerRef.current) return 480;
      const containerWidth = containerRef.current.getBoundingClientRect().width;
      return Math.min(480, Math.max(270, containerWidth - 380));
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current || !containerRef.current) return;
      const containerLeft = containerRef.current.getBoundingClientRect().left;
      const maxAllowed = getMaxAllowedWidth();
      const newWidth = Math.min(Math.max(e.clientX - containerLeft, 270), maxAllowed);
      setChatListWidth(newWidth);
    };

    const handleMouseUp = () => {
      if (isResizingRef.current) {
        isResizingRef.current = false;
        document.body.style.cursor = 'default';
        document.body.style.userSelect = 'auto';
      }
    };

    const handleWindowResize = () => {
      const maxAllowed = getMaxAllowedWidth();
      setChatListWidth((prev) => Math.min(prev, maxAllowed));
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('resize', handleWindowResize);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, []);

  const startResizing = () => {
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  // 1. Auth Listener + Auto-sync FCM Token if permission already granted
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) {
        navigate('/login');
      } else {
        setCurrentUser(user);
        if (typeof window !== 'undefined' && 'Notification' in window) {
          setNotifPermission(Notification.permission);
          if (Notification.permission === 'granted') {
            enableMobilePushNotifications(user.uid).catch(() => {});
          }
        }
      }
    });
    return () => unsub();
  }, [navigate]);

  const handleEnableNotifications = async () => {
    if (!currentUser) return;
    const perm = await enableMobilePushNotifications(currentUser.uid);
    setNotifPermission(perm);
    if (perm === 'granted') {
      await showPwaNotification(
        'SUTRAA Alerts Enabled',
        'You will now receive message notifications on your phone.'
      );
    }
  };

  // Helper: Mark active chat as read
  const markChatAsRead = async (chatId: string) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'chats', chatId), {
        [`unreadCounts.${currentUser.uid}`]: 0,
      });
    } catch (err) {
      console.error('Failed to mark chat as read:', err);
    }
  };

  // 2. Real-time Chats Listener + Mobile PWA Incoming Message Alert
  useEffect(() => {
    if (!currentUser) return;
    isInitialChatsSnapshotRef.current = true;

    const q = query(
      collection(db, 'chats'),
      where('participants', 'array-contains', currentUser.uid)
    );

    const unsub = onSnapshot(q, (snapshot) => {
      const chatList: ChatRoom[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })) as ChatRoom[];

      if (isInitialChatsSnapshotRef.current) {
        chatList.forEach((c) => {
          lastNotifiedSecRef.current[c.id] = c.updatedAt?.seconds || 0;
        });
        isInitialChatsSnapshotRef.current = false;
      } else {
        chatList.forEach((c) => {
          const updatedSec = c.updatedAt?.seconds || 0;
          const prevSec = lastNotifiedSecRef.current[c.id] || 0;

          if (updatedSec > prevSec) {
            lastNotifiedSecRef.current[c.id] = updatedSec;

            const isFromOther = Boolean(c.lastSenderId && c.lastSenderId !== currentUser.uid);
            const isMuted = Boolean(mutedChatIdsRef.current[c.id]);
            const isChatHiddenOrUnfocused =
              document.hidden || activeChatIdRef.current !== c.id;

            if (isFromOther && !isMuted && isChatHiddenOrUnfocused) {
              const senderName =
                (c.lastSenderId && c.participantDetails?.[c.lastSenderId]?.displayName) ||
                'SUTRAA';
              const notifTitle = c.isGroup
                ? `${c.name || 'Group'} • ${senderName}`
                : senderName;
              const notifBody = c.lastMessage || 'Sent you a message';

              showPwaNotification(notifTitle, notifBody, c.id).catch(() => {});
            }
          }
        });
      }

      setChats(chatList);
    });

    return () => unsub();
  }, [currentUser]);

  // 3. Real-time Messages Listener + Auto Mark Read
  useEffect(() => {
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setShowChatSearch(false);
    setHighlightedMsgId(null);
    setExpandedInfoSection(null);
    setCallNotice('');

    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = 0;
    }

    if (!activeChat) {
      setMessages([]);
      return;
    }

    markChatAsRead(activeChat.id);

    const q = query(
      collection(db, 'chats', activeChat.id, 'messages'),
      orderBy('createdAt', 'asc')
    );

    const unsub = onSnapshot(q, (snapshot) => {
      const msgList: Message[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })) as Message[];
      setMessages(msgList);
      markChatAsRead(activeChat.id);
    });

    return () => unsub();
  }, [activeChat?.id, currentUser?.uid]);

  const openNewChatModal = (startAsGroup = false) => {
    setShowNewChatModal(true);
    setUsernameQuery('');
    setMatchedUser(null);
    setSearchError('');
    setSelectedUsers([]);
    setGroupName('');
    setIsCreatingGroup(startAsGroup);
  };

  const handleSearchUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = usernameQuery.trim();
    if (!trimmed || !currentUser) return;

    setIsSearching(true);
    setSearchError('');
    setMatchedUser(null);

    try {
      const usersRef = collection(db, 'users');

      let snap = await getDocs(query(usersRef, where('username', '==', trimmed)));
      if (snap.empty) {
        snap = await getDocs(query(usersRef, where('email', '==', trimmed)));
      }
      if (snap.empty) {
        snap = await getDocs(query(usersRef, where('displayName', '==', trimmed)));
      }

      if (snap.empty) {
        setSearchError('No user found with this exact username.');
      } else {
        const found = snap.docs[0].data() as AppUser;
        if (found.uid === currentUser.uid) {
          setSearchError("You can't message yourself.");
        } else {
          setMatchedUser(found);
        }
      }
    } catch {
      setSearchError('Error searching user. Please try again.');
    } finally {
      setIsSearching(false);
    }
  };

  const startDirectChat = async (targetUser: AppUser) => {
    if (!currentUser) return;

    const existing = chats.find(
      (c) => !c.isGroup && c.participants.includes(targetUser.uid)
    );
    if (existing) {
      setActiveChat(existing);
      setShowNewChatModal(false);
      return;
    }

    const newChatRef = await addDoc(collection(db, 'chats'), {
      isGroup: false,
      participants: [currentUser.uid, targetUser.uid],
      participantDetails: {
        [currentUser.uid]: {
          displayName: currentUser.displayName || 'Sutra User',
          photoURL: currentUser.photoURL || '',
          email: currentUser.email || '',
        },
        [targetUser.uid]: {
          displayName: targetUser.displayName || 'Sutra User',
          photoURL: targetUser.photoURL || '',
          email: targetUser.email || '',
        },
      },
      lastMessage: 'Started a conversation',
      lastSenderId: currentUser.uid,
      unreadCounts: {
        [currentUser.uid]: 0,
        [targetUser.uid]: 0,
      },
      updatedAt: serverTimestamp(),
      createdBy: currentUser.uid,
    });

    setActiveChat({
      id: newChatRef.id,
      isGroup: false,
      participants: [currentUser.uid, targetUser.uid],
      participantDetails: {
        [currentUser.uid]: { displayName: currentUser.displayName || 'You', photoURL: currentUser.photoURL || '' },
        [targetUser.uid]: { displayName: targetUser.displayName, photoURL: targetUser.photoURL || '' },
      },
    });
    setShowNewChatModal(false);
  };

  const createGroupChat = async () => {
    if (!currentUser || !groupName.trim() || selectedUsers.length === 0) return;

    const participantIds = [currentUser.uid, ...selectedUsers.map((u) => u.uid)];
    const participantDetails: Record<string, any> = {
      [currentUser.uid]: {
        displayName: currentUser.displayName || 'You',
        photoURL: currentUser.photoURL || '',
        email: currentUser.email || '',
      },
    };
    const unreadCounts: Record<string, number> = { [currentUser.uid]: 0 };

    selectedUsers.forEach((u) => {
      participantDetails[u.uid] = {
        displayName: u.displayName || 'User',
        photoURL: u.photoURL || '',
        email: u.email || '',
      };
      unreadCounts[u.uid] = 1;
    });

    const newGroupRef = await addDoc(collection(db, 'chats'), {
      name: groupName.trim(),
      isGroup: true,
      participants: participantIds,
      participantDetails,
      lastMessage: `${currentUser.displayName || 'Admin'} created group`,
      lastSenderId: currentUser.uid,
      unreadCounts,
      updatedAt: serverTimestamp(),
      createdBy: currentUser.uid,
    });

    setActiveChat({
      id: newGroupRef.id,
      name: groupName.trim(),
      isGroup: true,
      participants: participantIds,
      participantDetails,
      createdBy: currentUser.uid,
    });
    setShowNewChatModal(false);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !activeChat || !currentUser) return;

    const textToSend = newMessage.trim();
    setNewMessage('');
    setShowEmojiPicker(false);
    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    await addDoc(collection(db, 'chats', activeChat.id, 'messages'), {
      text: textToSend,
      senderId: currentUser.uid,
      senderName: currentUser.displayName || 'User',
      senderPhoto: currentUser.photoURL || '',
      createdAt: serverTimestamp(),
    });

    const updatePayload: Record<string, any> = {
      lastMessage: textToSend,
      lastSenderId: currentUser.uid,
      updatedAt: serverTimestamp(),
      [`unreadCounts.${currentUser.uid}`]: 0,
    };

    activeChat.participants.forEach((uid) => {
      if (uid !== currentUser.uid) {
        updatePayload[`unreadCounts.${uid}`] = increment(1);
      }
    });

    await updateDoc(doc(db, 'chats', activeChat.id), updatePayload);
  };

  const handleSendAttachment = async (payload: ChatAttachmentPayload) => {
    if (!activeChat || !currentUser) return;

    messagesContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    await addDoc(collection(db, 'chats', activeChat.id, 'messages'), {
      text: '',
      fileUrl: payload.fileUrl,
      fileName: payload.fileName,
      fileType: payload.fileType,
      fileSize: payload.fileSize,
      senderId: currentUser.uid,
      senderName: currentUser.displayName || 'User',
      senderPhoto: currentUser.photoURL || '',
      createdAt: serverTimestamp(),
    });

    const summaryLabel =
      payload.fileType === 'image' ? '📷 Photo' : `📎 ${payload.fileName}`;

    const updatePayload: Record<string, any> = {
      lastMessage: summaryLabel,
      lastSenderId: currentUser.uid,
      updatedAt: serverTimestamp(),
      [`unreadCounts.${currentUser.uid}`]: 0,
    };

    activeChat.participants.forEach((uid) => {
      if (uid !== currentUser.uid) {
        updatePayload[`unreadCounts.${uid}`] = increment(1);
      }
    });

    await updateDoc(doc(db, 'chats', activeChat.id), updatePayload);
  };

  const handleTogglePinMessage = async (msg: Message) => {
    if (!activeChat) return;
    try {
      await updateDoc(doc(db, 'chats', activeChat.id, 'messages', msg.id), {
        pinned: !msg.pinned,
      });
    } catch (err) {
      console.error('Failed to pin message:', err);
    }
  };

  const handleClearChatHistory = async () => {
    if (!activeChat || isClearingChat) return;
    setIsClearingChat(true);
    try {
      const snap = await getDocs(collection(db, 'chats', activeChat.id, 'messages'));
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();

      await updateDoc(doc(db, 'chats', activeChat.id), {
        lastMessage: 'Chat history cleared',
        updatedAt: serverTimestamp(),
      });
      setExpandedInfoSection(null);
    } catch (err) {
      console.error('Failed to clear chat:', err);
    } finally {
      setIsClearingChat(false);
    }
  };

  const handleStartCall = (type: 'audio' | 'video') => {
    if (!activeChat || !currentUser) return;
    if (activeChat.isGroup) {
      setCallNotice('1-on-1 calls are supported directly. Open a direct chat to place a call.');
      setTimeout(() => setCallNotice(''), 4000);
      return;
    }

    const otherUid = activeChat.participants.find((id) => id !== currentUser.uid);
    if (!otherUid) return;

    const details = activeChat.participantDetails?.[otherUid];
    setOutgoingCall({
      type,
      peer: {
        uid: otherUid,
        displayName: details?.displayName || getChatName(activeChat),
        photoURL: details?.photoURL || '',
      },
    });
  };

  const getChatName = (chat: ChatRoom) => {
    if (chat.isGroup) return chat.name || 'Unnamed Group';
    const otherUid = chat.participants.find((id) => id !== currentUser?.uid);
    return (otherUid && chat.participantDetails?.[otherUid]?.displayName) || 'Direct Chat';
  };

  const getChatAvatar = (chat: ChatRoom) => {
    if (chat.isGroup) return null;
    const otherUid = chat.participants.find((id) => id !== currentUser?.uid);
    return (otherUid && chat.participantDetails?.[otherUid]?.photoURL) || null;
  };

  const getUnreadCount = (chat: ChatRoom) => {
    if (!currentUser || activeChat?.id === chat.id) return 0;
    return chat.unreadCounts?.[currentUser.uid] || 0;
  };

  const totalUnreadChats = chats.filter((c) => getUnreadCount(c) > 0).length;

  const formatBubbleTime = (date: Date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  // Optimistic chronological sort so pending serverTimestamp() keeps chat anchored at top
  const filteredChats = useMemo(() => {
    const nowMs = Date.now();
    return [...chats]
      .sort((a, b) => {
        const timeA = a.updatedAt?.seconds ? a.updatedAt.seconds * 1000 : nowMs;
        const timeB = b.updatedAt?.seconds ? b.updatedAt.seconds * 1000 : nowMs;
        return timeB - timeA;
      })
      .filter((chat) => {
        const nameMatch = getChatName(chat).toLowerCase().includes(searchQuery.toLowerCase());
        if (activeFilter === 'Groups') return nameMatch && chat.isGroup;
        if (activeFilter === 'Unread') return nameMatch && getUnreadCount(chat) > 0;
        if (activeFilter === 'Pinned') return nameMatch && Boolean(chat.isPinned);
        return nameMatch;
      });
  }, [chats, searchQuery, activeFilter, currentUser?.uid, activeChat?.id]);

  const sharedImages = messages.filter((m) => !m.deleted && m.fileType === 'image' && m.fileUrl);
  const sharedDocs = messages.filter((m) => !m.deleted && m.fileType === 'document' && m.fileUrl);
  const pinnedMessages = messages.filter((m) => !m.deleted && m.pinned);
  const isCurrentChatMuted = activeChat ? Boolean(mutedChatIds[activeChat.id]) : false;

  return (
    <div
      ref={containerRef}
      className="h-full w-full max-w-full min-h-0 bg-[#040B0A] text-gray-100 flex overflow-hidden font-sans relative"
    >
      {/* Real-Time Voice & Video Call Modal + Incoming Call Listener */}
      <CallModal
        currentUser={
          currentUser
            ? {
                uid: currentUser.uid,
                displayName: currentUser.displayName || 'SUTRAA User',
                photoURL: currentUser.photoURL || '',
              }
            : null
        }
        outgoingCall={outgoingCall}
        onCloseCall={() => setOutgoingCall(null)}
      />

      {/* Fullscreen Image Preview Modal */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X size={20} />
          </button>
          <img
            src={previewImageUrl}
            alt="Preview"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-[92vw] rounded-2xl object-contain border border-white/10 shadow-2xl"
          />
        </div>
      )}

      {/* 1. RESIZABLE CHATS SIDEBAR */}
      <section
        style={{ '--chat-list-w': `${chatListWidth}px` } as CSSProperties}
        className={`w-full md:w-[275px] lg:w-[var(--chat-list-w)] max-w-full h-full min-h-0 bg-[#07110E] border-r border-white/10 flex-col shrink-0 overflow-hidden relative select-none ${
          activeChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-2 shrink-0">
          <h1 className="text-xl font-bold tracking-tight text-white truncate">Chats</h1>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => openNewChatModal(false)}
              title="New Chat / Group"
              className="p-2 rounded-full hover:bg-white/10 hover:text-[#00FF85] text-gray-300 transition"
            >
              <Plus size={19} />
            </button>
            <button
              onClick={() => openNewChatModal(true)}
              title="Create Group"
              className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition"
            >
              <MoreVertical size={18} />
            </button>
          </div>
        </div>

        {/* Mobile PWA Notification Opt-In Banner */}
        {notifPermission === 'default' && !dismissedNotifBanner && (
          <div className="mx-3 mb-2.5 px-3 py-2 rounded-xl bg-[#0D261E] border border-[#00FF85]/30 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <BellRing size={15} className="text-[#00FF85] shrink-0" />
              <span className="text-[11px] text-gray-200 leading-tight truncate">
                Turn on phone notifications
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleEnableNotifications}
                className="px-2.5 py-1 rounded-full bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-[11px] font-bold transition"
              >
                Enable
              </button>
              <button
                type="button"
                onClick={() => setDismissedNotifBanner(true)}
                className="p-1 text-gray-400 hover:text-white"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <div className="px-3 pb-2.5 shrink-0">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search or start a new chat"
              className="w-full bg-[#0C1B17] text-[13px] text-gray-200 placeholder-gray-500 pl-10 pr-4 py-2 rounded-xl border border-white/[0.07] focus:outline-none focus:border-[#00FF85]/45 transition"
            />
          </div>
        </div>

        <div className="px-3 pb-2.5 flex items-center gap-1.5 flex-wrap shrink-0 border-b border-white/[0.06]">
          {(['All', 'Unread', 'Groups', 'Pinned'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveFilter(tab)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition flex items-center gap-1.5 ${
                activeFilter === tab
                  ? 'bg-[#00FF85]/20 text-[#00FF85] border border-[#00FF85]/35'
                  : 'bg-[#0C1B17] text-gray-400 hover:bg-white/10 hover:text-gray-200 border border-transparent'
              }`}
            >
              <span>{tab}</span>
              {tab === 'Unread' && totalUnreadChats > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-[#00FF85] text-[#040B0A]">
                  {totalUnreadChats}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-1.5 px-2 space-y-1 ${slimScrollbar}`}>
          {filteredChats.length === 0 ? (
            <div className="text-center py-14 px-4">
              <p className="text-sm text-gray-500 mb-4">
                {activeFilter === 'Unread' ? 'No unread messages.' : 'No chats yet.'}
              </p>
              {activeFilter !== 'Unread' && (
                <button
                  onClick={() => openNewChatModal(false)}
                  className="text-xs bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] px-4 py-2 rounded-full font-bold transition"
                >
                  + Start a New Chat
                </button>
              )}
            </div>
          ) : (
            filteredChats.map((chat) => {
              const isSelected = activeChat?.id === chat.id;
              const name = getChatName(chat);
              const avatar = getChatAvatar(chat);
              const unread = getUnreadCount(chat);
              const isLastFromMe = chat.lastSenderId === currentUser?.uid;

              return (
                <div
                  key={chat.id}
                  onClick={() => {
                    setActiveChat(chat);
                    if (unread > 0) markChatAsRead(chat.id);
                  }}
                  className={`flex items-center gap-3 pl-3 pr-4 py-2.5 rounded-xl cursor-pointer transition ${
                    isSelected
                      ? 'bg-[#0F261E] border border-[#00FF85]/20'
                      : 'border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="relative shrink-0">
                    {chat.isGroup ? (
                      <div className="w-11 h-11 rounded-full bg-[#00FF85]/15 border border-[#00FF85]/25 flex items-center justify-center text-[#00FF85]">
                        <Users size={19} />
                      </div>
                    ) : avatar && !brokenAvatars[chat.id] ? (
                      <img
                        src={avatar}
                        alt={name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenAvatars((prev) => ({ ...prev, [chat.id]: true }))
                        }
                        className="w-11 h-11 rounded-full object-cover border border-white/10"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-[#0F2E22] border border-[#00FF85]/20 text-[#00FF85] flex items-center justify-center font-bold text-sm">
                        {name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-[#00FF85] border-2 border-[#07110E] rounded-full" />
                  </div>

                  <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex justify-between items-center gap-2 mb-0.5">
                      <h3
                        className={`text-[14.5px] leading-snug truncate ${
                          unread > 0 ? 'font-bold text-white' : 'font-medium text-gray-100'
                        }`}
                      >
                        {name}
                      </h3>
                      <span
                        className={`text-[11px] tabular-nums shrink-0 ${
                          unread > 0 ? 'text-[#00FF85] font-semibold' : 'text-gray-400'
                        }`}
                      >
                        {formatWhatsAppSidebarDate(chat.updatedAt)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        {isLastFromMe && unread === 0 && (
                          <CheckCheck size={14} className="text-[#00FF85] shrink-0" />
                        )}
                        <p
                          className={`text-[12.5px] truncate ${
                            unread > 0 ? 'text-gray-100 font-medium' : 'text-gray-400'
                          }`}
                        >
                          {chat.lastMessage || 'Say hi!'}
                        </p>
                      </div>
                      {unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00FF85] text-[#040B0A] text-[11px] font-bold flex items-center justify-center shrink-0">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Drag Resize Handle (lg+ only so 768px tablet never crowds) */}
        <div
          onMouseDown={startResizing}
          title="Drag to resize"
          className="hidden lg:block absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-[#00FF85]/50 active:bg-[#00FF85] transition-colors z-20"
        />
      </section>

      {/* 2. CHAT WINDOW */}
      <main
        className={`flex-1 flex-col bg-[#050C0A] relative min-w-0 h-full overflow-hidden ${
          activeChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {activeChat ? (
          <>
            <header className="h-[60px] px-2.5 sm:px-5 border-b border-white/10 bg-[#07110E] flex items-center justify-between gap-2 shrink-0 z-10">
              <div
                onClick={() => setShowRightPanel(!showRightPanel)}
                className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 cursor-pointer"
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveChat(null);
                  }}
                  className="md:hidden p-1.5 rounded-full text-gray-400 hover:bg-white/10 hover:text-white transition shrink-0"
                >
                  <ArrowLeft size={20} />
                </button>

                {activeChat.isGroup ? (
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#00FF85]/15 flex items-center justify-center text-[#00FF85] shrink-0">
                    <Users size={18} />
                  </div>
                ) : getChatAvatar(activeChat) && !brokenAvatars[`header_${activeChat.id}`] ? (
                  <img
                    src={getChatAvatar(activeChat)!}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenAvatars((prev) => ({
                        ...prev,
                        [`header_${activeChat.id}`]: true,
                      }))
                    }
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#0F2E22] text-[#00FF85] flex items-center justify-center font-bold text-sm shrink-0">
                    {getChatName(activeChat).charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <h2 className="text-[14.5px] sm:text-[15px] font-semibold text-white leading-tight truncate">
                    {getChatName(activeChat)}
                  </h2>
                  <p className="text-[11.5px] text-[#00FF85]/80 leading-tight mt-0.5 truncate">
                    {activeChat.isGroup ? `${activeChat.participants.length} members` : 'online'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-0.5 sm:gap-1 text-gray-400 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  title="Video Call"
                  className="p-1.5 sm:p-2 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition"
                >
                  <Video size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('audio')}
                  title="Voice Call"
                  className="p-1.5 sm:p-2 rounded-full hover:bg-white/10 hover:text-[#00FF85] transition"
                >
                  <Phone size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowChatSearch((prev) => !prev)}
                  title="Search in Chat"
                  className={`p-1.5 sm:p-2 rounded-full transition ${
                    showChatSearch
                      ? 'bg-[#00FF85]/15 text-[#00FF85]'
                      : 'hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Search size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowRightPanel(!showRightPanel)}
                  title="Chat Info"
                  className={`p-1.5 sm:p-2 rounded-full transition ${
                    showRightPanel
                      ? 'bg-[#00FF85]/15 text-[#00FF85]'
                      : 'hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Info size={17} />
                </button>
              </div>
            </header>

            <ChatSearchBar
              isOpen={showChatSearch}
              messages={messages}
              onClose={() => setShowChatSearch(false)}
              onHighlightMessage={setHighlightedMsgId}
            />

            {callNotice && (
              <div className="px-4 py-2 bg-[#0F241D] border-b border-[#00FF85]/30 text-xs text-[#00FF85] flex items-center justify-between gap-2 shrink-0">
                <span className="truncate">{callNotice}</span>
                <button type="button" onClick={() => setCallNotice('')} className="shrink-0">
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Native Bottom-Anchored Messages Area */}
            <div
              ref={messagesContainerRef}
              style={{
                backgroundImage:
                  'radial-gradient(rgba(0, 255, 133, 0.04) 1px, transparent 1px)',
                backgroundSize: '22px 22px',
              }}
              className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col-reverse ${slimScrollbar}`}
            >
              <div className="px-3.5 sm:px-8 lg:px-12 py-4 flex flex-col min-w-0">
                {messages.map((msg, idx) => {
                  const isMe = msg.senderId === currentUser?.uid;
                  const msgDate = toDateObj(msg.createdAt);
                  const currentDateKey = getLocalDateKey(msgDate);

                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const prevDateKey = prevMsg ? getLocalDateKey(toDateObj(prevMsg.createdAt)) : null;
                  const isNewDay = currentDateKey !== prevDateKey;
                  const dateDividerLabel = isNewDay ? formatWhatsAppDateDivider(msgDate) : null;

                  const isSameSenderAsPrev = !isNewDay && prevMsg?.senderId === msg.senderId;
                  const isHighlighted = highlightedMsgId === msg.id;

                  return (
                    <div key={msg.id} className="flex flex-col min-w-0">
                      {dateDividerLabel && (
                        <div className={`${idx === 0 ? 'mb-3' : 'my-3.5'} flex justify-center`}>
                          <span className="px-3 py-1 rounded-lg bg-[#0B1915] text-[11px] font-medium text-gray-300 border border-white/10 shadow-sm">
                            {dateDividerLabel}
                          </span>
                        </div>
                      )}

                      <div
                        id={`msg-${msg.id}`}
                        className={`group flex items-center gap-1.5 min-w-0 ${
                          isMe ? 'justify-end' : 'justify-start'
                        } ${isSameSenderAsPrev ? 'mt-1' : 'mt-2.5'}`}
                      >
                        {isMe && !msg.deleted && (
                          <button
                            type="button"
                            onClick={() => handleTogglePinMessage(msg)}
                            title={msg.pinned ? 'Unpin message' : 'Pin message'}
                            className={`hidden sm:inline-flex opacity-0 group-hover:opacity-100 p-1 rounded-full transition shrink-0 ${
                              msg.pinned
                                ? 'opacity-100 text-[#00FF85]'
                                : 'text-gray-500 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            <Pin size={12} />
                          </button>
                        )}

                        <div
                          className={`relative max-w-[85%] sm:max-w-[68%] min-w-0 px-3 py-2 shadow-sm transition-all ${
                            isMe
                              ? `bg-[#0B3B2A] text-gray-100 rounded-xl ${
                                  !isSameSenderAsPrev ? 'rounded-tr-none' : ''
                                }`
                              : `bg-[#101F1B] text-gray-100 rounded-xl border border-white/[0.04] ${
                                  !isSameSenderAsPrev ? 'rounded-tl-none' : ''
                                }`
                          } ${isHighlighted ? 'ring-2 ring-[#00FF85]' : ''}`}
                        >
                          {!isMe && activeChat.isGroup && !isSameSenderAsPrev && (
                            <p className="text-[11px] font-semibold text-[#00FF85] mb-0.5 truncate">
                              {msg.senderName}
                            </p>
                          )}

                          {msg.deleted ? (
                            <span className="text-xs italic text-gray-400">
                              This message was deleted
                            </span>
                          ) : (
                            <>
                              {msg.fileType === 'image' && msg.fileUrl && (
                                <div className="mb-1.5 pt-0.5">
                                  <img
                                    src={msg.fileUrl}
                                    alt={msg.fileName || 'Shared photo'}
                                    onClick={() => setPreviewImageUrl(msg.fileUrl!)}
                                    className="max-h-60 max-w-full w-auto rounded-lg object-cover cursor-pointer border border-white/10 hover:opacity-95"
                                  />
                                </div>
                              )}

                              {msg.fileType === 'document' && msg.fileUrl && (
                                <a
                                  href={msg.fileUrl}
                                  download={msg.fileName || 'document'}
                                  className="flex items-center gap-2.5 p-2 mb-1 rounded-lg bg-black/25 border border-white/10 hover:border-[#00FF85]/40 transition min-w-0"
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
                                {msg.text && (
                                  <span className="text-[14px] leading-[1.38] [overflow-wrap:anywhere] whitespace-pre-wrap min-w-0">
                                    {msg.text}
                                  </span>
                                )}
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] tabular-nums ml-auto pt-1 shrink-0 select-none ${
                                    isMe ? 'text-[#86efac]/75' : 'text-gray-400/80'
                                  }`}
                                >
                                  {msg.pinned && <Pin size={10} className="text-[#00FF85]" />}
                                  {formatBubbleTime(msgDate)}
                                  {isMe && <CheckCheck size={13} className="text-[#00FF85]" />}
                                </span>
                              </div>
                            </>
                          )}
                        </div>

                        {!isMe && !msg.deleted && (
                          <button
                            type="button"
                            onClick={() => handleTogglePinMessage(msg)}
                            title={msg.pinned ? 'Unpin message' : 'Pin message'}
                            className={`hidden sm:inline-flex opacity-0 group-hover:opacity-100 p-1 rounded-full transition shrink-0 ${
                              msg.pinned
                                ? 'opacity-100 text-[#00FF85]'
                                : 'text-gray-500 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            <Pin size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Input Footer with Emoji Picker & Attachment Popover */}
            <div className="relative shrink-0 pb-[env(safe-area-inset-bottom)]">
              <EmojiPickerPopover
                isOpen={showEmojiPicker}
                onClose={() => setShowEmojiPicker(false)}
                onSelect={(emoji) => {
                  setNewMessage((prev) => prev + emoji);
                  messageInputRef.current?.focus();
                }}
              />

              <AttachmentMenu
                isOpen={showAttachMenu}
                onClose={() => setShowAttachMenu(false)}
                onAttach={handleSendAttachment}
              />

              <form
                onSubmit={handleSendMessage}
                className="px-2.5 sm:px-4 py-2 sm:py-2.5 bg-[#07110E] border-t border-white/10"
              >
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker((prev) => !prev);
                      setShowAttachMenu(false);
                    }}
                    title="Insert Emoji"
                    className={`p-2 rounded-full transition shrink-0 ${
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
                    className={`p-2 rounded-full transition shrink-0 ${
                      showAttachMenu
                        ? 'bg-[#00FF85]/15 text-[#00FF85]'
                        : 'text-gray-400 hover:bg-white/5 hover:text-[#00FF85]'
                    }`}
                  >
                    <Paperclip size={19} />
                  </button>

                  <input
                    ref={messageInputRef}
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type a message"
                    className="flex-1 bg-[#0C1B17] text-sm text-white placeholder-gray-500 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-full border border-white/10 focus:outline-none focus:border-[#00FF85]/45 transition min-w-0"
                  />

                  <button
                    type="submit"
                    disabled={!newMessage.trim()}
                    className="p-2.5 rounded-full bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] flex items-center justify-center transition shrink-0"
                  >
                    <Send size={17} />
                  </button>
                </div>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 relative overflow-hidden">
            <div className="w-16 h-16 rounded-2xl bg-[#00FF85]/10 border border-[#00FF85]/20 flex items-center justify-center mb-4">
              <MessageSquare size={30} className="text-[#00FF85]" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1.5">Sutraa Web</h2>
            <p className="text-sm text-gray-400 max-w-sm mb-6">
              Send and receive real-time private messages seamlessly. Select a chat or start a new one.
            </p>
            <button
              onClick={() => openNewChatModal(false)}
              className="px-5 py-2.5 rounded-full bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-sm font-bold transition"
            >
              + New Conversation
            </button>
          </div>
        )}
      </main>

      {/* 3. ADAPTIVE RIGHT INFO PANEL */}
      {activeChat && showRightPanel && (
        <>
          <div
            onClick={() => setShowRightPanel(false)}
            className="fixed inset-0 bg-black/60 z-30 xl:hidden"
          />
          <aside
            className={`fixed xl:static inset-y-0 right-0 z-40 w-[min(88vw,300px)] xl:w-[300px] h-full min-h-0 bg-[#07110E] border-l border-white/10 flex flex-col overflow-y-auto overflow-x-hidden shrink-0 shadow-2xl xl:shadow-none ${slimScrollbar}`}
          >
            <div className="h-[60px] px-4 border-b border-white/10 flex items-center justify-between shrink-0">
              <span className="text-sm font-semibold text-gray-200 truncate">
                {activeChat.isGroup ? 'Group info' : 'Contact info'}
              </span>
              <button
                onClick={() => setShowRightPanel(false)}
                className="p-1.5 rounded-full text-gray-400 hover:bg-white/10 hover:text-white shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-6 py-6 flex flex-col items-center text-center border-b border-white/10">
              {activeChat.isGroup ? (
                <div className="w-20 h-20 rounded-full bg-[#00FF85]/15 border border-[#00FF85]/30 flex items-center justify-center text-[#00FF85] mb-3">
                  <Users size={32} />
                </div>
              ) : getChatAvatar(activeChat) && !brokenAvatars[`panel_${activeChat.id}`] ? (
                <img
                  src={getChatAvatar(activeChat)!}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setBrokenAvatars((prev) => ({
                      ...prev,
                      [`panel_${activeChat.id}`]: true,
                    }))
                  }
                  className="w-20 h-20 rounded-full object-cover mb-3"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-[#0F2E22] border border-[#00FF85]/30 text-[#00FF85] flex items-center justify-center text-2xl font-bold mb-3">
                  {getChatName(activeChat).charAt(0).toUpperCase()}
                </div>
              )}
              <h3 className="text-base font-bold text-white max-w-full truncate">
                {getChatName(activeChat)}
              </h3>
              <p className="text-xs text-[#00FF85]/80 mt-0.5">
                {activeChat.isGroup ? `${activeChat.participants.length} members` : 'Online'}
              </p>

              <div className="grid grid-cols-4 gap-2 w-full mt-5">
                <button
                  type="button"
                  onClick={() => openNewChatModal(activeChat.isGroup)}
                  className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl bg-[#0C1B17] hover:bg-[#00FF85]/10 hover:text-[#00FF85] transition text-gray-300"
                >
                  <UserPlus size={16} />
                  <span className="text-[10px] text-gray-400">New</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('audio')}
                  className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl bg-[#0C1B17] hover:bg-[#00FF85]/10 hover:text-[#00FF85] transition text-gray-300"
                >
                  <Phone size={16} />
                  <span className="text-[10px] text-gray-400">Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl bg-[#0C1B17] hover:bg-[#00FF85]/10 hover:text-[#00FF85] transition text-gray-300"
                >
                  <Video size={16} />
                  <span className="text-[10px] text-gray-400">Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowRightPanel(false);
                    setShowChatSearch(true);
                  }}
                  className="flex flex-col items-center justify-center gap-1 py-2 rounded-xl bg-[#0C1B17] hover:bg-[#00FF85]/10 hover:text-[#00FF85] transition text-gray-300"
                >
                  <Search size={16} />
                  <span className="text-[10px] text-gray-400">Search</span>
                </button>
              </div>
            </div>

            <div className="p-3 space-y-1 border-b border-white/10">
              <button
                type="button"
                onClick={() =>
                  setExpandedInfoSection((prev) => (prev === 'media' ? null : 'media'))
                }
                className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ImageIcon size={16} className="text-[#00FF85]/80 shrink-0" />
                  <span className="truncate">Media & photos</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
                  <span>{sharedImages.length}</span>
                  <ChevronRight
                    size={15}
                    className={`transition-transform ${expandedInfoSection === 'media' ? 'rotate-90 text-[#00FF85]' : ''}`}
                  />
                </div>
              </button>
              {expandedInfoSection === 'media' && (
                <div className="px-2.5 pb-2">
                  {sharedImages.length === 0 ? (
                    <p className="text-xs text-gray-500 py-2">No photos shared yet.</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {sharedImages.map((img) => (
                        <img
                          key={img.id}
                          src={img.fileUrl}
                          alt={img.fileName || 'Media'}
                          onClick={() => setPreviewImageUrl(img.fileUrl!)}
                          className="aspect-square rounded-lg object-cover cursor-pointer border border-white/10 hover:border-[#00FF85]"
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  setExpandedInfoSection((prev) => (prev === 'pinned' ? null : 'pinned'))
                }
                className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Pin size={16} className="text-[#00FF85]/80 shrink-0" />
                  <span className="truncate">Pinned messages</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
                  <span>{pinnedMessages.length}</span>
                  <ChevronRight
                    size={15}
                    className={`transition-transform ${expandedInfoSection === 'pinned' ? 'rotate-90 text-[#00FF85]' : ''}`}
                  />
                </div>
              </button>
              {expandedInfoSection === 'pinned' && (
                <div className="px-2.5 pb-2 space-y-1.5">
                  {pinnedMessages.length === 0 ? (
                    <p className="text-xs text-gray-500 py-1">Hover a message and click Pin.</p>
                  ) : (
                    pinnedMessages.map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setHighlightedMsgId(pm.id);
                          document.getElementById(`msg-${pm.id}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }}
                        className="w-full text-left p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200 truncate"
                      >
                        📌 {pm.text || pm.fileName || 'Attachment'}
                      </button>
                    ))
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  setExpandedInfoSection((prev) => (prev === 'docs' ? null : 'docs'))
                }
                className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText size={16} className="text-[#00FF85]/80 shrink-0" />
                  <span className="truncate">Shared documents</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
                  <span>{sharedDocs.length}</span>
                  <ChevronRight
                    size={15}
                    className={`transition-transform ${expandedInfoSection === 'docs' ? 'rotate-90 text-[#00FF85]' : ''}`}
                  />
                </div>
              </button>
              {expandedInfoSection === 'docs' && (
                <div className="px-2.5 pb-2 space-y-1.5">
                  {sharedDocs.length === 0 ? (
                    <p className="text-xs text-gray-500 py-1">No documents shared yet.</p>
                  ) : (
                    sharedDocs.map((docItem) => (
                      <a
                        key={docItem.id}
                        href={docItem.fileUrl}
                        download={docItem.fileName || 'document'}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200 min-w-0"
                      >
                        <span className="truncate">{docItem.fileName || 'Document'}</span>
                        <Download size={13} className="text-[#00FF85] shrink-0" />
                      </a>
                    ))
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  setExpandedInfoSection((prev) => (prev === 'settings' ? null : 'settings'))
                }
                className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Settings size={16} className="text-[#00FF85]/80 shrink-0" />
                  <span className="truncate">
                    {activeChat.isGroup ? 'Group settings' : 'Chat settings'}
                  </span>
                </div>
                <ChevronRight
                  size={15}
                  className={`text-gray-500 transition-transform shrink-0 ${
                    expandedInfoSection === 'settings' ? 'rotate-90 text-[#00FF85]' : ''
                  }`}
                />
              </button>
              {expandedInfoSection === 'settings' && (
                <div className="px-2.5 pb-2 space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setMutedChatIds((prev) => ({
                        ...prev,
                        [activeChat.id]: !prev[activeChat.id],
                      }))
                    }
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200"
                  >
                    {isCurrentChatMuted ? (
                      <>
                        <Bell size={14} className="text-[#00FF85] shrink-0" />
                        <span className="truncate">Unmute Notifications</span>
                      </>
                    ) : (
                      <>
                        <BellOff size={14} className="text-gray-400 shrink-0" />
                        <span className="truncate">Mute Notifications</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isClearingChat}
                    onClick={handleClearChatHistory}
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-xs text-red-400 disabled:opacity-50"
                  >
                    <Trash2 size={14} className="shrink-0" />
                    <span className="truncate">
                      {isClearingChat ? 'Clearing...' : 'Clear Chat History'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                  Members ({activeChat.participants.length})
                </span>
                <Search size={14} className="text-gray-500" />
              </div>

              <div className="space-y-3">
                {activeChat.participants.map((uid) => {
                  const detail = activeChat.participantDetails?.[uid];
                  const isYou = uid === currentUser?.uid;
                  const isAdmin = uid === activeChat.createdBy;
                  return (
                    <div key={uid} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#0F2E22] text-[#00FF85] flex items-center justify-center text-xs font-bold shrink-0">
                          {(detail?.displayName || 'U').charAt(0).toUpperCase()}
                        </div>
                        <span className="text-sm text-gray-200 truncate">
                          {detail?.displayName || 'User'} {isYou && '(You)'}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] shrink-0 ${
                          isAdmin ? 'text-[#00FF85] font-medium' : 'text-gray-500'
                        }`}
                      >
                        {isAdmin ? 'Admin' : 'Member'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </>
      )}

      {/* VIEWPORT-SAFE NEW CHAT / GROUP MODAL */}
      {showNewChatModal && (
        <div
          onClick={() => setShowNewChatModal(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0A1512] border border-white/10 rounded-2xl w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-white">
                {isCreatingGroup ? 'Create New Group' : 'Start New Chat'}
              </h3>
              <button
                onClick={() => setShowNewChatModal(false)}
                className="text-gray-400 hover:text-white shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex gap-2 mb-4">
              <button
                type="button"
                onClick={() => {
                  setIsCreatingGroup(false);
                  setMatchedUser(null);
                  setSearchError('');
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                  !isCreatingGroup
                    ? 'bg-[#00FF85] text-[#040B0A]'
                    : 'bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                Direct Message
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingGroup(true);
                  setMatchedUser(null);
                  setSearchError('');
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                  isCreatingGroup
                    ? 'bg-[#00FF85] text-[#040B0A]'
                    : 'bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                Create Group
              </button>
            </div>

            {isCreatingGroup && (
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group Name (e.g., Team NEXORA)"
                className="w-full mb-3 bg-[#050C0A] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
              />
            )}

            <form onSubmit={handleSearchUser} className="flex gap-2 mb-4 min-w-0">
              <input
                type="text"
                value={usernameQuery}
                onChange={(e) => setUsernameQuery(e.target.value)}
                placeholder="Enter exact username or email..."
                className="flex-1 min-w-0 bg-[#050C0A] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
              />
              <button
                type="submit"
                disabled={isSearching || !usernameQuery.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-xs font-bold transition shrink-0"
              >
                {isSearching ? '...' : 'Find'}
              </button>
            </form>

            {searchError && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2 mb-4">
                {searchError}
              </p>
            )}

            {matchedUser && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0E241C] border border-[#00FF85]/35 mb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#0F2E22] border border-[#00FF85]/30 text-[#00FF85] flex items-center justify-center font-bold text-sm shrink-0">
                    {matchedUser.displayName?.charAt(0).toUpperCase() || 'U'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {matchedUser.displayName || 'Sutra User'}
                    </p>
                    <p className="text-xs text-gray-400 truncate">{matchedUser.email}</p>
                  </div>
                </div>

                {!isCreatingGroup ? (
                  <button
                    type="button"
                    onClick={() => startDirectChat(matchedUser)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold transition shrink-0"
                  >
                    Message
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedUsers.some((s) => s.uid === matchedUser.uid)) {
                        setSelectedUsers((prev) => [...prev, matchedUser]);
                      }
                      setMatchedUser(null);
                      setUsernameQuery('');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold transition shrink-0"
                  >
                    + Add
                  </button>
                )}
              </div>
            )}

            {isCreatingGroup && selectedUsers.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {selectedUsers.map((u) => (
                  <span
                    key={u.uid}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00FF85]/15 border border-[#00FF85]/30 text-xs text-[#00FF85] max-w-full"
                  >
                    <span className="truncate">{u.displayName || u.email}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedUsers((prev) => prev.filter((item) => item.uid !== u.uid))
                      }
                      className="hover:text-white shrink-0"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {isCreatingGroup && (
              <button
                type="button"
                onClick={createGroupChat}
                disabled={!groupName.trim() || selectedUsers.length === 0}
                className="w-full py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-sm font-bold transition"
              >
                Create Group ({selectedUsers.length} selected)
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}