import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

function resolveNfcPath(targetPath) {
  if (!targetPath) return null;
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

function cleanMdCell(text) {
  return String(text || '')
    .trim()
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function pushUniqueSnippet(list, item) {
  const text = String(item?.text || '').trim();
  if (!text) return;
  if (list.some(existing => existing.text.trim() === text)) return;
  list.push({
    label: String(item.label || text).trim(),
    text,
    ...(item.quick ? { quick: true } : {}),
    ...(item.quickLabel ? { quickLabel: String(item.quickLabel).trim() } : {}),
  });
}

function shortBranchLabel(title) {
  const t = String(title || '').trim();
  if (/154\s*htm/i.test(t)) return '154HTM';
  return t.replace(/^Siris\s+/i, '').replace(/\s+Residence$/i, '').trim() || t;
}

function normalizeSnippetPrefix(rawPrefix) {
  const p = String(rawPrefix || '').trim();
  if (/^Hotline\s*\/\s*Zalo/i.test(p)) return 'Hotline / Zalo';
  if (/^Chủ\s*TK/i.test(p)) return 'Chủ TK';
  if (/^STK$/i.test(p)) return 'STK';
  if (/^MST$/i.test(p)) return 'MST';
  if (/^Wi-Fi$/i.test(p)) return 'Wi-Fi';
  if (/^MK$/i.test(p)) return 'MK';
  return p;
}

function isInternalNote(text) {
  return /^(Chỉ gửi|Khi khách hỏi|Khách hỏi gần|Áp dụng khi)\b/i.test(String(text || '').trim());
}

function splitOutsideParensBySemicolon(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ';' && depth === 0) {
      const part = text.slice(start, i).trim();
      if (part) parts.push(part);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitSentencesAndClauses(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const sent of sentences) {
    const clauses = splitOutsideParensBySemicolon(sent);
    for (const c of clauses) {
      const t = c.replace(/[.]\s*$/, '').trim();
      if (t) out.push(t);
    }
  }
  return out;
}

export function extractCopySnippets(title, rawCol2, rawCol3, isFeeOrRule) {
  const list = [];
  const col2Raw = String(rawCol2 || '').trim();
  const col3Raw = String(rawCol3 || '').trim();

  if (isFeeOrRule) {
    const col3Segments = col3Raw.split(/\s*·\s*/).filter(Boolean);
    if (col3Segments.length >= 2) {
      if (/Đền bù nhanh\s*:/i.test(col3Segments[0])) {
        const [beforePart, afterPart] = col3Segments[0].split(/Đền bù nhanh\s*:/i);
        const ruleText = cleanMdCell(beforePart).replace(/[.:]\s*$/, '').trim();
        if (ruleText) pushUniqueSnippet(list, { label: ruleText, text: ruleText });
        const firstComp = cleanMdCell(afterPart).trim();
        if (firstComp) pushUniqueSnippet(list, { label: firstComp, text: firstComp });
        for (const seg of col3Segments.slice(1)) {
          const cleaned = cleanMdCell(seg).replace(/\s*\(đủ\s+\d+\s+mục[^)]*\)\s*$/i, '').trim();
          if (cleaned && cleaned !== '—') {
            pushUniqueSnippet(list, { label: cleaned, text: cleaned });
          }
        }
      } else {
        for (const seg of col3Segments) {
          const cleaned = cleanMdCell(seg);
          if (cleaned && cleaned !== '—') {
            pushUniqueSnippet(list, { label: cleaned, text: cleaned });
          }
        }
      }
    } else if (col3Segments.length === 1) {
      const cleaned = cleanMdCell(col3Segments[0]);
      if (cleaned && cleaned !== '—') {
        const parts = splitSentencesAndClauses(cleaned);
        for (const part of parts) {
          const compMatch = part.match(/^Đền bù (?:vải|nhanh)\s*:\s*(.+)$/i);
          if (compMatch) {
            for (const item of compMatch[1].split(/\s*,\s*/).map(s => s.trim()).filter(Boolean)) {
              pushUniqueSnippet(list, { label: item, text: item });
            }
          } else {
            pushUniqueSnippet(list, { label: part, text: part });
          }
        }
      }
    }
    return list;
  }

  const col2Segments = col2Raw.split(/\s*·\s*/).filter(Boolean);
  const col3Segments = col3Raw && cleanMdCell(col3Raw) !== '—' ? col3Raw.split(/\s*·\s*/).filter(Boolean) : [];
  const allSegments = [...col2Segments, ...col3Segments];

  // Composite 1: Bank transfer block (STK + >= 3 segments)
  const hasStk = col2Segments.some(s => /\bSTK\s*:\s*`[^`]+`/i.test(s));
  if (hasStk && col2Segments.length >= 3) {
    const bankBlock = col2Segments.map(cleanMdCell).filter(Boolean).join('\n');
    pushUniqueSnippet(list, {
      label: 'Nguyên khối CK',
      text: bankBlock,
      quick: true,
      quickLabel: 'Thông tin CK',
    });
  }

  // Composite 2: Wi-Fi + MK
  let wifiSsid = '';
  let wifiPass = '';
  for (const seg of allSegments) {
    const mSsid = seg.match(/Wi-Fi\s*:\s*`([^`]+)`/i);
    if (mSsid) wifiSsid = mSsid[1].trim();
    const mPass = seg.match(/\bMK\s*:\s*`([^`]+)`/i);
    if (mPass) wifiPass = mPass[1].trim();
  }
  if (wifiSsid && wifiPass) {
    pushUniqueSnippet(list, {
      label: 'Wi-Fi + MK',
      text: `Wi-Fi: ${wifiSsid}\nMK: ${wifiPass}`,
      quick: true,
      quickLabel: 'Wi-Fi + MK',
    });
  }

  // Extract individual backticked tokens
  for (const seg of allSegments) {
    const regex = /`([^`]+)`/g;
    let match;
    while ((match = regex.exec(seg)) !== null) {
      const val = match[1].trim();
      if (!val) continue;
      const before = seg.slice(0, match.index);
      if (/\btag\s+$/i.test(before)) continue;

      const lastColon = before.lastIndexOf(':');
      if (lastColon >= 0) {
        const beforeColon = before.slice(0, lastColon);
        const rawPrefix = /`[^`]+`\s*\//.test(beforeColon)
          ? beforeColon.split('/').pop() || ''
          : beforeColon;
        const prefix = normalizeSnippetPrefix(cleanMdCell(rawPrefix));
        if (val.includes('@')) {
          pushUniqueSnippet(list, { label: val, text: val, quick: true, quickLabel: val });
        } else if (/^https?:\/\//i.test(val)) {
          let linkLabel = prefix || val;
          if (/^Maps$/i.test(linkLabel)) {
            linkLabel = `Maps ${shortBranchLabel(title)}`;
          } else if (/^Guide check-in/i.test(linkLabel)) {
            linkLabel = `Guide check-in ${shortBranchLabel(title)}`;
          }
          pushUniqueSnippet(list, {
            label: linkLabel,
            text: val,
            quick: true,
            quickLabel: linkLabel,
          });
        } else {
          const isQuick = /^(MST|Hotline \/ Zalo|STK)$/i.test(prefix);
          pushUniqueSnippet(list, {
            label: prefix ? `${prefix}: ${val}` : val,
            text: val,
            ...(isQuick ? { quick: true, quickLabel: prefix === 'STK' ? 'STK MB Bank' : prefix } : {}),
          });
        }
      } else if (/^\d+.*,/.test(val)) {
        const branch = shortBranchLabel(title);
        pushUniqueSnippet(list, {
          label: `Địa chỉ: ${val}`,
          text: val,
          quick: true,
          quickLabel: `Địa chỉ ${branch}`,
        });
      } else if (hasStk && col2Segments.includes(seg) && /[a-zA-Z]/.test(val)) {
        pushUniqueSnippet(list, { label: `Chủ TK: ${val}`, text: val });
      } else {
        const beforeClean = cleanMdCell(before).trim();
        let label = val;
        if (/nước giặt/i.test(beforeClean)) label = `Nước giặt: ${val}`;
        else if (/\btrực$/i.test(beforeClean)) label = `Ca đêm: ${val}`;
        pushUniqueSnippet(list, { label, text: val });
      }
    }
  }

  // Company legal name if first segment is plain text starting with "Công ty "
  if (col2Segments[0] && !/`/.test(col2Segments[0])) {
    const firstClean = cleanMdCell(col2Segments[0]);
    if (/^Công ty\s+/i.test(firstClean)) {
      pushUniqueSnippet(list, { label: 'Tên công ty', text: firstClean });
    }
  }

  // Plain-text useful segments in col2 (no backticks, not internal notes)
  for (const seg of col2Segments) {
    if (/`/.test(seg)) continue;
    const cleaned = cleanMdCell(seg);
    if (!cleaned || cleaned === '—' || /^Công ty\s+/i.test(cleaned) || isInternalNote(cleaned)) continue;
    if (cleaned.length > 80 && cleaned.includes(' hoặc ')) {
      for (const option of cleaned.split(/\s+hoặc\s+/).map(s => s.trim()).filter(Boolean)) {
        if (!isInternalNote(option)) {
          const formatted = option.charAt(0).toUpperCase() + option.slice(1);
          pushUniqueSnippet(list, { label: formatted, text: formatted });
        }
      }
    } else {
      pushUniqueSnippet(list, { label: cleaned, text: cleaned });
    }
  }

  // Plain-text useful sentences/clauses in col3 (skip sentences that already had backticks or internal notes)
  for (const seg of col3Segments) {
    const rawSentences = seg.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    for (const rawSent of rawSentences) {
      if (/`/.test(rawSent)) continue;
      const cleaned = cleanMdCell(rawSent);
      if (!cleaned || cleaned === '—' || isInternalNote(cleaned)) continue;
      for (const clause of splitSentencesAndClauses(cleaned)) {
        if (!isInternalNote(clause)) {
          const formatted = clause.charAt(0).toUpperCase() + clause.slice(1);
          pushUniqueSnippet(list, { label: formatted, text: formatted });
        }
      }
    }
  }

  return list;
}

function parseMdTable(sectionBody) {
  const rows = [];
  let headerSeen = false;
  let sepSeen = false;

  for (const rawLine of sectionBody.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.replace(/^\|+|\|+$/g, '').split('|').map(c => c.trim());
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }
    if (!sepSeen && cells.every(c => !c || /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')))) {
      sepSeen = true;
      continue;
    }
    if (cells.some(Boolean)) {
      rows.push(cells);
    }
  }
  return rows;
}

export function parseObsidianCskhMarkdown(kbText) {
  const entries = [];
  if (!kbText) return entries;

  const secSplits = kbText.split(/^##\s+/m);
  for (const rawSec of secSplits.slice(1)) {
    const secLines = rawSec.split(/\r?\n/);
    const secTitle = secLines[0].trim();
    const secBody = secLines.slice(1).join('\n').trim();
    const secLower = secTitle.toLowerCase();
    const tableRows = parseMdTable(secBody);
    if (tableRows.length === 0) continue;

    // Mẫu câu trả lời tách riêng theo ngôn ngữ (VI / EN / KO)
    if (secLower.includes('mẫu câu')) {
      let lang = 'vi';
      let lbl = 'VI';
      if (secLower.includes('(en)') || secLower.includes('english')) {
        lang = 'en';
        lbl = 'EN';
      } else if (secLower.includes('(ko)') || secLower.includes('한국어')) {
        lang = 'ko';
        lbl = 'KO';
      }

      for (const cells of tableRows) {
        let code = '';
        let title = '';
        let keywords = '';
        let replyText = '';

        if (cells.length >= 4 && /^[A-Za-z]\d+$/.test(cleanMdCell(cells[0]))) {
          code = cleanMdCell(cells[0]).toUpperCase();
          title = cleanMdCell(cells[1]);
          keywords = cleanMdCell(cells[2]);
          replyText = cleanMdCell(cells[3]);
        } else {
          title = cleanMdCell(cells[0] || '');
          keywords = cleanMdCell(cells[1] || '');
          replyText = cleanMdCell(cells[2] || '');
        }

        if (!title || !replyText || replyText === '—') continue;

        entries.push({
          id: `tpl_${lang}_${entries.length}`,
          code,
          category: 'templates',
          lang,
          availableLangs: [lang],
          langTexts: { [lang]: replyText },
          badge: `Mẫu câu · ${lbl}`,
          title,
          subtitle: keywords ? `Từ khóa: ${keywords}` : 'Từ Obsidian · siris-knowledge.md',
          ...(keywords ? { keywords } : {}),
          body: replyText,
          copies: [{ label: `Copy ${lbl}`, text: replyText }],
          source: 'Obsidian',
        });
      }
      continue;
    }

    // Tình huống khó
    if (secLower.includes('tình huống khó')) {
      for (const cells of tableRows) {
        const title = cleanMdCell(cells[0] || '');
        const signs = cleanMdCell(cells[1] || '');
        const handling = cleanMdCell(cells[2] || '');
        const forbid = cleanMdCell(cells[3] || '');
        if (!title) continue;
        const body = `Cách xử lý: ${handling}${forbid ? `\nĐiều cấm: ${forbid}` : ''}`;
        entries.push({
          id: `diff_${entries.length}`,
          category: 'difficult',
          subGroup: 'Tình huống khó',
          difficult: { signs, handling, forbid },
          lang: 'all',
          availableLangs: ['vi'],
          badge: 'Ca khó · Chuyển NV',
          title,
          subtitle: signs ? `Dấu hiệu: ${signs}` : 'Chuyển quản lý',
          ...(signs ? { keywords: signs } : {}),
          body,
          copies: [{ label: 'Copy hướng dẫn', text: `${title}\n${body}` }],
          source: 'Obsidian',
        });
      }
      continue;
    }

    // Thông tin cơ sở, Vận hành, Phụ phí, Giấy tờ & Nội quy
    const isFeeOrRule = secLower.includes('phụ phí') || secLower.includes('nội quy');
    const badge = isFeeOrRule ? 'Phụ phí & Nội quy' : 'Vận hành · Obsidian';
    const subGroup = isFeeOrRule ? 'Phụ phí, Giấy tờ & Nội quy' : 'Thông tin cơ sở & Vận hành';
    for (const cells of tableRows) {
      const title = cleanMdCell(cells[0] || '');
      const rawCol2 = cells[1] || '';
      const rawCol3 = cells[2] || '';
      const col2 = cleanMdCell(rawCol2);
      const col3 = cleanMdCell(rawCol3);
      if (!title) continue;
      let body = col2 + (col3 && col3 !== '—' ? `\nLưu ý: ${col3}` : '');
      if (isFeeOrRule) {
        body = col3 + (col2 && col2 !== '—' ? `\nĐiều kiện: ${col2}` : '');
      }
      const snippets = extractCopySnippets(title, rawCol2, rawCol3, isFeeOrRule);
      entries.push({
        id: `kb_${entries.length}`,
        category: 'policies',
        subGroup,
        lang: 'all',
        availableLangs: ['vi'],
        badge,
        title,
        subtitle: 'siris-knowledge.md',
        body,
        copies: [{ label: 'Copy', text: `${title}: ${body}` }],
        ...(snippets.length > 0 ? { snippets } : {}),
        source: 'Obsidian',
      });
    }
  }

  // Ghép các bản dịch cùng mã (M01, M02...)
  const langOrder = ['vi', 'en', 'ko'];
  const byCode = new Map();
  for (const e of entries) {
    if (e.category === 'templates' && e.code) {
      const map = byCode.get(e.code) || {};
      map[e.lang] = e.body;
      byCode.set(e.code, map);
    }
  }
  for (const e of entries) {
    if (e.category === 'templates' && e.code && byCode.has(e.code)) {
      const texts = byCode.get(e.code);
      e.availableLangs = langOrder.filter(l => l in texts);
      e.langTexts = texts;
    }
  }

  return entries;
}

function resolveKbFilePath(explicitPath) {
  if (explicitPath) return resolveNfcPath(explicitPath);
  if (process.env.CSKH_KB_PATH) {
    const resolved = resolveNfcPath(process.env.CSKH_KB_PATH);
    if (resolved) return resolved;
  }
  if (process.env.WIKI_SOURCE_DIR) {
    const wikiResolved = resolveNfcPath(process.env.WIKI_SOURCE_DIR);
    if (wikiResolved) {
      const sibling = resolveNfcPath(path.join(path.dirname(wikiResolved), 'siris-knowledge.md'));
      if (sibling) return sibling;
    }
  }
  return resolveNfcPath('/Users/minhkhoa/Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault/công ty Siris/siris-knowledge.md');
}

export async function syncCskhKb({
  sourcePath = '',
  dryRun = false,
  quietIfMissing = false,
} = {}) {
  const cwd = process.cwd();
  loadEnvFiles(cwd);

  const kbFile = resolveKbFilePath(sourcePath);
  if (!kbFile || !fs.existsSync(kbFile) || !fs.statSync(kbFile).isFile()) {
    if (quietIfMissing) return null;
    throw new Error('Không tìm thấy file siris-knowledge.md. Truyền đường dẫn hoặc cấu hình CSKH_KB_PATH / WIKI_SOURCE_DIR.');
  }

  const raw = fs.readFileSync(kbFile, 'utf8');
  const entries = parseObsidianCskhMarkdown(raw);
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalEntries: entries.length,
    entries,
  };

  console.log(`\nCSKH KB:     ${kbFile}`);
  console.log(`CSKH Items:  ${entries.length} entries`);

  if (dryRun) {
    console.log('CSKH dry run complete. No files uploaded.');
    return payload;
  }

  const bucket = process.env.WIKI_BUCKET || 'wiki';
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing VITE_SUPABASE_URL (or SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY');
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.storage
    .from(bucket)
    .upload('cskh-kb.json', Buffer.from(JSON.stringify(payload), 'utf8'), {
      upsert: true,
      contentType: 'application/json; charset=utf-8',
      cacheControl: '60',
    });
  if (error) throw new Error(`CSKH KB upload failed: ${error.message}`);

  console.log('Uploaded cskh-kb.json!');
  return payload;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const positional = args.find(a => !a.startsWith('--')) || '';
  syncCskhKb({ sourcePath: positional, dryRun }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
