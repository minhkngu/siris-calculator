import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Clock, FileEdit, FilePlus2, FileX2, History, Search, X } from 'lucide-react';
import type { WikiDiffLine, WikiManifest, WikiPageMeta } from './types';
import { normalizeVietnamese } from './wikiUtils';

export type WikiHistoryTab = 'page' | 'all';

interface WikiHistoryPanelProps {
  open: boolean;
  tab: WikiHistoryTab;
  onChangeTab: (tab: WikiHistoryTab) => void;
  activePage: WikiPageMeta | null;
  manifest: WikiManifest;
  onClose: () => void;
  onNavigate: (slug: string) => void;
}

export function formatHistoryDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function ActionBadge({ action }: { action: 'created' | 'updated' | 'removed' }) {
  if (action === 'created') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <FilePlus2 size={11} />
        <span>Tạo mới</span>
      </span>
    );
  }
  if (action === 'removed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        <FileX2 size={11} />
        <span>Đã xoá</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
      <FileEdit size={11} />
      <span>Cập nhật</span>
    </span>
  );
}

function RevisionDiffBox({
  diff,
  truncated,
}: {
  diff: WikiDiffLine[];
  truncated?: boolean;
}) {
  if (diff.length === 0) return null;
  let lastHeading: string | undefined;

  return (
    <div className="mt-2 rounded-lg border border-slate-200/90 bg-slate-50/70 overflow-hidden text-[11px] font-mono">
      <div className="divide-y divide-slate-200/60 max-h-64 overflow-y-auto custom-scrollbar">
        {diff.map((line, idx) => {
          const showHeading = line.heading && line.heading !== lastHeading;
          if (line.heading) lastHeading = line.heading;
          return (
            <div key={`${line.type}-${idx}`}>
              {showHeading && (
                <div className="px-2.5 py-1 bg-slate-100/90 text-[10px] font-sans font-semibold text-slate-500 border-b border-slate-200/70">
                  Mục: {line.heading}
                </div>
              )}
              <div
                className={`px-2.5 py-1 flex items-start gap-2 leading-relaxed break-words ${
                  line.type === 'remove'
                    ? 'bg-rose-50/90 text-rose-800 border-l-2 border-rose-400'
                    : 'bg-emerald-50/90 text-emerald-800 border-l-2 border-emerald-500'
                }`}
              >
                <span className="select-none font-bold shrink-0 w-3 text-center">
                  {line.type === 'remove' ? '-' : '+'}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap">{line.text}</span>
              </div>
            </div>
          );
        })}
      </div>
      {truncated && (
        <div className="px-2.5 py-1 bg-slate-100/80 text-[10px] font-sans text-slate-500 border-t border-slate-200/70">
          Còn thêm thay đổi khác...
        </div>
      )}
    </div>
  );
}

export function WikiHistoryPanel({
  open,
  tab,
  onChangeTab,
  activePage,
  manifest,
  onClose,
  onNavigate,
}: WikiHistoryPanelProps) {
  const [filter, setFilter] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    setFilter('');
    setExpandedKeys(new Set());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const pageHistory = activePage?.history ?? [];
  const changelog = manifest.changelog ?? [];

  const filteredChangelog = useMemo(() => {
    const q = normalizeVietnamese(filter.trim());
    if (!q) return changelog;
    return changelog
      .map(item => {
        const noteMatch = item.note && normalizeVietnamese(item.note).includes(q);
        const matchedChanges = noteMatch
          ? item.changes
          : item.changes.filter(
              c =>
                normalizeVietnamese(c.title).includes(q) ||
                normalizeVietnamese(c.summary).includes(q),
            );
        if (matchedChanges.length === 0) return null;
        return { ...item, changes: matchedChanges };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [changelog, filter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Lịch sử chỉnh sửa Wiki"
    >
      <div
        className="w-full max-w-lg h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-brand-50 text-brand-700">
              <History size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Lịch sử chỉnh sửa</h2>
              <p className="text-[11px] text-slate-500 truncate max-w-[260px]">
                {tab === 'page' && activePage ? activePage.title : 'Nhật ký đồng bộ toàn bộ Wiki'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-200 flex gap-1.5 bg-slate-50/70">
          <button
            type="button"
            onClick={() => onChangeTab('page')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'page'
                ? 'bg-white text-brand-800 shadow-xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Bài viết này</span>
            {pageHistory.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-brand-50 text-brand-700 font-bold">
                {pageHistory.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('all')}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'all'
                ? 'bg-white text-brand-800 shadow-xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Toàn bộ Wiki</span>
            {changelog.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200/80 text-slate-700 font-bold">
                {changelog.length}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-5">
          {tab === 'page' ? (
            pageHistory.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Chưa có lịch sử chỉnh sửa cho bài viết này. Chạy <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">npm run wiki:sync</code> để bắt đầu ghi nhận.
              </div>
            ) : (
              <div className="relative pl-5 space-y-5 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                {pageHistory.map((rev, idx) => {
                  const key = `page-${rev.contentHash}-${idx}`;
                  const hasDiff = (rev.diff?.length ?? 0) > 0;
                  const isExpanded = idx === 0 ? !expandedKeys.has(key) : expandedKeys.has(key);
                  return (
                    <div key={key} className="relative">
                      <span
                        className={`absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs ${
                          rev.action === 'created' ? 'bg-emerald-500' : 'bg-sky-500'
                        }`}
                      />
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <ActionBadge action={rev.action} />
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Clock size={11} />
                            <span>{formatHistoryDate(rev.timestamp)}</span>
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-800">{rev.summary}</p>
                        {rev.note && (
                          <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                            Ghi chú: {rev.note}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                          {rev.addedLines > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono font-semibold">
                              +{rev.addedLines}
                            </span>
                          )}
                          {rev.removedLines > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-mono font-semibold">
                              -{rev.removedLines}
                            </span>
                          )}
                          {rev.changedHeadings.map(h => (
                            <span
                              key={h}
                              className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 truncate max-w-[200px]"
                            >
                              {h}
                            </span>
                          ))}
                        </div>
                        {hasDiff && (
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleExpand(key)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:text-brand-900 cursor-pointer"
                            >
                              {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              <span>{isExpanded ? 'Ẩn chi tiết thay đổi' : 'Xem chi tiết nội dung thay đổi'}</span>
                            </button>
                            {isExpanded && <RevisionDiffBox diff={rev.diff!} truncated={rev.diffTruncated} />}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                  placeholder="Lọc theo tên bài hoặc ghi chú..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-brand-700"
                />
              </div>

              {filteredChangelog.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Không có bản ghi lịch sử nào phù hợp.
                </div>
              ) : (
                <div className="space-y-5">
                  {filteredChangelog.map(item => (
                    <div key={item.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          {formatHistoryDate(item.timestamp)}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {item.changes.length} thay đổi
                        </span>
                      </div>
                      {item.note && (
                        <div className="text-xs text-brand-900 bg-brand-50/70 border border-brand-100 rounded-xl px-3 py-2 font-medium">
                          {item.note}
                        </div>
                      )}
                      <div className="space-y-1.5">
                        {item.changes.map(ch => {
                          const key = `all-${item.id}-${ch.slug}-${ch.action}`;
                          const hasDiff = (ch.diff?.length ?? 0) > 0;
                          const isExpanded = expandedKeys.has(key);
                          return (
                            <div
                              key={key}
                              className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  disabled={ch.action === 'removed'}
                                  onClick={() => {
                                    if (ch.action !== 'removed') {
                                      onNavigate(ch.slug);
                                      onClose();
                                    }
                                  }}
                                  className={`text-left text-xs font-semibold truncate flex-1 ${
                                    ch.action === 'removed'
                                      ? 'text-slate-500 cursor-default'
                                      : 'text-slate-900 hover:text-brand-700 cursor-pointer'
                                  }`}
                                >
                                  {ch.title}
                                </button>
                                <ActionBadge action={ch.action} />
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span className="truncate">{ch.summary}</span>
                                <span className="shrink-0 font-mono space-x-1">
                                  {ch.addedLines > 0 && <span className="text-emerald-700">+{ch.addedLines}</span>}
                                  {ch.removedLines > 0 && <span className="text-rose-700">-{ch.removedLines}</span>}
                                </span>
                              </div>
                              {hasDiff && (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(key)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:text-brand-900 cursor-pointer"
                                  >
                                    {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                    <span>Chi tiết</span>
                                  </button>
                                  {isExpanded && <RevisionDiffBox diff={ch.diff!} truncated={ch.diffTruncated} />}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
