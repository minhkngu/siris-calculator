export interface QuizQuestion {
  id: string;
  category: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string;
  wikiRef?: string;
}

export interface QuizBank {
  version: number;
  generatedAt: string;
  totalQuestions: number;
  categories: string[];
  questions: QuizQuestion[];
}

export interface ShuffledQuizQuestion extends QuizQuestion {
  orderNumber: number;
}

export interface QuizCategoryStat {
  correct: number;
  total: number;
}

export interface QuizAnswerReview {
  questionId: string;
  orderNumber: number;
  category: string;
  question: string;
  options: string[];
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
  explanation?: string;
  wikiRef?: string;
}

export interface QuizResultSummary {
  score: number;
  totalQuestions: number;
  percentage: number;
  passed: boolean;
  durationSeconds: number;
  timeLimitSeconds: number;
  timedOut: boolean;
  categoryBreakdown: Record<string, QuizCategoryStat>;
  reviews: QuizAnswerReview[];
}

export interface QuizAttemptPayload {
  staff_name: string;
  score: number;
  total_questions: number;
  percentage: number;
  passed: boolean;
  duration_seconds: number;
  time_limit_seconds: number;
  timed_out: boolean;
  started_at: string;
  submitted_at: string;
  category_breakdown: Record<string, QuizCategoryStat>;
  answers: Array<{
    id: string;
    category: string;
    question: string;
    selected: string | null;
    correct: string;
    is_correct: boolean;
  }>;
}
