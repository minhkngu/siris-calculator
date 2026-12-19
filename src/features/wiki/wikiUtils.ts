import type { WikiAssetMeta, WikiManifest, WikiPageMeta, WikiSearchResult, WikiTreeNode } from './types';

export function normalizeVietnamese(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function toAsciiSlug(text: string): string {
  return (
    normalizeVietnamese(text)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled'
  );
}

export function slugifyHeading(text: string, used = new Map<string, number>()): string {
  const base = toAsciiSlug(text);
  const count = used.get(base) || 0;
  used.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

export function stripFrontmatter(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return normalized;
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) return normalized;
  return normalized.slice(endIdx + 5);
}

function stripOrderPrefix(name: string): string {
  const nfc = name.normalize('NFC');
  const match = nfc.match(/^\d+\s*[-_.]\s*(.+)$/);
  return match ? match[1].trim() : nfc.trim();
}

export function resolveAsset(ref: string, manifest: WikiManifest): WikiAssetMeta | null {
  const clean = ref.replace(/^\.\//, '').trim();
  const base = clean.split('/').pop() || clean;
  const nfcLower = base.normalize('NFC').toLowerCase();

  if (manifest.assets[nfcLower]) return manifest.assets[nfcLower];

  // Try swapping raster extension to .webp
  const dotIdx = nfcLower.lastIndexOf('.');
  if (dotIdx > 0) {
    const webpKey = `${nfcLower.slice(0, dotIdx)}.webp`;
    if (manifest.assets[webpKey]) return manifest.assets[webpKey];
  }

  const normalizedValues = Object.values(manifest.assets);
  const asciiTarget = toAsciiSlug(dotIdx > 0 ? base.slice(0, dotIdx) : base);
  return (
    normalizedValues.find(asset => {
      const assetBase = asset.originalName.toLowerCase();
      return assetBase === nfcLower || toAsciiSlug(assetBase.replace(/\.[^.]+$/, '')) === asciiTarget;
    }) ?? null
  );
}

export function resolveWikilink(target: string, manifest: WikiManifest): WikiPageMeta | null {
  const clean = target.trim();
  const norm = normalizeVietnamese(clean);
  return (
    manifest.pages.find(p => p.slug === clean) ??
    manifest.pages.find(p => normalizeVietnamese(p.basename) === norm) ??
    manifest.pages.find(p => normalizeVietnamese(p.title) === norm) ??
    manifest.pages.find(p => normalizeVietnamese(stripOrderPrefix(p.basename)) === norm) ??
    null
  );
}

function convertCallouts(md: string): string {
  const lines = md.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const headerMatch = lines[i].match(/^>\s*\[!([A-Za-z0-9_-]+)\][+-]?\s*(.*)$/);
    if (!headerMatch) {
      out.push(lines[i]);
      i++;
      continue;
    }

    const type = headerMatch[1].toLowerCase();
    const title = headerMatch[2].trim().replace(/"/g, '&quot;');
    const bodyLines: string[] = [];
    i++;

    while (i < lines.length && /^\s*>/.test(lines[i])) {
      bodyLines.push(lines[i].replace(/^\s*>\s?/, ''));
      i++;
    }

    const innerMd = convertCallouts(bodyLines.join('\n').trim());
    out.push(`<div data-callout="${type}" data-title="${title}">\n\n${innerMd}\n\n</div>`);
  }

  return out.join('\n');
}

function isVideoFile(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.startsWith('video/')) return true;
  return /\.(mp4|webm|mov)$/i.test(name);
}

export function preprocessObsidianMarkdown(
  rawMd: string,
  manifest: WikiManifest,
  getAssetUrl: (storagePath: string) => string,
  pageTitle?: string,
): string {
  let md = stripFrontmatter(rawMd);

  // 0. Strip duplicate leading H1 if it matches the page title already rendered in <header>
  if (pageTitle) {
    const h1Match = md.match(/^\s*#\s+(.+?)\s*\n+/);
    if (h1Match && normalizeVietnamese(h1Match[1]) === normalizeVietnamese(pageTitle)) {
      md = md.slice(h1Match[0].length);
    }
  }

  // 1. Obsidian embeds: ![[file]], ![[file|width]], ![[file|caption]], ![[file|caption|width]]
  md = md.replace(/!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, rawFile, rawRest) => {
    const fileRef = rawFile.trim();
    const asset = resolveAsset(fileRef, manifest);
    if (!asset) {
      return `*[Tệp đính kèm chưa đồng bộ: ${fileRef}]*`;
    }
    const url = getAssetUrl(asset.storagePath);
    if (isVideoFile(asset.originalName, asset.mimeType)) {
      return `\n<video controls preload="metadata" src="${url}"></video>\n`;
    }

    let width = '';
    let caption = '';
    if (rawRest) {
      const parts = rawRest.split('|').map((s: string) => s.trim()).filter(Boolean);
      if (parts.length > 0) {
        const last = parts[parts.length - 1];
        const sizeMatch = last.match(/^(\d+)(?:x\d+)?$/);
        if (sizeMatch) {
          width = sizeMatch[1];
          caption = parts.slice(0, -1).join(' | ');
        } else {
          caption = parts.join(' | ');
        }
      }
    }

    const alt = caption || asset.originalName.replace(/\.[^.]+$/, '');
    const widthSuffix = width ? `#w=${width}` : '';
    const titleSuffix = caption ? ` "${caption.replace(/"/g, '&quot;')}"` : '';
    return `![${alt}](${url}${widthSuffix}${titleSuffix})`;
  });

  // 2. Standard markdown relative images: ![alt](path)
  md = md.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (full, alt, rawPath, title) => {
    if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith('data:')) return full;
    const asset = resolveAsset(decodeURIComponent(rawPath), manifest);
    if (!asset) return full;
    const url = getAssetUrl(asset.storagePath);
    if (isVideoFile(asset.originalName, asset.mimeType)) {
      return `\n<video controls preload="metadata" src="${url}"></video>\n`;
    }
    return `![${alt}](${url}${title ? ` "${title}"` : ''})`;
  });

  // 3. Obsidian wikilinks: [[Target]], [[Target|Label]], [[Target#Heading]], [[Target#Heading|Label]]
  md = md.replace(/(?<!!)\[\[([^\]]+)\]\]/g, (_m, inner) => {
    const [targetAndHeading, rawLabel] = inner.split('|');
    const [rawTarget, rawHeading] = targetAndHeading.split('#');
    const page = rawTarget.trim() ? resolveWikilink(rawTarget, manifest) : null;
    const label = (rawLabel ?? rawHeading ?? (page ? page.title : rawTarget)).trim();

    if (!page) {
      return `[${label}](wiki://missing/${encodeURIComponent(rawTarget.trim())})`;
    }
    const headingId = rawHeading ? `#${toAsciiSlug(rawHeading.trim())}` : '';
    return `[${label}](wiki://${page.slug}${headingId})`;
  });

  // 4. Obsidian callouts (> [!info] ...)
  md = convertCallouts(md);

  return md;
}

export function flattenTreeOrder(tree: WikiTreeNode[]): string[] {
  const order: string[] = [];
  for (const node of tree) {
    if (node.type === 'page') {
      order.push(node.slug);
    } else {
      order.push(...flattenTreeOrder(node.children));
    }
  }
  return order;
}

export function searchWiki(manifest: WikiManifest, query: string): WikiSearchResult[] {
  const normQuery = normalizeVietnamese(query.trim());
  if (!normQuery) return [];

  const results: WikiSearchResult[] = [];
  for (const page of manifest.pages) {
    const normTitle = normalizeVietnamese(page.title);
    if (normTitle.includes(normQuery)) {
      results.push({
        page,
        matchType: 'title',
        snippet: page.excerpt || page.breadcrumb.join(' / '),
        score: normTitle.startsWith(normQuery) ? 100 : 80,
      });
      continue;
    }

    const matchedHeading = page.headings.find(h => normalizeVietnamese(h.text).includes(normQuery));
    if (matchedHeading) {
      results.push({
        page,
        matchType: 'heading',
        headingId: matchedHeading.id,
        headingText: matchedHeading.text,
        snippet: `Mục: ${matchedHeading.text}`,
        score: 60,
      });
      continue;
    }

    const normBody = normalizeVietnamese(page.plainText);
    const idx = normBody.indexOf(normQuery);
    if (idx !== -1) {
      const start = Math.max(0, idx - 45);
      const end = Math.min(page.plainText.length, idx + normQuery.length + 75);
      const prefix = start > 0 ? '...' : '';
      const suffix = end < page.plainText.length ? '...' : '';
      results.push({
        page,
        matchType: 'body',
        snippet: `${prefix}${page.plainText.slice(start, end).trim()}${suffix}`,
        score: 40,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score || a.page.order - b.page.order);
}
