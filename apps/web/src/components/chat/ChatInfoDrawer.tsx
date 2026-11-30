import { X, ShieldCheck, Image as ImageIcon, FileText, Trash2, BellOff, Bell } from 'lucide-react';

export interface ChatPartnerInfo {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  statusText?: string;
}

export interface SharedMediaItem {
  id: string;
  fileUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'document';
  fileSize?: string;
}

interface ChatInfoDrawerProps {
  isOpen: boolean;
  partner: ChatPartnerInfo | null;
  messages: SharedMediaItem[];
  isMuted: boolean;
  onToggleMute: () => void;
  onClearChat: () => void;
  onClose: () => void;
}

export default function ChatInfoDrawer({
  isOpen,
  partner,
  messages,
  isMuted,
  onToggleMute,
  onClearChat,
  onClose,
}: ChatInfoDrawerProps) {
  if (!isOpen || !partner) return null;

  const sharedImages = messages.filter((m) => m.fileType === 'image' && m.fileUrl);
  const sharedDocs = messages.filter((m) => m.fileType === 'document' && m.fileUrl);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full sm:w-80 md:w-96 h-full bg-[#081310] border-l border-white/10 flex flex-col overflow-y-auto pt-safe pb-safe">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h3 className="text-sm font-bold tracking-wide text-white">Contact Info</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-white/5"
          >
            <X size={18} />
          </button>
        </div>

        {/* Profile Summary */}
        <div className="p-6 flex flex-col items-center text-center border-b border-white/10">
          {partner.photoURL ? (
            <img
              src={partner.photoURL}
              alt={partner.displayName}
              className="w-20 h-20 rounded-full object-cover border-2 border-[#00FF85]/40 mb-3"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-emerald-900/70 border border-[#00FF85]/30 flex items-center justify-center text-2xl font-bold text-[#00FF85] mb-3">
              {partner.displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <h4 className="text-lg font-bold text-white">{partner.displayName}</h4>
          {partner.email && <p className="text-xs text-gray-400 mt-0.5">{partner.email}</p>}
          <span className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00FF85]/10 text-[#00FF85] text-[11px] font-medium">
            <ShieldCheck size={13} /> {partner.statusText || 'Verified SUTRAA Member'}
          </span>
        </div>

        {/* Shared Photos */}
        <div className="p-5 border-b border-white/10">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
              <ImageIcon size={14} className="text-[#00FF85]" /> Shared Photos
            </span>
            <span className="text-[11px] text-gray-500">{sharedImages.length}</span>
          </div>
          {sharedImages.length === 0 ? (
            <p className="text-xs text-gray-500">No photos shared yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {sharedImages.slice(-6).map((img) => (
                <a
                  key={img.id}
                  href={img.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="aspect-square rounded-lg overflow-hidden border border-white/10 hover:border-[#00FF85]/50"
                >
                  <img
                    src={img.fileUrl}
                    alt={img.fileName || 'Shared'}
                    className="w-full h-full object-cover"
                  />
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Shared Documents */}
        <div className="p-5 border-b border-white/10">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
              <FileText size={14} className="text-[#00FF85]" /> Shared Documents
            </span>
            <span className="text-[11px] text-gray-500">{sharedDocs.length}</span>
          </div>
          {sharedDocs.length === 0 ? (
            <p className="text-xs text-gray-500">No documents shared yet.</p>
          ) : (
            <div className="space-y-2">
              {sharedDocs.slice(-4).map((docItem) => (
                <a
                  key={docItem.id}
                  href={docItem.fileUrl}
                  download={docItem.fileName || 'document'}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 text-xs"
                >
                  <span className="truncate text-white font-medium pr-2">
                    {docItem.fileName || 'Attachment'}
                  </span>
                  <span className="text-[10px] text-gray-400 shrink-0">{docItem.fileSize || ''}</span>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="p-5 space-y-2.5 mt-auto">
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs sm:text-sm text-gray-200 transition-colors"
          >
            {isMuted ? (
              <>
                <Bell size={16} className="text-[#00FF85]" />
                <span>Unmute Notifications</span>
              </>
            ) : (
              <>
                <BellOff size={16} className="text-gray-400" />
                <span>Mute Notifications</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClearChat}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-xs sm:text-sm text-red-400 transition-colors"
          >
            <Trash2 size={16} />
            <span>Clear Chat History</span>
          </button>
        </div>
      </div>
    </div>
  );
}