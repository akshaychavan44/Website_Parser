import { ASK_AI, HAS_KEY, OPEN_SETTINGS, type AiReply, type AiRequest } from '../ai/messages';
import { questionText } from '../ai/question';
import type { AiActions } from './ai-view';

export function aiActions(): AiActions {
  /** Answers already paid for, so showing the results again does not ask twice. */
  const answers = new Map<string, AiReply>();
  return {
    async ask(question) {
      const key = questionText(question);
      const known = answers.get(key);
      if (known) return known;
      try {
        const reply = await chrome.runtime.sendMessage<AiRequest, AiReply>({ type: ASK_AI, question });
        if ('answer' in reply) answers.set(key, reply);
        return reply;
      } catch (error) {
        console.warn('WebAudit AI lost contact with its background worker', error);
        return { problem: 'failed' };
      }
    },
    isOn: () => chrome.runtime.sendMessage<AiRequest, boolean>({ type: HAS_KEY }).catch(() => false),
    openSettings: () => void chrome.runtime.sendMessage<AiRequest>({ type: OPEN_SETTINGS }),
  };
}
