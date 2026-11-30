import { useEffect, useMemo, useState } from 'react';
import { Search, ChevronUp, ChevronDown, X } from 'lucide-react';

export interface SearchableMessage {
  id: string;
  text?: string;
  fileName?: string;
  deleted?: boolean;
}

interface ChatSearchBarProps {
  isOpen: boolean;
  messages: SearchableMessage[];
  onClose: () => void;
  onHighlightMessage: (messageId: string | null) => void;
}

export default function ChatSearchBar({
  isOpen,
  messages,
  onClose,
  onHighlightMessage,
}: ChatSearchBarProps) {
  const [query, setQuery] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);

  const matchedIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter((m) => !m.deleted)
      .filter(
        (m) =>
          (m.text && m.text.toLowerCase().includes(q)) ||
          (m.fileName && m.fileName.toLowerCase().includes(q))
      )
      .map((m) => m.id);
  }, [messages, query]);

  useEffect(() => {
    setCurrentIndex(matchedIds.length > 0 ? matchedIds.length - 1 : 0);
  }, [matchedIds.length, query]);

  useEffect(() => {
    if (!isOpen || matchedIds.length === 0) {
      onHighlightMessage(null);
      return;
    }
    const targetId = matchedIds[currentIndex] || null;
    onHighlightMessage(targetId);
    if (targetId) {
      document.getElementById(`msg-${targetId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [isOpen, matchedIds, currentIndex, onHighlightMessage]);

  if (!isOpen) return null;

  const handlePrev = () => {
    if (matchedIds.length === 0) return;
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : matchedIds.length - 1));
  };

  const handleNext = () => {
    if (matchedIds.length === 0) return;
    setCurrentIndex((prev) => (prev < matchedIds.length - 1 ? prev + 1 : 0));
  };

  const handleClose = () => {
    setQuery('');
    onHighlightMessage(null);
    onClose();
  };

  return (
    <div className="px-3 sm:px-5 py-2 bg-[#081310] border-b border-white/10 flex items-center gap-2">
      <Search size={15} className="text-[#00FF85] shrink-0" />
      <input
        type="text"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search in conversation..."
        className="flex-1 bg-transparent text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none"
      />
      {query.trim() && (
        <span className="text-[11px] text-gray-400 shrink-0">
          {matchedIds.length > 0 ? `${currentIndex + 1} of ${matchedIds.length}` : '0 results'}
        </span>
      )}
      <div className="flex items-center gap-1 border-l border-white/10 pl-2">
        <button
          type="button"
          onClick={handlePrev}
          disabled={matchedIds.length === 0}
          className="p-1 text-gray-400 hover:text-white disabled:opacity-30 rounded hover:bg-white/5"
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          onClick={handleNext}
          disabled={matchedIds.length === 0}
          className="p-1 text-gray-400 hover:text-white disabled:opacity-30 rounded hover:bg-white/5"
        >
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          onClick={handleClose}
          className="p-1 text-gray-400 hover:text-white rounded hover:bg-white/5 ml-1"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
