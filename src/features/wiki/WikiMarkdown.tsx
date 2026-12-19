import { useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Info,
  Lightbulb,
  Link2,
  ShieldAlert,
} from 'lucide-react';
import type { WikiManifest, WikiPageMeta } from './types';
import { preprocessObsidianMarkdown, slugifyHeading } from './wikiUtils';
import type { LightboxImage } from './WikiLightbox';

interface WikiMarkdownProps {
  rawMarkdown: string;
  pageSlug: string;
  pageTitle?: string;
  manifest: WikiManifest;
  getAssetUrl: (storagePath: string) => string;
  checkedItems: Record<number, boolean>;
  onToggleChecklist: (index: number) => void;
  onNavigate: (slug: string, headingId?: string) => void;
  onOpenLightbox: (images: LightboxImage[], index: number) => void;
  onCopySectionLink: (headingId: string) => void;
}

const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames || []),
    'div',
    'table',
    'colgroup',
    'col',
    'thead',
    'tbody',
    'tr',
    'td',
    'th',
    'video',
    'source',
    'input',
  ],
  attributes: {
    ...defaultSchema.attributes,
    div: [...(defaultSchema.attributes?.div || []), 'data*'],
    col: ['span', 'width'],
    td: ['colSpan', 'rowSpan'],
    th: ['colSpan', 'rowSpan'],
    video: ['controls', 'preload', 'src', 'poster'],
    source: ['src', 'type'],
    input: ['type', 'checked', 'disabled'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto', 'wiki'],
    src: ['http', 'https', 'data'],
  },
};

const CALLOUT_STYLES: Record<string, { border: string; bg: string; titleColor: string; Icon: typeof Info; defaultTitle: string }> = {
  info: {
    border: 'border-sky-200',
    bg: 'bg-sky-50/80',
    titleColor: 'text-sky-900',
    Icon: Info,
    defaultTitle: 'Thông tin',
  },
  note: {
    border: 'border-slate-200',
    bg: 'bg-slate-50',
    titleColor: 'text-slate-800',
    Icon: Info,
    defaultTitle: 'Ghi chú',
  },
  tip: {
    border: 'border-emerald-200',
    bg: 'bg-emerald-50/80',
    titleColor: 'text-emerald-900',
    Icon: Lightbulb,
    defaultTitle: 'Mẹo hay',
  },
  warning: {
    border: 'border-amber-300',
    bg: 'bg-amber-50/90',
    titleColor: 'text-amber-900',
    Icon: AlertTriangle,
    defaultTitle: 'Lưu ý quan trọng',
  },
  important: {
    border: 'border-amber-300',
    bg: 'bg-amber-50/90',
    titleColor: 'text-amber-900',
    Icon: AlertTriangle,
    defaultTitle: 'Quan trọng',
  },
  danger: {
    border: 'border-rose-300',
    bg: 'bg-rose-50/90',
    titleColor: 'text-rose-900',
    Icon: ShieldAlert,
    defaultTitle: 'Cảnh báo',
  },
};

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return '';
}

function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const text = extractText(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  };

  return (
    <div className="relative group my-4 rounded-xl border border-slate-200 bg-slate-900 text-slate-100 overflow-hidden">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2.5 right-2.5 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
      >
        {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
        <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
      </button>
      <pre className="p-4 pr-24 overflow-x-auto text-xs sm:text-[13px] leading-relaxed font-mono">
        {children}
      </pre>
    </div>
  );
}

function InternalWikiLink({
  href,
  children,
  pageMap,
  onNavigate,
}: {
  href: string;
  children: ReactNode;
  pageMap: Map<string, WikiPageMeta>;
  onNavigate: (slug: string, headingId?: string) => void;
}) {
  const [hovered, setHovered] = useState(false);

  if (href.startsWith('wiki://missing/')) {
    return (
      <span
        className="text-rose-600 underline decoration-dashed underline-offset-4 cursor-not-allowed"
        title="Trang này chưa được đồng bộ"
      >
        {children}
      </span>
    );
  }

  const raw = href.slice('wiki://'.length);
  const [slug, headingId] = raw.split('#');
  const targetPage = pageMap.get(slug);

  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <a
        href={`?tab=wiki&doc=${encodeURIComponent(slug)}${headingId ? `#${headingId}` : ''}`}
        onClick={e => {
          e.preventDefault();
          onNavigate(slug, headingId);
        }}
        className="text-brand-700 hover:text-brand-900 font-medium underline decoration-brand-700/35 hover:decoration-brand-700 underline-offset-3 transition-colors"
      >
        {children}
      </a>
      {hovered && targetPage && (
        <span className="hidden md:block absolute left-0 top-full mt-1.5 z-30 w-72 p-3 rounded-xl bg-white border border-slate-200 shadow-lg text-left pointer-events-none">
          {targetPage.breadcrumb.length > 0 && (
            <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-0.5">
              {targetPage.breadcrumb.join(' / ')}
            </span>
          )}
          <span className="block text-xs font-bold text-slate-900">{targetPage.title}</span>
          {targetPage.excerpt && (
            <span className="block text-[11px] text-slate-500 mt-1 line-clamp-3 leading-relaxed">
              {targetPage.excerpt}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export function WikiMarkdown({
  rawMarkdown,
  pageTitle,
  manifest,
  getAssetUrl,
  checkedItems,
  onToggleChecklist,
  onNavigate,
  onOpenLightbox,
  onCopySectionLink,
}: WikiMarkdownProps) {
  const pageMap = useMemo(() => new Map(manifest.pages.map(p => [p.slug, p])), [manifest.pages]);

  const processed = useMemo(
    () => preprocessObsidianMarkdown(rawMarkdown, manifest, getAssetUrl, pageTitle),
    [rawMarkdown, manifest, getAssetUrl, pageTitle],
  );

  // Collect all rendered images in document order for lightbox Prev/Next navigation
  const articleImages = useMemo<LightboxImage[]>(() => {
    const imgs: LightboxImage[] = [];
    for (const m of processed.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      imgs.push({ alt: m[1], src: m[2].split('#w=')[0] });
    }
    return imgs;
  }, [processed]);

  const headingUsed = new Map<string, number>();
  const checklistCounter = useRef(0);
  checklistCounter.current = 0;

  const renderHeading = (level: 1 | 2 | 3, children: ReactNode) => {
    const text = extractText(children);
    const id = slugifyHeading(text, headingUsed);
    const sizeCls =
      level === 1
        ? 'text-xl sm:text-2xl font-bold text-slate-900 mt-9 mb-3.5 pb-2.5 pl-3 border-l-4 border-brand-700 border-b border-b-slate-200/80'
        : level === 2
          ? 'text-lg sm:text-xl font-bold text-slate-900 mt-7 mb-2.5'
          : 'text-base sm:text-lg font-semibold text-slate-800 mt-5 mb-2';

    const Tag = (`h${level}` as 'h1' | 'h2' | 'h3');
    return (
      <Tag id={id} className={`group scroll-mt-24 flex items-center gap-2 ${sizeCls}`}>
        <span>{children}</span>
        <button
          type="button"
          onClick={() => onCopySectionLink(id)}
          className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-slate-400 hover:text-brand-700 hover:bg-brand-50 transition-all cursor-pointer"
          title="Sao chép liên kết mục này"
          aria-label={`Sao chép liên kết ${text}`}
        >
          <Link2 size={15} />
        </button>
      </Tag>
    );
  };

  return (
    <div className="wiki-prose text-sm sm:text-[15px] leading-relaxed text-slate-700 space-y-3">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]]}
        urlTransform={url => (url.startsWith('wiki://') ? url : defaultUrlTransform(url))}
        components={{
          h1: ({ children }) => renderHeading(1, children),
          h2: ({ children }) => renderHeading(2, children),
          h3: ({ children }) => renderHeading(3, children),
          p: ({ children }) => <p className="leading-[1.7] text-slate-700 my-2.5 max-w-[76ch]">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1.5 my-2.5 max-w-[76ch]">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1.5 my-2.5 max-w-[76ch]">{children}</ol>,
          li: ({ children, className }) => {
            const isTask = typeof className === 'string' && className.includes('task-list-item');
            return <li className={isTask ? 'list-none -ml-5 flex items-start gap-2' : 'leading-[1.7]'}>{children}</li>;
          },
          hr: () => <hr className="my-6 border-slate-200" />,
          blockquote: ({ children }) => (
            <blockquote className="my-3.5 pl-4 border-l-4 border-brand-700/40 bg-slate-50/70 py-2.5 pr-3 rounded-r-xl text-slate-600 max-w-[76ch]">
              {children}
            </blockquote>
          ),
          div: ({ node, children, ...rest }) => {
            const props = (node?.properties || {}) as Record<string, unknown>;
            const calloutType = (props.dataCallout ?? props['data-callout']) as string | undefined;
            if (calloutType) {
              const normalizedType = calloutType.toLowerCase();
              if (normalizedType === 'multi-column') {
                return (
                  <div className="my-4 grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3.5 items-stretch [&>div]:my-0 [&>div]:h-full">
                    {children}
                  </div>
                );
              }
              if (normalizedType === 'blank' || normalizedType === 'blank-container') {
                return (
                  <div className="flex flex-col gap-1.5 text-sm text-slate-700 [&>p]:my-1 [&_img]:my-1">
                    {children}
                  </div>
                );
              }
              const style = CALLOUT_STYLES[normalizedType] || CALLOUT_STYLES.note;
              const customTitle = (props.dataTitle ?? props['data-title']) as string | undefined;
              const Icon = style.Icon;
              return (
                <div className={`my-4 rounded-xl border ${style.border} ${style.bg} p-3.5 sm:p-4`}>
                  <div className={`flex items-center gap-2 font-semibold text-xs sm:text-sm mb-1.5 ${style.titleColor}`}>
                    <Icon size={16} className="shrink-0" />
                    <span>{customTitle || style.defaultTitle}</span>
                  </div>
                  <div className="text-sm text-slate-700 space-y-1.5 [&>p]:my-1">{children}</div>
                </div>
              );
            }
            return <div {...rest}>{children}</div>;
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-4 rounded-xl border border-slate-200 bg-white shadow-xs">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-slate-100/80 text-slate-800 font-semibold">{children}</thead>,
          tr: ({ children }) => <tr className="border-b border-slate-200 last:border-b-0">{children}</tr>,
          th: ({ children }) => <th className="px-3.5 py-2.5 font-semibold text-slate-900 border-r border-slate-200 last:border-r-0 align-top">{children}</th>,
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 text-slate-700 border-r border-slate-200 last:border-r-0 align-top [&>ul]:my-1 [&>ul]:pl-4">
              {children}
            </td>
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          code: ({ className, children }) => {
            const isBlock = Boolean(className && className.includes('language-'));
            if (isBlock) return <code className={className}>{children}</code>;
            return (
              <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[12px] border border-slate-200/70">
                {children}
              </code>
            );
          },
          img: ({ src = '', alt = '', title }) => {
            const [cleanSrc, hashPart] = src.split('#w=');
            const widthPx = hashPart && /^\d+$/.test(hashPart) ? Number(hashPart) : undefined;
            const imgEl = (
              <img
                src={cleanSrc}
                alt={alt}
                loading="lazy"
                decoding="async"
                style={widthPx ? { maxWidth: `${widthPx}px` } : undefined}
                onClick={() => {
                  const foundIdx = articleImages.findIndex(img => img.src === cleanSrc);
                  onOpenLightbox(
                    articleImages.length > 0 ? articleImages : [{ src: cleanSrc, alt }],
                    foundIdx >= 0 ? foundIdx : 0,
                  );
                }}
                className="my-3 rounded-xl border border-slate-200 max-h-[540px] max-w-full w-auto object-contain cursor-zoom-in hover:shadow-md transition-shadow bg-white"
              />
            );
            if (title) {
              return (
                <figure className="my-3 flex flex-col items-start">
                  {imgEl}
                  <figcaption className="text-xs text-slate-500 italic -mt-1.5">{title}</figcaption>
                </figure>
              );
            }
            return imgEl;
          },
          video: ({ src, ...rest }) => (
            <video
              {...rest}
              src={src}
              controls
              preload="metadata"
              className="my-4 w-full max-w-2xl rounded-xl border border-slate-200 bg-black shadow-sm"
            />
          ),
          a: ({ href = '', children }) => {
            if (href.startsWith('wiki://')) {
              return (
                <InternalWikiLink href={href} pageMap={pageMap} onNavigate={onNavigate}>
                  {children}
                </InternalWikiLink>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-900 font-medium underline decoration-brand-700/35 underline-offset-3"
              >
                <span>{children}</span>
                <ExternalLink size={12} className="shrink-0 opacity-70" />
              </a>
            );
          },
          input: ({ type, checked }) => {
            if (type !== 'checkbox') return null;
            const idx = checklistCounter.current++;
            const isChecked = checkedItems[idx] ?? Boolean(checked);
            return (
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => onToggleChecklist(idx)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-700 cursor-pointer shrink-0"
              />
            );
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
}
