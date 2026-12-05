import { useState } from 'react';
import {
  X,
  CheckCheck,
  Sparkles,
  CheckSquare,
  Square,
  Send,
} from 'lucide-react';
import { type ChatRoom, type Message, slimScrollbar } from '../../types/chat';
import { toMessageDate, formatFullDateTimeTooltip } from '../../utils/dateFormat';
import { getChatName } from '../../utils/chatHelpers';

export function MessageInfoModal({
  msg,
  activeChat,
  currentUserId,
  onClose,
}: {
  msg: Message | null;
  activeChat: ChatRoom | null;
  currentUserId?: string;
  onClose: () => void;
}) {
  if (!msg || !activeChat) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <h3 className="text-base font-bold text-white">Message info</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="my-4 p-3 rounded-xl bg-[#0D2E23] border border-[#00FF85]/20 text-sm text-gray-100">
          <p className="[overflow-wrap:anywhere]">
            {msg.isDeleted
              ? 'This message was deleted'
              : msg.text || msg.fileName || 'Media attachment'}
          </p>
          <p className="text-[11px] text-gray-400 mt-1 text-right">
            {formatFullDateTimeTooltip(toMessageDate(msg.createdAt))}
          </p>
        </div>

        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04]">
            <span className="inline-flex items-center gap-2 text-gray-300">
              <CheckCheck size={15} className="text-[#38BDF8]" />
              Read / Seen
            </span>
            <span className="text-gray-400">
              {msg.status === 'read' || activeChat.lastMessageStatus === 'read'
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
              {formatFullDateTimeTooltip(toMessageDate(msg.createdAt))}
            </span>
          </div>

          {msg.reactions && Object.keys(msg.reactions).length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <p className="text-gray-400 font-semibold mb-2">Reactions</p>
              <div className="space-y-1.5">
                {Object.entries(msg.reactions).map(([uid, emoji]) => (
                  <div key={uid} className="flex items-center justify-between gap-2 px-2 py-1">
                    <span className="text-gray-200 truncate">
                      {uid === currentUserId
                        ? 'You'
                        : activeChat.participantDetails?.[uid]?.displayName || 'Member'}
                    </span>
                    <span className="text-base shrink-0">{emoji}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AskSutraaAiModal({
  msg,
  onSelectSuggestion,
  onClose,
}: {
  msg: Message | null;
  onSelectSuggestion: (text: string) => void;
  onClose: () => void;
}) {
  if (!msg) return null;

  const suggestions = [
    `Haan bilkul, "${msg.text.slice(0, 32)}${msg.text.length > 32 ? '...' : ''}" par update karta hoon.`,
    'Thik hai, main check karke abhi batata hoon 👍',
    'Got it, thanks for sharing!',
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#0B1915] border border-[#00FF85]/30 p-5 shadow-2xl text-gray-100"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-[#00FF85]" />
            <h3 className="text-base font-bold text-white">Ask Sutraa AI</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="my-3.5 p-3 rounded-xl bg-black/30 border border-white/10 text-xs text-gray-300 [overflow-wrap:anywhere]">
          “{msg.text}”
        </div>

        <p className="text-xs text-gray-400 mb-2.5">Quick Smart Replies (tap to insert):</p>
        <div className="space-y-2">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => {
                onSelectSuggestion(suggestion);
                onClose();
              }}
              className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#0F261E] hover:bg-[#14352A] border border-[#00FF85]/20 text-xs text-gray-100 [overflow-wrap:anywhere] transition"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ForwardMessageModal({
  sourceMessages,
  chats,
  currentUserId,
  onConfirmForward,
  onClose,
}: {
  sourceMessages: Message[] | null;
  chats: ChatRoom[];
  currentUserId?: string;
  onConfirmForward: (targetChatIds: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!sourceMessages) return null;

  const targetIds = Object.keys(selectedIds).filter((id) => selectedIds[id]);

  const handleConfirm = async () => {
    if (targetIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onConfirmForward(targetIds);
      setSelectedIds({});
      setSearch('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100 flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
          <h3 className="text-base font-bold text-white truncate">
            Forward {sourceMessages.length > 1 ? `${sourceMessages.length} messages` : 'message'} to...
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-gray-400 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search chats..."
          className="mt-3 mb-2 w-full bg-[#050C0A] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]/50 shrink-0"
        />

        <div className={`flex-1 min-h-0 overflow-y-auto space-y-1 my-2 ${slimScrollbar}`}>
          {chats
            .filter((c) => getChatName(c, currentUserId).toLowerCase().includes(search.toLowerCase()))
            .map((chat) => {
              const checked = Boolean(selectedIds[chat.id]);
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() =>
                    setSelectedIds((prev) => ({ ...prev, [chat.id]: !prev[chat.id] }))
                  }
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl transition ${
                    checked ? 'bg-[#0F261E] border border-[#00FF85]/30' : 'hover:bg-white/5'
                  }`}
                >
                  <span className="text-sm font-medium text-white truncate">
                    {getChatName(chat, currentUserId)}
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
          disabled={submitting || targetIds.length === 0}
          onClick={handleConfirm}
          className="mt-2 w-full py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-xs font-bold transition flex items-center justify-center gap-2 shrink-0"
        >
          <Send size={14} />
          <span>{submitting ? 'Forwarding...' : 'Send Forwarded'}</span>
        </button>
      </div>
    </div>
  );
}

export function DeleteMessageModal({
  targetMessages,
  currentUserId,
  onDeleteForEveryone,
  onDeleteForMe,
  onClose,
}: {
  targetMessages: Message[] | null;
  currentUserId?: string;
  onDeleteForEveryone: (msgs: Message[]) => Promise<void>;
  onDeleteForMe: (msgs: Message[]) => Promise<void>;
  onClose: () => void;
}) {
  if (!targetMessages || targetMessages.length === 0) return null;

  const canDeleteForEveryone = targetMessages.every(
    (m) => m.senderId === currentUserId && !m.isDeleted
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#0B1915] border border-white/15 p-5 shadow-2xl text-gray-100"
      >
        <h3 className="text-base font-bold text-white mb-1">
          Delete {targetMessages.length > 1 ? `${targetMessages.length} messages` : 'message'}?
        </h3>
        <p className="text-xs text-gray-400 mb-4">
          Choose whether to remove it only from your view or for everyone in this chat.
        </p>

        <div className="flex flex-col gap-2">
          {canDeleteForEveryone && (
            <button
              type="button"
              onClick={async () => {
                onClose();
                await onDeleteForEveryone(targetMessages);
              }}
              className="w-full py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 text-xs font-semibold transition"
            >
              Delete for everyone
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              onClose();
              await onDeleteForMe(targetMessages);
            }}
            className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-100 text-xs font-semibold transition"
          >
            Delete for me
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl text-gray-400 hover:text-white text-xs transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export function ImageLightbox({
  imageUrl,
  onClose,
}: {
  imageUrl: string | null;
  onClose: () => void;
}) {
  if (!imageUrl) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20 transition"
      >
        <X size={20} />
      </button>
      <img
        src={imageUrl}
        alt="Preview"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] max-w-[92vw] rounded-2xl object-contain border border-white/10 shadow-2xl"
      />
    </div>
  );
}