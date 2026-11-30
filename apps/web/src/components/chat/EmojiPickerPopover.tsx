import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

interface EmojiPickerPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
}

const EMOJI_CATEGORIES: Record<string, string[]> = {
  Smileys: [
    '😀', '😁', '😂', '🤣', '😊', '😇', '🙂', '😉', '😍', '🥰',
    '😘', '😋', '😎', '🤩', '🥳', '😏', '😒', '😔', '😢', '😭',
    '😤', '😡', '🤯', '😱', '😴', '🤔', '🤫', '🤭', '🙄', '😬',
  ],
  Gestures: [
    '👍', '👎', '👏', '🙌', '🤝', '🙏', '✌️', '🤞', '🤟', '👌',
    '🤙', '💪', '👋', '🤚', '✋', '🖐️', '☝️', '👆', '👇', '👉',
  ],
  Hearts: [
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💖', '💘',
    '💝', '💞', '💕', '💔', '🔥', '✨', '💫', '⭐', '🌟', '💯',
  ],
  Work: [
    '💻', '📱', '🚀', '⚡', '🔒', '🔑', '📌', '📎', '📁', '📝',
    '📅', '⏰', '✅', '❌', '⚠️', '🎯', '🏆', '🎉', '☕', '🎧',
  ],
};

export default function EmojiPickerPopover({
  isOpen,
  onClose,
  onSelect,
}: EmojiPickerPopoverProps) {
  const [activeTab, setActiveTab] = useState<string>('Smileys');
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const allEmojis = Object.values(EMOJI_CATEGORIES).flat();
  const displayedEmojis = query.trim() ? allEmojis : EMOJI_CATEGORIES[activeTab] || [];

  return (
    <div
      ref={containerRef}
      className="absolute bottom-16 left-2 sm:left-4 z-50 w-[300px] sm:w-[340px] bg-[#0A1412] border border-white/15 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.75)] overflow-hidden backdrop-blur-xl"
    >
      <div className="p-2.5 border-b border-white/10 flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Browse emojis..."
            className="w-full pl-8 pr-2 py-1.5 text-xs bg-[#050A09] border border-white/10 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/5"
        >
          <X size={15} />
        </button>
      </div>

      {!query.trim() && (
        <div className="flex border-b border-white/10 px-2 pt-1.5 gap-1 bg-white/[0.02]">
          {Object.keys(EMOJI_CATEGORIES).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveTab(cat)}
              className={`flex-1 py-1.5 text-[11px] font-medium rounded-t-lg transition-colors ${
                activeTab === cat
                  ? 'text-[#00FF85] border-b-2 border-[#00FF85] bg-[#00FF85]/5'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      <div className="p-2.5 max-h-52 overflow-y-auto grid grid-cols-7 gap-1">
        {displayedEmojis.map((emoji, idx) => (
          <button
            key={`${emoji}-${idx}`}
            type="button"
            onClick={() => onSelect(emoji)}
            className="h-9 w-9 flex items-center justify-center text-xl rounded-lg hover:bg-white/10 active:scale-90 transition-transform"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
