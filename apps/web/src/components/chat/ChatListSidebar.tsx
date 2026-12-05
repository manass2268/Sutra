import { useState, useEffect, useRef, useMemo, type CSSProperties } from 'react';
import { Users, Search, Plus, MoreVertical, Check, CheckCheck, Ban } from 'lucide-react';
import { type ChatRoom, type UserPresenceInfo, slimScrollbar } from '../../types/chat';

interface ChatListSidebarProps {
  chats: ChatRoom[];
  activeChat: ChatRoom | null;
  currentUserId?: string;
  presenceMap: Record<string, UserPresenceInfo>;
  defaultFilter?: 'All' | 'Unread' | 'Groups' | 'Pinned';
  onSelectChat: (chat: ChatRoom) => void;
  onOpenNewChat: () => void;
}

// WhatsApp-style sidebar date/time label (Time today, Yesterday, or DD/MM/YYYY)
function formatWhatsAppSidebarDate(timestamp: any): string {
  const date = timestamp?.toDate
    ? timestamp.toDate()
    : timestamp?.seconds
    ? new Date(timestamp.seconds * 1000)
    : new Date();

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
  if (diffDays === 1) {
    return 'Yesterday';
  }
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export default function ChatListSidebar({
  chats,
  activeChat,
  currentUserId,
  presenceMap,
  defaultFilter = 'All',
  onSelectChat,
  onOpenNewChat,
}: ChatListSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'All' | 'Unread' | 'Groups' | 'Pinned'>(defaultFilter);
  const [chatListWidth, setChatListWidth] = useState(340);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  const isResizingRef = useRef(false);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setActiveFilter(defaultFilter);
  }, [defaultFilter]);

  // Viewport-aware resize handler: guarantees conversation pane always keeps >= 380px
  useEffect(() => {
    const getMaxAllowedWidth = () => {
      if (!sidebarRef.current) return 480;
      const leftEdge = sidebarRef.current.getBoundingClientRect().left;
      const availableWorkspace = window.innerWidth - leftEdge;
      return Math.min(480, Math.max(270, availableWorkspace - 380));
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current || !sidebarRef.current) return;
      const leftEdge = sidebarRef.current.getBoundingClientRect().left;
      const maxAllowedWidth = getMaxAllowedWidth();
      const newWidth = Math.min(Math.max(e.clientX - leftEdge, 270), maxAllowedWidth);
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
      const maxAllowedWidth = getMaxAllowedWidth();
      setChatListWidth((prev) => Math.min(prev, maxAllowedWidth));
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

  const getUnreadCount = (chat: ChatRoom) => {
    if (!currentUserId || activeChat?.id === chat.id) return 0;
    return chat.unreadCounts?.[currentUserId] || 0;
  };

  const totalUnreadChats = chats.filter((c) => getUnreadCount(c) > 0).length;

  const renderSidebarTick = (chat: ChatRoom) => {
    if (chat.lastMessageStatus === 'read') {
      return <CheckCheck size={14} className="text-[#38BDF8] shrink-0" />;
    }
    if (chat.lastMessageStatus === 'delivered') {
      return <CheckCheck size={14} className="text-gray-400 shrink-0" />;
    }
    return <Check size={14} className="text-gray-400 shrink-0" />;
  };

  const sortedAndFilteredChats = useMemo(() => {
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
        if (activeFilter === 'Pinned') {
          return nameMatch && Boolean((chat as ChatRoom & { isPinned?: boolean }).isPinned);
        }
        return nameMatch;
      });
  }, [chats, searchQuery, activeFilter, currentUserId, activeChat?.id]);

  return (
    <section
      ref={sidebarRef}
      style={{ '--sidebar-w': `${chatListWidth}px` } as CSSProperties}
      className={`w-full md:w-[275px] lg:w-[var(--sidebar-w)] max-w-full h-full min-h-0 bg-[#07110E] border-r border-white/10 flex-col shrink-0 overflow-hidden relative select-none ${
        activeChat ? 'hidden md:flex' : 'flex'
      }`}
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
        <h1 className="text-xl font-bold tracking-tight text-white truncate">
          {defaultFilter === 'Groups' ? 'Groups' : 'Chats'}
        </h1>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onOpenNewChat}
            title="New Chat / Group"
            className="p-2 rounded-full hover:bg-white/10 hover:text-[#00FF85] text-gray-300 transition-colors"
          >
            <Plus size={19} />
          </button>
          <button
            type="button"
            className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
          >
            <MoreVertical size={18} />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-3.5 pb-3 shrink-0">
        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search or start a new chat"
            className="w-full bg-[#0C1B17] text-[13px] text-gray-200 placeholder-gray-500 pl-10 pr-4 py-2 rounded-xl border border-white/[0.07] focus:outline-none focus:border-[#00FF85]/45 transition-colors"
          />
        </div>
      </div>

      {/* Filter Pills */}
      <div className="px-3.5 pb-3 flex items-center gap-1.5 flex-wrap shrink-0 border-b border-white/[0.06]">
        {(['All', 'Unread', 'Groups', 'Pinned'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveFilter(tab)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-all duration-150 flex items-center gap-1.5 ${
              activeFilter === tab
                ? 'bg-[#00FF85]/20 text-[#00FF85] border border-[#00FF85]/35 shadow-sm'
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

      {/* Chat Rows */}
      <div className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-2 px-2 space-y-1 ${slimScrollbar}`}>
        {sortedAndFilteredChats.length === 0 ? (
          <div className="text-center py-14 px-4">
            <p className="text-sm text-gray-500 mb-4">
              {activeFilter === 'Unread' ? 'No unread messages.' : 'No chats found.'}
            </p>
            {activeFilter !== 'Unread' && (
              <button
                onClick={onOpenNewChat}
                className="text-xs bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] px-4 py-2.5 rounded-full font-bold transition"
              >
                + Start a New Chat
              </button>
            )}
          </div>
        ) : (
          sortedAndFilteredChats.map((chat) => {
            const isSelected = activeChat?.id === chat.id;
            const name = getChatName(chat);
            const avatar = getChatAvatar(chat);
            const unread = getUnreadCount(chat);
            const isLastFromMe = chat.lastSenderId === currentUserId;
            const otherUid = getOtherUid(chat);
            const isOnline = otherUid ? Boolean(presenceMap[otherUid]?.isOnline) : false;
            const isOtherTyping = chat.participants.some(
              (uid) => uid !== currentUserId && chat.typingUsers?.[uid]
            );

            return (
              <div
                key={chat.id}
                onClick={() => onSelectChat(chat)}
                className={`flex items-center gap-3 pl-3 pr-4 py-2.5 rounded-xl cursor-pointer transition-all duration-200 ${
                  isSelected
                    ? 'bg-[#0F261E] border border-[#00FF85]/20 shadow-sm'
                    : 'border border-transparent hover:bg-white/[0.04]'
                }`}
              >
                {/* Avatar */}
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
                  {!chat.isGroup && isOnline && (
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-[#00FF85] border-2 border-[#07110E] rounded-full" />
                  )}
                </div>

                {/* Name, WhatsApp Date/Time & Last Message */}
                <div className="flex-1 min-w-0 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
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

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOtherTyping ? (
                        <p className="text-[12.5px] text-[#00FF85] font-semibold truncate animate-pulse">
                          typing...
                        </p>
                      ) : (
                        <>
                          {chat.lastMessageDeleted ? (
                            <Ban size={13} className="text-gray-500 shrink-0" />
                          ) : (
                            isLastFromMe && renderSidebarTick(chat)
                          )}
                          <p
                            className={`text-[12.5px] truncate ${
                              chat.lastMessageDeleted
                                ? 'italic text-gray-500'
                                : unread > 0
                                ? 'text-gray-100 font-medium'
                                : 'text-gray-400'
                            }`}
                          >
                            {chat.lastMessage || 'Say hi!'}
                          </p>
                        </>
                      )}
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

      {/* Desktop Drag Resize Handle (lg+ only so 768px tablet never overlaps) */}
      <div
        onMouseDown={startResizing}
        title="Drag to resize"
        className="hidden lg:block absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-[#00FF85]/50 active:bg-[#00FF85] transition-colors z-20"
      />
    </section>
  );
}