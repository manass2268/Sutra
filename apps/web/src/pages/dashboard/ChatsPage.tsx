import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  serverTimestamp,
  doc,
  setDoc,
  updateDoc,
  increment,
  getDoc,
  writeBatch,
  arrayUnion,
  arrayRemove,
  deleteField,
} from 'firebase/firestore';
import { AlertCircle, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useUsersPresence } from '../../hooks/useUserPresence';
import { useBrowserAlerts } from '../../hooks/useBrowserAlerts';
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
  const prevIsXlRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );

  const activeChat = chats.find((c) => c.id === activeChatId) || null;

  // Automatically collapse docked right panel when shrinking below 1280px so conversation pane never crowds
  useEffect(() => {
    const handleResize = () => {
      const isXl = window.innerWidth >= 1280;
      if (prevIsXlRef.current && !isXl) {
        setShowRightPanel(false);
      }
      prevIsXlRef.current = isXl;
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const showRestrictionToast = (msg: string) => {
    setRestrictionNotice(msg);
    if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
    noticeTimeoutRef.current = setTimeout(() => {
      setRestrictionNotice(null);
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(doc(db, 'users', currentUser.uid), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        const ghost = data.ghostMode === true;
        setMyGhostMode(ghost);
        myGhostModeRef.current = ghost;

        if (ghost) {
          setMyReadReceipts(false);
        } else if (typeof data.readReceipts === 'boolean') {
          setMyReadReceipts(data.readReceipts);
        } else {
          setMyReadReceipts(true);
        }
      } else {
        setMyGhostMode(false);
        myGhostModeRef.current = false;
        setMyReadReceipts(true);
      }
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

  const { permission, requestPermission, triggerIncomingAlert } =
    useBrowserAlerts(totalUnreadMessages);

  const { allOtherUserIds, fallbackTimestamps } = useMemo(() => {
    const ids = new Set<string>();
    const fallbacks: Record<string, any> = {};

    chats.forEach((c) => {
      c.participants.forEach((uid) => {
        if (uid !== currentUser?.uid) {
          ids.add(uid);
          if (!c.isGroup && c.updatedAt) {
            if (!fallbacks[uid] || c.lastSenderId === uid) {
              fallbacks[uid] = c.updatedAt;
            }
          }
        }
      });
    });

    return {
      allOtherUserIds: Array.from(ids),
      fallbackTimestamps: fallbacks,
    };
  }, [chats, currentUser?.uid]);

  const presenceMap = useUsersPresence(allOtherUserIds, fallbackTimestamps);

  const markChatAsRead = async (chatId: string) => {
    if (!currentUser) return;
    try {
      await updateDoc(doc(db, 'chats', chatId), {
        [`unreadCounts.${currentUser.uid}`]: 0,
      });
    } catch (err) {
      console.error('Failed to mark read:', err);
    }
  };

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

        if (
          !myGhostModeRef.current &&
          data.lastSenderId &&
          data.lastSenderId !== currentUser.uid &&
          data.lastMessageStatus === 'sent'
        ) {
          updateDoc(doc(db, 'chats', docSnap.id), {
            lastMessageStatus: 'delivered',
          }).catch(() => {});
        }

        const chatObj: ChatRoom = { id: docSnap.id, ...data };

        // Detect newest incoming message for notification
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

        triggerIncomingAlert(title, targetChat.lastMessage || 'Sent a message', () => {
          setActiveChatId(targetChat.id);
        });
      }
      prevUnreadTotalRef.current = currentUnreadSum;

      const stateChatId = (location.state as any)?.openChatId;
      if (stateChatId && chatList.some((c) => c.id === stateChatId)) {
        setActiveChatId(stateChatId);
      }
    });

    return () => unsub();
  }, [currentUser, location.state, triggerIncomingAlert]);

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

      if (unreadDocs.length > 0 && document.visibilityState === 'visible') {
        if (myReadReceipts && !myGhostMode) {
          const batch = writeBatch(db);
          unreadDocs.forEach((docSnap) => {
            batch.update(docSnap.ref, { status: 'read' });
          });
          batch.update(doc(db, 'chats', activeChatId), {
            lastMessageStatus: 'read',
            [`unreadCounts.${currentUser.uid}`]: 0,
          });
          batch.commit().catch(() => {});
        } else {
          markChatAsRead(activeChatId);
        }
      } else if (document.visibilityState === 'visible') {
        markChatAsRead(activeChatId);
      }
    });

    return () => unsub();
  }, [activeChatId, currentUser?.uid, myReadReceipts, myGhostMode]);

  // Real-time Typing Status Handler (Suppressed when Ghost Mode is ON)
  const handleTypingActivity = (isTyping: boolean) => {
    if (!activeChatId || !currentUser || myGhostMode) return;

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    updateDoc(doc(db, 'chats', activeChatId), {
      [`typingUsers.${currentUser.uid}`]: isTyping,
    }).catch(() => {});

    if (isTyping) {
      typingTimeoutRef.current = setTimeout(() => {
        updateDoc(doc(db, 'chats', activeChatId), {
          [`typingUsers.${currentUser.uid}`]: false,
        }).catch(() => {});
      }, 2500);
    }
  };

  const handleStartDirectChat = async (targetUser: AppUser) => {
    if (!currentUser) return;

    await setDoc(
      doc(db, 'users', currentUser.uid),
      {
        savedContacts: arrayUnion(targetUser.uid),
        removedContacts: arrayRemove(targetUser.uid),
      },
      { merge: true }
    ).catch(() => {});

    const existing = chats.find((c) => !c.isGroup && c.participants.includes(targetUser.uid));
    if (existing) {
      setActiveChatId(existing.id);
      setShowNewChatModal(false);
      return;
    }

    const mySnap = await getDoc(doc(db, 'users', currentUser.uid));
    const myData = mySnap.exists() ? mySnap.data() : {};
    const myUsername = myData.username || '';
    const myPhotoURL = myData.photoURL || currentUser.photoURL || '';
    const myDisplayName = myData.displayName || currentUser.displayName || 'Sutra User';

    const newChatRef = await addDoc(collection(db, 'chats'), {
      isGroup: false,
      participants: [currentUser.uid, targetUser.uid],
      participantDetails: {
        [currentUser.uid]: {
          displayName: myDisplayName,
          username: myUsername,
          photoURL: myPhotoURL,
          email: currentUser.email || '',
        },
        [targetUser.uid]: {
          displayName: targetUser.displayName || 'Sutra User',
          username: targetUser.username || '',
          photoURL: targetUser.photoURL || '',
          email: targetUser.email || '',
        },
      },
      lastMessage: 'Started a conversation',
      lastSenderId: currentUser.uid,
      lastMessageStatus: 'sent',
      lastMessageDeleted: false,
      unreadCounts: { [currentUser.uid]: 0, [targetUser.uid]: 0 },
      typingUsers: {},
      updatedAt: serverTimestamp(),
      createdBy: currentUser.uid,
    });

    setActiveChatId(newChatRef.id);
    setShowNewChatModal(false);
  };

  const handleCreateGroup = async (groupName: string, selectedUsers: AppUser[]) => {
    if (!currentUser || !groupName.trim() || selectedUsers.length === 0) return;

    const [mySnap, sysSnap] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'system', 'config')),
    ]);

    const myData = mySnap.exists() ? mySnap.data() : {};
    const isMeAdmin = myData.isAdmin === true || myData.role === 'admin';

    if (!isMeAdmin && sysSnap.exists() && sysSnap.data().allowGroupCreation === false) {
      setShowNewChatModal(false);
      showRestrictionToast('Group creation is currently disabled by the Admin.');
      return;
    }

    const myUsername = myData.username || '';
    const myPhotoURL = myData.photoURL || currentUser.photoURL || '';
    const myDisplayName = myData.displayName || currentUser.displayName || 'You';

    const participantIds = [currentUser.uid, ...selectedUsers.map((u) => u.uid)];
    const participantDetails: Record<string, any> = {
      [currentUser.uid]: {
        displayName: myDisplayName,
        username: myUsername,
        photoURL: myPhotoURL,
        email: currentUser.email || '',
      },
    };
    const unreadCounts: Record<string, number> = { [currentUser.uid]: 0 };

    selectedUsers.forEach((u) => {
      participantDetails[u.uid] = {
        displayName: u.displayName || 'User',
        username: u.username || '',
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
      lastMessage: `${myDisplayName} created group`,
      lastSenderId: currentUser.uid,
      lastMessageStatus: 'sent',
      lastMessageDeleted: false,
      unreadCounts,
      typingUsers: {},
      updatedAt: serverTimestamp(),
      createdBy: currentUser.uid,
    });

    setActiveChatId(newGroupRef.id);
    setShowNewChatModal(false);
  };

  // Send Message (Enforces Admin Mute, Global Pause, Room Freeze & Quote Reply)
  const handleSendMessage = async (textToSend: string, replyTo?: ReplyPreview | null) => {
    if (!activeChatId || !activeChat || !currentUser) return;

    const [meSnap, sysSnap] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'system', 'config')),
    ]);

    const meData = meSnap.exists() ? meSnap.data() : {};
    const isMeAdmin = meData.isAdmin === true || meData.role === 'admin';

    if (!isMeAdmin) {
      if (meData.isMuted === true) {
        showRestrictionToast('Your messaging access is currently muted by the Admin.');
        return;
      }
      if (sysSnap.exists() && sysSnap.data().allowMessaging === false) {
        showRestrictionToast('Global messaging is temporarily paused by the Admin.');
        return;
      }
      if ((activeChat as any).isLocked === true) {
        showRestrictionToast('This chat room has been frozen by the Admin.');
        return;
      }
    }

    handleTypingActivity(false);

    await addDoc(collection(db, 'chats', activeChatId, 'messages'), {
      text: textToSend,
      senderId: currentUser.uid,
      senderName: currentUser.displayName || 'User',
      senderPhoto: currentUser.photoURL || '',
      status: 'sent',
      isDeleted: false,
      deletedFor: [],
      reactions: {},
      replyTo: replyTo || null,
      createdAt: serverTimestamp(),
    });

    const updatePayload: Record<string, any> = {
      lastMessage: textToSend,
      lastSenderId: currentUser.uid,
      lastMessageStatus: 'sent',
      lastMessageDeleted: false,
      [`typingUsers.${currentUser.uid}`]: false,
      updatedAt: serverTimestamp(),
      [`unreadCounts.${currentUser.uid}`]: 0,
    };

    activeChat.participants.forEach((uid) => {
      if (uid !== currentUser.uid) {
        updatePayload[`unreadCounts.${uid}`] = increment(1);
      }
    });

    await updateDoc(doc(db, 'chats', activeChatId), updatePayload);
  };

  // Toggle Reaction
  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!activeChatId || !currentUser) return;
    const targetMsg = messages.find((m) => m.id === messageId);
    const currentEmoji = targetMsg?.reactions?.[currentUser.uid];

    try {
      await updateDoc(doc(db, 'chats', activeChatId, 'messages', messageId), {
        [`reactions.${currentUser.uid}`]: currentEmoji === emoji ? deleteField() : emoji,
      });
    } catch (err) {
      console.error('Failed to react:', err);
    }
  };

  const handleDeleteForMe = async (messageId: string) => {
    if (!activeChatId || !currentUser) return;
    try {
      await updateDoc(doc(db, 'chats', activeChatId, 'messages', messageId), {
        deletedFor: arrayUnion(currentUser.uid),
      });
    } catch (err) {
      console.error('Failed to delete message for me:', err);
    }
  };

  const handleDeleteForEveryone = async (messageId: string) => {
    if (!activeChatId || !currentUser) return;
    try {
      await updateDoc(doc(db, 'chats', activeChatId, 'messages', messageId), {
        isDeleted: true,
        text: 'This message was deleted',
        reactions: {},
        replyTo: null,
      });

      const isLastMsg = messages[messages.length - 1]?.id === messageId;
      if (isLastMsg) {
        await updateDoc(doc(db, 'chats', activeChatId), {
          lastMessage: 'This message was deleted',
          lastMessageDeleted: true,
        });
      }
    } catch (err) {
      console.error('Failed to delete message for everyone:', err);
    }
  };

  const visibleMessages = useMemo(() => {
    if (!currentUser) return messages;
    return messages.filter((m) => !m.deletedFor?.includes(currentUser.uid));
  }, [messages, currentUser]);

  return (
    <div className="h-full w-full max-w-full min-w-0 min-h-0 bg-[#040B0A] text-gray-100 flex overflow-hidden font-sans relative">
      {/* Admin Governance Restriction Toast (Viewport-safe on 360px phones) */}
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
          markChatAsRead(chat.id);
        }}
        onOpenNewChat={() => setShowNewChatModal(true)}
      />

      <ChatWindow
        activeChat={activeChat}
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
              currentUserId={currentUser?.uid}
              presenceMap={presenceMap}
              onClose={() => setShowRightPanel(false)}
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