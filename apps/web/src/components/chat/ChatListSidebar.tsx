import { useState, useEffect, useMemo, type CSSProperties } from 'react';
import { Search, Plus, MoreVertical, Check, CheckCheck, Ban } from 'lucide-react';
import { type ChatRoom, type UserPresenceInfo, slimScrollbar } from '../../types/chat';
import { formatWhatsAppSidebarDate } from '../../utils/dateFormat';
import { getOtherUid, getChatName, getChatAvatar, getUnreadCount } from '../../utils/chatHelpers';
import { useResizableWidth } from '../../hooks/useResizableWidth';
import UserAvatar from '../common/UserAvatar';

interface ChatListSidebarProps {
  chats: ChatRoom[];
  activeChat: ChatRoom | null;
  currentUserId?: string;
  presenceMap: Record<string, UserPresenceInfo>;
  defaultFilter?: 'All' | 'Unread' | 'Groups' | 'Pinned';
  onSelectChat: (chat: ChatRoom) => void;
  onOpenNewChat: () => void;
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
  const { width, containerRef, startResizing } = useResizableWidth();

  useEffect(() => {
    setActiveFilter(defaultFilter);
  }, [defaultFilter]);

  const totalUnreadChats = useMemo(
    () => chats.filter((c) => getUnreadCount(c, currentUserId, activeChat?.id) > 0).length,
    [chats, currentUserId, activeChat?.id]
  );

  const filteredChats = useMemo(
    () =>
      chats.filter((chat) => {
        const nameMatch = getChatName(chat, currentUserId)
          .toLowerCase()
          .includes(searchQuery.toLowerCase());
        if (activeFilter === 'Groups') return nameMatch && chat.isGroup;
        if (activeFilter === 'Unread') {
          return nameMatch && getUnreadCount(chat, currentUserId, activeChat?.id) > 0;
        }
        if (activeFilter === 'Pinned') return nameMatch && Boolean(chat.isPinned);
        return nameMatch;
      }),
    [chats, searchQuery, activeFilter, currentUserId, activeChat?.id]
  );

  const renderSidebarTick = (chat: ChatRoom) => {
    if (chat.lastMessageStatus === 'read') {
      return <CheckCheck size={14} className="text-[#38BDF8] shrink-0" />;
    }
    if (chat.lastMessageStatus === 'delivered') {
      return <CheckCheck size={14} className="text-gray-400 shrink-0" />;
    }
    return <Check size={14} className="text-gray-400 shrink-0" />;
  };

  return (
    <section
      ref={containerRef}
      style={{ '--sidebar-w': `${width}px` } as CSSProperties}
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
        {filteredChats.length === 0 ? (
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
          filteredChats.map((chat) => {
            const isSelected = activeChat?.id === chat.id;
            const name = getChatName(chat, currentUserId);
            const avatar = getChatAvatar(chat, currentUserId);
            const unread = getUnreadCount(chat, currentUserId, activeChat?.id);
            const isLastFromMe = chat.lastSenderId === currentUserId;
            const otherUid = getOtherUid(chat, currentUserId);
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
                <UserAvatar
                  name={name}
                  src={avatar}
                  isGroup={chat.isGroup}
                  isOnline={isOnline}
                  size="md"
                />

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

      {/* Desktop Drag Resize Handle */}
      <div
        onMouseDown={startResizing}
        title="Drag to resize"
        className="hidden lg:block absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-[#00FF85]/50 active:bg-[#00FF85] transition-colors z-20"
      />
    </section>
  );
}