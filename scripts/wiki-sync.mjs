import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { syncQuizBank } from './quiz-sync.mjs';
import { syncCskhKb } from './cskh-sync.mjs';

const IGNORED_DIRS = new Set(['.obsidian', '.trash', '.git', 'attachments', 'assets', 'node_modules']);
const RASTER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff', '.tif']);
const OTHER_MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
};

/** Load .env and .env.local without overriding existing process.env vars. */
function loadEnvFiles(cwd) {
  for (const file of ['.env', '.env.local']) {
    const full = path.join(cwd, file);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

/** Resolve macOS NFD/NFC paths reliably by matching directory entries with NFC normalization. */
function resolveNfcPath(targetPath) {
  if (fs.existsSync(targetPath)) return targetPath;
  const resolved = path.resolve(targetPath);
  const parts = resolved.split(path.sep).filter(Boolean);
  let current = resolved.startsWith(path.sep) ? path.sep : '';
  for (const part of parts) {
    const candidate = path.join(current, part);
    if (fs.existsSync(candidate)) {
      current = candidate;
      continue;
    }
    if (!fs.existsSync(current)) return null;
    const entries = fs.readdirSync(current);
    const match = entries.find(e => e.normalize('NFC') === part.normalize('NFC'));
    if (!match) return null;
    current = path.join(current, match);
  }
  return fs.existsSync(current) ? current : null;
}

export function normalizeVietnamese(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function toAsciiSlug(text) {
  return normalizeVietnamese(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled';
}

export function slugifyHeading(text, used = new Map()) {
  const base = toAsciiSlug(text);
  const count = used.get(base) || 0;
  used.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

function parseOrderAndName(rawName) {
  const nfc = rawName.normalize('NFC');
  const match = nfc.match(/^(\d+)\s*[-_.]\s*(.+)$/);
  if (match) {
    return {
      order: Number.parseInt(match[1], 10),
      displayName: match[2].trim(),
    };
  }
  return {
    order: 9999,
    displayName: nfc.trim(),
  };
}

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { meta: {}, body: normalized };
  }
  const fmRaw = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const meta = {};
  let currentListKey = null;

  for (const line of fmRaw.split('\n')) {
    const listMatch = line.match(/^\s*-\s+(.+)$/);
    if (listMatch && currentListKey) {
      if (!Array.isArray(meta[currentListKey])) meta[currentListKey] = [];
      meta[currentListKey].push(listMatch[1].trim().replace(/^["']|["']$/g, ''));
      continue;
    }
    currentListKey = null;
    const kvMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1].trim();
    let val = kvMatch[2].trim();
    if (!val) {
      currentListKey = key;
      meta[key] = [];
      continue;
    }
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map(s => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      continue;
    }
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else if (val === 'true') {
      val = true;
    } else if (val === 'false') {
      val = false;
    } else if (/^-?\d+(\.\d+)?$/.test(val)) {
      val = Number(val);
    }
    meta[key] = val;
  }
  return { meta, body };
}

function extractHeadings(body) {
  const headings = [];
  const used = new Map();
  let inCode = false;
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
    if (!m) continue;
    const level = m[1].length;
    const text = m[2].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`~]/g, '').trim();
    if (!text) continue;
    headings.push({
      level,
      text,
      id: slugifyHeading(text, used),
    });
  }
  return headings;
}

function toPlainText(body) {
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[\[[^\]]+\]\]/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^>\s*\[![^\]]+\]\s*/gm, '')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractOutgoingWikilinks(body) {
  const links = [];
  const re = /(?<!!)\[\[([^\]]+)\]\]/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    const raw = m[1];
    const [targetPart] = raw.split('|');
    const [pageTarget] = targetPart.split('#');
    const cleanTarget = pageTarget.trim();
    if (!cleanTarget) continue;
    const start = Math.max(0, m.index - 60);
    const end = Math.min(body.length, m.index + m[0].length + 60);
    const snippet = body
      .slice(start, end)
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    links.push({ target: cleanTarget, snippet });
  }
  return links;
}

function extractMediaRefs(body) {
  const refs = [];
  // Obsidian embeds: ![[file]] or ![[file|width]]
  for (const m of body.matchAll(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
    const ref = m[1].trim();
    if (ref) refs.push(ref);
  }
  // Standard markdown relative images: ![alt](path)
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const ref = m[1].trim();
    if (ref && !/^https?:\/\//i.test(ref) && !ref.startsWith('data:')) {
      refs.push(ref);
    }
  }
  return refs;
}

function findFileInDir(dir, targetName) {
  if (!dir || !fs.existsSync(dir)) return null;
  const direct = path.join(dir, targetName);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  const nfcTarget = targetName.normalize('NFC').toLowerCase();
  for (const entry of fs.readdirSync(dir)) {
    if (entry.normalize('NFC').toLowerCase() === nfcTarget) {
      const full = path.join(dir, entry);
      if (fs.statSync(full).isFile()) return full;
    }
  }
  return null;
}

function locateMediaFile(ref, noteDir, sourceDir) {
  const cleanRef = decodeURIComponent(ref).replace(/^\.\//, '');
  const baseName = path.basename(cleanRef);
  const searchDirs = [
    noteDir,
    path.join(sourceDir, 'attachments'),
    path.join(sourceDir, 'assets'),
    path.join(path.dirname(sourceDir), 'attachments'),
    sourceDir,
  ];
  // If ref includes a relative subpath, try resolving against noteDir and sourceDir first
  if (cleanRef.includes('/')) {
    const fromNote = resolveNfcPath(path.resolve(noteDir, cleanRef));
    if (fromNote && fs.statSync(fromNote).isFile()) return fromNote;
    const fromSource = resolveNfcPath(path.resolve(sourceDir, cleanRef));
    if (fromSource && fs.statSync(fromSource).isFile()) return fromSource;
  }
  for (const dir of searchDirs) {
    const found = findFileInDir(dir, baseName);
    if (found) return found;
  }
  return null;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function scanDirectory(dir, sourceDir, usedPageSlugs) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const folders = [];
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '.DS_Store') continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
      const fullPath = path.join(dir, entry.name);
      const { order, displayName } = parseOrderAndName(entry.name);
      const children = scanDirectory(fullPath, sourceDir, usedPageSlugs);
      if (children.tree.length > 0) {
        folders.push({
          type: 'folder',
          name: displayName,
          slug: toAsciiSlug(path.relative(sourceDir, fullPath)),
          order,
          children: children.tree,
          _pages: children.pages,
        });
      }
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const fullPath = path.join(dir, entry.name);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      if (meta.draft === true || meta.publish === false) continue;

      const baseNoExt = entry.name.slice(0, -3).normalize('NFC');
      const parsed = parseOrderAndName(baseNoExt);
      const title = typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : parsed.displayName;
      const order = typeof meta.order === 'number' ? meta.order : parsed.order;

      const relPath = path.relative(sourceDir, fullPath);
      const relParts = relPath.split(path.sep);
      const rawSlug = relParts
        .map((part, idx) => toAsciiSlug(idx === relParts.length - 1 ? part.slice(0, -3) : part))
        .join('/');

      let slug = rawSlug;
      let suffix = 2;
      while (usedPageSlugs.has(slug)) {
        slug = `${rawSlug}-${suffix++}`;
      }
      usedPageSlugs.add(slug);

      const headings = extractHeadings(body);
      const plainText = toPlainText(body);
      const excerpt = plainText.slice(0, 180) + (plainText.length > 180 ? '...' : '');
      const wordCount = plainText ? plainText.split(/\s+/).length : 0;
      const readingMinutes = Math.max(1, Math.ceil(wordCount / 220));
      const updatedAt = typeof meta.updated_at === 'string'
        ? meta.updated_at
        : fs.statSync(fullPath).mtime.toISOString().slice(0, 10);

      const breadcrumb = relParts
        .slice(0, -1)
        .map(p => parseOrderAndName(p).displayName);

      const storagePath = `pages/${slug}.md`;
      const pageObj = {
        slug,
        title,
        basename: baseNoExt,
        order,
        breadcrumb,
        storagePath,
        headings,
        excerpt,
        plainText,
        readingMinutes,
        updatedAt,
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        backlinks: [],
        contentHash: crypto.createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 16),
        history: [],
        _raw: raw,
        _body: body,
        _changeNote: typeof meta.change_note === 'string' ? meta.change_note.trim() : undefined,
        _noteDir: path.dirname(fullPath),
        _outgoing: extractOutgoingWikilinks(body),
        _mediaRefs: extractMediaRefs(body),
      };

      files.push({
        type: 'page',
        slug,
        title,
        order,
        _page: pageObj,
      });
    }
  }

  const combined = [...files, ...folders].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return (a.title || a.name).localeCompare(b.title || b.name, 'vi');
  });

  const pages = [];
  const tree = combined.map(node => {
    if (node.type === 'page') {
      pages.push(node._page);
      return { type: 'page', slug: node.slug, title: node.title, order: node.order };
    }
    pages.push(...node._pages);
    return { type: 'folder', name: node.name, slug: node.slug, order: node.order, children: node.children };
  });

  return { tree, pages };
}

function resolvePageTarget(target, pages) {
  const norm = normalizeVietnamese(target.trim());
  return (
    pages.find(p => p.slug === target) ||
    pages.find(p => normalizeVietnamese(p.basename) === norm) ||
    pages.find(p => normalizeVietnamese(p.title) === norm) ||
    pages.find(p => normalizeVietnamese(parseOrderAndName(p.basename).displayName) === norm) ||
    null
  );
}

function parseCliArgs(args) {
  let dryRun = false;
  let prune = true;
  let note = '';
  let positional = '';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--prune') {
      prune = true;
    } else if (arg === '--no-prune') {
      prune = false;
    } else if (arg === '--note' && i + 1 < args.length) {
      note = args[++i];
    } else if (arg.startsWith('--note=')) {
      note = arg.slice('--note='.length);
    } else if (!arg.startsWith('--') && !positional) {
      positional = arg;
    }
  }
  return { dryRun, prune, note: note.trim() || undefined, positional };
}

async function listStorageFilesRecursive(supabase, bucket, prefix) {
  const files = [];
  const { data: listed, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error || !listed) return files;
  for (const item of listed) {
    if (!item.name) continue;
    const fullPath = `${prefix}/${item.name}`;
    if (item.id === null || item.metadata === null) {
      const nested = await listStorageFilesRecursive(supabase, bucket, fullPath);
      files.push(...nested);
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

async function fetchPreviousManifest(supabaseUrl, bucket) {
  if (!supabaseUrl) return null;
  try {
    const origin = new URL(supabaseUrl).origin;
    const res = await fetch(`${origin}/storage/v1/object/public/${bucket}/manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchPreviousBody(supabaseUrl, bucket, storagePath) {
  if (!supabaseUrl || !storagePath) return null;
  try {
    const origin = new URL(supabaseUrl).origin;
    const res = await fetch(`${origin}/storage/v1/object/public/${bucket}/${storagePath}?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const raw = await res.text();
    return parseFrontmatter(raw).body;
  } catch {
    return null;
  }
}

function cleanDiffLine(line) {
  const trimmed = line
    .trim()
    .replace(/^>\s*/, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[*_`]/g, '');
  return trimmed.length > 240 ? `${trimmed.slice(0, 237)}...` : trimmed;
}

function parseLinesWithHeadings(text) {
  const result = [];
  let currentHeading;
  let inCode = false;

  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trimEnd();
    if (/^\s*```/.test(trimmed)) {
      inCode = !inCode;
      continue;
    }
    if (!inCode) {
      const hMatch = trimmed.match(/^#{1,3}\s+(.+?)\s*#*\s*$/);
      if (hMatch) {
        const hText = hMatch[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`~]/g, '').trim();
        if (hText) currentHeading = hText;
      }
    }
    if (!trimmed.trim()) continue;
    result.push({
      raw: trimmed.trim(),
      clean: cleanDiffLine(trimmed),
      heading: currentHeading,
    });
  }
  return result;
}

export function computeDetailedDiff(oldText, newText) {
  const oldLines = parseLinesWithHeadings(oldText);
  const newLines = parseLinesWithHeadings(newText);
  const m = oldLines.length;
  const n = newLines.length;

  const rawDiff = [];
  let addedLines = 0;
  let removedLines = 0;

  if (m * n <= 250000) {
    // Standard LCS DP table using Uint32Array for speed
    const width = n + 1;
    const dp = new Uint32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * width;
      const nextRowOffset = (i + 1) * width;
      for (let j = n - 1; j >= 0; j--) {
        if (oldLines[i].raw === newLines[j].raw) {
          dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldLines[i].raw === newLines[j].raw) {
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        removedLines++;
        rawDiff.push({
          type: 'remove',
          text: oldLines[i].clean,
          ...(oldLines[i].heading ? { heading: oldLines[i].heading } : {}),
        });
        i++;
      } else {
        addedLines++;
        rawDiff.push({
          type: 'add',
          text: newLines[j].clean,
          ...(newLines[j].heading ? { heading: newLines[j].heading } : {}),
        });
        j++;
      }
    }
    while (i < m) {
      removedLines++;
      rawDiff.push({
        type: 'remove',
        text: oldLines[i].clean,
        ...(oldLines[i].heading ? { heading: oldLines[i].heading } : {}),
      });
      i++;
    }
    while (j < n) {
      addedLines++;
      rawDiff.push({
        type: 'add',
        text: newLines[j].clean,
        ...(newLines[j].heading ? { heading: newLines[j].heading } : {}),
      });
      j++;
    }
  } else {
    // Multiset fallback for very large files
    const oldCounts = new Map();
    for (const l of oldLines) oldCounts.set(l.raw, (oldCounts.get(l.raw) || 0) + 1);
    const newCounts = new Map();
    for (const l of newLines) newCounts.set(l.raw, (newCounts.get(l.raw) || 0) + 1);

    const tempOld = new Map(newCounts);
    for (const l of oldLines) {
      const c = tempOld.get(l.raw) || 0;
      if (c > 0) tempOld.set(l.raw, c - 1);
      else {
        removedLines++;
        rawDiff.push({ type: 'remove', text: l.clean, ...(l.heading ? { heading: l.heading } : {}) });
      }
    }
    const tempNew = new Map(oldCounts);
    for (const l of newLines) {
      const c = tempNew.get(l.raw) || 0;
      if (c > 0) tempNew.set(l.raw, c - 1);
      else {
        addedLines++;
        rawDiff.push({ type: 'add', text: l.clean, ...(l.heading ? { heading: l.heading } : {}) });
      }
    }
  }

  const changedHeadings = [];
  const seenHeadings = new Set();
  for (const item of rawDiff) {
    if (item.heading && !seenHeadings.has(item.heading)) {
      seenHeadings.add(item.heading);
      changedHeadings.push(item.heading);
      if (changedHeadings.length >= 5) break;
    }
  }

  const MAX_DIFF_LINES = 40;
  return {
    addedLines,
    removedLines,
    changedHeadings,
    diff: rawDiff.slice(0, MAX_DIFF_LINES),
    diffTruncated: rawDiff.length > MAX_DIFF_LINES,
  };
}

function computeHeadingChanges(prevHeadings = [], nextHeadings = []) {
  const prevSet = new Set(prevHeadings.map(h => h.text));
  const nextSet = new Set(nextHeadings.map(h => h.text));
  const changed = [];
  for (const h of nextHeadings) {
    if (!prevSet.has(h.text)) changed.push(h.text);
  }
  for (const h of prevHeadings) {
    if (!nextSet.has(h.text)) changed.push(h.text);
  }
  return changed.slice(0, 5);
}

async function buildRevisionHistory(pages, prevManifest, supabaseUrl, bucket, cliNote) {
  const nowIso = new Date().toISOString();
  const prevPagesBySlug = new Map((prevManifest?.pages || []).map(p => [p.slug, p]));
  const changes = [];

  for (const page of pages) {
    const prev = prevPagesBySlug.get(page.slug);
    const prevHistory = Array.isArray(prev?.history) ? [...prev.history] : [];
    const bodyLinesCount = page._body.split('\n').filter(l => l.trim()).length;
    const entryNote = page._changeNote || cliNote;

    if (!prev) {
      const entry = {
        timestamp: nowIso,
        action: 'created',
        summary: `Khởi tạo tài liệu (${bodyLinesCount} dòng)`,
        addedLines: bodyLinesCount,
        removedLines: 0,
        changedHeadings: [],
        ...(entryNote ? { note: entryNote } : {}),
        contentHash: page.contentHash,
      };
      page.history = [entry, ...prevHistory].slice(0, 20);
      changes.push({
        slug: page.slug,
        title: page.title,
        action: 'created',
        summary: entry.summary,
        addedLines: entry.addedLines,
        removedLines: 0,
        changedHeadings: [],
      });
      continue;
    }

    // Backward-compatibility: previous manifest did not have contentHash yet
    if (!prev.contentHash && prev.plainText === page.plainText && prev.title === page.title) {
      if (prevHistory.length === 0) {
        const seedTs = prev.updatedAt ? `${prev.updatedAt}T00:00:00.000Z` : (prevManifest?.generatedAt || nowIso);
        const seedEntry = {
          timestamp: seedTs,
          action: 'created',
          summary: `Khởi tạo tài liệu (${bodyLinesCount} dòng)`,
          addedLines: bodyLinesCount,
          removedLines: 0,
          changedHeadings: [],
          ...(entryNote ? { note: entryNote } : {}),
          contentHash: page.contentHash,
        };
        page.history = [seedEntry];
        changes.push({
          slug: page.slug,
          title: page.title,
          action: 'created',
          summary: seedEntry.summary,
          addedLines: seedEntry.addedLines,
          removedLines: 0,
          changedHeadings: [],
        });
      } else {
        page.history = prevHistory.slice(0, 20);
      }
      continue;
    }

    if (prev.contentHash === page.contentHash) {
      page.history = prevHistory.slice(0, 20);
      continue;
    }

    // Content changed! Compute detailed line & section diff
    const prevBody = await fetchPreviousBody(supabaseUrl, bucket, prev.storagePath);
    const detailed = prevBody !== null
      ? computeDetailedDiff(prevBody, page._body)
      : {
          addedLines: Math.max(1, Math.abs(bodyLinesCount - (prev.plainText ? Math.ceil(prev.plainText.length / 60) : 0))),
          removedLines: 0,
          changedHeadings: [],
          diff: [],
          diffTruncated: false,
        };
    const { addedLines, removedLines, diff, diffTruncated } = detailed;
    const headingChanges = computeHeadingChanges(prev.headings, page.headings);
    const changedHeadings = [...new Set([...detailed.changedHeadings, ...headingChanges])].slice(0, 5);
    const headingNote = changedHeadings.length > 0
      ? `Cập nhật mục: ${changedHeadings.slice(0, 2).join(', ')}${changedHeadings.length > 2 ? ` (+${changedHeadings.length - 2})` : ''}`
      : 'Cập nhật nội dung';
    const summary = `${headingNote} (+${addedLines} / -${removedLines} dòng)`;

    const entry = {
      timestamp: nowIso,
      action: 'updated',
      summary,
      addedLines,
      removedLines,
      changedHeadings,
      ...(diff.length > 0 ? { diff } : {}),
      ...(diffTruncated ? { diffTruncated: true } : {}),
      ...(entryNote ? { note: entryNote } : {}),
      contentHash: page.contentHash,
    };
    page.history = [entry, ...prevHistory].slice(0, 20);
    changes.push({
      slug: page.slug,
      title: page.title,
      action: 'updated',
      summary,
      addedLines,
      removedLines,
      changedHeadings,
      ...(diff.length > 0 ? { diff } : {}),
      ...(diffTruncated ? { diffTruncated: true } : {}),
    });
  }

  // Detect removed pages
  const currentSlugs = new Set(pages.map(p => p.slug));
  for (const prev of prevPagesBySlug.values()) {
    if (!currentSlugs.has(prev.slug)) {
      changes.push({
        slug: prev.slug,
        title: prev.title,
        action: 'removed',
        summary: 'Đã xoá khỏi Wiki',
        addedLines: 0,
        removedLines: 0,
        changedHeadings: [],
      });
    }
  }

  const prevChangelog = Array.isArray(prevManifest?.changelog) ? [...prevManifest.changelog] : [];
  if (changes.length === 0) {
    return { changelog: prevChangelog.slice(0, 30), changes };
  }

  const newChangelogItem = {
    id: `sync-${Date.now()}`,
    timestamp: nowIso,
    ...(cliNote ? { note: cliNote } : {}),
    changes,
  };
  return {
    changelog: [newChangelogItem, ...prevChangelog].slice(0, 30),
    changes,
  };
}

async function main() {
  const cwd = process.cwd();
  loadEnvFiles(cwd);

  const { dryRun, prune, note: cliNote, positional } = parseCliArgs(process.argv.slice(2));
  const rawSourceDir = positional || process.env.WIKI_SOURCE_DIR;

  if (!rawSourceDir) {
    console.error('Missing source directory. Pass a path argument or set WIKI_SOURCE_DIR in .env.local');
    process.exit(1);
  }

  const sourceDir = resolveNfcPath(rawSourceDir);
  if (!sourceDir || !fs.statSync(sourceDir).isDirectory()) {
    console.error(`Source directory not found: ${rawSourceDir}`);
    process.exit(1);
  }

  const bucket = process.env.WIKI_BUCKET || 'wiki';
  console.log(`Source: ${sourceDir}`);
  console.log(`Bucket: ${bucket}${dryRun ? ' (DRY RUN)' : ''}`);

  const usedPageSlugs = new Set();
  const { tree, pages } = scanDirectory(sourceDir, sourceDir, usedPageSlugs);

  // Build backlinks graph
  for (const page of pages) {
    const seenSources = new Set();
    for (const link of page._outgoing) {
      const target = resolvePageTarget(link.target, pages);
      if (!target || target.slug === page.slug) continue;
      if (seenSources.has(target.slug)) continue;
      seenSources.add(target.slug);
      target.backlinks.push({
        fromSlug: page.slug,
        fromTitle: page.title,
        snippet: link.snippet,
      });
    }
  }

  // Process & compress referenced assets
  const processedByFile = new Map();
  const assetsManifest = {};
  const assetUploads = [];
  let totalOriginalBytes = 0;
  let totalCompressedBytes = 0;
  const missingMedia = [];

  for (const page of pages) {
    for (const ref of page._mediaRefs) {
      const filePath = locateMediaFile(ref, page._noteDir, sourceDir);
      if (!filePath) {
        missingMedia.push({ page: page.title, ref });
        continue;
      }

      let meta = processedByFile.get(filePath);
      if (!meta) {
        const buf = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const baseName = path.basename(filePath, path.extname(filePath));
        const safeBase = toAsciiSlug(baseName);
        const originalName = path.basename(filePath).normalize('NFC');
        totalOriginalBytes += buf.length;

        if (RASTER_EXTS.has(ext)) {
          const { data, info } = await sharp(buf)
            .rotate()
            .resize({ width: 1600, withoutEnlargement: true })
            .webp({ quality: 80 })
            .toBuffer({ resolveWithObject: true });
          const storagePath = `assets/${safeBase}.webp`;
          meta = {
            storagePath,
            originalName,
            mimeType: 'image/webp',
            width: info.width,
            height: info.height,
            size: data.length,
            originalSize: buf.length,
          };
          totalCompressedBytes += data.length;
          assetUploads.push({ storagePath, data, contentType: 'image/webp' });
        } else {
          const storagePath = `assets/${safeBase}${ext}`;
          const mimeType = OTHER_MIME[ext] || 'application/octet-stream';
          meta = {
            storagePath,
            originalName,
            mimeType,
            size: buf.length,
            originalSize: buf.length,
          };
          totalCompressedBytes += buf.length;
          assetUploads.push({ storagePath, data: buf, contentType: mimeType });
        }
        processedByFile.set(filePath, meta);
      }

      const normKey = path.basename(ref).normalize('NFC').toLowerCase();
      assetsManifest[normKey] = meta;
      assetsManifest[meta.originalName.toLowerCase()] = meta;
    }
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const prevManifest = await fetchPreviousManifest(supabaseUrl, bucket);
  const { changelog, changes } = await buildRevisionHistory(pages, prevManifest, supabaseUrl, bucket, cliNote);

  // Strip internal fields before serializing manifest
  const manifestPages = pages.map(({ _raw, _body, _changeNote, _noteDir, _outgoing, _mediaRefs, ...rest }) => rest);
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    bucket,
    tree,
    pages: manifestPages,
    assets: assetsManifest,
    changelog,
  };

  console.log(`\nPages:  ${pages.length} (${changes.length} changes detected)`);
  console.log(`Assets: ${processedByFile.size} (${formatBytes(totalOriginalBytes)} -> ${formatBytes(totalCompressedBytes)})`);
  if (totalOriginalBytes > 0) {
    const savedPct = (((totalOriginalBytes - totalCompressedBytes) / totalOriginalBytes) * 100).toFixed(1);
    console.log(`Saved:  ${formatBytes(totalOriginalBytes - totalCompressedBytes)} (${savedPct}%)`);
  }
  if (missingMedia.length > 0) {
    console.warn(`Warning: ${missingMedia.length} missing media references:`, missingMedia);
  }

  if (dryRun) {
    console.log('\nDry run complete. No files uploaded.');
    return;
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('\nMissing VITE_SUPABASE_URL (or SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY in .env.local');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const uploadItem = async (storagePath, body, contentType, cacheControl = '31536000') => {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(storagePath, body, { upsert: true, contentType, cacheControl });
    if (error) throw new Error(`Upload failed (${storagePath}): ${error.message}`);
  };

  console.log('\nUploading pages...');
  for (const page of pages) {
    await uploadItem(page.storagePath, Buffer.from(page._raw, 'utf8'), 'text/markdown; charset=utf-8', '60');
  }

  console.log('Uploading assets...');
  for (const asset of assetUploads) {
    await uploadItem(asset.storagePath, asset.data, asset.contentType, '31536000');
  }

  console.log('Uploading manifest.json...');
  await uploadItem('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'), 'application/json; charset=utf-8', '60');

  await syncQuizBank({ dryRun, quietIfMissing: true, wikiPages: manifestPages });
  await syncCskhKb({ dryRun, quietIfMissing: true });

  if (prune) {
    const keepPaths = new Set([
      ...pages.map(p => p.storagePath),
      ...assetUploads.map(a => a.storagePath),
    ]);
    for (const prefix of ['pages', 'assets']) {
      const existing = await listStorageFilesRecursive(supabase, bucket, prefix);
      const toRemove = existing.filter(p => !keepPaths.has(p));
      if (toRemove.length > 0) {
        console.log(`Pruning ${toRemove.length} stale files in ${prefix}/...`);
        await supabase.storage.from(bucket).remove(toRemove);
      }
    }
  }

  console.log('\nWiki sync complete!');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
