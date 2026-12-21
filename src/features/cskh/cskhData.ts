import { getSupabaseClient } from '../../lib/supabase';
import type { CskhCopyOption, CskhEntry, CskhKbBundle } from './types';

function splitPolicySnippets(content: string): CskhCopyOption[] {
  const seen = new Set<string>();
  const out: CskhCopyOption[] = [];
  const push = (raw: string) => {
    const text = raw.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    out.push({ label: text, text });
  };

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*[-•*]\s+/, '').trim();
    if (!line) continue;
    if (line.length > 120) {
      const sents = line.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
      if (sents.length > 1) {
        for (const s of sents) push(s);
        continue;
      }
    }
    push(line);
  }
  return out;
}

const CACHE_TTL_MS = 2 * 60 * 1000;
const memoryCache: { timestamp: number; entries: CskhEntry[] | null } = {
  timestamp: 0,
  entries: null,
};

const vndFormatter = new Intl.NumberFormat('en-US');
function fmtVnd(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  return `${vndFormatter.format(Math.round(num))}đ`;
}

function toNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

async function fetchObsidianCskhEntries(forceRefresh: boolean): Promise<CskhEntry[]> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!supabaseUrl) return [];
  try {
    const origin = new URL(supabaseUrl).origin;
    const url = `${origin}/storage/v1/object/public/wiki/cskh-kb.json${forceRefresh ? `?t=${Date.now()}` : ''}`;
    const res = await fetch(url, { cache: forceRefresh ? 'no-store' : 'default' });
    if (!res.ok) return [];
    const data = (await res.json()) as CskhKbBundle;
    return Array.isArray(data?.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

async function selectTableSafe<T = Record<string, unknown>>(table: string): Promise<T[]> {
  try {
    const client = getSupabaseClient();
    const { data, error } = await client.from(table).select('*');
    if (error || !Array.isArray(data)) return [];
    return data as T[];
  } catch {
    return [];
  }
}

export async function fetchCskhCatalog(forceRefresh = false): Promise<CskhEntry[]> {
  if (!forceRefresh && memoryCache.entries && Date.now() - memoryCache.timestamp < CACHE_TTL_MS) {
    return memoryCache.entries;
  }

  const [
    obsidianEntries,
    branches,
    roomTypes,
    ltBranches,
    ltRoomTypes,
    settings,
    stayDiscounts,
    items,
  ] = await Promise.all([
    fetchObsidianCskhEntries(forceRefresh),
    selectTableSafe('branches'),
    selectTableSafe('room_types'),
    selectTableSafe('longterm_branches'),
    selectTableSafe('longterm_room_types'),
    selectTableSafe('settings'),
    selectTableSafe('stay_discounts'),
    selectTableSafe('items'),
  ]);

  const entries: CskhEntry[] = [...obsidianEntries];

  // 1. Short-term rooms (sorted by branch name then ascending weekdayprice)
  const branchMap = new Map(branches.map(b => [b.id, b]));
  const shortEntries: CskhEntry[] = [];
  for (const r of roomTypes) {
    if (r.is_hidden) continue;
    const b = branchMap.get(r.branchid) || {};
    const bname = String(r.branch_name || b.name || 'Siris');
    const addr = String(b.address || '');
    const sqm = r.sqm ? `${r.sqm}m²` : '';

    const weekday = fmtVnd(r.weekdayprice);
    const weekend = fmtVnd(r.weekendprice);
    const combo3h = r.combo_3h ? fmtVnd(r.combo_3h) : undefined;
    const comboNight = r.combo_night ? fmtVnd(r.combo_night) : undefined;

    const lines = [
      `Ngày thường: ${weekday}/đêm | Cuối tuần: ${weekend}/đêm`,
    ];
    if (r.combo_3h) {
      lines.push(`Combo 3h: ${combo3h} (cuối tuần: ${fmtVnd(r.combo_3h_weekend)})`);
    }
    if (r.combo_night) {
      lines.push(`Qua đêm: ${comboNight}`);
    }
    if (r.monthly_under_3 || r.monthly_over_3) {
      lines.push(`Giá tháng: <3T ${fmtVnd(r.monthly_under_3)} | ≥3T ${fmtVnd(r.monthly_over_3)}`);
    }
    if (r.amenities) lines.push(`Tiện nghi: ${r.amenities}`);
    if (r.warning) lines.push(`Lưu ý: ${r.warning}`);

    const quoteVi = [
      `Dạ phòng ${r.name} tại Siris ${bname} (${addr}, ${sqm}):`,
      `- Ngày thường: ${weekday}/đêm`,
      `- Cuối tuần: ${weekend}/đêm`,
      ...(combo3h ? [`- Combo 3h: ${combo3h}`] : []),
      ...(comboNight ? [`- Qua đêm: ${comboNight}`] : []),
      'Bạn cho mình xin ngày nhận/trả phòng để kiểm tra phòng trống nhé!',
    ].join('\n');

    const quoteEn = [
      `Hi! For ${r.name_en || r.name} at Siris ${bname} (${sqm}):`,
      `- Weekday: ${weekday}/night`,
      `- Weekend: ${weekend}/night`,
      'Please share your check-in/out dates so we can check availability!',
    ].join('\n');

    shortEntries.push({
      id: `room_${r.id}`,
      category: 'rooms',
      subGroup: bname,
      pricingType: 'short',
      pricing: {
        address: addr || undefined,
        branchAmenities: b.amenities ? String(b.amenities) : undefined,
        branchExcluded: b.excluded_amenities ? String(b.excluded_amenities) : undefined,
        amenities: r.amenities ? String(r.amenities) : undefined,
        sqm: sqm || undefined,
        weekday,
        weekend,
        combo3h,
        comboNight,
        warning: r.warning ? String(r.warning) : undefined,
        sortPrice: toNum(r.weekdayprice),
      },
      availableLangs: ['vi', 'en'],
      langTexts: { vi: quoteVi, en: quoteEn },
      badge: `Phòng · ${bname}`,
      title: String(r.name || 'Phòng'),
      subtitle: [sqm, addr].filter(Boolean).join(' · '),
      body: lines.join('\n'),
      copies: [
        { label: 'Copy VI', text: quoteVi },
        { label: 'Copy EN', text: quoteEn },
      ],
      source: 'Supabase',
    });
  }
  shortEntries.sort(
    (a, b) =>
      (a.subGroup || '').localeCompare(b.subGroup || '', 'vi') ||
      (a.pricing?.sortPrice ?? 0) - (b.pricing?.sortPrice ?? 0),
  );
  entries.push(...shortEntries);

  // 2. Long-term rooms (sorted by branch name then ascending monthly_over)
  const ltBranchMap = new Map(ltBranches.map(b => [b.id, b]));
  const longEntries: CskhEntry[] = [];
  for (const r of ltRoomTypes) {
    if (r.is_hidden) continue;
    const b = ltBranchMap.get(r.branchid) || {};
    const bname = String(b.name || 'Siris');
    const addr = String(b.address || '');
    const sqm = r.sqm ? `${r.sqm}m²` : '';
    const minM = r.minContractMonths ? `HĐ tối thiểu ${r.minContractMonths} tháng` : '';
    const feesFlat = String(r.fees || '').replace(/\n/g, ' | ');
    const monthlyUnder = fmtVnd(r.monthly_under);
    const monthlyOver = fmtVnd(r.monthly_over);

    const lines = [
      `Dưới 3 tháng: ${monthlyUnder}/tháng | Từ 3 tháng: ${monthlyOver}/tháng`,
    ];
    if (feesFlat) lines.push(`Phí dịch vụ: ${feesFlat}`);
    if (r.amenities) lines.push(`Tiện nghi: ${r.amenities}`);

    const quoteLt = [
      `Dạ phòng dài hạn ${r.name} tại ${bname} (${addr}, ${sqm}):`,
      `- Thuê dưới 3 tháng: ${monthlyUnder}/tháng`,
      `- Thuê từ 3 tháng: ${monthlyOver}/tháng`,
      ...(feesFlat ? [`- Phí dịch vụ: ${feesFlat}`] : []),
    ].join('\n');

    longEntries.push({
      id: `lt_${r.id}`,
      category: 'longterm',
      subGroup: bname,
      pricingType: 'long',
      pricing: {
        address: addr || undefined,
        branchAmenities: b.amenities ? String(b.amenities) : undefined,
        branchExcluded: b.excluded_amenities ? String(b.excluded_amenities) : undefined,
        amenities: r.amenities ? String(r.amenities) : undefined,
        sqm: sqm || undefined,
        monthlyUnder,
        monthlyOver,
        fees: feesFlat || undefined,
        sortPrice: toNum(r.monthly_over),
      },
      badge: `Dài hạn · ${bname}`,
      title: String(r.name || 'Phòng dài hạn'),
      subtitle: [sqm, minM, addr].filter(Boolean).join(' · '),
      body: lines.join('\n'),
      copies: [{ label: 'Copy báo giá', text: quoteLt }],
      source: 'Supabase',
    });
  }
  longEntries.sort(
    (a, b) =>
      (a.subGroup || '').localeCompare(b.subGroup || '', 'vi') ||
      (a.pricing?.sortPrice ?? 0) - (b.pricing?.sortPrice ?? 0),
  );
  entries.push(...longEntries);

  // 3. General policies & stay discounts
  for (const s of settings) {
    if (s.key === 'general_policies' && Array.isArray(s.value)) {
      s.value.forEach((pol: Record<string, unknown>, idx: number) => {
        if (!pol || typeof pol !== 'object') return;
        const title = String(pol.title || 'Chính sách chung');
        const content = String(pol.content || '').trim();
        const snippets = splitPolicySnippets(content);
        entries.push({
          id: `pol_${idx}`,
          category: 'policies',
          subGroup: 'Chính sách & Ưu đãi',
          badge: 'Chính sách',
          title,
          subtitle: 'Quy định chung',
          body: content,
          copies: [{ label: 'Copy chính sách', text: `${title}\n${content}` }],
          ...(snippets.length > 0 ? { snippets } : {}),
          source: 'Supabase',
        });
      });
    }
  }

  for (const d of stayDiscounts) {
    const unit = d.ispercentage ? '%' : 'đ';
    const txt = `Đặt từ ${d.minnights} đêm được giảm ${d.discountamount}${unit}.`;
    entries.push({
      id: `disc_${d.id}`,
      category: 'policies',
      subGroup: 'Chính sách & Ưu đãi',
      badge: 'Ưu đãi',
      title: `Ưu đãi lưu trú: ${d.name}`,
      subtitle: 'Khuyến mãi theo số đêm',
      body: txt,
      copies: [{ label: 'Copy', text: txt }],
      source: 'Supabase',
    });
  }

  // 4. Compensation items (sorted descending by unit_price)
  const itemEntries: CskhEntry[] = items.map(it => {
    const name = String(it.item_name || '');
    const kind = String(it.kind || 'Vật phẩm');
    const priceNum = toNum(it.unit_price);
    const price = fmtVnd(priceNum);
    return {
      id: `item_${it.id}`,
      category: 'items',
      subGroup: kind,
      itemPrice: price,
      itemPriceNum: priceNum,
      badge: kind,
      title: name,
      subtitle: `Đơn giá: ${price}`,
      body: `${name}: ${price}`,
      copies: [{ label: `Copy (${price})`, text: `${name}: ${price}` }],
      source: 'Supabase',
    };
  });
  itemEntries.sort((a, b) => (b.itemPriceNum ?? 0) - (a.itemPriceNum ?? 0));
  entries.push(...itemEntries);

  memoryCache.entries = entries;
  memoryCache.timestamp = Date.now();
  return entries;
}
