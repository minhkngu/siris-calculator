import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Folder,
  FolderOpen,
  History,
  Link2,
  List,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { WikiManifest, WikiPageMeta, WikiTreeNode } from './types';
import { clearWikiCache, fetchWikiManifest, fetchWikiPageContent, getWikiAssetUrl } from './wikiData';
import { flattenTreeOrder } from './wikiUtils';
import { WikiCommandPalette } from './WikiCommandPalette';
import { WikiHistoryPanel, formatHistoryDate, type WikiHistoryTab } from './WikiHistoryPanel';
import { WikiLightbox, type LightboxImage } from './WikiLightbox';
import { WikiMarkdown } from './WikiMarkdown';

const PINNED_STORAGE_KEY = 'siris-wiki:pinned:v1';
const RECENT_STORAGE_KEY = 'siris-wiki:recent:v1';

function readLocalList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeLocalList(key: string, items: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage failures.
  }
}

function findFolderAncestors(tree: WikiTreeNode[], targetSlug: string, acc: string[] = []): string[] | null {
  for (const node of tree) {
    if (node.type === 'page') {
      if (node.slug === targetSlug) return acc;
    } else {
      const found = findFolderAncestors(node.children, targetSlug, [...acc, node.slug]);
      if (found) return found;
    }
  }
  return null;
}

function isRecentlyUpdated(page?: WikiPageMeta): boolean {
  if (!page) return false;
  const ts = page.history?.[0]?.timestamp || page.updatedAt;
  if (!ts) return false;
  const ms = Date.parse(ts);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms <= 7 * 24 * 60 * 60 * 1000;
}

function TreeBranch({
  nodes,
  pageMap,
  activeSlug,
  expandedFolders,
  onToggleFolder,
  onSelectPage,
  depth = 0,
}: {
  nodes: WikiTreeNode[];
  pageMap: Map<string, WikiPageMeta>;
  activeSlug: string;
  expandedFolders: Set<string>;
  onToggleFolder: (slug: string) => void;
  onSelectPage: (slug: string) => void;
  depth?: number;
}) {
  return (
    <ul className={depth > 0 ? 'pl-3 ml-2 border-l border-slate-200/80 space-y-0.5 mt-0.5' : 'space-y-0.5'}>
      {nodes.map(node => {
        if (node.type === 'folder') {
          const isOpen = expandedFolders.has(node.slug);
          return (
            <li key={node.slug}>
              <button
                type="button"
                onClick={() => onToggleFolder(node.slug)}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer text-left"
              >
                {isOpen ? <ChevronDown size={14} className="text-slate-400 shrink-0" /> : <ChevronRight size={14} className="text-slate-400 shrink-0" />}
                {isOpen ? <FolderOpen size={14} className="text-brand-700 shrink-0" /> : <Folder size={14} className="text-slate-400 shrink-0" />}
                <span className="truncate">{node.name}</span>
              </button>
              {isOpen && (
                <TreeBranch
                  nodes={node.children}
                  pageMap={pageMap}
                  activeSlug={activeSlug}
                  expandedFolders={expandedFolders}
                  onToggleFolder={onToggleFolder}
                  onSelectPage={onSelectPage}
                  depth={depth + 1}
                />
              )}
            </li>
          );
        }

        const isActive = node.slug === activeSlug;
        const recent = isRecentlyUpdated(pageMap.get(node.slug));
        return (
          <li key={node.slug}>
            <button
              type="button"
              onClick={() => onSelectPage(node.slug)}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer text-left ${
                isActive
                  ? 'bg-brand-50 text-brand-900 font-semibold border border-brand-100'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileText size={13} className={`shrink-0 ${isActive ? 'text-brand-700' : 'text-slate-400'}`} />
              <span className="truncate flex-1">{node.title}</span>
              {recent && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-brand-700 shrink-0"
                  title="Cập nhật gần đây"
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function WikiApp({
  requestedDoc,
}: {
  requestedDoc?: { slug: string; seq: number } | null;
}) {
  const [manifest, setManifest] = useState<WikiManifest | null>(null);
  const [manifestLoading, setManifestLoading] = useState(true);
  const [manifestError, setManifestError] = useState<string | null>(null);

  const [activeSlug, setActiveSlug] = useState<string>(() => {
    if (requestedDoc?.slug) return requestedDoc.slug;
    const params = new URLSearchParams(window.location.search);
    return params.get('doc') || '';
  });
  const [pendingHeadingId, setPendingHeadingId] = useState<string | null>(() => {
    const h = window.location.hash.replace(/^#/, '');
    return h || null;
  });

  useEffect(() => {
    if (requestedDoc?.slug) {
      setPendingHeadingId(null);
      setActiveSlug(requestedDoc.slug);
    }
  }, [requestedDoc]);

  const [pageContent, setPageContent] = useState<string>('');
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [pinnedSlugs, setPinnedSlugs] = useState<string[]>(() => readLocalList(PINNED_STORAGE_KEY));
  const [recentSlugs, setRecentSlugs] = useState<string[]>(() => readLocalList(RECENT_STORAGE_KEY));
  const [checklistState, setChecklistState] = useState<Record<string, Record<number, boolean>>>({});

  const [activeHeadingId, setActiveHeadingId] = useState<string>('');
  const [readingProgress, setReadingProgress] = useState(0);
  const [copiedLinkToast, setCopiedLinkToast] = useState(false);

  const [lightboxImages, setLightboxImages] = useState<LightboxImage[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<WikiHistoryTab>('page');

  const openHistory = useCallback((tab: WikiHistoryTab) => {
    setHistoryTab(tab);
    setHistoryOpen(true);
    setMobileDrawerOpen(false);
  }, []);

  const articleRef = useRef<HTMLElement>(null);

  const loadManifest = useCallback(async (force = false) => {
    setManifestLoading(true);
    setManifestError(null);
    try {
      const data = await fetchWikiManifest(force);
      setManifest(data);
      if (data && data.pages.length > 0) {
        setActiveSlug(prev => {
          if (prev && data.pages.some(p => p.slug === prev)) return prev;
          const ordered = flattenTreeOrder(data.tree);
          return ordered[0] || data.pages[0].slug;
        });
      }
    } catch (err) {
      setManifestError(err instanceof Error ? err.message : 'Không tải được dữ liệu Wiki.');
    } finally {
      setManifestLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadManifest(false);
  }, [loadManifest]);

  const pageMap = useMemo(
    () => new Map<string, WikiPageMeta>(manifest ? manifest.pages.map(p => [p.slug, p]) : []),
    [manifest],
  );
  const activePage = activeSlug ? pageMap.get(activeSlug) ?? null : null;

  const orderedSlugs = useMemo(() => (manifest ? flattenTreeOrder(manifest.tree) : []), [manifest]);
  const activeOrderIndex = orderedSlugs.indexOf(activeSlug);
  const prevPage = activeOrderIndex > 0 ? pageMap.get(orderedSlugs[activeOrderIndex - 1]) ?? null : null;
  const nextPage =
    activeOrderIndex >= 0 && activeOrderIndex < orderedSlugs.length - 1
      ? pageMap.get(orderedSlugs[activeOrderIndex + 1]) ?? null
      : null;

  // Auto-expand ancestor folders for active page
  useEffect(() => {
    if (!manifest || !activeSlug) return;
    const ancestors = findFolderAncestors(manifest.tree, activeSlug);
    if (ancestors && ancestors.length > 0) {
      setExpandedFolders(prev => {
        const next = new Set(prev);
        for (const a of ancestors) next.add(a);
        return next;
      });
    }
  }, [manifest, activeSlug]);

  // Load page markdown content
  useEffect(() => {
    if (!activePage || !manifest) return;
    let cancelled = false;
    setPageLoading(true);
    setPageError(null);

    fetchWikiPageContent(activePage.storagePath, manifest.bucket || 'wiki', false, activePage.contentHash)
      .then(content => {
        if (cancelled) return;
        setPageContent(content);
        setPageLoading(false);
      })
      .catch(err => {
        if (cancelled) return;
        setPageError(err instanceof Error ? err.message : 'Không tải được bài viết.');
        setPageLoading(false);
      });

    // Update recently viewed
    setRecentSlugs(prev => {
      const next = [activePage.slug, ...prev.filter(s => s !== activePage.slug)].slice(0, 8);
      writeLocalList(RECENT_STORAGE_KEY, next);
      return next;
    });

    // Sync URL query params cleanly
    const url = new URL(window.location.href);
    url.searchParams.set('tab', 'wiki');
    url.searchParams.set('doc', activePage.slug);
    if (!pendingHeadingId) url.hash = '';
    window.history.replaceState(null, '', url.toString());

    return () => {
      cancelled = true;
    };
  }, [activePage, manifest, pendingHeadingId]);

  // Scroll to heading after page finishes loading
  useEffect(() => {
    if (pageLoading || !pageContent) return;
    if (pendingHeadingId) {
      const timer = window.setTimeout(() => {
        const el = document.getElementById(pendingHeadingId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setActiveHeadingId(pendingHeadingId);
        }
        setPendingHeadingId(null);
      }, 60);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pageLoading, pageContent, pendingHeadingId]);

  // Keyboard shortcuts: Cmd/Ctrl+K or '/' opens search palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(prev => !prev);
        return;
      }
      if (e.key === '/' && !paletteOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          setPaletteOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  // Reading progress bar + IntersectionObserver TOC scroll-spy
  useEffect(() => {
    const updateProgress = () => {
      const el = articleRef.current;
      if (!el) {
        setReadingProgress(0);
        return;
      }
      const rect = el.getBoundingClientRect();
      const total = Math.max(1, el.offsetHeight - window.innerHeight * 0.6);
      const scrolled = Math.min(total, Math.max(0, -rect.top + 80));
      setReadingProgress(Math.round((scrolled / total) * 100));
    };

    window.addEventListener('scroll', updateProgress, { passive: true });
    updateProgress();
    return () => window.removeEventListener('scroll', updateProgress);
  }, [pageContent, activeSlug]);

  useEffect(() => {
    if (!activePage || activePage.headings.length === 0 || pageLoading) return;
    const headingEls = activePage.headings
      .map(h => document.getElementById(h.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (headingEls.length === 0) return;

    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.filter(e => e.isIntersecting);
        if (visible.length > 0) {
          setActiveHeadingId(visible[0].target.id);
        }
      },
      { rootMargin: '-90px 0px -65% 0px', threshold: 0.1 },
    );

    for (const el of headingEls) observer.observe(el);
    return () => observer.disconnect();
  }, [activePage, pageLoading, pageContent]);

  const navigateTo = useCallback((slug: string, headingId?: string) => {
    setMobileDrawerOpen(false);
    setMobileTocOpen(false);
    if (slug === activeSlug && headingId) {
      const el = document.getElementById(headingId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveHeadingId(headingId);
        const url = new URL(window.location.href);
        url.hash = headingId;
        window.history.replaceState(null, '', url.toString());
      }
      return;
    }
    setPendingHeadingId(headingId || null);
    setActiveSlug(slug);
  }, [activeSlug]);

  const handleToggleFolder = useCallback((folderSlug: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderSlug)) next.delete(folderSlug);
      else next.add(folderSlug);
      return next;
    });
  }, []);

  const handleTogglePin = useCallback((slug: string) => {
    setPinnedSlugs(prev => {
      const next = prev.includes(slug) ? prev.filter(s => s !== slug) : [slug, ...prev];
      writeLocalList(PINNED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleRefresh = useCallback(async () => {
    clearWikiCache();
    await loadManifest(true);
    if (activePage && manifest) {
      setPageLoading(true);
      try {
        const fresh = await fetchWikiPageContent(activePage.storagePath, manifest.bucket || 'wiki', true, activePage.contentHash);
        setPageContent(fresh);
      } finally {
        setPageLoading(false);
      }
    }
  }, [loadManifest, activePage, manifest]);

  const copyUrl = useCallback(async (headingId?: string) => {
    if (!activePage) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', 'wiki');
    url.searchParams.set('doc', activePage.slug);
    url.hash = headingId ? headingId : '';
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedLinkToast(true);
      window.setTimeout(() => setCopiedLinkToast(false), 2000);
    } catch {
      // Ignore clipboard failures.
    }
  }, [activePage]);

  const getAssetUrl = useCallback(
    (storagePath: string) => getWikiAssetUrl(storagePath, manifest?.bucket || 'wiki'),
    [manifest?.bucket],
  );

  const activeCheckMap = checklistState[activeSlug] || {};
  const hasCheckedAny = Object.values(activeCheckMap).some(Boolean);

  if (manifestLoading) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center shadow-xs">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
          <RefreshCw size={16} className="animate-spin text-brand-700" />
          <span>Đang tải Sổ tay vận hành...</span>
        </div>
      </div>
    );
  }

  if (manifestError) {
    return (
      <div className="rounded-2xl bg-white border border-rose-200 p-6 text-center shadow-xs max-w-xl mx-auto">
        <p className="text-sm font-semibold text-rose-700 mb-2">Không tải được dữ liệu Wiki</p>
        <p className="text-xs text-slate-600 mb-4">{manifestError}</p>
        <button
          type="button"
          onClick={() => loadManifest(true)}
          className="px-4 py-2 rounded-lg bg-brand-700 text-white text-xs font-semibold hover:bg-brand-800 cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!manifest || manifest.pages.length === 0) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 max-w-2xl mx-auto shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="p-2 rounded-xl bg-brand-50 text-brand-700">
            <BookOpen size={20} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Wiki vận hành chưa có dữ liệu</h2>
            <p className="text-xs text-slate-500">Đồng bộ thư mục Obsidian lên Supabase Storage để bắt đầu.</p>
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700 space-y-2">
          <p><strong>Bước 1:</strong> Thêm vào file <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">.env.local</code>:</p>
          <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono overflow-x-auto">{`WIKI_SOURCE_DIR="/duong-dan/toi/thu-muc/Sổ tay quản gia"\nSUPABASE_SERVICE_ROLE_KEY="your_service_role_key"`}</pre>
          <p><strong>Bước 2:</strong> Chạy lệnh đồng bộ (tự nén ảnh sang WebP):</p>
          <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono overflow-x-auto">npm run wiki:sync</pre>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => loadManifest(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-700 text-white text-xs font-semibold hover:bg-brand-800 cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Kiểm tra lại</span>
          </button>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-slate-200 space-y-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="w-full flex items-center justify-start gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs text-slate-500 transition-colors cursor-pointer"
        >
          <Search size={14} className="text-slate-400 shrink-0" />
          <span className="truncate">Tìm bài viết, quy trình...</span>
        </button>

        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {manifest.pages.length} bài viết
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-brand-700 cursor-pointer"
            title="Làm mới dữ liệu từ Supabase"
          >
            <RefreshCw size={12} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-2.5 space-y-4">
        {pinnedSlugs.length > 0 && (
          <div>
            <div className="px-2 mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Pin size={11} className="text-brand-700" />
              <span>Đã ghim</span>
            </div>
            <ul className="space-y-0.5">
              {pinnedSlugs.map(slug => {
                const p = pageMap.get(slug);
                if (!p) return null;
                return (
                  <li key={slug}>
                    <button
                      type="button"
                      onClick={() => navigateTo(slug)}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                        slug === activeSlug
                          ? 'bg-brand-50 text-brand-900 font-semibold'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Pin size={12} className="text-brand-700 shrink-0" />
                      <span className="truncate">{p.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div>
          <div className="px-2 mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Mục lục tài liệu
          </div>
          <TreeBranch
            nodes={manifest.tree}
            pageMap={pageMap}
            activeSlug={activeSlug}
            expandedFolders={expandedFolders}
            onToggleFolder={handleToggleFolder}
            onSelectPage={slug => navigateTo(slug)}
          />
        </div>

        {recentSlugs.length > 1 && (
          <div>
            <div className="px-2 mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Clock size={11} />
              <span>Xem gần đây</span>
            </div>
            <ul className="space-y-0.5">
              {recentSlugs
                .filter(s => s !== activeSlug)
                .slice(0, 4)
                .map(slug => {
                  const p = pageMap.get(slug);
                  if (!p) return null;
                  return (
                    <li key={slug}>
                      <button
                        type="button"
                        onClick={() => navigateTo(slug)}
                        className="w-full flex items-center gap-2 px-2.5 py-1 rounded-lg text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 text-left cursor-pointer"
                      >
                        <span className="truncate">{p.title}</span>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </div>
        )}
      </div>

      <div className="p-2.5 border-t border-slate-200 bg-slate-50/60">
        <button
          type="button"
          onClick={() => openHistory('all')}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-white hover:text-brand-800 border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <History size={14} className="text-brand-700" />
            <span>Lịch sử chỉnh sửa</span>
          </span>
          {(manifest.changelog?.length ?? 0) > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-brand-50 text-brand-700">
              {manifest.changelog!.length}
            </span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Reading progress bar */}
      <div className="fixed top-0 left-0 right-0 h-0.5 z-40 pointer-events-none bg-transparent print:hidden">
        <div
          className="h-full bg-brand-700 transition-[width] duration-150"
          style={{ width: `${readingProgress}%` }}
        />
      </div>

      {/* Mobile toolbar */}
      <div className="flex lg:hidden items-center justify-between gap-2 mb-3 print:hidden">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-xs cursor-pointer"
        >
          <Menu size={15} />
          <span>Danh mục Wiki</span>
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-500 shadow-xs cursor-pointer"
        >
          <Search size={14} />
          <span className="truncate">Tìm bài viết...</span>
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/45" onClick={() => setMobileDrawerOpen(false)}>
          <div
            className="w-80 max-w-[85vw] h-full bg-white shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <span className="text-sm font-bold text-slate-900">Sổ tay quản gia</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{sidebarContent}</div>
          </div>
        </div>
      )}

      <div className="flex items-start gap-5">
        {/* Desktop Left Sidebar */}
        {!sidebarCollapsed && (
          <aside className="hidden lg:flex w-72 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden flex-col print:hidden">
            {sidebarContent}
          </aside>
        )}

        {/* Center Reading Pane */}
        <article
          ref={articleRef}
          className="min-w-0 flex-1 rounded-2xl bg-white border border-slate-200 shadow-xs p-4 sm:p-7 lg:p-8"
        >
          {activePage && (
            <>
              {/* Top bar inside article */}
              <div className="flex items-center justify-between gap-3 flex-wrap pb-4 mb-5 border-b border-slate-200 print:hidden">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(c => !c)}
                    className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                    title={sidebarCollapsed ? 'Hiện danh mục' : 'Thu gọn danh mục'}
                  >
                    {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
                  </button>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                    <span>Wiki</span>
                    {activePage.breadcrumb.map(seg => (
                      <span key={seg} className="flex items-center gap-1.5 truncate">
                        <ChevronRight size={13} className="text-slate-300 shrink-0" />
                        <span className="truncate">{seg}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {hasCheckedAny && (
                    <button
                      type="button"
                      onClick={() =>
                        setChecklistState(prev => {
                          const next = { ...prev };
                          delete next[activeSlug];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Đặt lại checklist</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleTogglePin(activePage.slug)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      pinnedSlugs.includes(activePage.slug)
                        ? 'bg-brand-50 text-brand-800 border-brand-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Pin size={13} />
                    <span className="hidden sm:inline">
                      {pinnedSlugs.includes(activePage.slug) ? 'Đã ghim' : 'Ghim'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => copyUrl()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    {copiedLinkToast ? <Check size={13} className="text-emerald-600" /> : <Link2 size={13} />}
                    <span className="hidden sm:inline">{copiedLinkToast ? 'Đã chép link' : 'Chép link'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openHistory('page')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    title="Xem lịch sử chỉnh sửa bài viết"
                  >
                    <History size={13} className="text-brand-700" />
                    <span className="hidden sm:inline">Lịch sử</span>
                    {(activePage.history?.length ?? 0) > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-brand-50 text-brand-700">
                        {activePage.history!.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    title="In hoặc lưu PDF"
                  >
                    <Printer size={13} />
                    <span className="hidden sm:inline">In</span>
                  </button>
                </div>
              </div>

              {/* Title + Metadata */}
              <header className="mb-6">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  {activePage.title}
                </h1>
                <div className="flex items-center gap-3 flex-wrap mt-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={13} />
                    <span>{activePage.readingMinutes} phút đọc</span>
                  </span>
                  {activePage.updatedAt && (
                    <button
                      type="button"
                      onClick={() => openHistory('page')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-brand-50 hover:text-brand-800 text-slate-600 transition-colors cursor-pointer"
                      title="Xem lịch sử chỉnh sửa"
                    >
                      <History size={11} />
                      <span>Cập nhật: {activePage.updatedAt}</span>
                    </button>
                  )}
                  {activePage.tags.map(tag => (
                    <span key={tag} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                      #{tag}
                    </span>
                  ))}
                </div>
              </header>

              {/* Mobile collapsible TOC */}
              {activePage.headings.length > 0 && (
                <div className="xl:hidden mb-5 rounded-xl border border-slate-200 bg-slate-50/70 print:hidden">
                  <button
                    type="button"
                    onClick={() => setMobileTocOpen(o => !o)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <List size={14} className="text-brand-700" />
                      <span>Mục lục bài viết ({activePage.headings.length})</span>
                    </span>
                    <ChevronDown size={15} className={`transition-transform ${mobileTocOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {mobileTocOpen && (
                    <ul className="px-3.5 pb-3 space-y-1 border-t border-slate-200/80 pt-2">
                      {activePage.headings.map(h => (
                        <li key={h.id} style={{ paddingLeft: `${(h.level - 1) * 12}px` }}>
                          <button
                            type="button"
                            onClick={() => navigateTo(activePage.slug, h.id)}
                            className="text-left text-xs text-slate-600 hover:text-brand-700 py-0.5 cursor-pointer"
                          >
                            {h.text}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Article Body */}
              {pageLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">Đang tải nội dung bài viết...</div>
              ) : pageError ? (
                <div className="py-8 text-center">
                  <p className="text-sm text-rose-600 mb-3">{pageError}</p>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    className="px-3 py-1.5 rounded-lg bg-brand-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Tải lại
                  </button>
                </div>
              ) : (
                <WikiMarkdown
                  rawMarkdown={pageContent}
                  pageSlug={activePage.slug}
                  pageTitle={activePage.title}
                  manifest={manifest}
                  getAssetUrl={getAssetUrl}
                  checkedItems={activeCheckMap}
                  onToggleChecklist={idx =>
                    setChecklistState(prev => ({
                      ...prev,
                      [activeSlug]: {
                        ...(prev[activeSlug] || {}),
                        [idx]: !(prev[activeSlug]?.[idx] ?? false),
                      },
                    }))
                  }
                  onNavigate={navigateTo}
                  onOpenLightbox={(imgs, idx) => {
                    setLightboxImages(imgs);
                    setLightboxIndex(idx);
                  }}
                  onCopySectionLink={id => copyUrl(id)}
                />
              )}

              {/* Inline Recent Revision Summary */}
              {(activePage.history?.length ?? 0) > 0 && (
                <section className="mt-10 pt-6 border-t border-slate-200 print:hidden">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <History size={15} className="text-brand-700" />
                      <span>Lịch sử chỉnh sửa gần nhất</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => openHistory('page')}
                      className="text-xs font-semibold text-brand-700 hover:text-brand-900 cursor-pointer"
                    >
                      Xem tất cả ({activePage.history!.length})
                    </button>
                  </div>
                  <div className="space-y-2">
                    {activePage.history!.slice(0, 3).map((rev, idx) => {
                      const firstRemoved = rev.diff?.find(d => d.type === 'remove');
                      const firstAdded = rev.diff?.find(d => d.type === 'add');
                      return (
                        <div
                          key={`${rev.contentHash}-${idx}`}
                          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    rev.action === 'created'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-sky-50 text-sky-700 border border-sky-200'
                                  }`}
                                >
                                  {rev.action === 'created' ? 'Tạo mới' : 'Cập nhật'}
                                </span>
                                <span className="font-medium text-slate-800 truncate">{rev.summary}</span>
                              </div>
                              {rev.note && (
                                <p className="text-[11px] text-slate-500 mt-0.5 truncate">Ghi chú: {rev.note}</p>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {formatHistoryDate(rev.timestamp)}
                            </span>
                          </div>
                          {(firstRemoved || firstAdded) && (
                            <div className="rounded-lg border border-slate-200/80 bg-white overflow-hidden font-mono text-[11px]">
                              {firstRemoved && (
                                <div className="px-2.5 py-1 bg-rose-50/80 text-rose-800 border-l-2 border-rose-400 truncate">
                                  - {firstRemoved.text}
                                </div>
                              )}
                              {firstAdded && (
                                <div className="px-2.5 py-1 bg-emerald-50/80 text-emerald-800 border-l-2 border-emerald-500 truncate">
                                  + {firstAdded.text}
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => openHistory('page')}
                                className="w-full text-left px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-[10px] font-sans font-semibold text-brand-700 border-t border-slate-200/70 cursor-pointer"
                              >
                                Xem chi tiết nội dung thay đổi →
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Backlinks Panel */}
              {activePage.backlinks.length > 0 && (
                <section className="mt-10 pt-6 border-t border-slate-200 print:hidden">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-3">
                    <Sparkles size={15} className="text-brand-700" />
                    <span>Liên kết đến bài này ({activePage.backlinks.length})</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activePage.backlinks.map(bl => (
                      <button
                        key={bl.fromSlug}
                        type="button"
                        onClick={() => navigateTo(bl.fromSlug)}
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-brand-700/40 hover:bg-brand-50/40 transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-brand-800">{bl.fromTitle}</div>
                        <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{bl.snippet}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Prev / Next Navigation */}
              {(prevPage || nextPage) && (
                <nav className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 print:hidden">
                  {prevPage ? (
                    <button
                      type="button"
                      onClick={() => navigateTo(prevPage.slug)}
                      className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-brand-700/40 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                    >
                      <ArrowLeft size={16} className="text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">Bài trước</div>
                        <div className="text-xs font-semibold text-slate-800 truncate">{prevPage.title}</div>
                      </div>
                    </button>
                  ) : (
                    <div />
                  )}

                  {nextPage && (
                    <button
                      type="button"
                      onClick={() => navigateTo(nextPage.slug)}
                      className="flex items-center justify-end gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-brand-700/40 hover:bg-slate-50 transition-colors text-right cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">Bài tiếp theo</div>
                        <div className="text-xs font-semibold text-slate-800 truncate">{nextPage.title}</div>
                      </div>
                      <ArrowRight size={16} className="text-slate-400 shrink-0" />
                    </button>
                  )}
                </nav>
              )}
            </>
          )}
        </article>

        {/* Desktop Right TOC Sidebar */}
        {activePage && activePage.headings.length > 0 && (
          <aside className="hidden xl:block w-60 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto custom-scrollbar print:hidden">
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                Trên trang này
              </div>
              <ul className="space-y-1 border-l border-slate-200">
                {activePage.headings.map(h => {
                  const active = activeHeadingId === h.id;
                  return (
                    <li key={h.id} style={{ paddingLeft: `${(h.level - 1) * 10 + 10}px` }}>
                      <button
                        type="button"
                        onClick={() => navigateTo(activePage.slug, h.id)}
                        className={`text-left text-xs leading-snug py-1 transition-colors cursor-pointer block w-full ${
                          active
                            ? 'text-brand-700 font-semibold'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {h.text}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        )}
      </div>

      <WikiCommandPalette
        open={paletteOpen}
        manifest={manifest}
        pinnedSlugs={pinnedSlugs}
        recentSlugs={recentSlugs}
        onClose={() => setPaletteOpen(false)}
        onSelect={navigateTo}
      />

      <WikiLightbox
        images={lightboxImages}
        index={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />

      <WikiHistoryPanel
        open={historyOpen}
        tab={historyTab}
        onChangeTab={setHistoryTab}
        activePage={activePage}
        manifest={manifest}
        onClose={() => setHistoryOpen(false)}
        onNavigate={slug => navigateTo(slug)}
      />
    </>
  );
}
