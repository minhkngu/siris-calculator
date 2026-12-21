import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import { fetchCskhCatalog } from './cskhData';
import { searchCskhEntries } from './cskhSearch';
import type { CskhEntry, CskhTab } from './types';

const TABS: Array<{ id: CskhTab; label: string }> = [
  { id: 'templates', label: 'Mẫu câu' },
  { id: 'pricing', label: 'Bảng giá phòng' },
  { id: 'info', label: 'Thông tin & Quy định' },
  { id: 'difficult', label: 'Ca khó' },
  { id: 'items', label: 'Đền bù' },
];

const TEMPLATE_LANGS: Array<{ id: 'vi' | 'en' | 'ko'; label: string }> = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
  { id: 'ko', label: '한국어' },
];

const INFO_GROUP_ORDER = [
  'Thông tin cơ sở & Vận hành',
  'Phụ phí, Giấy tờ & Nội quy',
  'Chính sách & Ưu đãi',
];

function groupBy<T>(items: T[], getKey: (item: T) => string): Array<[string, T[]]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const list = map.get(key) || [];
    list.push(item);
    map.set(key, list);
  }
  return [...map.entries()];
}

export default function CskhApp() {
  const [entries, setEntries] = useState<CskhEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<CskhTab>('templates');
  const [templateLang, setTemplateLang] = useState<'vi' | 'en' | 'ko'>('vi');
  const [pricingFilter, setPricingFilter] = useState<'all' | 'short' | 'long'>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const [copiedKey, setCopiedKey] = useState<string>('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (ev.key === '/' && !isInput) {
        ev.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (ev.key === 'Escape' && query) {
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [query]);

  const loadCatalog = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCskhCatalog(force);
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu tra cứu CSKH.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog(false);
  }, [loadCatalog]);

  const handleCopy = useCallback(async (text: string, key: string, label?: string) => {
    await copyTextToClipboard(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey(curr => (curr === key ? '' : curr));
    }, 1800);
    setToast(label || 'Đã sao chép — dán sang Pancake');
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 1800);
  }, []);

  const handleCardClick = useCallback(
    (text: string, key: string, label?: string) => {
      if (window.getSelection()?.toString().trim()) return;
      void handleCopy(text, key, label);
    },
    [handleCopy],
  );

  const isSearching = query.trim().length > 0;

  const searchedEntries = useMemo(
    () => (isSearching ? searchCskhEntries(entries, query) : entries),
    [entries, isSearching, query],
  );

  const templates = useMemo(() => {
    const all = searchedEntries.filter(e => e.category === 'templates');
    if (isSearching) {
      // During global search, deduplicate by code (prefer active templateLang)
      const seenCodes = new Set<string>();
      const out: CskhEntry[] = [];
      for (const e of all) {
        if (e.lang === templateLang) {
          if (e.code) seenCodes.add(e.code);
          out.push(e);
        }
      }
      for (const e of all) {
        if (e.code && seenCodes.has(e.code)) continue;
        if (e.lang !== templateLang) {
          if (e.code) seenCodes.add(e.code);
          out.push(e);
        }
      }
      return out;
    }
    return all.filter(e => (e.lang || 'vi') === templateLang);
  }, [searchedEntries, isSearching, templateLang]);

  const pricingRooms = useMemo(() => {
    return searchedEntries.filter(e => {
      if (e.category !== 'rooms' && e.category !== 'longterm') return false;
      if (!isSearching) {
        if (pricingFilter === 'short' && e.pricingType !== 'short') return false;
        if (pricingFilter === 'long' && e.pricingType !== 'long') return false;
        if (branchFilter !== 'all' && e.subGroup !== branchFilter) return false;
      }
      return true;
    });
  }, [searchedEntries, isSearching, pricingFilter, branchFilter]);

  const allBranches = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if ((e.category === 'rooms' || e.category === 'longterm') && e.subGroup) {
        set.add(e.subGroup);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'vi'));
  }, [entries]);

  const infoEntries = useMemo(
    () => searchedEntries.filter(e => e.category === 'policies'),
    [searchedEntries],
  );

  const infoGroups = useMemo(() => {
    const grouped = new Map<string, CskhEntry[]>();
    for (const g of INFO_GROUP_ORDER) grouped.set(g, []);
    for (const e of infoEntries) {
      const key = e.subGroup || 'Chính sách & Ưu đãi';
      const list = grouped.get(key) || [];
      list.push(e);
      grouped.set(key, list);
    }
    return [...grouped.entries()].filter(([, list]) => list.length > 0);
  }, [infoEntries]);

  const difficultEntries = useMemo(
    () => searchedEntries.filter(e => e.category === 'difficult'),
    [searchedEntries],
  );

  const itemEntries = useMemo(
    () => searchedEntries.filter(e => e.category === 'items'),
    [searchedEntries],
  );

  const tabCounts: Record<CskhTab, number> = useMemo(
    () => ({
      templates: entries.filter(e => e.category === 'templates' && (e.lang || 'vi') === templateLang).length,
      pricing: entries.filter(e => e.category === 'rooms' || e.category === 'longterm').length,
      info: entries.filter(e => e.category === 'policies').length,
      difficult: entries.filter(e => e.category === 'difficult').length,
      items: entries.filter(e => e.category === 'items').length,
    }),
    [entries, templateLang],
  );

  if (loading) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200/80 p-12 text-center shadow-xs">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-slate-500">
          <RefreshCw size={16} className="animate-spin text-brand-700" />
          <span>Đang tải dữ liệu tra cứu CSKH...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl bg-white border border-rose-200 p-8 text-center shadow-xs max-w-md mx-auto">
        <p className="text-sm font-semibold text-rose-700 mb-1.5">Không tải được dữ liệu CSKH</p>
        <p className="text-xs text-slate-500 mb-4">{error}</p>
        <button
          type="button"
          onClick={() => loadCatalog(true)}
          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const renderTemplatesSection = () => (
    <section className="space-y-3.5">
      {!isSearching && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/60">
            {TEMPLATE_LANGS.map(l => (
              <button
                key={l.id}
                type="button"
                onClick={() => setTemplateLang(l.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  templateLang === l.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-400 tabular-nums">{templates.length} mẫu câu</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {templates.map(entry => {
          const isCopied = copiedKey === `tpl-${entry.id}`;
          const avail = (entry.availableLangs || []).filter(l => entry.langTexts?.[l]);
          return (
            <div
              key={entry.id}
              onClick={() => handleCardClick(entry.body, `tpl-${entry.id}`)}
              className="rounded-2xl bg-white border border-slate-200/80 hover:border-brand-700/40 hover:bg-slate-50/40 shadow-2xs p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {entry.code && (
                      <span className="text-[11px] font-mono font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">
                        {entry.code}
                      </span>
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                      {entry.title}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {avail.length > 1 &&
                    avail.map(code => {
                      const k = `tpl-${entry.id}-${code}`;
                      const upper = code.toUpperCase();
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={ev => {
                            ev.stopPropagation();
                            void handleCopy(
                              entry.langTexts![code]!,
                              k,
                              `Đã chép bản ${upper}`,
                            );
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            copiedKey === k
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200/80'
                          }`}
                        >
                          {upper}
                        </button>
                      );
                    })}

                  <button
                    type="button"
                    onClick={ev => {
                      ev.stopPropagation();
                      void handleCopy(entry.body, `tpl-${entry.id}`);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      isCopied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    {isCopied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{isCopied ? 'Đã chép' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50/80 border border-slate-200/60 px-3.5 py-3 text-[13px] leading-relaxed text-slate-700 whitespace-pre-wrap">
                {entry.body}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderPricingSection = () => {
    const shortList = pricingRooms.filter(r => r.pricingType === 'short');
    const longList = pricingRooms.filter(r => r.pricingType === 'long');
    const shortByBranch = groupBy(shortList, r => r.subGroup || 'Siris');
    const longByBranch = groupBy(longList, r => r.subGroup || 'Siris');

    return (
      <section className="space-y-5">
        {!isSearching && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/60">
                {[
                  { id: 'all', label: 'Tất cả' },
                  { id: 'short', label: 'Ngắn hạn' },
                  { id: 'long', label: 'Dài hạn' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPricingFilter(opt.id as 'all' | 'short' | 'long')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      pricingFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/60">
                <button
                  type="button"
                  onClick={() => setBranchFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    branchFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tất cả cơ sở
                </button>
                {allBranches.map(b => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBranchFilter(b)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      branchFilter === b
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{pricingRooms.length} hạng phòng</span>
          </div>
        )}

        {shortByBranch.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              Giá phòng ngắn hạn (theo đêm)
            </h3>
            {shortByBranch.map(([branch, list]) => {
              const firstPricing = list[0]?.pricing;
              const branchAmenityCopy = [
                `${branch}${firstPricing?.address ? ` (${firstPricing.address})` : ''}`,
                ...(firstPricing?.branchAmenities ? [`Tiện ích tòa nhà: ${firstPricing.branchAmenities}`] : []),
                ...(firstPricing?.branchExcluded ? [`Không hỗ trợ / Cấm: ${firstPricing.branchExcluded}`] : []),
              ].join('\n');
              return (
              <div
                key={`short-${branch}`}
                className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900">{branch}</span>
                      {firstPricing?.address && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              firstPricing.address!,
                              `addr-short-${branch}`,
                              `Đã chép địa chỉ ${branch}`,
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                            copiedKey === `addr-short-${branch}`
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white hover:bg-brand-50 text-slate-600 hover:text-brand-800 border-slate-200/80'
                          }`}
                          title="Bấm để copy địa chỉ"
                        >
                          {copiedKey === `addr-short-${branch}` ? <Check size={10} /> : <Copy size={10} />}
                          <span>{firstPricing.address}</span>
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {firstPricing?.branchAmenities && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              firstPricing.branchAmenities!,
                              `am-short-${branch}`,
                              'Đã chép tiện ích tòa nhà',
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                            copiedKey === `am-short-${branch}`
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {copiedKey === `am-short-${branch}` ? <Check size={11} /> : <Copy size={11} />}
                          <span>Tiện ích tòa nhà</span>
                        </button>
                      )}
                      {firstPricing?.branchAmenities && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(branchAmenityCopy, `b-short-${branch}`, 'Đã chép địa chỉ & tiện ích')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer"
                        >
                          <Copy size={11} />
                          <span>Copy tất cả</span>
                        </button>
                      )}
                      <span className="text-[11px] text-slate-400 tabular-nums">{list.length} phòng</span>
                    </div>
                  </div>
                  {(firstPricing?.branchAmenities || firstPricing?.branchExcluded) && (
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      {firstPricing?.branchAmenities && (
                        <span className="text-slate-600">
                          <strong className="text-slate-700">Tiện ích tòa nhà:</strong> {firstPricing.branchAmenities}
                        </span>
                      )}
                      {firstPricing?.branchExcluded && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200/70 font-medium">
                          Cấm: {firstPricing.branchExcluded}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        <th className="px-4 py-2.5">Hạng phòng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Ngày thường</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Cuối tuần</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Combo 3h / Qua đêm</th>
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Báo giá nhanh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map(room => {
                        const p = room.pricing || {};
                        const viCopy = room.copies[0]?.text || room.body;
                        const enCopy = room.copies[1]?.text || '';
                        return (
                          <tr
                            key={room.id}
                            onClick={() => handleCardClick(viCopy, `${room.id}-vi`, 'Đã chép báo giá VI')}
                            className="hover:bg-brand-50/40 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3 align-top max-w-md">
                              <div className="font-semibold text-slate-900">
                                {room.title}
                                {p.sqm && (
                                  <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                    {p.sqm}
                                  </span>
                                )}
                              </div>
                              {p.amenities && (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      p.amenities!,
                                      `am-room-${room.id}`,
                                      `Đã chép tiện ích ${room.title}`,
                                    );
                                  }}
                                  className={`mt-1 inline-flex items-start gap-1 text-left text-[11px] leading-relaxed rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors cursor-pointer ${
                                    copiedKey === `am-room-${room.id}`
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                  }`}
                                  title="Bấm để copy riêng tiện ích phòng"
                                >
                                  {copiedKey === `am-room-${room.id}` ? (
                                    <Check size={10} className="shrink-0 mt-1 text-emerald-600" />
                                  ) : (
                                    <Copy size={10} className="shrink-0 mt-1 opacity-60" />
                                  )}
                                  <span>{p.amenities}</span>
                                </button>
                              )}
                              {p.warning && (
                                <div className="text-[11px] text-amber-700 mt-0.5">{p.warning}</div>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top whitespace-nowrap">
                              {p.weekday && p.weekday !== '—' ? (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      `Ngày thường: ${p.weekday}/đêm`,
                                      `wd-${room.id}`,
                                      `Đã chép giá ngày thường ${room.title}`,
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold tabular-nums transition-colors cursor-pointer ${
                                    copiedKey === `wd-${room.id}`
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-900 hover:bg-brand-50 hover:text-brand-800'
                                  }`}
                                  title="Bấm để copy giá ngày thường"
                                >
                                  <span>{p.weekday}</span>
                                  {copiedKey === `wd-${room.id}` ? <Check size={11} /> : <Copy size={11} className="opacity-40" />}
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top whitespace-nowrap">
                              {p.weekend && p.weekend !== '—' ? (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      `Cuối tuần: ${p.weekend}/đêm`,
                                      `we-${room.id}`,
                                      `Đã chép giá cuối tuần ${room.title}`,
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold tabular-nums transition-colors cursor-pointer ${
                                    copiedKey === `we-${room.id}`
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-900 hover:bg-brand-50 hover:text-brand-800'
                                  }`}
                                  title="Bấm để copy giá cuối tuần"
                                >
                                  <span>{p.weekend}</span>
                                  {copiedKey === `we-${room.id}` ? <Check size={11} /> : <Copy size={11} className="opacity-40" />}
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top whitespace-nowrap">
                              {p.combo3h || p.comboNight ? (
                                <div className="inline-flex flex-wrap items-center gap-1">
                                  {p.combo3h && (
                                    <button
                                      type="button"
                                      onClick={ev => {
                                        ev.stopPropagation();
                                        void handleCopy(
                                          `Combo 3h: ${p.combo3h}`,
                                          `c3-${room.id}`,
                                          `Đã chép Combo 3h ${room.title}`,
                                        );
                                      }}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border tabular-nums transition-colors cursor-pointer ${
                                        copiedKey === `c3-${room.id}`
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : 'bg-slate-50 hover:bg-brand-50 text-slate-700 hover:text-brand-800 border-slate-200/70'
                                      }`}
                                    >
                                      <span>3h: {p.combo3h}</span>
                                    </button>
                                  )}
                                  {p.comboNight && (
                                    <button
                                      type="button"
                                      onClick={ev => {
                                        ev.stopPropagation();
                                        void handleCopy(
                                          `Qua đêm: ${p.comboNight}`,
                                          `cn-${room.id}`,
                                          `Đã chép giá qua đêm ${room.title}`,
                                        );
                                      }}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border tabular-nums transition-colors cursor-pointer ${
                                        copiedKey === `cn-${room.id}`
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : 'bg-slate-50 hover:bg-brand-50 text-slate-700 hover:text-brand-800 border-slate-200/70'
                                      }`}
                                    >
                                      <span>Đêm: {p.comboNight}</span>
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap align-top">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(viCopy, `${room.id}-vi`, 'Đã chép báo giá VI');
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                    copiedKey === `${room.id}-vi`
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-900 hover:bg-slate-800 text-white'
                                  }`}
                                >
                                  {copiedKey === `${room.id}-vi` ? 'Đã chép' : 'Copy VI'}
                                </button>
                                {enCopy && (
                                  <button
                                    type="button"
                                    onClick={ev => {
                                      ev.stopPropagation();
                                      void handleCopy(enCopy, `${room.id}-en`, 'Đã chép báo giá EN');
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      copiedKey === `${room.id}-en`
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {copiedKey === `${room.id}-en` ? 'Copied' : 'EN'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              );
            })}
          </div>
        )}

        {longByBranch.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              Giá phòng dài hạn (theo tháng)
            </h3>
            {longByBranch.map(([branch, list]) => {
              const firstPricing = list[0]?.pricing;
              return (
              <div
                key={`long-${branch}`}
                className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200/70 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900">{branch}</span>
                      {firstPricing?.address && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              firstPricing.address!,
                              `addr-long-${branch}`,
                              `Đã chép địa chỉ ${branch}`,
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                            copiedKey === `addr-long-${branch}`
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white hover:bg-brand-50 text-slate-600 hover:text-brand-800 border-slate-200/80'
                          }`}
                          title="Bấm để copy địa chỉ"
                        >
                          {copiedKey === `addr-long-${branch}` ? <Check size={10} /> : <Copy size={10} />}
                          <span>{firstPricing.address}</span>
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {firstPricing?.branchAmenities && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              firstPricing.branchAmenities!,
                              `am-long-${branch}`,
                              'Đã chép tiện ích tòa nhà',
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                            copiedKey === `am-long-${branch}`
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {copiedKey === `am-long-${branch}` ? <Check size={11} /> : <Copy size={11} />}
                          <span>Tiện ích tòa nhà</span>
                        </button>
                      )}
                      <span className="text-[11px] text-slate-400 tabular-nums">{list.length} phòng</span>
                    </div>
                  </div>
                  {firstPricing?.branchAmenities && (
                    <div className="text-[11px] text-slate-600">
                      <strong className="text-slate-700">Tiện ích tòa nhà:</strong> {firstPricing.branchAmenities}
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                        <th className="px-4 py-2.5">Hạng phòng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Dưới 3 tháng</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">Từ 3 tháng</th>
                        <th className="px-3 py-2.5">Phí dịch vụ</th>
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Báo giá</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.map(room => {
                        const p = room.pricing || {};
                        const copyText = room.copies[0]?.text || room.body;
                        return (
                          <tr
                            key={room.id}
                            onClick={() => handleCardClick(copyText, `${room.id}-lt`, 'Đã chép báo giá tháng')}
                            className="hover:bg-brand-50/40 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3 align-top max-w-md">
                              <div className="font-semibold text-slate-900">
                                {room.title}
                                {p.sqm && (
                                  <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                    {p.sqm}
                                  </span>
                                )}
                              </div>
                              {p.amenities && (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      p.amenities!,
                                      `am-lt-${room.id}`,
                                      `Đã chép tiện ích ${room.title}`,
                                    );
                                  }}
                                  className={`mt-1 inline-flex items-start gap-1 text-left text-[11px] leading-relaxed rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors cursor-pointer ${
                                    copiedKey === `am-lt-${room.id}`
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                  }`}
                                  title="Bấm để copy riêng tiện ích phòng"
                                >
                                  {copiedKey === `am-lt-${room.id}` ? (
                                    <Check size={10} className="shrink-0 mt-1 text-emerald-600" />
                                  ) : (
                                    <Copy size={10} className="shrink-0 mt-1 opacity-60" />
                                  )}
                                  <span>{p.amenities}</span>
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top whitespace-nowrap">
                              {p.monthlyUnder && p.monthlyUnder !== '—' ? (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      `Thuê dưới 3 tháng: ${p.monthlyUnder}/tháng`,
                                      `mu-${room.id}`,
                                      `Đã chép giá <3 tháng ${room.title}`,
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold tabular-nums transition-colors cursor-pointer ${
                                    copiedKey === `mu-${room.id}`
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-900 hover:bg-brand-50 hover:text-brand-800'
                                  }`}
                                >
                                  <span>{p.monthlyUnder}</span>
                                  {copiedKey === `mu-${room.id}` ? <Check size={11} /> : <Copy size={11} className="opacity-40" />}
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top whitespace-nowrap">
                              {p.monthlyOver && p.monthlyOver !== '—' ? (
                                <button
                                  type="button"
                                  onClick={ev => {
                                    ev.stopPropagation();
                                    void handleCopy(
                                      `Thuê từ 3 tháng: ${p.monthlyOver}/tháng`,
                                      `mo-${room.id}`,
                                      `Đã chép giá ≥3 tháng ${room.title}`,
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold tabular-nums transition-colors cursor-pointer ${
                                    copiedKey === `mo-${room.id}`
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-brand-800 hover:bg-brand-50'
                                  }`}
                                >
                                  <span>{p.monthlyOver}</span>
                                  {copiedKey === `mo-${room.id}` ? <Check size={11} /> : <Copy size={11} className="opacity-40" />}
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600 max-w-md align-top">
                              {p.fees && p.fees !== '—' ? (
                                <div className="flex flex-wrap gap-1">
                                  {p.fees
                                    .split(/\s*\|\s*/)
                                    .map(f => f.trim())
                                    .filter(Boolean)
                                    .map((feeItem, fIdx) => {
                                      const fkey = `fee-${room.id}-${fIdx}`;
                                      return (
                                        <button
                                          key={fkey}
                                          type="button"
                                          onClick={ev => {
                                            ev.stopPropagation();
                                            void handleCopy(feeItem, fkey, `Đã chép: ${feeItem}`);
                                          }}
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border text-left transition-colors cursor-pointer ${
                                            copiedKey === fkey
                                              ? 'bg-emerald-600 text-white border-emerald-600'
                                              : 'bg-slate-50 hover:bg-brand-50 text-slate-700 hover:text-brand-800 border-slate-200/70'
                                          }`}
                                        >
                                          {copiedKey === fkey ? <Check size={10} /> : <Copy size={10} className="opacity-40" />}
                                          <span>{feeItem}</span>
                                        </button>
                                      );
                                    })}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap align-top">
                              <button
                                type="button"
                                onClick={ev => {
                                  ev.stopPropagation();
                                  void handleCopy(copyText, `${room.id}-lt`, 'Đã chép báo giá tháng');
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                  copiedKey === `${room.id}-lt`
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                                }`}
                              >
                                {copiedKey === `${room.id}-lt` ? 'Đã chép' : 'Copy'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  const renderInfoSection = () => {
    const quickSnippets = !isSearching
      ? infoEntries.flatMap(entry =>
          (entry.snippets || [])
            .filter(s => s.quick)
            .map((s, idx) => ({ ...s, key: `quick-${entry.id}-${idx}` })),
        )
      : [];

    return (
      <section className="space-y-5">
        {quickSnippets.length > 0 && (
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">Copy nhanh hay dùng</span>
              <span className="text-[11px] text-slate-400">1 bấm để chép đúng đoạn cần gửi</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickSnippets.map(s => {
                const isQuickCopied = copiedKey === s.key;
                const displayLabel = s.quickLabel || s.label;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => void handleCopy(s.text, s.key, `Đã chép: ${displayLabel}`)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      isQuickCopied
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 hover:bg-brand-50 hover:text-brand-800 hover:border-brand-700/30 text-slate-700 border-slate-200/80'
                    }`}
                    title={s.text}
                  >
                    {isQuickCopied ? <Check size={12} /> : <Copy size={11} className="opacity-60" />}
                    <span>{displayLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {infoGroups.map(([groupName, list]) => (
          <div
            key={groupName}
            className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200/70 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">{groupName}</span>
              <span className="text-[11px] text-slate-400 tabular-nums">{list.length} mục</span>
            </div>
            <div className="divide-y divide-slate-100">
              {list.map(entry => {
                const isCopied = copiedKey === `info-${entry.id}`;
                const snippets = entry.snippets || [];
                const indexedSnippets = snippets.map((s, idx) => ({ ...s, idx }));
                const shortChips = indexedSnippets.filter(
                  s => s.label.length <= 44 && !s.text.includes('\n'),
                );
                const longRows = indexedSnippets.filter(
                  s => s.label.length > 44 || s.text.includes('\n'),
                );
                const hideBody =
                  (entry.source === 'Supabase' && snippets.length > 0) || longRows.length >= 2;
                return (
                  <div
                    key={entry.id}
                    onClick={() =>
                      handleCardClick(entry.copies[0]?.text || `${entry.title}: ${entry.body}`, `info-${entry.id}`)
                    }
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-6 hover:bg-brand-50/40 cursor-pointer transition-colors"
                  >
                    <div className="sm:w-56 shrink-0 font-semibold text-[13px] text-slate-900">
                      {entry.title}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      {!hideBody && (
                        <div className="text-[13px] text-slate-700 whitespace-pre-wrap leading-relaxed">
                          {entry.body}
                        </div>
                      )}
                      {shortChips.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {shortChips.map(s => {
                            const skey = `snip-${entry.id}-${s.idx}`;
                            const isSnipCopied = copiedKey === skey;
                            return (
                              <button
                                key={skey}
                                type="button"
                                onClick={ev => {
                                  ev.stopPropagation();
                                  void handleCopy(s.text, skey, `Đã chép: ${s.label}`);
                                }}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                  isSnipCopied
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-slate-100/80 hover:bg-brand-50 hover:text-brand-800 hover:border-brand-700/30 text-slate-700 border-slate-200/70'
                                }`}
                                title={`Bấm để copy: ${s.text}`}
                              >
                                {isSnipCopied ? <Check size={11} /> : <Copy size={11} className="opacity-60" />}
                                <span>{s.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {longRows.length > 0 && (
                        <div className="space-y-1.5">
                          {longRows.map(s => {
                            const skey = `snip-${entry.id}-${s.idx}`;
                            const isSnipCopied = copiedKey === skey;
                            return (
                              <button
                                key={skey}
                                type="button"
                                onClick={ev => {
                                  ev.stopPropagation();
                                  void handleCopy(s.text, skey, 'Đã chép đoạn đã chọn');
                                }}
                                className={`w-full flex items-start justify-between gap-2.5 px-3 py-2 rounded-xl border text-left text-[13px] leading-relaxed transition-colors cursor-pointer ${
                                  isSnipCopied
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                    : 'bg-slate-50/80 hover:bg-brand-50/60 border-slate-200/70 text-slate-700'
                                }`}
                              >
                                <span className="whitespace-pre-wrap">{s.text}</span>
                                <span className="shrink-0 mt-0.5 text-slate-400">
                                  {isSnipCopied ? (
                                    <Check size={13} className="text-emerald-600" />
                                  ) : (
                                    <Copy size={13} />
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={ev => {
                        ev.stopPropagation();
                        void handleCopy(entry.copies[0]?.text || `${entry.title}: ${entry.body}`, `info-${entry.id}`);
                      }}
                      className={`self-start shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        isCopied
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {isCopied ? <Check size={12} /> : <Copy size={12} />}
                      <span>{isCopied ? 'Đã chép' : snippets.length > 0 ? 'Copy hết' : 'Copy'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    );
  };

  const renderDifficultSection = () => (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
      {difficultEntries.map(entry => {
        const d = entry.difficult;
        const isCopied = copiedKey === `diff-${entry.id}`;
        return (
          <div
            key={entry.id}
            onClick={() => handleCardClick(entry.copies[0]?.text || entry.body, `diff-${entry.id}`)}
            className="rounded-2xl bg-white border border-slate-200/80 hover:border-brand-700/40 hover:bg-slate-50/40 shadow-2xs p-4 space-y-3 cursor-pointer transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 leading-snug">{entry.title}</h3>
                {(d?.signs || entry.subtitle) && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    {d?.signs ? `Dấu hiệu: ${d.signs}` : entry.subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={ev => {
                  ev.stopPropagation();
                  void handleCopy(entry.copies[0]?.text || entry.body, `diff-${entry.id}`);
                }}
                className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  isCopied
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {isCopied ? <Check size={12} /> : <Copy size={12} />}
                <span>{isCopied ? 'Đã chép' : 'Copy'}</span>
              </button>
            </div>

            {d ? (
              <div className="space-y-2 text-xs leading-relaxed">
                {d.handling && (
                  <button
                    type="button"
                    onClick={ev => {
                      ev.stopPropagation();
                      void handleCopy(d.handling!, `diff-h-${entry.id}`, 'Đã chép cách xử lý');
                    }}
                    className={`w-full rounded-xl border px-3 py-2 flex items-start justify-between gap-2 text-left transition-colors cursor-pointer ${
                      copiedKey === `diff-h-${entry.id}`
                        ? 'bg-emerald-100 border-emerald-400 text-emerald-950'
                        : 'bg-emerald-50/70 hover:bg-emerald-100/70 border-emerald-200/70 text-emerald-950'
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <ShieldCheck size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Cách xử lý:</strong> {d.handling}
                      </span>
                    </span>
                    <span className="shrink-0 mt-0.5 text-emerald-700">
                      {copiedKey === `diff-h-${entry.id}` ? <Check size={13} /> : <Copy size={13} className="opacity-60" />}
                    </span>
                  </button>
                )}
                {d.forbid && (
                  <button
                    type="button"
                    onClick={ev => {
                      ev.stopPropagation();
                      void handleCopy(d.forbid!, `diff-f-${entry.id}`, 'Đã chép điều cấm');
                    }}
                    className={`w-full rounded-xl border px-3 py-2 flex items-start justify-between gap-2 text-left transition-colors cursor-pointer ${
                      copiedKey === `diff-f-${entry.id}`
                        ? 'bg-rose-100 border-rose-400 text-rose-950'
                        : 'bg-rose-50/70 hover:bg-rose-100/70 border-rose-200/70 text-rose-950'
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <AlertTriangle size={14} className="text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Điều cấm:</strong> {d.forbid}
                      </span>
                    </span>
                    <span className="shrink-0 mt-0.5 text-rose-700">
                      {copiedKey === `diff-f-${entry.id}` ? <Check size={13} /> : <Copy size={13} className="opacity-60" />}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200/60 p-3 text-xs text-slate-700 whitespace-pre-wrap">
                {entry.body}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );

  const renderItemsSection = () => (
    <section className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs p-3 sm:p-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {itemEntries.map(entry => {
          const isCopied = copiedKey === `item-${entry.id}`;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => void handleCopy(entry.copies[0]?.text || entry.body, `item-${entry.id}`)}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200/70 hover:border-slate-300 hover:bg-slate-50/80 text-left transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">{entry.title}</div>
                <div className="text-[10px] text-slate-400">{entry.subGroup || entry.badge}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-bold text-slate-900 tabular-nums">
                  {entry.itemPrice || entry.body}
                </span>
                {isCopied ? (
                  <Check size={14} className="text-emerald-600" />
                ) : (
                  <Copy size={13} className="text-slate-400" />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  const totalSearchHits =
    templates.length + pricingRooms.length + infoEntries.length + difficultEntries.length + itemEntries.length;

  return (
    <div className="space-y-4">
      {/* Unified Apple-style Search & Segmented Tab Bar */}
      <div className="sticky top-[57px] z-30 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-xs p-3 sm:p-3.5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Tìm nhanh (gõ tắt ck, ci, co, vat, nn, m01... hoặc nhấn /)"
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-100/80 focus:bg-white border border-transparent focus:border-slate-300/80 focus:ring-4 focus:ring-brand-700/10 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-all"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                aria-label="Xoá từ khoá"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => loadCatalog(true)}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            title="Làm mới dữ liệu"
            aria-label="Làm mới dữ liệu"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        {!isSearching ? (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 overflow-x-auto custom-scrollbar">
            {TABS.map(tab => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[11px] tabular-nums ${active ? 'text-brand-700' : 'text-slate-400'}`}>
                    {tabCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500 px-1">
            Tìm thấy <strong className="text-slate-900">{totalSearchHits}</strong> kết quả trên toàn bộ dữ liệu
          </div>
        )}
      </div>

      {/* Main Content */}
      {isSearching ? (
        totalSearchHits === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 py-14 text-center text-sm text-slate-400">
            <MessageSquareText size={28} className="mx-auto mb-2.5 text-slate-300" />
            Không tìm thấy kết quả nào khớp &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="space-y-7">
            {templates.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Mẫu câu ({templates.length})
                </h2>
                {renderTemplatesSection()}
              </div>
            )}
            {pricingRooms.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Bảng giá phòng ({pricingRooms.length})
                </h2>
                {renderPricingSection()}
              </div>
            )}
            {infoEntries.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Thông tin & Quy định ({infoEntries.length})
                </h2>
                {renderInfoSection()}
              </div>
            )}
            {difficultEntries.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Ca khó ({difficultEntries.length})
                </h2>
                {renderDifficultSection()}
              </div>
            )}
            {itemEntries.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Đền bù ({itemEntries.length})
                </h2>
                {renderItemsSection()}
              </div>
            )}
          </div>
        )
      ) : (
        <>
          {activeTab === 'templates' && renderTemplatesSection()}
          {activeTab === 'pricing' && renderPricingSection()}
          {activeTab === 'info' && renderInfoSection()}
          {activeTab === 'difficult' && renderDifficultSection()}
          {activeTab === 'items' && renderItemsSection()}
        </>
      )}

      {/* Subtle Apple-style Floating Pill Toast */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-slate-900/90 backdrop-blur-md text-white text-xs font-medium shadow-lg">
          <Check size={13} className="text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
