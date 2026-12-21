import { getSupabaseClient } from '../../lib/supabase';
import type { QuizAttemptPayload, QuizBank } from './types';

export async function fetchQuizBank(forceRefresh = false): Promise<QuizBank | null> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error('Chưa cấu hình VITE_SUPABASE_URL.');
  }
  const origin = new URL(supabaseUrl).origin;
  const url = `${origin}/storage/v1/object/public/wiki/quiz-bank.json${forceRefresh ? `?t=${Date.now()}` : ''}`;
  const res = await fetch(url, { cache: forceRefresh ? 'no-store' : 'default' });
  if (res.status === 404 || res.status === 400) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Không tải được ngân hàng câu hỏi (HTTP ${res.status}).`);
  }
  return (await res.json()) as QuizBank;
}

/**
 * Inserts a quiz attempt into Supabase.
 * Do NOT chain `.select()` because `quiz_attempts` has INSERT-only RLS for privacy.
 */
export async function submitQuizAttempt(payload: QuizAttemptPayload): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('quiz_attempts').insert(payload);
  if (error) {
    throw new Error(`Không lưu được kết quả: ${error.message}`);
  }
}
