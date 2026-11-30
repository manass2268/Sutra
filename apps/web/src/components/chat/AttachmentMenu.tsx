import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, FileText, X, Loader2 } from 'lucide-react';

export interface ChatAttachmentPayload {
  fileUrl: string;
  fileName: string;
  fileType: 'image' | 'document';
  fileSize: string;
}

interface AttachmentMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onAttach: (payload: ChatAttachmentPayload) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

export default function AttachmentMenu({
  isOpen,
  onClose,
  onAttach,
}: AttachmentMenuProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const compressedUrl = await compressImageToDataUrl(file);
      await onAttach({
        fileUrl: compressedUrl,
        fileName: file.name,
        fileType: 'image',
        fileSize: formatBytes(file.size),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDocSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    if (file.size > 650 * 1024) {
      setError('Document size max 650 KB allowed.');
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });

      await onAttach({
        fileUrl: dataUrl,
        fileName: file.name,
        fileType: 'document',
        fileSize: formatBytes(file.size),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Document upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div
      ref={menuRef}
      className="absolute bottom-16 left-10 sm:left-14 z-50 w-60 bg-[#0A1412] border border-white/15 rounded-2xl p-2 shadow-[0_12px_40px_rgba(0,0,0,0.75)] backdrop-blur-xl"
    >
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/10 mb-1.5">
        <span className="text-xs font-semibold text-gray-300">Share Media</span>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-white p-0.5 rounded"
        >
          <X size={14} />
        </button>
      </div>

      {error && (
        <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5 mb-2">
          {error}
        </p>
      )}

      {uploading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#00FF85]">
          <Loader2 size={16} className="animate-spin" />
          <span>Preparing attachment...</span>
        </div>
      ) : (
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/5 text-left transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-[#00FF85]/15 text-[#00FF85] flex items-center justify-center shrink-0">
              <ImageIcon size={16} />
            </div>
            <div>
              <p className="text-xs font-medium text-white">Photo / Image</p>
              <p className="text-[10px] text-gray-400">Auto-optimized JPG/PNG</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => docInputRef.current?.click()}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/5 text-left transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
              <FileText size={16} />
            </div>
            <div>
              <p className="text-xs font-medium text-white">Document / PDF</p>
              <p className="text-[10px] text-gray-400">PDF, TXT, DOC (up to 650 KB)</p>
            </div>
          </button>
        </div>
      )}

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageSelect}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.txt,.zip"
        onChange={handleDocSelect}
        className="hidden"
      />
    </div>
  );
}
