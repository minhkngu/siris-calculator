export type ExportLang = 'vi' | 'en' | 'zh' | 'ko' | 'all';

export const EXPORT_LANG_OPTIONS: Array<{ id: ExportLang; label: string }> = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
  { id: 'zh', label: '中文' },
  { id: 'ko', label: '한국어' },
  { id: 'all', label: '4 ngôn ngữ' },
];

export interface ItemTranslation {
  en: string;
  zh: string;
  ko: string;
}

export function normalizeItemKey(name: string): string {
  return String(name || '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .replace(/UỶ/g, 'ỦY')
    .replace(/UỸ/g, 'ŨY')
    .replace(/OÀ/g, 'ÒA')
    .replace(/OÁ/g, 'ÓA')
    .replace(/OẢ/g, 'ỎA');
}

export const ITEM_TRANSLATIONS: Record<string, ItemTranslation> = {
  'MÁY HÚT MÙI': { en: 'Range Hood', zh: '抽油烟机', ko: '레인지 후드' },
  'TỦ BẾP': { en: 'Kitchen Cabinet', zh: '橱柜', ko: '주방 수납장' },
  'TỦ LẠNH': { en: 'Refrigerator', zh: '冰箱', ko: '냉장고' },
  'BỒN VỆ SINH': { en: 'Toilet Bowl', zh: '马桶', ko: '변기' },
  'BUỒNG TẮM KÍNH': { en: 'Glass Shower Enclosure', zh: '玻璃淋浴房', ko: '유리 샤워부스' },
  'NỆM': { en: 'Mattress', zh: '床垫', ko: '매트리스' },
  'TIVI': { en: 'Television', zh: '电视机', ko: 'TV' },
  'TỦ LẠNH NHỎ': { en: 'Mini Fridge', zh: '小冰箱', ko: '미니 냉장고' },
  'BỒN RỬA MẶT': { en: 'Bathroom Sink', zh: '洗手盆', ko: '세면대' },
  'BẾP ĐIỆN': { en: 'Electric Stove', zh: '电炉 / 电磁炉', ko: '전기레인지' },
  'BỒN RỬA CHÉN': { en: 'Kitchen Sink', zh: '洗菜盆', ko: '주방 싱크대' },
  'VÒI RỬA CHÉN': { en: 'Kitchen Faucet', zh: '厨房水龙头', ko: '주방 수전' },
  'VÒI LAVABO': { en: 'Basin Faucet', zh: '洗手盆水龙头', ko: '세면대 수전' },
  'BÀN DÀI': { en: 'Long Table', zh: '长桌', ko: '긴 테이블' },
  'BÀN TRÒN': { en: 'Round Table', zh: '圆桌', ko: '원형 테이블' },
  'VÒI SEN': { en: 'Shower Head', zh: '花洒 / 淋浴喷头', ko: '샤워기' },
  'GA GIƯỜNG': { en: 'Bed Sheet', zh: '床单', ko: '침대 시트' },
  'NỒI ĐA NĂNG': { en: 'Multi-purpose Pot', zh: '多功能锅', ko: '멀티 전기포트' },
  'GHẾ NHỰA': { en: 'Plastic Chair', zh: '塑料椅', ko: '플라스틱 의자' },
  'VỎ MỀN': { en: 'Duvet Cover', zh: '被套', ko: '이불 커버' },
  'BẢO VỆ NỆM': { en: 'Mattress Protector', zh: '床垫保护套', ko: '매트리스 커버' },
  'ẤM NƯỚC': { en: 'Electric Kettle', zh: '电热水壶', ko: '전기주전자' },
  'GƯƠNG': { en: 'Mirror', zh: '镜子', ko: '거울' },
  'RUỘT MỀN': { en: 'Duvet Insert', zh: '被芯', ko: '이불 솜' },
  'THẺ TỪ': { en: 'Key Card', zh: '房卡 / 门禁卡', ko: '카드키' },
  'MÁY SẤY TÓC': { en: 'Hair Dryer', zh: '吹风机', ko: '헤어드라이어' },
  'CHAI NƯỚC THỦY TINH': { en: 'Glass Water Bottle', zh: '玻璃水瓶', ko: '유리 물병' },
  'CHÌA KHÓA CƠ': { en: 'Mechanical Key', zh: '机械钥匙', ko: '열쇠' },
  'KHAY GỖ': { en: 'Wooden Tray', zh: '木托盘', ko: '우드 트레이' },
  'KHĂN': { en: 'Towel', zh: '毛巾', ko: '수건' },
  'RUỘT GỐI': { en: 'Pillow Insert', zh: '枕芯', ko: '베개 솜' },
  'TÔ': { en: 'Bowl', zh: '大碗', ko: '그릇 (면기)' },
  'VỎ GỐI': { en: 'Pillowcase', zh: '枕套', ko: '베개 커버' },
  'CHÉN': { en: 'Small Bowl', zh: '小碗', ko: '밥공기' },
  'LI': { en: 'Glass Cup', zh: '玻璃杯', ko: '유리컵' },
  'DÉP LÀO': { en: 'Slippers', zh: '拖鞋', ko: '슬리퍼' },
};

const KIND_TRANSLATIONS: Record<string, ItemTranslation> = {
  'CÁI': { en: 'Piece', zh: '个 / 件', ko: '개' },
  'ĐÔI': { en: 'Pair', zh: '双', ko: '켤레' },
  'BỘ': { en: 'Set', zh: '套', ko: '세트' },
  'KHÁC': { en: 'Other', zh: '其他', ko: '기타' },
};

export interface ExportCopyText {
  fullTitle: string;
  fullSubtitle?: string;
  selectedTitle: string;
  selectedSubtitle?: string;
  dateLabel: string;
  listedCountSuffix: string;
  selectedCountSuffix: string;
  unitPrefix: string;
  itemCountSuffix: string;
  maxPrefix: string;
  colItem: string;
  colUnitPrice: string;
  colQty: string;
  colSubtotal: string;
  totalLabel: string;
  footerNote: string;
  companyLine: string;
}

export const EXPORT_COPY: Record<ExportLang, ExportCopyText> = {
  vi: {
    fullTitle: 'BẢNG GIÁ BỒI THƯỜNG VẬT DỤNG',
    selectedTitle: 'PHIẾU BỒI THƯỜNG VẬT DỤNG',
    dateLabel: 'Ngày xuất',
    listedCountSuffix: 'hạng mục niêm yết',
    selectedCountSuffix: 'vật dụng',
    unitPrefix: 'Đơn vị tính',
    itemCountSuffix: 'món',
    maxPrefix: 'tối đa',
    colItem: 'Vật dụng',
    colUnitPrice: 'Đơn giá',
    colQty: 'SL',
    colSubtotal: 'Thành tiền',
    totalLabel: 'Tổng tiền bồi thường',
    footerNote: 'Áp dụng cho các hư hỏng/mất mát phát sinh trong quá trình lưu trú',
    companyLine: 'Công ty Cổ phần Dịch vụ Siris · (+84) 814 333 720',
  },
  en: {
    fullTitle: 'DAMAGE & LOSS COMPENSATION LIST',
    selectedTitle: 'DAMAGE COMPENSATION RECEIPT',
    dateLabel: 'Issued',
    listedCountSuffix: 'listed items',
    selectedCountSuffix: 'items',
    unitPrefix: 'Unit',
    itemCountSuffix: 'items',
    maxPrefix: 'max',
    colItem: 'Item',
    colUnitPrice: 'Unit Price',
    colQty: 'Qty',
    colSubtotal: 'Subtotal',
    totalLabel: 'Total Compensation',
    footerNote: 'Applicable to damages or missing items during your stay',
    companyLine: 'Siris Service JSC · Hotline/Zalo: (+84) 814 333 720',
  },
  zh: {
    fullTitle: '物品损坏及遗失赔偿价目表',
    selectedTitle: '物品赔偿清单',
    dateLabel: '出具日期',
    listedCountSuffix: '项公示价格',
    selectedCountSuffix: '项物品',
    unitPrefix: '计价单位',
    itemCountSuffix: '项',
    maxPrefix: '最多',
    colItem: '物品名称',
    colUnitPrice: '单价',
    colQty: '数量',
    colSubtotal: '小计',
    totalLabel: '赔偿总金额',
    footerNote: '适用于入住期间发生的物品损坏或遗失',
    companyLine: 'Siris Service JSC · 客服热线/Zalo: (+84) 814 333 720',
  },
  ko: {
    fullTitle: '물품 파손 및 분실 배상 가격표',
    selectedTitle: '물품 배상 내역서',
    dateLabel: '발행일',
    listedCountSuffix: '개 항목',
    selectedCountSuffix: '개 물품',
    unitPrefix: '단위',
    itemCountSuffix: '개',
    maxPrefix: '최대',
    colItem: '물품명',
    colUnitPrice: '단가',
    colQty: '수량',
    colSubtotal: '합계',
    totalLabel: '총 배상 금액',
    footerNote: '투숙 기간 중 발생한 물품 파손 또는 분실에 적용됩니다',
    companyLine: 'Siris Service JSC · 문의/Zalo: (+84) 814 333 720',
  },
  all: {
    fullTitle: 'BẢNG GIÁ BỒI THƯỜNG VẬT DỤNG',
    fullSubtitle: 'Damage Compensation List · 物品赔偿价目表 · 물품 배상 가격표',
    selectedTitle: 'PHIẾU BỒI THƯỜNG VẬT DỤNG',
    selectedSubtitle: 'Damage Compensation Receipt · 物品赔偿清单 · 물품 배상 내역서',
    dateLabel: 'Ngày / Date',
    listedCountSuffix: 'hạng mục / items',
    selectedCountSuffix: 'món / items',
    unitPrefix: 'Đơn vị / Unit',
    itemCountSuffix: 'món',
    maxPrefix: 'max',
    colItem: 'Vật dụng / Item / 物品 / 물품',
    colUnitPrice: 'Đơn giá / Price',
    colQty: 'SL / Qty',
    colSubtotal: 'Thành tiền / Total',
    totalLabel: 'Tổng tiền bồi thường / Total / 总计 / 총액',
    footerNote: 'Áp dụng cho hư hỏng/mất mát khi lưu trú · Applicable to damages/losses during stay',
    companyLine: 'Siris Service JSC · (+84) 814 333 720',
  },
};

export function getItemTranslation(
  name: string,
  extra?: Record<string, ItemTranslation>,
): ItemTranslation | null {
  const key = normalizeItemKey(name);
  return ITEM_TRANSLATIONS[key] || extra?.[key] || null;
}

export function translateItemName(
  name: string,
  lang: ExportLang,
  extra?: Record<string, ItemTranslation>,
): string {
  if (lang === 'vi' || lang === 'all') return name;
  const tr = getItemTranslation(name, extra);
  return tr ? tr[lang] : name;
}

export function formatMultiLangSubline(
  name: string,
  extra?: Record<string, ItemTranslation>,
): string | null {
  const tr = getItemTranslation(name, extra);
  if (!tr) return null;
  return `${tr.en} · ${tr.zh} · ${tr.ko}`;
}

export function translateItemKind(kind: string, lang: ExportLang): string {
  const key = normalizeItemKey(kind);
  const tr = KIND_TRANSLATIONS[key];
  if (!tr) return kind;
  if (lang === 'vi') return kind;
  if (lang === 'all') return `${kind} (${tr.en} · ${tr.zh} · ${tr.ko})`;
  return tr[lang];
}

const CACHE_KEY = 'siris_item_i18n_cache_v1';

export function loadCachedTranslations(): Record<string, ItemTranslation> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ItemTranslation>) : {};
  } catch {
    return {};
  }
}

export function saveCachedTranslations(map: Record<string, ItemTranslation>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota/storage errors
  }
}

function toTitleCaseEn(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

type FreeFetch = (input: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

async function translateSingleFree(
  viText: string,
  target: 'en' | 'zh-CN' | 'ko',
  fetchImpl: FreeFetch = fetch,
): Promise<string | null> {
  const q = viText.trim().toLowerCase();
  if (!q) return null;

  // Primary: Google Translate free gtx endpoint
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=vi&tl=${target}&dt=t&q=${encodeURIComponent(q)}`;
    const res = await fetchImpl(url);
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = (data[0] as unknown[])
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (joined) {
          return target === 'en' ? toTitleCaseEn(joined) : joined;
        }
      }
    }
  } catch {
    // Fallback to MyMemory
  }

  // Fallback: MyMemory free API
  try {
    const mmTarget = target === 'zh-CN' ? 'zh-CN' : target;
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=vi|${mmTarget}`;
    const res = await fetchImpl(url);
    if (res.ok) {
      const data = (await res.json()) as { responseData?: { translatedText?: string } };
      const text = data?.responseData?.translatedText?.trim();
      if (text && !text.toUpperCase().includes('MYMEMORY WARNING')) {
        return target === 'en' ? toTitleCaseEn(text) : text;
      }
    }
  } catch {
    // Ignore network failure
  }

  return null;
}

export async function autoTranslateMissingItems(
  itemNames: string[],
  existingCache: Record<string, ItemTranslation>,
  fetchImpl: FreeFetch = fetch,
): Promise<Record<string, ItemTranslation>> {
  const missingMap = new Map<string, string>();
  for (const name of itemNames) {
    const key = normalizeItemKey(name);
    if (!key) continue;
    if (ITEM_TRANSLATIONS[key] || existingCache[key] || missingMap.has(key)) continue;
    missingMap.set(key, name);
  }

  if (missingMap.size === 0) return existingCache;

  const nextCache: Record<string, ItemTranslation> = { ...existingCache };
  let changed = false;

  await Promise.all(
    [...missingMap.entries()].map(async ([key, originalName]) => {
      const [en, zh, ko] = await Promise.all([
        translateSingleFree(originalName, 'en', fetchImpl),
        translateSingleFree(originalName, 'zh-CN', fetchImpl),
        translateSingleFree(originalName, 'ko', fetchImpl),
      ]);
      if (en || zh || ko) {
        nextCache[key] = {
          en: en || originalName,
          zh: zh || originalName,
          ko: ko || originalName,
        };
        changed = true;
      }
    }),
  );

  if (changed) {
    saveCachedTranslations(nextCache);
    return nextCache;
  }

  return existingCache;
}
