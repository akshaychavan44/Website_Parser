/** Everything that leaves the browser for one bug. Shown to the user before it is sent. */
export interface AiQuestion {
  problem: string;
  why: string;
  usualFix: string;
  /** Where it was found, in words. */
  places: string[];
  /** Cleaned code of the first places. */
  code: string[];
}

export interface AiAnswer {
  explanation: string;
  steps: string[];
  /** null when there is no useful code to show. */
  code: { before: string | null; after: string } | null;
  /** What to check because the AI could not be sure. */
  check: string | null;
}

export type AiProblem = 'no-key' | 'bad-key' | 'no-credit' | 'busy' | 'offline' | 'refused' | 'failed';
export type AiReply = { answer: AiAnswer } | { problem: AiProblem };
/** `null` means the key works. */
export type KeyReply = { problem: AiProblem | null };

export const ASK_AI = 'ask-ai';
/** Answers true when a key is saved, without giving the key away. */
export const HAS_KEY = 'has-ai-key';
export const CHECK_KEY = 'check-ai-key';
export const OPEN_SETTINGS = 'open-settings';
export const AI_KEY = 'ai-key';

export type AiRequest =
  | { type: typeof ASK_AI; question: AiQuestion }
  | { type: typeof HAS_KEY }
  | { type: typeof CHECK_KEY; key: string }
  | { type: typeof OPEN_SETTINGS };

export const PROBLEMS: Record<AiProblem, string> = {
  'no-key': 'Add your AI key first. It takes about two minutes.',
  'bad-key': 'The AI key was not accepted. Open the AI settings and add it again.',
  'no-credit': 'Your AI account has no credit left. Add some under Billing on platform.claude.com.',
  busy: 'The AI is busy right now. Wait a minute and try again.',
  offline: 'The AI could not be reached. Check your internet connection and try again.',
  refused: 'The AI chose not to answer this one. Use the fix above instead.',
  failed: 'The AI gave no usable answer. Please try again.',
};
