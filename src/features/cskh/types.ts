export type CskhCategory =
  | 'all'
  | 'templates'
  | 'rooms'
  | 'longterm'
  | 'policies'
  | 'items'
  | 'difficult';

export type CskhTab = 'templates' | 'pricing' | 'info' | 'difficult' | 'items';

export type CskhLang = 'vi' | 'en' | 'ko' | 'all';

export interface CskhCopyOption {
  label: string;
  text: string;
  quick?: boolean;
  quickLabel?: string;
}

export interface CskhPricingMeta {
  address?: string;
  branchAmenities?: string;
  branchExcluded?: string;
  amenities?: string;
  sqm?: string;
  weekday?: string;
  weekend?: string;
  combo3h?: string;
  comboNight?: string;
  monthlyUnder?: string;
  monthlyOver?: string;
  fees?: string;
  warning?: string;
  sortPrice?: number;
}

export interface CskhDifficultMeta {
  signs?: string;
  handling?: string;
  forbid?: string;
}

export interface CskhEntry {
  id: string;
  code?: string;
  category: Exclude<CskhCategory, 'all'>;
  subGroup?: string;
  pricingType?: 'short' | 'long';
  pricing?: CskhPricingMeta;
  difficult?: CskhDifficultMeta;
  itemPrice?: string;
  itemPriceNum?: number;
  lang?: CskhLang;
  availableLangs?: Array<'vi' | 'en' | 'ko'>;
  langTexts?: Partial<Record<'vi' | 'en' | 'ko', string>>;
  badge: string;
  title: string;
  subtitle?: string;
  keywords?: string;
  body: string;
  copies: CskhCopyOption[];
  snippets?: CskhCopyOption[];
  source: 'Obsidian' | 'Supabase';
}

export interface CskhKbBundle {
  version: number;
  generatedAt: string;
  totalEntries: number;
  entries: CskhEntry[];
}
