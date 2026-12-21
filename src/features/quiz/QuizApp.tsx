import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { fetchQuizBank, submitQuizAttempt } from './quizData';
import { formatClock, formatDurationVi, gradeQuiz, pickQuizQuestions } from './quizUtils';
import type { QuizAttemptPayload, QuizBank, QuizResultSummary, ShuffledQuizQuestion } from './types';

const QUIZ_QUESTION_COUNT = 20;
const TIME_LIMIT_SECONDS = 20 * 60;
const PASS_THRESHOLD = 0.8;
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

interface QuizAppProps {
  onOpenWikiDoc?: (docRef: string) => void;
}

type QuizPhase = 'start' | 'active' | 'result';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export default function QuizApp({ onOpenWikiDoc }: QuizAppProps) {
  const [bank, setBank] = useState<QuizBank | null>(null);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError] = useState<string | null>(null);

  const [phase, setPhase] = useState<QuizPhase>('start');
  const [staffName, setStaffName] = useState('');
  const [nameError, setNameError] = useState('');

  const [questions, setQuestions] = useState<ShuffledQuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(() => new Set());
  const [secondsLeft, setSecondsLeft] = useState(TIME_LIMIT_SECONDS);
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const startedAtRef = useRef<string>('');
  const startedMsRef = useRef<number>(0);

  const [result, setResult] = useState<QuizResultSummary | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'wrong' | 'all'>('wrong');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const lastPayloadRef = useRef<QuizAttemptPayload | null>(null);

  const loadBank = useCallback(async (force = false) => {
    setBankLoading(true);
    setBankError(null);
    try {
      const data = await fetchQuizBank(force);
      setBank(data);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Không tải được ngân hàng câu hỏi.');
    } finally {
      setBankLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBank(false);
  }, [loadBank]);

  const persistAttempt = useCallback(async (payload: QuizAttemptPayload) => {
    setSaveStatus('saving');
    setSaveError(null);
    try {
      await submitQuizAttempt(payload);
      setSaveStatus('saved');
    } catch (err) {
      setSaveStatus('error');
      setSaveError(err instanceof Error ? err.message : 'Không lưu được kết quả.');
    }
  }, []);

  const finishQuiz = useCallback(
    (timedOut: boolean) => {
      if (phase !== 'active') return;
      const elapsed = Math.min(
        TIME_LIMIT_SECONDS,
        Math.max(1, Math.round((Date.now() - startedMsRef.current) / 1000)),
      );
      const summary = gradeQuiz(
        questions,
        selectedAnswers,
        elapsed,
        TIME_LIMIT_SECONDS,
        timedOut,
        PASS_THRESHOLD,
      );
      setResult(summary);
      setReviewFilter(summary.score < summary.totalQuestions ? 'wrong' : 'all');
      setPhase('result');
      setConfirmSubmit(false);

      const payload: QuizAttemptPayload = {
        staff_name: staffName.trim(),
        score: summary.score,
        total_questions: summary.totalQuestions,
        percentage: summary.percentage,
        passed: summary.passed,
        duration_seconds: summary.durationSeconds,
        time_limit_seconds: summary.timeLimitSeconds,
        timed_out: timedOut,
        started_at: startedAtRef.current,
        submitted_at: new Date().toISOString(),
        category_breakdown: summary.categoryBreakdown,
        answers: summary.reviews.map(r => ({
          id: r.questionId,
          category: r.category,
          question: r.question,
          selected: r.selectedIndex !== null ? r.options[r.selectedIndex] : null,
          correct: r.options[r.correctIndex],
          is_correct: r.isCorrect,
        })),
      };
      lastPayloadRef.current = payload;
      void persistAttempt(payload);
    },
    [phase, questions, selectedAnswers, staffName, persistAttempt],
  );

  // Countdown timer during active exam
  useEffect(() => {
    if (phase !== 'active') return;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedMsRef.current) / 1000);
      const remaining = Math.max(0, TIME_LIMIT_SECONDS - elapsed);
      setSecondsLeft(remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
        finishQuiz(true);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase, finishQuiz]);

  const handleStart = () => {
    const trimmed = staffName.trim();
    if (!trimmed) {
      setNameError('Vui lòng nhập họ tên nhân viên trước khi bắt đầu.');
      return;
    }
    if (!bank || bank.questions.length === 0) return;
    setNameError('');
    const picked = pickQuizQuestions(bank, QUIZ_QUESTION_COUNT);
    setQuestions(picked);
    setCurrentIdx(0);
    setSelectedAnswers({});
    setFlaggedIds(new Set());
    setSecondsLeft(TIME_LIMIT_SECONDS);
    setConfirmSubmit(false);
    setResult(null);
    setSaveStatus('idle');
    setSaveError(null);
    startedAtRef.current = new Date().toISOString();
    startedMsRef.current = Date.now();
    setPhase('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const answeredCount = useMemo(
    () => questions.filter(q => typeof selectedAnswers[q.id] === 'number').length,
    [questions, selectedAnswers],
  );
  const currentQuestion = questions[currentIdx] || null;

  if (bankLoading) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center shadow-xs max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
          <RefreshCw size={16} className="animate-spin text-brand-700" />
          <span>Đang tải ngân hàng câu hỏi...</span>
        </div>
      </div>
    );
  }

  if (bankError) {
    return (
      <div className="rounded-2xl bg-white border border-rose-200 p-6 text-center shadow-xs max-w-xl mx-auto">
        <p className="text-sm font-semibold text-rose-700 mb-2">Không tải được ngân hàng câu hỏi</p>
        <p className="text-xs text-slate-600 mb-4">{bankError}</p>
        <button
          type="button"
          onClick={() => loadBank(true)}
          className="px-4 py-2 rounded-lg bg-brand-700 text-white text-xs font-semibold hover:bg-brand-800 cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!bank || bank.questions.length === 0) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 max-w-2xl mx-auto shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="p-2 rounded-xl bg-brand-50 text-brand-700">
            <ClipboardCheck size={20} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Chưa có ngân hàng câu hỏi</h2>
            <p className="text-xs text-slate-500">Đồng bộ thư mục Ngân hàng câu hỏi từ Obsidian lên Supabase.</p>
          </div>
        </div>
        <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto">
          npm run quiz:sync
        </pre>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => loadBank(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-700 text-white text-xs font-semibold hover:bg-brand-800 cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Kiểm tra lại</span>
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'start') {
    const testCount = Math.min(QUIZ_QUESTION_COUNT, bank.questions.length);
    const passCount = Math.ceil(testCount * PASS_THRESHOLD);
    return (
      <div className="max-w-2xl mx-auto">
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-brand-50 text-brand-700 border border-brand-100">
                <ClipboardCheck size={22} />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                  Kiểm tra kiến thức vận hành
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  Tổng hợp từ toàn bộ Sổ tay quản gia Siris Residences
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadBank(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-brand-700 hover:bg-slate-100 cursor-pointer"
              title="Cập nhật bộ câu hỏi mới nhất"
            >
              <RefreshCw size={13} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1">
                <HelpCircle size={14} className="text-brand-700" />
                <span>Số câu hỏi</span>
              </div>
              <div className="text-base font-bold text-slate-900">{testCount} câu ngẫu nhiên</div>
              <div className="text-[11px] text-slate-500">Từ ngân hàng {bank.totalQuestions} câu</div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1">
                <Clock size={14} className="text-brand-700" />
                <span>Thời gian làm</span>
              </div>
              <div className="text-base font-bold text-slate-900">20 phút</div>
              <div className="text-[11px] text-slate-500">Hết giờ tự động nộp bài</div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1">
                <Award size={14} className="text-brand-700" />
                <span>Điều kiện đạt</span>
              </div>
              <div className="text-base font-bold text-slate-900">
                ≥ {passCount}/{testCount} câu
              </div>
              <div className="text-[11px] text-slate-500">Tối thiểu 80% chính xác</div>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="quiz-staff-name" className="block text-xs font-semibold text-slate-700">
              Họ và tên nhân viên <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="quiz-staff-name"
                type="text"
                value={staffName}
                onChange={e => {
                  setStaffName(e.target.value);
                  if (nameError) setNameError('');
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleStart();
                }}
                placeholder="Nhập họ tên của bạn (VD: Nguyễn Văn A)"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-700 focus:ring-1 focus:ring-brand-700"
              />
            </div>
            {nameError && <p className="text-xs font-medium text-rose-600">{nameError}</p>}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-brand-50/70 border border-brand-100 px-3.5 py-3 text-xs text-brand-900">
            <ShieldCheck size={16} className="text-brand-700 shrink-0 mt-0.5" />
            <span>
              Kết quả bài làm được ghi nhận riêng tư cho Quản lý. Nhân viên khác sẽ không xem được điểm số của bạn trên web.
            </span>
          </div>

          <button
            type="button"
            onClick={handleStart}
            className="w-full py-3 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
          >
            Bắt đầu làm bài
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'active' && currentQuestion) {
    const isUrgent = secondsLeft < 60;
    const isWarning = secondsLeft < 180 && !isUrgent;
    const isFlagged = flaggedIds.has(currentQuestion.id);
    const chosenIndex = selectedAnswers[currentQuestion.id];

    return (
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Sticky Exam Header */}
        <div className="sticky top-[68px] z-30 rounded-2xl bg-white/95 backdrop-blur-xs border border-slate-200 shadow-xs px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-semibold text-slate-700 truncate max-w-[160px] sm:max-w-xs">
              {staffName.trim()}
            </span>
            <span className="text-xs text-slate-400">|</span>
            <span className="text-xs font-semibold text-brand-800 tabular-nums">
              Đã làm {answeredCount}/{questions.length}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-mono font-bold tabular-nums border ${
                isUrgent
                  ? 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse'
                  : isWarning
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-800 border-slate-200'
              }`}
            >
              <Clock size={14} />
              <span>{formatClock(secondsLeft)}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (answeredCount < questions.length) {
                  setConfirmSubmit(true);
                } else {
                  finishQuiz(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Send size={13} />
              <span>Nộp bài</span>
            </button>
          </div>
        </div>

        {/* Confirm Unanswered Modal */}
        {confirmSubmit && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs sm:text-sm text-amber-900">
              Bạn còn <strong>{questions.length - answeredCount} câu</strong> chưa chọn đáp án. Bạn vẫn muốn nộp bài ngay chứ?
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmSubmit(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                onClick={() => finishQuiz(false)}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
              >
                Xác nhận nộp
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
          {/* Question Card */}
          <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 sm:p-7 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-800 text-xs font-bold">
                  Câu {currentIdx + 1}/{questions.length}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-medium">
                  {currentQuestion.category}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setFlaggedIds(prev => {
                    const next = new Set(prev);
                    if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
                    else next.add(currentQuestion.id);
                    return next;
                  })
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isFlagged
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Flag size={12} />
                <span>{isFlagged ? 'Đã đánh dấu' : 'Xem lại sau'}</span>
              </button>
            </div>

            <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
              {currentQuestion.question}
            </h2>

            <div className="space-y-2.5">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = chosenIndex === idx;
                return (
                  <button
                    key={`${currentQuestion.id}-${idx}`}
                    type="button"
                    onClick={() =>
                      setSelectedAnswers(prev => ({
                        ...prev,
                        [currentQuestion.id]: idx,
                      }))
                    }
                    className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-brand-50 border-brand-700 text-brand-900 shadow-2xs'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                        isSelected
                          ? 'bg-brand-700 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {OPTION_LETTERS[idx] || idx + 1}
                    </span>
                    <span className="text-sm leading-relaxed flex-1">{opt}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx(i => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Câu trước</span>
              </button>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx(i => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Câu tiếp</span>
                  <ArrowRight size={14} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (answeredCount < questions.length) setConfirmSubmit(true);
                    else finishQuiz(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send size={13} />
                  <span>Hoàn tất & Nộp bài</span>
                </button>
              )}
            </div>
          </div>

          {/* Question Navigator Grid */}
          <aside className="rounded-2xl bg-white border border-slate-200 shadow-xs p-4">
            <div className="text-xs font-bold text-slate-700 mb-3">Danh sách câu hỏi</div>
            <div className="grid grid-cols-5 gap-1.5">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIdx;
                const isAnswered = typeof selectedAnswers[q.id] === 'number';
                const flagged = flaggedIds.has(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`relative h-9 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer border ${
                      isCurrent
                        ? 'bg-slate-900 text-white border-slate-900'
                        : isAnswered
                          ? 'bg-brand-50 text-brand-800 border-brand-200'
                          : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {idx + 1}
                    {flagged && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-white" />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5 text-[11px] text-slate-500">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-brand-50 border border-brand-200 inline-block" />
                <span>Đã chọn ({answeredCount})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-slate-50 border border-slate-200 inline-block" />
                <span>Chưa chọn ({questions.length - answeredCount})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block ml-0.5" />
                <span>Đánh dấu xem lại ({flaggedIds.size})</span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // Result phase
  if (phase === 'result' && result) {
    const wrongCount = result.totalQuestions - result.score;
    const displayedReviews =
      reviewFilter === 'wrong' ? result.reviews.filter(r => !r.isCorrect) : result.reviews;

    return (
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Pass/Fail Summary Card */}
        <div
          className={`rounded-2xl border p-6 sm:p-8 shadow-xs ${
            result.passed
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-rose-50/70 border-rose-200'
          }`}
        >
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-start gap-3">
              {result.passed ? (
                <CheckCircle2 size={28} className="text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle size={28} className="text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Kết quả bài thi · {staffName.trim()}
                </div>
                <h1
                  className={`text-xl sm:text-2xl font-bold mt-0.5 ${
                    result.passed ? 'text-emerald-900' : 'text-rose-900'
                  }`}
                >
                  {result.passed ? 'Đạt yêu cầu' : 'Chưa đạt yêu cầu (cần ≥ 80%)'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Thời gian làm: <strong>{formatDurationVi(result.durationSeconds)}</strong>
                  {result.timedOut && ' (tự động nộp khi hết 20 phút)'}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-3xl font-extrabold tabular-nums text-slate-900">
                {result.score}/{result.totalQuestions}
              </div>
              <div
                className={`text-sm font-bold tabular-nums ${
                  result.passed ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {result.percentage}%
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200/70 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs">
              {saveStatus === 'saving' && (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <RefreshCw size={12} className="animate-spin" />
                  <span>Đang lưu kết quả...</span>
                </span>
              )}
              {saveStatus === 'saved' && (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                  <ShieldCheck size={14} />
                  <span>Đã lưu kết quả lên hệ thống</span>
                </span>
              )}
              {saveStatus === 'error' && (
                <span className="inline-flex items-center gap-2 text-rose-700 font-medium">
                  <AlertCircle size={14} />
                  <span>{saveError || 'Lỗi lưu kết quả'}</span>
                  {lastPayloadRef.current && (
                    <button
                      type="button"
                      onClick={() => lastPayloadRef.current && persistAttempt(lastPayloadRef.current)}
                      className="underline font-semibold cursor-pointer"
                    >
                      Thử lưu lại
                    </button>
                  )}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setPhase('start');
                setResult(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Làm bài mới</span>
            </button>
          </div>
        </div>

        {/* Category Breakdown */}
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Kết quả theo chủ đề</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Object.entries(result.categoryBreakdown).map(([category, stat]) => {
              const pct = stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0;
              return (
                <div key={category} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="font-semibold text-slate-800 truncate">{category}</span>
                    <span className="font-mono font-bold text-slate-700 shrink-0">
                      {stat.correct}/{stat.total} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Answer Review */}
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900">Xem lại đáp án</h2>
            <div className="flex gap-1 p-1 rounded-lg bg-slate-100 text-xs">
              <button
                type="button"
                onClick={() => setReviewFilter('wrong')}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  reviewFilter === 'wrong' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Chỉ câu sai ({wrongCount})
              </button>
              <button
                type="button"
                onClick={() => setReviewFilter('all')}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  reviewFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Tất cả ({result.totalQuestions})
              </button>
            </div>
          </div>

          {displayedReviews.length === 0 ? (
            <div className="py-8 text-center text-xs text-emerald-700 font-medium">
              Bạn đã trả lời đúng tất cả {result.totalQuestions} câu hỏi!
            </div>
          ) : (
            <div className="space-y-3">
              {displayedReviews.map(rev => (
                <div
                  key={rev.questionId}
                  className={`rounded-xl border p-4 space-y-2 ${
                    rev.isCorrect ? 'border-emerald-200/80 bg-emerald-50/30' : 'border-rose-200/80 bg-rose-50/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-500">
                      Câu {rev.orderNumber} · {rev.category}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        rev.isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {rev.isCorrect ? 'Đúng' : 'Sai'}
                    </span>
                  </div>

                  <p className="text-sm font-semibold text-slate-900">{rev.question}</p>

                  {!rev.isCorrect && (
                    <div className="text-xs text-rose-700">
                      <strong>Bạn chọn:</strong>{' '}
                      {rev.selectedIndex !== null ? rev.options[rev.selectedIndex] : 'Chưa chọn'}
                    </div>
                  )}
                  <div className="text-xs text-emerald-800">
                    <strong>Đáp án đúng:</strong> {rev.options[rev.correctIndex]}
                  </div>

                  {rev.explanation && (
                    <div className="text-xs text-slate-600 bg-white/80 rounded-lg border border-slate-200/80 p-2.5">
                      {rev.explanation}
                    </div>
                  )}

                  {rev.wikiRef && onOpenWikiDoc && (
                    <div>
                      <button
                        type="button"
                        onClick={() => onOpenWikiDoc(rev.wikiRef!)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-900 cursor-pointer"
                      >
                        <BookOpen size={13} />
                        <span>Xem bài Wiki liên quan</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
}
