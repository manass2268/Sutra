import { useState, useEffect } from 'react';
import { Users } from 'lucide-react';

interface UserAvatarProps {
  name: string;
  src?: string | null;
  isGroup?: boolean;
  isOnline?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; text: string; icon: number; dot: string }> = {
  sm: { box: 'w-8 h-8', text: 'text-xs', icon: 15, dot: 'w-2 h-2' },
  md: { box: 'w-11 h-11', text: 'text-sm', icon: 19, dot: 'w-2.5 h-2.5' },
  lg: { box: 'w-20 h-20', text: 'text-2xl', icon: 32, dot: 'w-3.5 h-3.5' },
};

export default function UserAvatar({
  name,
  src,
  isGroup = false,
  isOnline = false,
  size = 'md',
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const dims = SIZE_CLASSES[size];
  const initial = (name || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="relative shrink-0">
      {isGroup ? (
        <div
          className={`${dims.box} rounded-full bg-[#00FF85]/15 border border-[#00FF85]/25 flex items-center justify-center text-[#00FF85]`}
        >
          <Users size={dims.icon} />
        </div>
      ) : src && !imgError ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`${dims.box} rounded-full object-cover border border-white/10`}
        />
      ) : (
        <div
          className={`${dims.box} rounded-full bg-[#0F2E22] border border-[#00FF85]/25 text-[#00FF85] flex items-center justify-center font-bold ${dims.text}`}
        >
          {initial}
        </div>
      )}

      {!isGroup && isOnline && (
        <span
          className={`absolute bottom-0 right-0 ${dims.dot} bg-[#00FF85] border-2 border-[#07110E] rounded-full`}
        />
      )}
    </div>
  );
}