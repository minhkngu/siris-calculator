import { normalizeVietnamese } from '../wiki/wikiUtils.ts';
import type { CskhEntry } from './types.ts';

/**
 * Từ điển viết tắt & đồng nghĩa CSKH thực tế (không dấu),
 * đồng bộ trực tiếp từ chrome-extension/sidepanel.js.
 */
export const CSKH_SYNONYMS: Record<string, string[]> = {
  ck: ['chuyen khoan', 'stk', 'qr', 'ngan hang'],
  stk: ['chuyen khoan', 'tai khoan', 'mb'],
  tt: ['thanh toan', 'chuyen khoan', 'tien mat'],
  ci: ['checkin', 'nhan phong', '14h', 'mat khau'],
  co: ['checkout', 'tra phong', '12h'],
  ml: ['may lanh', 'dieu hoa', 'aircon'],
  ac: ['may lanh', 'dieu hoa', 'aircon'],
  hd: ['hoa don', 'vat', 'hop dong'],
  vat: ['hoa don', 'thue', 'mst', 'invoice'],
  dp: ['don phong', 've sinh', 'cleaning'],
  vs: ['ve sinh', 'don phong', 'clean'],
  ptb: ['pham thai buong', 'dong cua'],
  nn: ['nuoc ngoai', 'ho chieu', 'passport', 'visa'],
  bg: ['bang gia', 'gia phong', 'link'],
  bc: ['ban cong', 'balcony'],
  bt: ['bon tam', 'bathtub'],
  th: ['tang ham', 'studio ham', 'basement'],
  dh: ['dai han', 'thue thang', 'hop dong', 'longterm'],
  dl: ['dai han', 'thue thang', 'hop dong', 'longterm'],
  pet: ['thu cung', 'cho', 'meo'],
  ship: ['giao hang', 'shopee', 'grab'],
  tv: ['tivi', 'netflix', 'may chieu'],
  wifi: ['wi-fi', 'mang', 'internet'],
  sdt: ['hotline', 'lien he', 'zalo'],
  dt: ['hotline', 'lien he', 'zalo'],
  xe: ['gui xe', 'xe may', 'sky garden', 'parking'],
  giat: ['giat say', 'may giat', 'nuoc giat', 'laundry'],
  bep: ['nau an', 'noi da nang', 'kitchen'],
  ham: ['tang ham', 'studio ham', 'hanh ly', 'basement'],
  vali: ['hanh ly', 'gui do', 'luggage'],
  do: ['do do', 'den bu', 'vet ban', 'khan'],
  gian: ['con trung', 've sinh', 'cockroach'],
  khoa: ['ttlock', 'mo khoa', 'mat khau', 'pass'],
  tre: ['tra phong tre', 'late', 'phu phi'],
  som: ['nhan phong som', 'early', 'phu phi'],
  gio: ['theo gio', '3h', 'theo buoi', 'hourly'],
};

interface IndexedDoc {
  entry: CskhEntry;
  order: number;
  code: string;
  title: string;
  keywords: string;
  badge: string;
  body: string;
  words: Set<string>;
}

function buildIndexedDoc(entry: CskhEntry, order: number): IndexedDoc {
  const code = normalizeVietnamese(entry.code || '');
  const title = normalizeVietnamese(entry.title || '');
  const keywords = normalizeVietnamese(entry.keywords || entry.subtitle || '');
  const badge = normalizeVietnamese(`${entry.badge || ''} ${entry.subGroup || ''}`);
  const snippetText = (entry.snippets || []).map(s => `${s.label} ${s.text}`).join(' ');
  const body = normalizeVietnamese(`${entry.body || ''} ${snippetText}`);
  const words = new Set(
    `${code} ${title} ${keywords} ${badge} ${body}`
      .split(/[^a-z0-9\uac00-\ud7a3]+/)
      .filter(Boolean),
  );
  return { entry, order, code, title, keywords, badge, body, words };
}

function expandTokenVariants(token: string): string[] {
  const variants = [token];
  if (CSKH_SYNONYMS[token]) {
    for (const s of CSKH_SYNONYMS[token]) variants.push(s);
  }
  return variants;
}

function scoreToken(doc: IndexedDoc, token: string): number {
  const variants = expandTokenVariants(token);
  let best = 0;

  for (let i = 0; i < variants.length; i++) {
    const v = variants[i];
    const mult = i === 0 ? 1.0 : 0.78;

    if (doc.code && doc.code === v) {
      best = Math.max(best, 1000 * mult);
      continue;
    }
    if (doc.title.startsWith(v)) {
      best = Math.max(best, 140 * mult);
    } else if (doc.title.includes(v)) {
      best = Math.max(best, 95 * mult);
    }
    if (doc.keywords.includes(v)) {
      best = Math.max(best, 85 * mult);
    }
    if (doc.words.has(v)) {
      best = Math.max(best, 70 * mult);
    }
    if (doc.badge.includes(v)) {
      best = Math.max(best, 40 * mult);
    }
    if (doc.body.includes(v)) {
      best = Math.max(best, 22 * mult);
    }
  }
  return best;
}

export function scoreCskhEntry(entry: CskhEntry, rawQuery: string): number {
  const normQuery = normalizeVietnamese(rawQuery).trim();
  const tokens = normQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 1;

  const doc = buildIndexedDoc(entry, 0);
  let matchedCount = 0;
  let totalScore = 0;

  if (normQuery.length >= 2) {
    if (doc.title.includes(normQuery)) totalScore += 180;
    else if (doc.keywords.includes(normQuery)) totalScore += 130;
    else if (doc.body.includes(normQuery)) totalScore += 45;
  }

  for (const t of tokens) {
    const s = scoreToken(doc, t);
    if (s > 0) {
      matchedCount += 1;
      totalScore += s;
    }
  }

  if (matchedCount === tokens.length) return totalScore;
  if (tokens.length >= 2 && matchedCount > 0) return totalScore * (matchedCount / tokens.length);
  return 0;
}

export function searchCskhEntries(entries: CskhEntry[], rawQuery: string): CskhEntry[] {
  const normQuery = normalizeVietnamese(rawQuery).trim();
  const tokens = normQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return entries;

  const strict: Array<{ entry: CskhEntry; score: number; order: number }> = [];
  const partial: Array<{ entry: CskhEntry; score: number; order: number }> = [];

  entries.forEach((entry, order) => {
    const doc = buildIndexedDoc(entry, order);
    let matchedCount = 0;
    let totalScore = 0;

    if (normQuery.length >= 2) {
      if (doc.title.includes(normQuery)) totalScore += 180;
      else if (doc.keywords.includes(normQuery)) totalScore += 130;
      else if (doc.body.includes(normQuery)) totalScore += 45;
    }

    for (const t of tokens) {
      const s = scoreToken(doc, t);
      if (s > 0) {
        matchedCount += 1;
        totalScore += s;
      }
    }

    if (matchedCount === tokens.length) {
      strict.push({ entry, score: totalScore, order });
    } else if (tokens.length >= 2 && matchedCount > 0) {
      partial.push({
        entry,
        score: totalScore * (matchedCount / tokens.length),
        order,
      });
    }
  });

  const chosen = strict.length > 0 ? strict : partial;
  chosen.sort((a, b) => b.score - a.score || a.order - b.order);
  return chosen.map(x => x.entry);
}
