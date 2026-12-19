export interface WikiHeading {
  level: 1 | 2 | 3;
  text: string;
  id: string;
}

export interface WikiBacklink {
  fromSlug: string;
  fromTitle: string;
  snippet: string;
}

export interface WikiDiffLine {
  type: 'add' | 'remove';
  text: string;
  heading?: string;
}

export interface WikiRevisionEntry {
  timestamp: string;
  action: 'created' | 'updated';
  summary: string;
  addedLines: number;
  removedLines: number;
  changedHeadings: string[];
  note?: string;
  contentHash: string;
  diff?: WikiDiffLine[];
  diffTruncated?: boolean;
}

export interface WikiChangelogItem {
  id: string;
  timestamp: string;
  note?: string;
  changes: Array<{
    slug: string;
    title: string;
    action: 'created' | 'updated' | 'removed';
    summary: string;
    addedLines: number;
    removedLines: number;
    changedHeadings: string[];
    diff?: WikiDiffLine[];
    diffTruncated?: boolean;
  }>;
}

export interface WikiPageMeta {
  slug: string;
  title: string;
  basename: string;
  order: number;
  breadcrumb: string[];
  storagePath: string;
  headings: WikiHeading[];
  excerpt: string;
  plainText: string;
  readingMinutes: number;
  updatedAt: string;
  tags: string[];
  backlinks: WikiBacklink[];
  contentHash?: string;
  history?: WikiRevisionEntry[];
}

export type WikiTreeNode =
  | {
      type: 'page';
      slug: string;
      title: string;
      order: number;
    }
  | {
      type: 'folder';
      name: string;
      slug: string;
      order: number;
      children: WikiTreeNode[];
    };

export interface WikiAssetMeta {
  storagePath: string;
  originalName: string;
  mimeType: string;
  width?: number;
  height?: number;
  size: number;
  originalSize: number;
}

export interface WikiManifest {
  version: number;
  generatedAt: string;
  bucket: string;
  tree: WikiTreeNode[];
  pages: WikiPageMeta[];
  assets: Record<string, WikiAssetMeta>;
  changelog?: WikiChangelogItem[];
}

export interface WikiSearchResult {
  page: WikiPageMeta;
  matchType: 'title' | 'heading' | 'body';
  headingId?: string;
  headingText?: string;
  snippet: string;
  score: number;
}
