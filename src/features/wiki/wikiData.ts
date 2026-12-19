import type { WikiManifest } from './types';

const CACHE_TTL_MS = 5 * 60 * 1000;
const MANIFEST_CACHE_KEY = 'siris-wiki:manifest:v1';
const PAGE_CACHE_PREFIX = 'siris-wiki:page:v1:';

const memoryManifestCache: { timestamp: number; data: WikiManifest | null } = {
  timestamp: 0,
  data: null,
};
const memoryPageCache = new Map<string, { timestamp: number; content: string }>();

export function getWikiBaseUrl(bucket = 'wiki'): string {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL.');
  }
  const origin = new URL(supabaseUrl).origin;
  return `${origin}/storage/v1/object/public/${bucket}`;
}

export function getWikiAssetUrl(storagePath: string, bucket = 'wiki'): string {
  return `${getWikiBaseUrl(bucket)}/${storagePath}`;
}

export function clearWikiCache(): void {
  memoryManifestCache.data = null;
  memoryManifestCache.timestamp = 0;
  memoryPageCache.clear();
  try {
    sessionStorage.removeItem(MANIFEST_CACHE_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(PAGE_CACHE_PREFIX)) keysToRemove.push(key);
    }
    for (const key of keysToRemove) sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

export async function fetchWikiManifest(forceRefresh = false): Promise<WikiManifest | null> {
  if (!forceRefresh && memoryManifestCache.data && Date.now() - memoryManifestCache.timestamp < CACHE_TTL_MS) {
    return memoryManifestCache.data;
  }

  if (!forceRefresh) {
    try {
      const raw = sessionStorage.getItem(MANIFEST_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp: number; data: WikiManifest };
        if (parsed?.data?.version === 1 && Date.now() - parsed.timestamp < CACHE_TTL_MS) {
          memoryManifestCache.data = parsed.data;
          memoryManifestCache.timestamp = parsed.timestamp;
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage errors.
    }
  }

  const baseUrl = getWikiBaseUrl();
  const url = `${baseUrl}/manifest.json${forceRefresh ? `?t=${Date.now()}` : ''}`;
  const res = await fetch(url, { cache: forceRefresh ? 'no-store' : 'default' });
  if (res.status === 404 || res.status === 400) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Không tải được Wiki manifest (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as WikiManifest;
  const now = Date.now();
  memoryManifestCache.data = data;
  memoryManifestCache.timestamp = now;
  try {
    sessionStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify({ timestamp: now, data }));
  } catch {
    // Ignore storage errors.
  }
  return data;
}

export async function fetchWikiPageContent(
  storagePath: string,
  bucket = 'wiki',
  forceRefresh = false,
  versionHash?: string,
): Promise<string> {
  const memKey = `${storagePath}:${versionHash || ''}`;
  const cached = memoryPageCache.get(memKey);
  if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.content;
  }

  const cacheKey = `${PAGE_CACHE_PREFIX}${memKey}`;
  if (!forceRefresh) {
    try {
      const raw = sessionStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { timestamp: number; content: string };
        if (typeof parsed?.content === 'string' && Date.now() - parsed.timestamp < CACHE_TTL_MS) {
          memoryPageCache.set(memKey, { timestamp: parsed.timestamp, content: parsed.content });
          return parsed.content;
        }
      }
    } catch {
      // Ignore storage errors.
    }
  }

  const query = forceRefresh
    ? `?t=${Date.now()}`
    : versionHash
      ? `?v=${encodeURIComponent(versionHash)}`
      : '';
  const url = `${getWikiAssetUrl(storagePath, bucket)}${query}`;
  const res = await fetch(url, { cache: forceRefresh ? 'no-store' : 'default' });
  if (!res.ok) {
    throw new Error(`Không tải được bài viết (${storagePath}, HTTP ${res.status}).`);
  }

  const content = await res.text();
  const now = Date.now();
  memoryPageCache.set(memKey, { timestamp: now, content });
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: now, content }));
  } catch {
    // Ignore storage errors.
  }
  return content;
}
