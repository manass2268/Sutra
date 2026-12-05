import { useState } from 'react';
import {
  X,
  Image as ImageIcon,
  Pin,
  Star,
  FileText,
  ChevronRight,
  Download,
  Trash2,
} from 'lucide-react';
import {
  type ChatRoom,
  type Message,
  type UserPresenceInfo,
  slimScrollbar,
} from '../../types/chat';
import { getOtherUid, getChatName, getChatAvatar } from '../../utils/chatHelpers';
import { clearChatHistory } from '../../services/chatService';
import UserAvatar from '../common/UserAvatar';
import { ImageLightbox } from './MessageModals';

interface ChatInfoPanelProps {
  activeChat: ChatRoom;
  messages?: Message[];
  currentUserId?: string;
  presenceMap: Record<string, UserPresenceInfo>;
  onClose: () => void;
  onJumpToMessage?: (messageId: string) => void;
}

export default function ChatInfoPanel({
  activeChat,
  messages = [],
  currentUserId,
  presenceMap,
  onClose,
  onJumpToMessage,
}: ChatInfoPanelProps) {
  const [expandedSection, setExpandedSection] = useState<
    'media' | 'pinned' | 'starred' | 'docs' | null
  >(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const name = getChatName(activeChat, currentUserId);
  const avatar = getChatAvatar(activeChat, currentUserId);
  const otherUid = getOtherUid(activeChat, currentUserId);
  const otherPresence = otherUid ? presenceMap[otherUid] : undefined;

  const sharedImages = messages.filter((m) => !m.isDeleted && m.fileType === 'image' && m.fileUrl);
  const sharedDocs = messages.filter((m) => !m.isDeleted && m.fileType === 'document' && m.fileUrl);
  const pinnedMessages = messages.filter((m) => !m.isDeleted && m.pinned);
  const starredMessages = messages.filter(
    (m) => !m.isDeleted && Boolean(currentUserId && m.starredBy?.[currentUserId])
  );

  const handleClearChat = async () => {
    if (isClearing) return;
    setIsClearing(true);
    try {
      await clearChatHistory(activeChat.id);
      setExpandedSection(null);
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <>
      <ImageLightbox imageUrl={previewImageUrl} onClose={() => setPreviewImageUrl(null)} />

      <aside
        className={`w-[min(88vw,300px)] xl:w-[300px] h-full min-h-0 bg-[#07110E] border-l border-white/10 flex flex-col overflow-y-auto overflow-x-hidden shrink-0 ${slimScrollbar}`}
      >
        <div className="h-[60px] sm:h-[64px] px-4 border-b border-white/10 flex items-center justify-between shrink-0">
          <span className="text-sm font-semibold text-gray-200 truncate">
            {activeChat.isGroup ? 'Group info' : 'Contact info'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Profile Summary */}
        <div className="px-6 py-6 flex flex-col items-center text-center border-b border-white/10">
          <UserAvatar
            name={name}
            src={avatar}
            isGroup={activeChat.isGroup}
            isOnline={Boolean(otherPresence?.isOnline)}
            size="lg"
          />
          <h3 className="text-base font-bold text-white mt-3 max-w-full truncate">{name}</h3>
          <p className="text-xs text-[#00FF85]/85 mt-0.5 truncate max-w-full">
            {activeChat.isGroup
              ? `${activeChat.participants.length} members`
              : otherPresence?.isOnline
              ? 'Online'
              : otherPresence?.statusText || 'Offline'}
          </p>
        </div>

        {/* Collapsible Sections */}
        <div className="p-3 space-y-1 border-b border-white/10">
          {/* Media */}
          <button
            type="button"
            onClick={() => setExpandedSection((p) => (p === 'media' ? null : 'media'))}
            className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
          >
            <span className="flex items-center gap-3 min-w-0">
              <ImageIcon size={16} className="text-[#00FF85]/80 shrink-0" />
              <span className="truncate">Media & photos</span>
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
              <span>{sharedImages.length}</span>
              <ChevronRight
                size={15}
                className={`transition-transform ${
                  expandedSection === 'media' ? 'rotate-90 text-[#00FF85]' : ''
                }`}
              />
            </span>
          </button>
          {expandedSection === 'media' && (
            <div className="px-2.5 pb-2">
              {sharedImages.length === 0 ? (
                <p className="text-xs text-gray-500 py-1.5">No photos shared yet.</p>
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

          {/* Pinned */}
          <button
            type="button"
            onClick={() => setExpandedSection((p) => (p === 'pinned' ? null : 'pinned'))}
            className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Pin size={16} className="text-[#00FF85]/80 shrink-0" />
              <span className="truncate">Pinned messages</span>
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
              <span>{pinnedMessages.length}</span>
              <ChevronRight
                size={15}
                className={`transition-transform ${
                  expandedSection === 'pinned' ? 'rotate-90 text-[#00FF85]' : ''
                }`}
              />
            </span>
          </button>
          {expandedSection === 'pinned' && (
            <div className="px-2.5 pb-2 space-y-1.5">
              {pinnedMessages.length === 0 ? (
                <p className="text-xs text-gray-500 py-1.5">No pinned messages.</p>
              ) : (
                pinnedMessages.map((pm) => (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onJumpToMessage?.(pm.id);
                    }}
                    className="w-full text-left p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200 truncate"
                  >
                    📌 {pm.text || pm.fileName || 'Attachment'}
                  </button>
                ))
              )}
            </div>
          )}

          {/* Starred */}
          <button
            type="button"
            onClick={() => setExpandedSection((p) => (p === 'starred' ? null : 'starred'))}
            className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Star size={16} className="text-amber-400/90 shrink-0" />
              <span className="truncate">Starred messages</span>
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
              <span>{starredMessages.length}</span>
              <ChevronRight
                size={15}
                className={`transition-transform ${
                  expandedSection === 'starred' ? 'rotate-90 text-[#00FF85]' : ''
                }`}
              />
            </span>
          </button>
          {expandedSection === 'starred' && (
            <div className="px-2.5 pb-2 space-y-1.5">
              {starredMessages.length === 0 ? (
                <p className="text-xs text-gray-500 py-1.5">No starred messages.</p>
              ) : (
                starredMessages.map((sm) => (
                  <button
                    key={sm.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onJumpToMessage?.(sm.id);
                    }}
                    className="w-full text-left p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-gray-200 truncate"
                  >
                    ⭐ {sm.text || sm.fileName || 'Attachment'}
                  </button>
                ))
              )}
            </div>
          )}

          {/* Documents */}
          <button
            type="button"
            onClick={() => setExpandedSection((p) => (p === 'docs' ? null : 'docs'))}
            className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-white/5 transition text-sm text-gray-300"
          >
            <span className="flex items-center gap-3 min-w-0">
              <FileText size={16} className="text-[#00FF85]/80 shrink-0" />
              <span className="truncate">Shared documents</span>
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500 shrink-0">
              <span>{sharedDocs.length}</span>
              <ChevronRight
                size={15}
                className={`transition-transform ${
                  expandedSection === 'docs' ? 'rotate-90 text-[#00FF85]' : ''
                }`}
              />
            </span>
          </button>
          {expandedSection === 'docs' && (
            <div className="px-2.5 pb-2 space-y-1.5">
              {sharedDocs.length === 0 ? (
                <p className="text-xs text-gray-500 py-1.5">No documents shared yet.</p>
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
        </div>

        {/* Members List */}
        <div className="p-4 flex-1">
          <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-3">
            Members ({activeChat.participants.length})
          </span>
          <div className="space-y-3">
            {activeChat.participants.map((uid) => {
              const detail = activeChat.participantDetails?.[uid];
              const isYou = uid === currentUserId;
              const isAdmin = uid === activeChat.createdBy;
              const memberOnline = Boolean(presenceMap[uid]?.isOnline);

              return (
                <div key={uid} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      name={detail?.displayName || 'User'}
                      src={detail?.photoURL}
                      isOnline={memberOnline}
                      size="sm"
                    />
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

        {/* Clear Chat Footer */}
        <div className="p-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            disabled={isClearing}
            onClick={handleClearChat}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-400 disabled:opacity-50 transition"
          >
            <Trash2 size={14} />
            <span>{isClearing ? 'Clearing...' : 'Clear Chat History'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}