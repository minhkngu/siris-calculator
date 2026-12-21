import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuizMarkdown } from '../scripts/quiz-sync.mjs';
import { formatClock, formatDurationVi, gradeQuiz, pickQuizQuestions } from '../src/features/quiz/quizUtils.ts';

test('parseQuizMarkdown parses valid questions, explanations, and skips malformed ones', () => {
  const md = `---
title: "Test"
---

### Câu hỏi 1?
- [ ] Sai A
- [x] Đúng B
- [ ] Sai C
- [ ] Sai D
> Giải thích: Vì B đúng. (Xem [[01 - Khách ngắn hạn]])

### Câu hỏi lỗi không có đáp án đúng?
- [ ] A
- [ ] B
`;

  const { questions, warnings } = parseQuizMarkdown(md, 'Khách ngắn hạn', [
    { slug: '03-van-hanh/01-khach-ngan-han', title: 'Khách ngắn hạn', basename: '01 - Khách ngắn hạn' },
  ]);

  assert.equal(questions.length, 1);
  assert.equal(warnings.length, 1);
  assert.equal(questions[0].category, 'Khách ngắn hạn');
  assert.equal(questions[0].correctIndex, 1);
  assert.equal(questions[0].explanation, 'Vì B đúng.');
  assert.equal(questions[0].wikiRef, '03-van-hanh/01-khach-ngan-han');
});

test('pickQuizQuestions samples 20 balanced questions across categories and preserves correct answer after option shuffle', () => {
  const categories = ['Cat A', 'Cat B', 'Cat C', 'Cat D'];
  const questions = [];
  for (let i = 0; i < 40; i++) {
    const cat = categories[i % categories.length];
    questions.push({
      id: `q-${i}`,
      category: cat,
      question: `Question ${i}`,
      options: ['Wrong 1', 'Correct', 'Wrong 2', 'Wrong 3'],
      correctIndex: 1,
    });
  }
  const bank = {
    version: 1,
    generatedAt: '2026-12-20T00:00:00.000Z',
    totalQuestions: questions.length,
    categories,
    questions,
  };

  const picked = pickQuizQuestions(bank, 20);
  assert.equal(picked.length, 20);
  const pickedCats = new Set(picked.map(q => q.category));
  assert.equal(pickedCats.size, 4);
  for (const q of picked) {
    assert.equal(q.options[q.correctIndex], 'Correct');
  }
});

test('gradeQuiz computes score, percentage, 80% pass threshold, and category breakdown', () => {
  const questions = Array.from({ length: 20 }, (_, i) => ({
    id: `q-${i}`,
    orderNumber: i + 1,
    category: i < 10 ? 'Vận hành' : 'Phần mềm',
    question: `Q${i + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
  }));

  const selected = {};
  for (let i = 0; i < 16; i++) selected[`q-${i}`] = 0;
  for (let i = 16; i < 20; i++) selected[`q-${i}`] = 1;

  const passedRes = gradeQuiz(questions, selected, 425, 900, false, 0.8);
  assert.equal(passedRes.score, 16);
  assert.equal(passedRes.percentage, 80);
  assert.equal(passedRes.passed, true);
  assert.deepEqual(passedRes.categoryBreakdown['Vận hành'], { correct: 10, total: 10 });
  assert.deepEqual(passedRes.categoryBreakdown['Phần mềm'], { correct: 6, total: 10 });

  assert.equal(formatClock(65), '01:05');
  assert.equal(formatDurationVi(425), '7 phút 5 giây');
});
