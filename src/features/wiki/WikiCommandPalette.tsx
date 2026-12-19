import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, FileText, Hash, Pin, Search, X } from 'lucide-react';
import type { WikiManifest, WikiPageMeta } from './types';
import { searchWiki } from './wikiUtils';

interface WikiCommandPaletteProps {
  open: boolean;
  manifest: WikiManifest;
  pinnedSlugs: string[];
  recentSlugs: string[];
  onClose: () => void;
  onSelect: (slug: string, headingId?: string) => void;
}

export function WikiCommandPalette({
  open,
  manifest,
  pinnedSlugs,
  recentSlugs,
  onClose,
  onSelect,
}: WikiCommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const pageMap = useMemo(() => new Map(manifest.pages.map(p => [p.slug, p])), [manifest.pages]);

  const results = useMemo(() => searchWiki(manifest, query), [manifest, query]);

  const quickItems = useMemo(() => {
    const pinned = pinnedSlugs
      .map(s => pageMap.get(s))
      .filter((p): p is WikiPageMeta => Boolean(p))
      .map(page => ({ page, kind: 'pinned' as const }));
    const recent = recentSlugs
      .filter(s => !pinnedSlugs.includes(s))
      .map(s => pageMap.get(s))
      .filter((p): p is WikiPageMeta => Boolean(p))
      .slice(0, 5)
      .map(page => ({ page, kind: 'recent' as const }));
    return [...pinned, ...recent];
  }, [pinnedSlugs, recentSlugs, pageMap]);

  const itemCount = query.trim() ? results.length : quickItems.length;

  useEffect(() => {
    if (activeIndex >= itemCount) setActiveIndex(0);
  }, [activeIndex, itemCount]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (itemCount === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (prev + 1) % itemCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (prev - 1 + itemCount) % itemCount);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (query.trim()) {
        const hit = results[activeIndex];
        if (hit) {
          onSelect(hit.page.slug, hit.headingId);
          onClose();
        }
      } else {
        const hit = quickItems[activeIndex];
        if (hit) {
          onSelect(hit.page.slug);
          onClose();
        }
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 backdrop-blur-[2px] pt-14 sm:pt-24 px-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm nhanh Wiki"
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Tìm bài viết, quy trình, hoặc từ khoá (không cần dấu)..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Xoá từ khoá"
            >
              <X size={15} />
            </button>
          )}
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono text-slate-400 bg-slate-100 rounded border border-slate-200">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto custom-scrollbar p-2">
          {query.trim() ? (
            results.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Không tìm thấy kết quả phù hợp cho &ldquo;{query}&rdquo;
              </div>
            ) : (
              <div className="space-y-1">
                {results.map((hit, idx) => (
                  <button
                    key={`${hit.page.slug}-${hit.headingId ?? hit.matchType}`}
                    type="button"
                    onClick={() => {
                      onSelect(hit.page.slug, hit.headingId);
                      onClose();
                    }}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors flex items-start gap-3 cursor-pointer ${
                      idx === activeIndex ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0 text-brand-700">
                      {hit.matchType === 'heading' ? <Hash size={16} /> : <FileText size={16} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold truncate">{hit.page.title}</span>
                        {hit.page.breadcrumb.length > 0 && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                            {hit.page.breadcrumb.join(' / ')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{hit.snippet}</p>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : quickItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Gõ để tìm trong toàn bộ {manifest.pages.length} bài viết hướng dẫn vận hành.
            </div>
          ) : (
            <div className="space-y-1">
              {quickItems.map((item, idx) => (
                <button
                  key={`${item.kind}-${item.page.slug}`}
                  type="button"
                  onClick={() => {
                    onSelect(item.page.slug);
                    onClose();
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full text-left px-3 py-2 rounded-xl transition-colors flex items-center gap-3 cursor-pointer ${
                    idx === activeIndex ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="shrink-0 text-slate-400">
                    {item.kind === 'pinned' ? <Pin size={15} className="text-brand-700" /> : <Clock size={15} />}
                  </span>
                  <span className="text-sm font-medium truncate flex-1">{item.page.title}</span>
                  <span className="text-[11px] text-slate-400">
                    {item.kind === 'pinned' ? 'Đã ghim' : 'Gần đây'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
