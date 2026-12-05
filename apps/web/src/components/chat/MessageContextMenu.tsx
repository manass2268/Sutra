import { useState, useEffect } from 'react';
import {
  Info,
  Reply,
  Copy,
  Forward,
  Pin,
  Sparkles,
  Star,
  Pencil,
  CheckSquare,
  Trash2,
  Plus,
} from 'lucide-react';
import type { Message } from '../../types/chat';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EXTRA_REACTIONS = ['🔥', '👏', '🎉', '💯', '😍', '🤝', '🤔', '😎', '🥳', '💔', '✨', '👌'];

interface MessageContextMenuProps {
  msg: Message | null;
  x: number;
  y: number;
  currentUserId?: string;
  onClose: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onMessageInfo: (msg: Message) => void;
  onReply: (msg: Message) => void;
  onCopy: (msg: Message) => void;
  onForward: (msg: Message) => void;
  onTogglePin: (msg: Message) => void;
  onAskAi: (msg: Message) => void;
  onToggleStar: (msg: Message) => void;
  onEdit: (msg: Message) => void;
  onSelect: (msg: Message) => void;
  onDelete: (msg: Message) => void;
}

export default function MessageContextMenu({
  msg,
  x,
  y,
  currentUserId,
  onClose,
  onToggleReaction,
  onMessageInfo,
  onReply,
  onCopy,
  onForward,
  onTogglePin,
  onAskAi,
  onToggleStar,
  onEdit,
  onSelect,
  onDelete,
}: MessageContextMenuProps) {
  const [showMoreReactions, setShowMoreReactions] = useState(false);

  useEffect(() => {
    setShowMoreReactions(false);
    if (!msg) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [msg, onClose]);

  if (!msg) return null;

  const isStarred = Boolean(currentUserId && msg.starredBy?.[currentUserId]);
  const canEdit = msg.senderId === currentUserId && !msg.isDeleted && Boolean(msg.text);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[90] bg-black/35 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left: `${x}px`, top: `${y}px` }}
        className="fixed z-[95] w-[296px] flex flex-col items-center gap-2 animate-[fadeIn_0.14s_ease-out]"
      >
        {/* Top Floating Emoji Reaction Pill */}
        {!msg.isDeleted && (
          <div className="flex flex-col items-center w-full">
            <div className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full bg-[#182220] border border-white/15 shadow-2xl">
              {QUICK_REACTIONS.map((emoji) => {
                const isSelected = currentUserId && msg.reactions?.[currentUserId] === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onClose();
                      onToggleReaction(msg.id, emoji);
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

            {showMoreReactions && (
              <div className="mt-1.5 p-2 rounded-2xl bg-[#182220] border border-white/15 shadow-2xl grid grid-cols-6 gap-1">
                {EXTRA_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onClose();
                      onToggleReaction(msg.id, emoji);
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

        {/* Vertical Action Menu Card */}
        <div className="w-[232px] max-h-[calc(100dvh-135px)] overflow-y-auto rounded-2xl bg-[#182220] border border-white/12 shadow-[0_18px_50px_rgba(0,0,0,0.65)] py-1.5 text-[13.5px] text-gray-100">
          <button
            type="button"
            onClick={() => {
              onClose();
              onMessageInfo(msg);
            }}
            className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
          >
            <Info size={16} className="text-gray-300 shrink-0" />
            <span>Message info</span>
          </button>

          {!msg.isDeleted && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReply(msg);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Reply size={16} className="text-gray-300 shrink-0" />
                <span>Reply</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCopy(msg);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Copy size={16} className="text-gray-300 shrink-0" />
                <span>Copy</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onForward(msg);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Forward size={16} className="text-gray-300 shrink-0" />
                <span>Forward</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTogglePin(msg);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Pin size={16} className="text-gray-300 shrink-0" />
                <span>{msg.pinned ? 'Unpin' : 'Pin'}</span>
              </button>

              {msg.text && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAskAi(msg);
                  }}
                  className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
                >
                  <Sparkles size={16} className="text-[#00FF85] shrink-0" />
                  <span>Ask Sutraa AI</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onToggleStar(msg);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-white/[0.07] transition text-left"
              >
                <Star size={16} className="text-gray-300 shrink-0" />
                <span>{isStarred ? 'Unstar' : 'Star'}</span>
              </button>
            </>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(msg);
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
              onClose();
              onSelect(msg);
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
              onClose();
              onDelete(msg);
            }}
            className="w-full px-4 py-2.5 flex items-center gap-3.5 hover:bg-red-500/15 text-red-400 transition text-left"
          >
            <Trash2 size={16} className="shrink-0" />
            <span>Delete</span>
          </button>
        </div>
      </div>
    </div>
  );
}