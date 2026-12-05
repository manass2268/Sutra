import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  writeBatch,
} from 'firebase/firestore';
import { AlertCircle, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useUsersPresence } from '../../hooks/useUserPresence';
import { useBrowserAlerts } from '../../hooks/useBrowserAlerts';
import {
  markChatAsRead,
  markChatAsDelivered,
  setChatTypingStatus,
  startDirectChat,
  createGroupChat,
  sendTextMessage,
  toggleMessageReaction,
  deleteMessageForMe,
  deleteMessageForEveryone,
} from '../../services/chatService';
import type { AppUser, ChatRoom, Message, ReplyPreview } from '../../types/chat';
import ChatListSidebar from '../../components/chat/ChatListSidebar';
import ChatWindow from '../../components/chat/ChatWindow';
import ChatInfoPanel from '../../components/chat/ChatInfoPanel';
import NewChatModal from '../../components/chat/NewChatModal';

export default function ChatsPage({ defaultFilter = 'All' }: { defaultFilter?: 'All' | 'Groups' }) {
  const { user: currentUser } = useAuth();
  const location = useLocation();

  const [chats, setChats] = useState<ChatRoom[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [myReadReceipts, setMyReadReceipts] = useState(true);
  const [myGhostMode, setMyGhostMode] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [restrictionNotice, setRestrictionNotice] = useState<string | null>(null);
  const [showRightPanel, setShowRightPanel] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );

  const prevUnreadTotalRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myGhostModeRef = useRef(false);
  const deliveredAckedIdsRef = useRef<Set<string>>(new Set());
  const prevIsXlRef = useRef(typeof window !== 'undefined' ? window.innerWidth >= 1280 : false);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;

  useEffect(() => {
    const handleResize = () => {
      const isXl = window.innerWidth >= 1280;
      if (prevIsXlRef.current && !isXl) setShowRightPanel(false);
      prevIsXlRef.current = isXl;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const showRestrictionToast = (msg: string) => {
    setRestrictionNotice(msg);
    if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
    noticeTimeoutRef.current = setTimeout(() => setRestrictionNotice(null), 4000);
  };

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  // User privacy & ghost mode settings listener
  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(doc(db, 'users', currentUser.uid), (snap) => {
      if (!snap.exists()) {
        setMyGhostMode(false);
        myGhostModeRef.current = false;
        setMyReadReceipts(true);
        return;
      }
      const data = snap.data();
      const ghost = data.ghostMode === true;
      setMyGhostMode(ghost);
      myGhostModeRef.current = ghost;
      setMyReadReceipts(
        ghost ? false : typeof data.readReceipts === 'boolean' ? data.readReceipts : true
      );
    });
    return () => unsub();
  }, [currentUser]);

  const totalUnreadMessages = useMemo(() => {
    if (!currentUser) return 0;
    return chats.reduce((sum, chat) => {
      if (chat.id === activeChatId && document.visibilityState === 'visible') return sum;
      return sum + (chat.unreadCounts?.[currentUser.uid] || 0);
    }, 0);
  }, [chats, currentUser, activeChatId]);

  const { permission, requestPermission, triggerIncomingAlert } = useBrowserAlerts(
    totalUnreadMessages,
    currentUser?.uid
  );

  const { allOtherUserIds, fallbackTimestamps } = useMemo(() => {
    const ids = new Set<string>();
    const fallbacks: Record<string, any> = {};

    chats.forEach((c) => {
      c.participants.forEach((uid) => {
        if (uid !== currentUser?.uid) {
          ids.add(uid);
          if (!c.isGroup && c.updatedAt && (!fallbacks[uid] || c.lastSenderId === uid)) {
            fallbacks[uid] = c.updatedAt;
          }
        }
      });
    });

    return { allOtherUserIds: Array.from(ids), fallbackTimestamps: fallbacks };
  }, [chats, currentUser?.uid]);

  const presenceMap = useUsersPresence(allOtherUserIds, fallbackTimestamps);

  // Real-time chats listener + deduplicated delivery acks + PWA alerts
  useEffect(() => {
    if (!currentUser) return;

    const q = query(
      collection(db, 'chats'),
      where('participants', 'array-contains', currentUser.uid)
    );

    const unsub = onSnapshot(q, (snapshot) => {
      let latestIncomingChat: ChatRoom | null = null;
      let latestIncomingTime = 0;

      const chatList: ChatRoom[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<ChatRoom, 'id'>;
        const ackKey = `${docSnap.id}_${data.updatedAt?.seconds || 0}`;

        if (
          !myGhostModeRef.current &&
          data.lastSenderId &&
          data.lastSenderId !== currentUser.uid &&
          data.lastMessageStatus === 'sent' &&
          !deliveredAckedIdsRef.current.has(ackKey)
        ) {
          deliveredAckedIdsRef.current.add(ackKey);
          markChatAsDelivered(docSnap.id).catch(() => {});
        }

        const chatObj: ChatRoom = { id: docSnap.id, ...data };
        const updatedSec = data.updatedAt?.seconds || 0;
        if (
          data.lastSenderId &&
          data.lastSenderId !== currentUser.uid &&
          updatedSec > latestIncomingTime
        ) {
          latestIncomingTime = updatedSec;
          latestIncomingChat = chatObj;
        }

        return chatObj;
      });

      const nowSec = Math.floor(Date.now() / 1000);
      chatList.sort(
        (a, b) => (b.updatedAt?.seconds ?? nowSec) - (a.updatedAt?.seconds ?? nowSec)
      );
      setChats(chatList);

      const currentUnreadSum = chatList.reduce(
        (acc, c) => acc + (c.unreadCounts?.[currentUser.uid] || 0),
        0
      );

      if (
        prevUnreadTotalRef.current !== null &&
        currentUnreadSum > prevUnreadTotalRef.current &&
        latestIncomingChat
      ) {
        const targetChat = latestIncomingChat as ChatRoom;
        const senderDetail = targetChat.lastSenderId
          ? targetChat.participantDetails?.[targetChat.lastSenderId]
          : undefined;
        const title = targetChat.isGroup
          ? `${targetChat.name || 'Group'} • ${senderDetail?.displayName || 'Member'}`
          : senderDetail?.displayName || 'New Message';

        triggerIncomingAlert(
          title,
          targetChat.lastMessage || 'Sent a message',
          () => setActiveChatId(targetChat.id),
          targetChat.id
        );
      }
      prevUnreadTotalRef.current = currentUnreadSum;

      const stateChatId = (location.state as any)?.openChatId;
      if (stateChatId && chatList.some((c) => c.id === stateChatId)) {
        setActiveChatId(stateChatId);
      }
    });

    return () => unsub();
  }, [currentUser, location.state, triggerIncomingAlert]);

  // Real-time messages listener + read receipts
  useEffect(() => {
    if (!activeChatId || !currentUser) {
      setMessages([]);
      return;
    }

    const q = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc')
    );

    const unsub = onSnapshot(q, (snapshot) => {
      const msgList: Message[] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })) as Message[];
      setMessages(msgList);

      const unreadDocs = snapshot.docs.filter((docSnap) => {
        const m = docSnap.data() as Message;
        return m.senderId !== currentUser.uid && m.status !== 'read';
      });

      if (document.visibilityState !== 'visible') return;

      if (unreadDocs.length > 0 && myReadReceipts && !myGhostMode) {
        const batch = writeBatch(db);
        unreadDocs.forEach((docSnap) => batch.update(docSnap.ref, { status: 'read' }));
        batch.update(doc(db, 'chats', activeChatId), {
          lastMessageStatus: 'read',
          [`unreadCounts.${currentUser.uid}`]: 0,
        });
        batch.commit().catch(() => {});
      } else {
        markChatAsRead(activeChatId, currentUser.uid).catch(() => {});
      }
    });

    return () => unsub();
  }, [activeChatId, currentUser?.uid, myReadReceipts, myGhostMode]);

  const handleTypingActivity = (isTyping: boolean) => {
    if (!activeChatId || !currentUser || myGhostMode) return;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    setChatTypingStatus(activeChatId, currentUser.uid, isTyping).catch(() => {});
    if (isTyping) {
      typingTimeoutRef.current = setTimeout(() => {
        setChatTypingStatus(activeChatId, currentUser.uid, false).catch(() => {});
      }, 2500);
    }
  };

  const handleStartDirectChat = async (targetUser: AppUser) => {
    if (!currentUser) return;
    const chatId = await startDirectChat(currentUser, targetUser, chats);
    setActiveChatId(chatId);
    setShowNewChatModal(false);
  };

  const handleCreateGroup = async (groupName: string, selectedUsers: AppUser[]) => {
    if (!currentUser || !groupName.trim() || selectedUsers.length === 0) return;
    const res = await createGroupChat(currentUser, groupName, selectedUsers);
    setShowNewChatModal(false);
    if (!res.ok) {
      showRestrictionToast(res.reason);
      return;
    }
    setActiveChatId(res.chatId);
  };

  const handleSendMessage = async (textToSend: string, replyTo?: ReplyPreview | null) => {
    if (!activeChat || !currentUser) return;
    handleTypingActivity(false);
    const res = await sendTextMessage(
      activeChat,
      {
        uid: currentUser.uid,
        displayName: currentUser.displayName || 'User',
        photoURL: currentUser.photoURL || '',
      },
      textToSend,
      replyTo
    );
    if (!res.ok) {
      showRestrictionToast(res.reason);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!activeChatId || !currentUser) return;
    const targetMsg = messages.find((m) => m.id === messageId);
    await toggleMessageReaction(
      activeChatId,
      messageId,
      currentUser.uid,
      emoji,
      targetMsg?.reactions?.[currentUser.uid]
    ).catch(() => {});
  };

  const handleDeleteForMe = async (messageId: string) => {
    if (!activeChatId || !currentUser) return;
    await deleteMessageForMe(activeChatId, messageId, currentUser.uid).catch(() => {});
  };

  const handleDeleteForEveryone = async (messageId: string) => {
    if (!activeChatId) return;
    const isLastMsg = messages[messages.length - 1]?.id === messageId;
    await deleteMessageForEveryone(activeChatId, messageId, isLastMsg).catch(() => {});
  };

  const visibleMessages = useMemo(() => {
    if (!currentUser) return messages;
    return messages.filter((m) => !m.deletedFor?.includes(currentUser.uid));
  }, [messages, currentUser]);

  return (
    <div className="h-full w-full max-w-full min-w-0 min-h-0 bg-[#040B0A] text-gray-100 flex overflow-hidden font-sans relative">
      {restrictionNotice && (
        <div className="fixed bottom-20 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:max-w-md z-50 px-4 py-3 rounded-2xl bg-[#1A0D0E] border border-red-500/35 text-xs font-semibold text-red-300 shadow-2xl flex items-center gap-2.5">
          <AlertCircle size={16} className="text-red-400 shrink-0" />
          <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{restrictionNotice}</span>
          <button
            type="button"
            onClick={() => setRestrictionNotice(null)}
            className="text-red-400/70 hover:text-red-300 shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <ChatListSidebar
        chats={chats}
        activeChat={activeChat}
        currentUserId={currentUser?.uid}
        presenceMap={presenceMap}
        defaultFilter={defaultFilter}
        onSelectChat={(chat) => {
          setActiveChatId(chat.id);
          if (currentUser) markChatAsRead(chat.id, currentUser.uid).catch(() => {});
        }}
        onOpenNewChat={() => setShowNewChatModal(true)}
      />

      <ChatWindow
        activeChat={activeChat}
        allChats={chats}
        messages={visibleMessages}
        currentUserId={currentUser?.uid}
        presenceMap={presenceMap}
        showRightPanel={showRightPanel}
        notificationPermission={permission}
        onRequestNotificationPermission={requestPermission}
        onToggleRightPanel={() => setShowRightPanel((prev) => !prev)}
        onBack={() => setActiveChatId(null)}
        onTyping={handleTypingActivity}
        onSendMessage={handleSendMessage}
        onToggleReaction={handleToggleReaction}
        onDeleteForMe={handleDeleteForMe}
        onDeleteForEveryone={handleDeleteForEveryone}
        onOpenNewChat={() => setShowNewChatModal(true)}
        onShowNotice={showRestrictionToast}
      />

      {activeChat && showRightPanel && (
        <>
          <div
            onClick={() => setShowRightPanel(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-black/60 backdrop-blur-[1px] z-30 xl:hidden"
          />
          <div className="fixed xl:static inset-y-0 right-0 z-40 max-w-[88vw] h-full min-h-0 flex shrink-0 overflow-hidden shadow-2xl xl:shadow-none">
            <ChatInfoPanel
              activeChat={activeChat}
              messages={visibleMessages}
              currentUserId={currentUser?.uid}
              presenceMap={presenceMap}
              onClose={() => setShowRightPanel(false)}
              onJumpToMessage={(msgId) => {
                document.getElementById(`msg-${msgId}`)?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                });
              }}
            />
          </div>
        </>
      )}

      <NewChatModal
        isOpen={showNewChatModal}
        currentUserId={currentUser?.uid}
        initialGroupMode={defaultFilter === 'Groups'}
        onClose={() => setShowNewChatModal(false)}
        onStartDirectChat={handleStartDirectChat}
        onCreateGroup={handleCreateGroup}
      />
    </div>
  );
}