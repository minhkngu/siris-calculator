import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ITEM_TRANSLATIONS,
  autoTranslateMissingItems,
  formatMultiLangSubline,
  translateItemKind,
  translateItemName,
} from '../src/components/itemCompensationI18n.ts';

test('all 36 compensation items have non-empty EN, ZH, and KO translations', () => {
  const keys = Object.keys(ITEM_TRANSLATIONS);
  assert.equal(keys.length, 36);
  for (const key of keys) {
    const tr = ITEM_TRANSLATIONS[key];
    assert.ok(tr.en.trim().length > 0, `Missing EN for ${key}`);
    assert.ok(tr.zh.trim().length > 0, `Missing ZH for ${key}`);
    assert.ok(tr.ko.trim().length > 0, `Missing KO for ${key}`);
  }
});

test('normalizes Vietnamese tone-mark placement, uses extra cache, and falls back for unknown items', () => {
  assert.equal(translateItemName('CHAI NƯỚC THUỶ TINH', 'en'), 'Glass Water Bottle');
  assert.equal(translateItemName('CHAI NƯỚC THỦY TINH', 'zh'), '玻璃水瓶');
  assert.equal(translateItemName('CHAI NƯỚC THUỶ TINH', 'ko'), '유리 물병');
  assert.equal(translateItemName('MÁY LỌC KHÔNG KHÍ', 'en'), 'MÁY LỌC KHÔNG KHÍ');

  const extra = {
    'MÁY LỌC KHÔNG KHÍ': { en: 'Air Purifier', zh: '空气净化器', ko: '공기청정기' },
  };
  assert.equal(translateItemName('MÁY LỌC KHÔNG KHÍ', 'en', extra), 'Air Purifier');
  assert.equal(
    formatMultiLangSubline('MÁY LỌC KHÔNG KHÍ', extra),
    'Air Purifier · 空气净化器 · 공기청정기',
  );
  assert.equal(
    formatMultiLangSubline('KHĂN'),
    'Towel · 毛巾 · 수건',
  );
  assert.equal(translateItemKind('CÁI', 'en'), 'Piece');
  assert.equal(translateItemKind('ĐÔI', 'ko'), '켤레');
});

test('autoTranslateMissingItems skips built-in items and translates only missing items', async () => {
  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    if (url.includes('tl=en')) {
      return { ok: true, json: async () => [[['air purifier']]] };
    }
    if (url.includes('tl=zh-CN')) {
      return { ok: true, json: async () => [[['空气净化器']]] };
    }
    return { ok: true, json: async () => [[['공기청정기']]] };
  };

  const unchanged = await autoTranslateMissingItems(['KHĂN', 'TIVI'], {}, mockFetch);
  assert.equal(calls, 0);
  assert.deepEqual(unchanged, {});

  const updated = await autoTranslateMissingItems(['KHĂN', 'MÁY LỌC KHÔNG KHÍ'], {}, mockFetch);
  assert.equal(calls, 3);
  assert.deepEqual(updated['MÁY LỌC KHÔNG KHÍ'], {
    en: 'Air Purifier',
    zh: '空气净化器',
    ko: '공기청정기',
  });
});
