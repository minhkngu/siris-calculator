import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { computeDetailedDiff } from '../scripts/wiki-sync.mjs';
import {
  flattenTreeOrder,
  normalizeVietnamese,
  preprocessObsidianMarkdown,
  searchWiki,
  slugifyHeading,
} from '../src/features/wiki/wikiUtils.ts';

const SAMPLE_MANIFEST = {
  version: 1,
  generatedAt: '2026-12-19T00:00:00.000Z',
  bucket: 'wiki',
  tree: [
    { type: 'page', slug: '00-trang-chu', title: 'Trang chủ', order: 0 },
    {
      type: 'folder',
      name: 'Vận hành',
      slug: '03-van-hanh',
      order: 3,
      children: [
        { type: 'page', slug: '03-van-hanh/01-khach-ngan-han', title: 'Khách ngắn hạn', order: 1 },
        { type: 'page', slug: '03-van-hanh/03-khai-bao-cu-tru', title: 'Khai báo cư trú', order: 3 },
      ],
    },
  ],
  pages: [
    {
      slug: '00-trang-chu',
      title: 'Trang chủ',
      basename: '00 - Trang chủ',
      order: 0,
      breadcrumb: [],
      storagePath: 'pages/00-trang-chu.md',
      headings: [{ level: 1, text: 'Tổng quan', id: 'tong-quan' }],
      excerpt: 'Chào mừng đến với sổ tay quản gia Siris Residences',
      plainText: 'Chào mừng đến với sổ tay quản gia Siris Residences',
      readingMinutes: 1,
      updatedAt: '2026-12-19',
      tags: [],
      backlinks: [],
    },
    {
      slug: '03-van-hanh/01-khach-ngan-han',
      title: 'Khách ngắn hạn',
      basename: '01 - Khách ngắn hạn',
      order: 1,
      breadcrumb: ['Vận hành'],
      storagePath: 'pages/03-van-hanh/01-khach-ngan-han.md',
      headings: [
        { level: 1, text: 'Quy trình nhận phòng', id: 'quy-trinh-nhan-phong' },
        { level: 2, text: 'Phí trả phòng trễ', id: 'phi-tra-phong-tre' },
      ],
      excerpt: 'Hướng dẫn check-in, check-out và tính phụ phí.',
      plainText: 'Hướng dẫn check-in, check-out và tính phụ phí cho khách ngắn hạn. Xem mục khai báo tạm trú.',
      readingMinutes: 5,
      updatedAt: '2026-12-19',
      tags: ['checkin'],
      backlinks: [],
    },
    {
      slug: '03-van-hanh/03-khai-bao-cu-tru',
      title: 'Khai báo cư trú',
      basename: '03 - Khai báo cư trú',
      order: 3,
      breadcrumb: ['Vận hành'],
      storagePath: 'pages/03-van-hanh/03-khai-bao-cu-tru.md',
      headings: [],
      excerpt: 'Quy định đăng ký tạm trú cho khách nước ngoài.',
      plainText: 'Quy định đăng ký tạm trú cho khách nước ngoài trong vòng 12 giờ.',
      readingMinutes: 2,
      updatedAt: '2026-12-19',
      tags: [],
      backlinks: [],
    },
  ],
  assets: {
    'img-abc.png': {
      storagePath: 'assets/img-abc.webp',
      originalName: 'img-abc.png',
      mimeType: 'image/webp',
      size: 12000,
      originalSize: 120000,
    },
    'img-abc.webp': {
      storagePath: 'assets/img-abc.webp',
      originalName: 'img-abc.png',
      mimeType: 'image/webp',
      size: 12000,
      originalSize: 120000,
    },
    'demo.mp4': {
      storagePath: 'assets/demo.mp4',
      originalName: 'demo.mp4',
      mimeType: 'video/mp4',
      size: 500000,
      originalSize: 500000,
    },
  },
};

test('normalizeVietnamese strips accents and handles đ/Đ', () => {
  assert.equal(normalizeVietnamese('Đổi phòng & Trả phòng trễ'), 'doi phong & tra phong tre');
});

test('slugifyHeading generates deterministic unique IDs', () => {
  const used = new Map();
  assert.equal(slugifyHeading('Quy trình nhận phòng', used), 'quy-trinh-nhan-phong');
  assert.equal(slugifyHeading('Quy trình nhận phòng', used), 'quy-trinh-nhan-phong-2');
});

test('preprocessObsidianMarkdown handles frontmatter, callouts, images, videos, and wikilinks', () => {
  const raw = `---
title: "Test"
order: 1
---
> [!warning] Lưu ý
> Kiểm tra kỹ hộ chiếu

![[img-abc.png|500]]
![[demo.mp4]]
Xem thêm [[03 - Khai báo cư trú|hướng dẫn cư trú]] hoặc [[Khách ngắn hạn#Phí trả phòng trễ]].
`;

  const out = preprocessObsidianMarkdown(raw, SAMPLE_MANIFEST, p => `https://cdn.example.com/${p}`);
  assert.ok(!out.includes('title: "Test"'));
  assert.ok(out.includes('<div data-callout="warning" data-title="Lưu ý">'));
  assert.ok(out.includes('![img-abc](https://cdn.example.com/assets/img-abc.webp#w=500)'));
  assert.ok(out.includes('<video controls preload="metadata" src="https://cdn.example.com/assets/demo.mp4"></video>'));
  assert.ok(out.includes('[hướng dẫn cư trú](wiki://03-van-hanh/03-khai-bao-cu-tru)'));
  assert.ok(out.includes('[Phí trả phòng trễ](wiki://03-van-hanh/01-khach-ngan-han#phi-tra-phong-tre)'));
});

test('searchWiki matches accent-insensitively across titles, headings, and body', () => {
  const titleHits = searchWiki(SAMPLE_MANIFEST, 'khach ngan');
  assert.equal(titleHits[0]?.page.slug, '03-van-hanh/01-khach-ngan-han');
  assert.equal(titleHits[0]?.matchType, 'title');

  const headingHits = searchWiki(SAMPLE_MANIFEST, 'phi tra phong');
  assert.equal(headingHits[0]?.matchType, 'heading');
  assert.equal(headingHits[0]?.headingId, 'phi-tra-phong-tre');

  const bodyHits = searchWiki(SAMPLE_MANIFEST, 'nuoc ngoai');
  assert.equal(bodyHits[0]?.page.slug, '03-van-hanh/03-khai-bao-cu-tru');
  assert.equal(bodyHits[0]?.matchType, 'body');
});

test('flattenTreeOrder returns pages in tree order', () => {
  assert.deepEqual(flattenTreeOrder(SAMPLE_MANIFEST.tree), [
    '00-trang-chu',
    '03-van-hanh/01-khach-ngan-han',
    '03-van-hanh/03-khai-bao-cu-tru',
  ]);
});

test('computeDetailedDiff tracks added/removed lines and affected headings', () => {
  const oldMd = `# Quy trình nhận phòng
- Nhận phòng từ 14:00
# Phí trả phòng trễ
- 12:00 - 13:00: 100.000đ
`;
  const newMd = `# Quy trình nhận phòng
- Nhận phòng từ 14:00
# Phí trả phòng trễ
- 12:00 - 13:00: 150.000đ
- Sau 18:00: 100% giá phòng
`;
  const res = computeDetailedDiff(oldMd, newMd);
  assert.equal(res.removedLines, 1);
  assert.equal(res.addedLines, 2);
  assert.deepEqual(res.changedHeadings, ['Phí trả phòng trễ']);
  assert.equal(res.diffTruncated, false);
  assert.deepEqual(res.diff, [
    { type: 'remove', text: '- 12:00 - 13:00: 100.000đ', heading: 'Phí trả phòng trễ' },
    { type: 'add', text: '- 12:00 - 13:00: 150.000đ', heading: 'Phí trả phòng trễ' },
    { type: 'add', text: '- Sau 18:00: 100% giá phòng', heading: 'Phí trả phòng trễ' },
  ]);
});

test('computeDetailedDiff caps diff at 40 lines and marks diffTruncated', () => {
  const oldMd = '';
  const newMd = Array.from({ length: 50 }, (_, i) => `Dòng mới số ${i + 1}`).join('\n');
  const res = computeDetailedDiff(oldMd, newMd);
  assert.equal(res.addedLines, 50);
  assert.equal(res.diff.length, 40);
  assert.equal(res.diffTruncated, true);
});

test('preprocessObsidianMarkdown converts nested multi-column and blank callouts', () => {
  const raw = `> [!multi-column]
>
>> [!note] Chung
>> - [[03 - Khai báo cư trú|Khai báo cư trú]]
>
> > [!blank]
> > ![[img-abc.png]]
`;
  const out = preprocessObsidianMarkdown(raw, SAMPLE_MANIFEST, p => `https://cdn.example.com/${p}`);
  assert.ok(out.includes('<div data-callout="multi-column" data-title="">'));
  assert.ok(out.includes('<div data-callout="note" data-title="Chung">'));
  assert.ok(out.includes('<div data-callout="blank" data-title="">'));
  assert.ok(out.includes('[Khai báo cư trú](wiki://03-van-hanh/03-khai-bao-cu-tru)'));
  assert.ok(out.includes('![img-abc](https://cdn.example.com/assets/img-abc.webp)'));
});

test('preprocessObsidianMarkdown handles image captions, caption+width, clean wikilink titles, and duplicate H1', () => {
  const raw = `# Khách ngắn hạn

Dòng 1
Dòng 2

![[img-abc.png|Kệ đồ]]
![[img-abc.png|Dấu nhập cảnh|299]]
Xem [[03 - Khai báo cư trú]].
`;
  const out = preprocessObsidianMarkdown(raw, SAMPLE_MANIFEST, p => `https://cdn.example.com/${p}`, 'Khách ngắn hạn');
  assert.ok(!out.startsWith('# Khách ngắn hạn'));
  assert.ok(out.includes('![Kệ đồ](https://cdn.example.com/assets/img-abc.webp "Kệ đồ")'));
  assert.ok(out.includes('![Dấu nhập cảnh](https://cdn.example.com/assets/img-abc.webp#w=299 "Dấu nhập cảnh")'));
  assert.ok(out.includes('[Khai báo cư trú](wiki://03-van-hanh/03-khai-bao-cu-tru)'));

  const schema = {
    ...defaultSchema,
    tagNames: [...(defaultSchema.tagNames || []), 'div'],
    attributes: { ...defaultSchema.attributes, div: [...(defaultSchema.attributes?.div || []), 'data*'] },
    protocols: { ...defaultSchema.protocols, href: ['http', 'https', 'mailto', 'wiki'] },
  };
  const html = renderToStaticMarkup(
    React.createElement(ReactMarkdown, {
      remarkPlugins: [remarkGfm, remarkBreaks],
      rehypePlugins: [rehypeRaw, [rehypeSanitize, schema]],
      urlTransform: url => (url.startsWith('wiki://') ? url : defaultUrlTransform(url)),
      children: out,
    }),
  );
  assert.ok(html.includes('href="wiki://03-van-hanh/03-khai-bao-cu-tru"'));
  assert.match(html, /Dòng 1<br\s*\/>\s*Dòng 2/);
});
