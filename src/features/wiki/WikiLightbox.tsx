import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';

export interface LightboxImage {
  src: string;
  alt: string;
}

interface WikiLightboxProps {
  images: LightboxImage[];
  index: number | null;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}

export function WikiLightbox({ images, index, onClose, onChangeIndex }: WikiLightboxProps) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
  }, [index]);

  useEffect(() => {
    if (index === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && images.length > 1) {
        onChangeIndex((index - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        onChangeIndex((index + 1) % images.length);
      } else if (e.key === '+' || e.key === '=') {
        setZoom(z => Math.min(3, +(z + 0.25).toFixed(2)));
      } else if (e.key === '-') {
        setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)));
      } else if (e.key === '0') {
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [index, images.length, onClose, onChangeIndex]);

  if (index === null || !images[index]) return null;
  const current = images[index];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh chi tiết"
    >
      <div
        className="flex items-center justify-between px-4 py-3 text-white border-b border-white/10"
        onClick={e => e.stopPropagation()}
      >
        <div className="text-xs sm:text-sm text-slate-200 truncate pr-4">
          {current.alt || 'Hình minh hoạ'}
          {images.length > 1 && (
            <span className="ml-2 text-slate-400">
              ({index + 1}/{images.length})
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Thu nhỏ (-)"
          >
            <ZoomOut size={17} />
          </button>
          <span className="text-xs font-mono w-12 text-center text-slate-300">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom(z => Math.min(3, +(z + 0.25).toFixed(2)))}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Phóng to (+)"
          >
            <ZoomIn size={17} />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Kích thước gốc (0)"
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-200 ml-1 cursor-pointer"
            title="Đóng (Esc)"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-auto p-4 sm:p-8">
        {images.length > 1 && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onChangeIndex((index - 1 + images.length) % images.length);
            }}
            className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 cursor-pointer z-10"
            aria-label="Ảnh trước"
          >
            <ChevronLeft size={22} />
          </button>
        )}

        <img
          src={current.src}
          alt={current.alt}
          onClick={e => e.stopPropagation()}
          style={{ transform: `scale(${zoom})`, transition: 'transform 150ms ease' }}
          className="max-h-[82vh] max-w-[90vw] object-contain rounded-lg shadow-2xl select-none"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onChangeIndex((index + 1) % images.length);
            }}
            className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50 hover:bg-black/75 text-white border border-white/15 cursor-pointer z-10"
            aria-label="Ảnh tiếp theo"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>
  );
}
