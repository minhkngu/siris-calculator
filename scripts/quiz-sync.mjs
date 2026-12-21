import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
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

function normalizeVietnamese(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function stripOrderPrefix(name) {
  const nfc = name.normalize('NFC');
  const match = nfc.match(/^\d+\s*[-_.]\s*(.+)$/);
  return match ? match[1].trim() : nfc.trim();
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
  for (const line of fmRaw.split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else if (val === 'true') {
      val = true;
    } else if (val === 'false') {
      val = false;
    }
    meta[kv[1].trim()] = val;
  }
  return { meta, body };
}

function resolveWikiSlug(rawRef, wikiPages) {
  if (!rawRef) return undefined;
  const clean = rawRef.split('|')[0].split('#')[0].trim();
  if (!clean) return undefined;
  if (!Array.isArray(wikiPages) || wikiPages.length === 0) return clean;
  const norm = normalizeVietnamese(clean);
  const found =
    wikiPages.find(p => p.slug === clean) ||
    wikiPages.find(p => normalizeVietnamese(p.basename) === norm) ||
    wikiPages.find(p => normalizeVietnamese(p.title) === norm) ||
    wikiPages.find(p => normalizeVietnamese(stripOrderPrefix(p.basename)) === norm);
  return found ? found.slug : clean;
}

export function parseQuizMarkdown(rawMd, category, wikiPages = []) {
  const { meta, body } = parseFrontmatter(rawMd);
  if (meta.draft === true || meta.publish === false) {
    return { questions: [], warnings: [] };
  }

  const questions = [];
  const warnings = [];
  const blocks = body.split(/\n(?=###\s+)/);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed.startsWith('### ')) continue;

    const lines = trimmed.split('\n');
    const questionText = lines[0].replace(/^###\s+/, '').trim();
    if (!questionText) continue;

    const options = [];
    let correctIndex = -1;
    let correctCount = 0;
    const explanationLines = [];
    let wikiRefRaw;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      const optMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
      if (optMatch) {
        const isCorrect = optMatch[1].toLowerCase() === 'x';
        const optText = optMatch[2].trim();
        if (isCorrect) {
          correctIndex = options.length;
          correctCount++;
        }
        options.push(optText);
        continue;
      }

      if (line.startsWith('>')) {
        let quoteText = line.replace(/^>\s?/, '').trim();
        const wikiMatch = quoteText.match(/\[\[([^\]]+)\]\]/);
        if (wikiMatch) {
          wikiRefRaw = wikiMatch[1];
          quoteText = quoteText
            .replace(/\s*\(Xem\s+\[\[[^\]]+\]\]\)/gi, '')
            .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
            .replace(/\[\[([^\]]+)\]\]/g, '$1')
            .trim();
        }
        quoteText = quoteText.replace(/^Giải thích:\s*/i, '').trim();
        if (quoteText) explanationLines.push(quoteText);
      }
    }

    if (options.length < 2 || options.length > 6 || correctCount !== 1) {
      warnings.push(`Skipped malformed question in "${category}": "${questionText}" (options=${options.length}, correct=${correctCount})`);
      continue;
    }

    const id = crypto
      .createHash('sha256')
      .update(`${category}::${questionText}`, 'utf8')
      .digest('hex')
      .slice(0, 12);

    const wikiRef = resolveWikiSlug(wikiRefRaw, wikiPages);
    questions.push({
      id,
      category,
      question: questionText,
      options,
      correctIndex,
      ...(explanationLines.length > 0 ? { explanation: explanationLines.join(' ') } : {}),
      ...(wikiRef ? { wikiRef } : {}),
    });
  }

  return { questions, warnings };
}

function resolveQuizSourceDir(explicitPath) {
  if (explicitPath) return resolveNfcPath(explicitPath);
  if (process.env.QUIZ_SOURCE_DIR) {
    const resolved = resolveNfcPath(process.env.QUIZ_SOURCE_DIR);
    if (resolved) return resolved;
  }
  if (process.env.WIKI_SOURCE_DIR) {
    const wikiResolved = resolveNfcPath(process.env.WIKI_SOURCE_DIR);
    if (wikiResolved) {
      const sibling = resolveNfcPath(path.join(path.dirname(wikiResolved), 'Ngân hàng câu hỏi'));
      if (sibling) return sibling;
    }
  }
  return null;
}

async function fetchManifestPages(supabaseUrl, bucket) {
  if (!supabaseUrl) return [];
  try {
    const origin = new URL(supabaseUrl).origin;
    const res = await fetch(`${origin}/storage/v1/object/public/${bucket}/manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.pages) ? data.pages : [];
  } catch {
    return [];
  }
}

export async function syncQuizBank({
  sourcePath = '',
  dryRun = false,
  quietIfMissing = false,
  wikiPages = null,
} = {}) {
  const cwd = process.cwd();
  loadEnvFiles(cwd);

  const quizDir = resolveQuizSourceDir(sourcePath);
  if (!quizDir || !fs.existsSync(quizDir) || !fs.statSync(quizDir).isDirectory()) {
    if (quietIfMissing) return null;
    throw new Error('Không tìm thấy thư mục Ngân hàng câu hỏi. Truyền đường dẫn hoặc cấu hình QUIZ_SOURCE_DIR / WIKI_SOURCE_DIR.');
  }

  const bucket = process.env.WIKI_BUCKET || 'wiki';
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const pagesForRefs = Array.isArray(wikiPages) ? wikiPages : await fetchManifestPages(supabaseUrl, bucket);

  const mdFiles = fs
    .readdirSync(quizDir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md') && !e.name.startsWith('.'))
    .map(e => e.name)
    .sort((a, b) => a.localeCompare(b, 'vi'));

  const allQuestions = [];
  const allWarnings = [];
  const categories = [];

  for (const fileName of mdFiles) {
    const category = stripOrderPrefix(fileName.slice(0, -3));
    const raw = fs.readFileSync(path.join(quizDir, fileName), 'utf8');
    const { questions, warnings } = parseQuizMarkdown(raw, category, pagesForRefs);
    if (questions.length > 0 && !categories.includes(category)) {
      categories.push(category);
    }
    allQuestions.push(...questions);
    allWarnings.push(...warnings);
  }

  const bank = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalQuestions: allQuestions.length,
    categories,
    questions: allQuestions,
  };

  console.log(`\nQuiz Source: ${quizDir}`);
  console.log(`Quiz Bank:   ${allQuestions.length} questions across ${categories.length} categories`);
  for (const w of allWarnings) console.warn(`Warning: ${w}`);

  if (dryRun) {
    console.log('Quiz dry run complete. No files uploaded.');
    return bank;
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing VITE_SUPABASE_URL (or SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY');
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.storage
    .from(bucket)
    .upload('quiz-bank.json', Buffer.from(JSON.stringify(bank), 'utf8'), {
      upsert: true,
      contentType: 'application/json; charset=utf-8',
      cacheControl: '60',
    });
  if (error) throw new Error(`Quiz upload failed: ${error.message}`);

  console.log('Uploaded quiz-bank.json!');
  return bank;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const positional = args.find(a => !a.startsWith('--')) || '';
  syncQuizBank({ sourcePath: positional, dryRun }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
