import type {
  QuizAnswerReview,
  QuizBank,
  QuizCategoryStat,
  QuizQuestion,
  QuizResultSummary,
  ShuffledQuizQuestion,
} from './types';

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function shuffleQuestionOptions(q: QuizQuestion, orderNumber: number, rng: () => number): ShuffledQuizQuestion {
  const indexed = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
  const shuffled = shuffleArray(indexed, rng);
  return {
    ...q,
    orderNumber,
    options: shuffled.map(o => o.text),
    correctIndex: shuffled.findIndex(o => o.isCorrect),
  };
}

/**
 * Stratified random sampling across categories so every 20-question test
 * covers all sections of the SOP before filling remaining slots randomly.
 */
export function pickQuizQuestions(
  bank: QuizBank,
  count = 20,
  rng: () => number = Math.random,
): ShuffledQuizQuestion[] {
  const all = bank.questions;
  if (all.length === 0) return [];
  const target = Math.min(count, all.length);

  const byCategory = new Map<string, QuizQuestion[]>();
  for (const q of all) {
    const list = byCategory.get(q.category) || [];
    list.push(q);
    byCategory.set(q.category, list);
  }

  const pools = [...byCategory.values()].map(list => shuffleArray(list, rng));
  const selected: QuizQuestion[] = [];
  const pickedIds = new Set<string>();

  // Round-robin pick across categories for balanced coverage
  let round = 0;
  while (selected.length < target) {
    let addedInRound = false;
    for (const pool of shuffleArray(pools, rng)) {
      if (selected.length >= target) break;
      const candidate = pool[round];
      if (candidate && !pickedIds.has(candidate.id)) {
        selected.push(candidate);
        pickedIds.add(candidate.id);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round++;
  }

  return shuffleArray(selected, rng).map((q, idx) => shuffleQuestionOptions(q, idx + 1, rng));
}

export function gradeQuiz(
  questions: ShuffledQuizQuestion[],
  selectedAnswers: Record<string, number>,
  durationSeconds: number,
  timeLimitSeconds: number,
  timedOut: boolean,
  passThreshold = 0.8,
): QuizResultSummary {
  let score = 0;
  const categoryBreakdown: Record<string, QuizCategoryStat> = {};

  const reviews: QuizAnswerReview[] = questions.map(q => {
    const selectedIndex = typeof selectedAnswers[q.id] === 'number' ? selectedAnswers[q.id] : null;
    const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
    if (isCorrect) score++;

    const stat = categoryBreakdown[q.category] || { correct: 0, total: 0 };
    stat.total += 1;
    if (isCorrect) stat.correct += 1;
    categoryBreakdown[q.category] = stat;

    return {
      questionId: q.id,
      orderNumber: q.orderNumber,
      category: q.category,
      question: q.question,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
      wikiRef: q.wikiRef,
    };
  });

  const totalQuestions = questions.length;
  const percentage = totalQuestions > 0 ? Math.round((score / totalQuestions) * 10000) / 100 : 0;
  const passed = totalQuestions > 0 && score / totalQuestions >= passThreshold;

  return {
    score,
    totalQuestions,
    percentage,
    passed,
    durationSeconds: Math.max(0, Math.round(durationSeconds)),
    timeLimitSeconds,
    timedOut,
    categoryBreakdown,
    reviews,
  };
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationVi(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} giây`;
  if (secs === 0) return `${mins} phút`;
  return `${mins} phút ${secs} giây`;
}
