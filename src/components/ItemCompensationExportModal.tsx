import { useEffect, useMemo, useRef, useState } from 'react';
import { toBlob, toPng } from 'html-to-image';
import { Check, Copy, Download, Loader2, X } from 'lucide-react';
import { Item } from './types';
import { groupItemsByKind } from './groupItemsByKind';
import {
  autoTranslateMissingItems,
  EXPORT_COPY,
  EXPORT_LANG_OPTIONS,
  ExportLang,
  formatMultiLangSubline,
  ItemTranslation,
  loadCachedTranslations,
  translateItemKind,
  translateItemName,
} from './itemCompensationI18n';

interface ItemCompensationExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: Item[];
  selectedQuantities: Record<string, number>;
  totalCompensation: number;
  formatCurrency: (amount: number) => string;
}

type ExportMode = 'full' | 'selected';

function formatDateDdMmYyyy(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatDateYyyyMmDd(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${yyyy}${mm}${dd}`;
}

export function ItemCompensationExportModal({
  isOpen,
  onClose,
  items,
  selectedQuantities,
  totalCompensation,
  formatCurrency,
}: ItemCompensationExportModalProps) {
  const selectedItems = useMemo(
    () =>
      items
        .map((item) => ({ item, qty: selectedQuantities[item.id] || 0 }))
        .filter((entry) => entry.qty > 0),
    [items, selectedQuantities],
  );

  const selectedCount = selectedItems.length;
  const [mode, setMode] = useState<ExportMode>(selectedCount > 0 ? 'selected' : 'full');
  const [lang, setLang] = useState<ExportLang>('vi');
  const [dynamicTranslations, setDynamicTranslations] = useState<Record<string, ItemTranslation>>(() =>
    loadCachedTranslations(),
  );
  const [isTranslating, setIsTranslating] = useState(false);
  const [exporting, setExporting] = useState<'download' | 'copy' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const captureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMode(selectedCount > 0 ? 'selected' : 'full');
    setFeedback(null);
  }, [isOpen, selectedCount]);

  useEffect(() => {
    if (!isOpen || lang === 'vi' || items.length === 0) return;
    let cancelled = false;
    setIsTranslating(true);
    void autoTranslateMissingItems(
      items.map((i) => i.item_name),
      dynamicTranslations,
    )
      .then((updated) => {
        if (!cancelled && updated !== dynamicTranslations) {
          setDynamicTranslations(updated);
        }
      })
      .finally(() => {
        if (!cancelled) setIsTranslating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, lang, items, dynamicTranslations]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const groupedAll = useMemo(() => groupItemsByKind(items), [items]);
  const today = useMemo(() => new Date(), [isOpen]);
  const todayDisplay = formatDateDdMmYyyy(today);
  const todaySlug = formatDateYyyyMmDd(today);
  const copyText = EXPORT_COPY[lang];

  if (!isOpen) return null;

  const langSlug = lang === 'all' ? '4lang' : lang;

  const handleDownload = async () => {
    if (!captureRef.current || exporting) return;
    setExporting('download');
    setFeedback(null);
    try {
      const dataUrl = await toPng(captureRef.current, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: '#ffffff',
      });
      const link = document.createElement('a');
      link.download =
        mode === 'selected'
          ? `siris-phieu-boi-thuong-${langSlug}-${todaySlug}.png`
          : `siris-bang-gia-boi-thuong-${langSlug}-${todaySlug}.png`;
      link.href = dataUrl;
      link.click();
      setFeedback({ type: 'success', text: 'Đã tải ảnh PNG xuống máy.' });
    } catch {
      setFeedback({ type: 'error', text: 'Không thể tạo ảnh tải xuống. Vui lòng thử lại.' });
    } finally {
      setExporting(null);
    }
  };

  const handleCopyImage = async () => {
    if (!captureRef.current || exporting) return;
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      setFeedback({
        type: 'error',
        text: 'Trình duyệt không hỗ trợ copy ảnh trực tiếp — vui lòng dùng nút Tải ảnh PNG.',
      });
      return;
    }

    setExporting('copy');
    setFeedback(null);
    try {
      const target = captureRef.current;
      const blobPromise = toBlob(target, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: '#ffffff',
      }).then((blob) => {
        if (!blob) throw new Error('Empty image blob');
        return blob;
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      setFeedback({ type: 'success', text: 'Đã chép ảnh — dán trực tiếp vào Pancake / Zalo.' });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Không thể copy ảnh vào clipboard — vui lòng dùng nút Tải ảnh PNG.',
      });
    } finally {
      setExporting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xuất ảnh danh sách bồi thường"
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl border border-slate-200/80 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/80 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Xuất ảnh danh sách bồi thường
              </h2>
              <p className="text-[11px] text-slate-500">
                Chọn ngôn ngữ (Việt / Anh / Trung / Hàn / 4 ngôn ngữ) rồi tải PNG hoặc copy ảnh gửi khách
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Đóng"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            {/* Mode Switcher */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 border border-slate-200/70">
              <button
                type="button"
                onClick={() => {
                  setMode('full');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  mode === 'full'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bảng giá niêm yết ({items.length} món)
              </button>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={() => {
                  if (selectedCount === 0) return;
                  setMode('selected');
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  selectedCount === 0
                    ? 'text-slate-400 cursor-not-allowed'
                    : mode === 'selected'
                      ? 'bg-white text-slate-900 shadow-2xs cursor-pointer'
                      : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                }`}
              >
                Phiếu đã chọn ({selectedCount} món)
              </button>
            </div>

            {/* Language Switcher */}
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 border border-slate-200/70">
              {EXPORT_LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLang(opt.id);
                    setFeedback(null);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    lang === opt.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable Preview Canvas */}
        <div className="flex-1 overflow-auto bg-slate-100/90 p-4 sm:p-6 custom-scrollbar">
          <div className="min-w-max flex justify-center">
            {mode === 'full' ? (
              <div
                ref={captureRef}
                className={`${
                  lang === 'all' ? 'w-[840px]' : 'w-[760px]'
                } shrink-0 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm text-slate-900`}
              >
                {/* Brand Header */}
                <div
                  className="px-6 py-5 text-white flex items-center justify-between gap-4"
                  style={{ background: 'linear-gradient(135deg, #084c44 0%, #087565 100%)' }}
                >
                  <div>
                    <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-emerald-100/90">
                      SIRIS RESIDENCES
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight mt-0.5">
                      {copyText.fullTitle}
                    </h3>
                    {copyText.fullSubtitle && (
                      <div className="text-[11px] text-emerald-100/90 mt-0.5">
                        {copyText.fullSubtitle}
                      </div>
                    )}
                  </div>
                  <div className="text-right text-xs text-emerald-50/90 space-y-0.5 tabular-nums shrink-0">
                    <div>
                      {copyText.dateLabel}: {todayDisplay}
                    </div>
                    <div className="font-semibold text-white">
                      {items.length} {copyText.listedCountSuffix}
                    </div>
                  </div>
                </div>

                {/* Grouped 2-column Grid */}
                <div className="p-6 space-y-5">
                  {groupedAll.map(([kind, kindItems]) => (
                    <div key={kind} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#084c44]">
                          {copyText.unitPrefix}: {translateItemKind(kind, lang)}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                          {kindItems.length} {copyText.itemCountSuffix}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                        {kindItems.map((item, idx) => {
                          const multiSub =
                            lang === 'all' ? formatMultiLangSubline(item.item_name, dynamicTranslations) : null;
                          return (
                            <div
                              key={item.id}
                              className={`flex items-start justify-between gap-2.5 px-2.5 py-2 rounded-lg text-xs ${
                                idx % 2 === 0 ? 'bg-[#f8fbfb]' : 'bg-white'
                              }`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <span className="w-5 text-[11px] font-semibold text-slate-400 tabular-nums shrink-0 pt-0.5">
                                  {idx + 1}.
                                </span>
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-800 leading-snug">
                                    {translateItemName(item.item_name, lang, dynamicTranslations)}{' '}
                                    <span className="text-[10px] font-normal text-slate-400">
                                      ({copyText.maxPrefix} {item.quantity})
                                    </span>
                                  </div>
                                  {multiSub && (
                                    <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                                      {multiSub}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <span className="font-bold text-slate-900 tabular-nums shrink-0 pt-0.5">
                                {formatCurrency(item.unit_price)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Footer */}
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-4">
                  <span>{copyText.footerNote}</span>
                  <span className="font-semibold text-slate-700 shrink-0">{copyText.companyLine}</span>
                </div>
              </div>
            ) : (
              <div
                ref={captureRef}
                className={`${
                  lang === 'all' ? 'w-[660px]' : 'w-[580px]'
                } shrink-0 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm text-slate-900`}
              >
                {/* Brand Header */}
                <div
                  className="px-6 py-5 text-white flex items-center justify-between gap-4"
                  style={{ background: 'linear-gradient(135deg, #084c44 0%, #087565 100%)' }}
                >
                  <div>
                    <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-emerald-100/90">
                      SIRIS RESIDENCES
                    </div>
                    <h3 className="text-lg font-extrabold tracking-tight mt-0.5">
                      {copyText.selectedTitle}
                    </h3>
                    {copyText.selectedSubtitle && (
                      <div className="text-[11px] text-emerald-100/90 mt-0.5">
                        {copyText.selectedSubtitle}
                      </div>
                    )}
                  </div>
                  <div className="text-right text-xs text-emerald-50/90 space-y-0.5 tabular-nums shrink-0">
                    <div>
                      {copyText.dateLabel}: {todayDisplay}
                    </div>
                    <div className="font-semibold text-white">
                      {selectedCount} {copyText.selectedCountSuffix}
                    </div>
                  </div>
                </div>

                {/* Selected Items Table */}
                <div className="p-6 space-y-4">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="py-2 pr-3">{copyText.colItem}</th>
                        <th className="py-2 px-3 text-right">{copyText.colUnitPrice}</th>
                        <th className="py-2 px-3 text-center">{copyText.colQty}</th>
                        <th className="py-2 pl-3 text-right">{copyText.colSubtotal}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedItems.map(({ item, qty }) => {
                        const multiSub =
                          lang === 'all' ? formatMultiLangSubline(item.item_name, dynamicTranslations) : null;
                        return (
                          <tr key={item.id}>
                            <td className="py-2.5 pr-3 font-semibold text-slate-900">
                              <div>
                                {translateItemName(item.item_name, lang, dynamicTranslations)}
                                {item.kind && (
                                  <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                                    ({translateItemKind(item.kind, lang === 'all' ? 'vi' : lang)})
                                  </span>
                                )}
                              </div>
                              {multiSub && (
                                <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                                  {multiSub}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums whitespace-nowrap align-top">
                              {formatCurrency(item.unit_price)}
                            </td>
                            <td className="py-2.5 px-3 text-center font-semibold text-slate-800 tabular-nums align-top">
                              {qty}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap align-top">
                              {formatCurrency(item.unit_price * qty)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Total Box */}
                  <div className="rounded-xl bg-[#f0f5f5] border border-slate-200 px-4 py-3.5 flex items-center justify-between gap-4">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      {copyText.totalLabel}
                    </span>
                    <span className="text-xl font-extrabold text-[#084c44] tabular-nums shrink-0">
                      {formatCurrency(totalCompensation)}
                    </span>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-4">
                  <span>{copyText.footerNote}</span>
                  <span className="font-semibold text-slate-700 shrink-0">{copyText.companyLine}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200/80 bg-white flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs min-h-[18px]">
            {isTranslating ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                <Loader2 size={13} className="animate-spin" />
                <span>Đang tự dịch món mới...</span>
              </span>
            ) : (
              feedback && (
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    feedback.type === 'success' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {feedback.type === 'success' && <Check size={13} />}
                  <span>{feedback.text}</span>
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={exporting !== null}
              onClick={handleCopyImage}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {exporting === 'copy' ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
              <span>Copy ảnh</span>
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {exporting === 'download' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>Tải ảnh PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
