import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCopySnippets, parseObsidianCskhMarkdown } from '../scripts/cskh-sync.mjs';
import { searchCskhEntries } from '../src/features/cskh/cskhSearch.ts';

test('parseObsidianCskhMarkdown parses VI/EN/KO templates, pairs by code, difficult cases, and policies', () => {
  const md = `
## Mẫu câu trả lời (VI)
| Mã | Tình huống | Từ khóa | Nội dung |
| :--- | :--- | :--- | :--- |
| M01 | Chào khách | hello | Xin chào quý khách! |

## Mẫu câu trả lời (EN)
| Mã | Tình huống | Từ khóa | Nội dung |
| :--- | :--- | :--- | :--- |
| M01 | Greeting | hello | Hello there! |

## Tình huống khó
| Tình huống | Dấu hiệu | Cách xử lý | Điều cấm |
| :--- | :--- | :--- | :--- |
| Khách phàn nàn ồn | nhắn than phiền | Xin lỗi và kiểm tra | Không cãi khách |

## Phụ phí & Nội quy
| Mục | Điều kiện | Mức phí |
| :--- | :--- | :--- |
| Check-out trễ | 12:00-13:00 | 100.000đ |
`;

  const entries = parseObsidianCskhMarkdown(md);
  assert.equal(entries.length, 4);

  const m01Vi = entries.find(e => e.code === 'M01' && e.lang === 'vi');
  assert.ok(m01Vi);
  assert.deepEqual(m01Vi.availableLangs, ['vi', 'en']);
  assert.equal(m01Vi.langTexts.en, 'Hello there!');

  const diff = entries.find(e => e.category === 'difficult');
  assert.ok(diff);
  assert.ok(diff.body.includes('Xin lỗi và kiểm tra'));
  assert.ok(diff.body.includes('Không cãi khách'));

  const fee = entries.find(e => e.category === 'policies');
  assert.ok(fee);
  assert.ok(fee.body.includes('100.000đ'));
  assert.deepEqual(fee.snippets, [{ label: '100.000đ', text: '100.000đ' }]);
});

test('extractCopySnippets splits legal info, addresses without internal tags, URLs, bank block, Wi-Fi, plain sentences, and fee tiers', () => {
  const legal = extractCopySnippets(
    'Pháp nhân & liên hệ',
    'Công ty Cổ phần Dịch vụ Siris · MST: `0318759222` · Email: `info@siris.vn` / `business@siris.vn`',
    'Hotline / Zalo tư vấn: `(+84) 814 333 720`',
    false,
  );
  assert.ok(legal.some(s => s.text === '0318759222' && s.quick));
  assert.ok(legal.some(s => s.text === 'info@siris.vn' && s.quick));
  assert.ok(legal.some(s => s.text === 'business@siris.vn' && s.quick));
  assert.ok(legal.some(s => s.text === '(+84) 814 333 720' && s.quick));
  assert.ok(legal.some(s => s.text === 'Công ty Cổ phần Dịch vụ Siris'));

  const mia = extractCopySnippets(
    'Siris Mia Residence',
    '`94 Đặng Đại Độ, Tân Hưng, TP.HCM` (5 phòng — Homedate / Staycation, tag `mia`)',
    'Có thang máy lên các tầng, lối vào tòa nhà đi thang bộ xuống hầm',
    false,
  );
  assert.ok(mia.some(s => s.text === '94 Đặng Đại Độ, Tân Hưng, TP.HCM' && s.quickLabel === 'Địa chỉ Mia'));
  assert.ok(mia.some(s => s.text === 'Có thang máy lên các tầng, lối vào tòa nhà đi thang bộ xuống hầm'));
  assert.ok(!mia.some(s => s.text === 'mia'));

  const links = extractCopySnippets(
    'Link giá & bản đồ',
    'Web (có VAT): `https://www.siris.vn/` · Bảng giá (chưa VAT): `https://siris-roomrate.vercel.app`',
    'Bản đồ bãi xe Sky Garden: `https://maps.app.goo.gl/m7JyL65VQoQfbvzN9`',
    false,
  );
  assert.equal(links.length, 3);
  assert.equal(links[0].label, 'Web (có VAT)');
  assert.equal(links[0].text, 'https://www.siris.vn/');
  assert.equal(links[2].label, 'Bản đồ bãi xe Sky Garden');

  const bank = extractCopySnippets(
    'Tài khoản chuyển khoản',
    'MB Bank · STK: `VQRQAFQSV7806` · Chủ TK: `Cong Ty Co Phan Dich Vu Siris` · Nội dung: Tên hoặc mã đặt phòng',
    'Chuyển 100% + gửi biên nhận. Chỉ gửi STK sau khi đã xác nhận còn phòng!',
    false,
  );
  assert.ok(bank.some(s => s.label === 'Nguyên khối CK' && s.text.includes('MB Bank\nSTK: VQRQAFQSV7806')));
  assert.ok(bank.some(s => s.text === 'VQRQAFQSV7806' && s.quick));
  assert.ok(bank.some(s => s.text === 'Cong Ty Co Phan Dich Vu Siris'));
  assert.ok(!bank.some(s => s.text.includes('Chỉ gửi STK')));

  const wifi = extractCopySnippets(
    'Wi-Fi & Tiện nghi chung',
    'Wi-Fi: `Siris` / MK: `88888888` · Giặt sấy miễn phí (Mia dưới hầm, Lune sân thượng)',
    'Bán nước giặt `10.000đ/50ml`. Không cung cấp lược. Thùng rác để trong nhà vệ sinh',
    false,
  );
  assert.ok(wifi.some(s => s.label === 'Wi-Fi + MK' && s.text === 'Wi-Fi: Siris\nMK: 88888888'));
  assert.ok(wifi.some(s => s.label === 'MK: 88888888' && s.text === '88888888'));
  assert.ok(wifi.some(s => s.label === 'Nước giặt: 10.000đ/50ml' && s.text === '10.000đ/50ml'));
  assert.ok(wifi.some(s => s.text === 'Không cung cấp lược'));
  assert.ok(wifi.some(s => s.text === 'Thùng rác để trong nhà vệ sinh'));

  const parking = extractCopySnippets(
    'Gửi xe máy & ô tô',
    'Xe máy đậu trên vỉa hè trước tòa nhà (miễn phí, không bảo vệ, không đậu dưới lòng đường) hoặc gửi chung cư Sky Garden 3 (có phí, đi bộ 5–10p)',
    'Khách Lune có thể đậu vỉa hè bên tòa Mia; xe hơi đậu trên đường',
    false,
  );
  assert.ok(parking.some(s => s.text.startsWith('Xe máy đậu trên vỉa hè')));
  assert.ok(parking.some(s => s.text.startsWith('Gửi chung cư Sky Garden 3')));
  assert.ok(parking.some(s => s.text === 'Khách Lune có thể đậu vỉa hè bên tòa Mia'));
  assert.ok(parking.some(s => s.text === 'Xe hơi đậu trên đường'));

  const early = extractCopySnippets(
    'Nhận phòng sớm',
    'Tùy tình trạng phòng trống',
    'Trước `08:00`: đặt thêm 1 đêm · `08:00–12:30`: 50% giá đêm trước · `12:30–13:00`: `150.000đ` · `13:00–14:00`: `100.000đ`',
    true,
  );
  assert.equal(early.length, 4);
  assert.equal(early[2].text, '12:30–13:00: 150.000đ');

  const maxGuests = extractCopySnippets(
    'Số khách tối đa',
    'Quy định lưu trú địa phương',
    'Tối đa 2 người / phòng. Nhóm 3 người (kể cả 3 nữ) → đặt 2 phòng. Khách ở qua đêm đi cùng đều phải đăng ký tạm trú',
    true,
  );
  assert.equal(maxGuests.length, 3);
  assert.equal(maxGuests[0].text, 'Tối đa 2 người / phòng');
  assert.equal(maxGuests[2].text, 'Khách ở qua đêm đi cùng đều phải đăng ký tạm trú');

  // New siris-knowledge.md formats (2026-12-21)
  const bankNew = extractCopySnippets(
    'Chuyển khoản & Tiền mặt',
    'MB Bank · STK: `VQRQAFQSV7806` · `Cong Ty Co Phan Dich Vu Siris` · ND: Tên hoặc mã đặt phòng',
    'Thanh toán 100% + gửi biên nhận. Chỉ gửi STK sau khi chốt còn phòng!',
    false,
  );
  assert.ok(bankNew.some(s => s.label === 'Nguyên khối CK' && s.text.includes('STK: VQRQAFQSV7806')));
  assert.ok(bankNew.some(s => s.label === 'Chủ TK: Cong Ty Co Phan Dich Vu Siris' && s.text === 'Cong Ty Co Phan Dich Vu Siris'));

  const miaMaps = extractCopySnippets(
    'Siris Mia Residence',
    '`94 Đặng Đại Độ, Tân Hưng, TP.HCM` (5 phòng — Homedate / Staycation, tag `mia`)',
    'Maps: `https://maps.app.goo.gl/jAiMbjDwGQmt1pB46` · Có thang máy lên tầng',
    false,
  );
  assert.ok(miaMaps.some(s => s.quickLabel === 'Maps Mia' && s.text === 'https://maps.app.goo.gl/jAiMbjDwGQmt1pB46'));

  const luneGuide = extractCopySnippets(
    'Siris Lune Residence',
    '`78 Đặng Đại Độ, Tân Hưng, TP.HCM` (6 phòng, tag `lune`)',
    'Guide check-in 5 ngôn ngữ: `https://qsgrsh6f2272.sg.larksuite.com/wiki/T9dLwr3K9iVDFQk6ZbjlowgCgNb`',
    false,
  );
  assert.ok(luneGuide.some(s => s.quickLabel === 'Guide check-in Lune'));

  const luggageRules = extractCopySnippets(
    'Hành lý, Đồ thất lạc & Nội quy',
    'Toàn bộ tòa nhà',
    'Gửi hành lý miễn phí sau quầy lễ tân dưới hầm (có camera). Giữ đồ thất lạc tối đa 7 ngày. Cấm hút thuốc, cấm thú cưng. Đền bù vải: Khăn `100k`, Bed runner `100k`, Vỏ mền `300k`, Ga `400k`',
    true,
  );
  assert.ok(luggageRules.some(s => s.text === 'Khăn 100k'));
  assert.ok(luggageRules.some(s => s.text === 'Bed runner 100k'));
  assert.ok(luggageRules.some(s => s.text === 'Vỏ mền 300k'));
  assert.ok(luggageRules.some(s => s.text === 'Ga 400k'));
});

test('searchCskhEntries expands CSKH abbreviations and prioritizes exact codes', () => {
  const sample = [
    {
      id: '1',
      code: 'M12',
      category: 'templates',
      keywords: 'chuyen khoan, stk, qr',
      badge: 'Mẫu câu · VI',
      title: 'Chuyển khoản & chính sách đổi ngày',
      body: 'MB Bank STK VQRQAFQSV7806',
      copies: [],
      source: 'Obsidian',
    },
    {
      id: '2',
      code: 'M15',
      category: 'templates',
      keywords: 'nuoc ngoai, ho chieu, passport, visa',
      badge: 'Mẫu câu · VI',
      title: 'Check-in khách nước ngoài',
      body: 'Kiểm tra trực tiếp hộ chiếu và visa',
      copies: [],
      source: 'Obsidian',
    },
  ];

  const byAbbr = searchCskhEntries(sample, 'stk');
  assert.equal(byAbbr.length, 1);
  assert.equal(byAbbr[0].code, 'M12');

  const byForeign = searchCskhEntries(sample, 'nn');
  assert.equal(byForeign.length, 1);
  assert.equal(byForeign[0].code, 'M15');

  const byCode = searchCskhEntries(sample, 'm15');
  assert.equal(byCode[0].code, 'M15');
});
