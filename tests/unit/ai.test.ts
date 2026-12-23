import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { problemFrom, readAnswer } from '../../src/ai/ask';
import { buildQuestion, questionText, withoutPersonal } from '../../src/ai/question';
import type { ReportIssue } from '../../src/types';

const answer = { explanation: 'It is broken.', steps: ['Fix it'], code: { before: null, after: '<a>' }, check: null };

describe('reading an answer', () => {
  it('accepts the agreed shape', () => {
    expect(readAnswer(JSON.stringify(answer))).toEqual(answer);
    expect(readAnswer(JSON.stringify({ ...answer, code: null }))?.code).toBeNull();
  });
  it.each(['', 'Sorry', '{"explanation":"cut o', '[]', 'null', JSON.stringify({ ...answer, steps: 'x' }), JSON.stringify({ ...answer, code: {} })])(
    'refuses %s', (text) => expect(readAnswer(text)).toBeNull());
});

it('tells the kinds of failure apart', () => {
  const failure = (status: number, message = 'x') => Anthropic.APIError.generate(status, { error: { message } }, message, new Headers());
  expect(problemFrom(failure(401))).toBe('bad-key');
  expect(problemFrom(failure(400, 'Your credit balance is too low to access the Anthropic API'))).toBe('no-credit');
  expect(problemFrom(failure(400))).toBe('failed');
  expect(problemFrom(failure(429))).toBe('busy');
  expect(problemFrom(failure(529))).toBe('busy');
  expect(problemFrom(new Anthropic.APIConnectionError({ message: 'x' }))).toBe('offline');
  expect(problemFrom(new Error('x'))).toBe('failed');
});

it('hides personal details but keeps sizes and years', () => {
  expect(withoutPersonal('Write to anna.k@lace.example or +91 98123 45670')).toBe('Write to [email] or [number]');
  expect(withoutPersonal('width="1200" © 2026, error 404')).toBe('width="1200" © 2026, error 404');
});

it('sends at most three places and never a web address of the page', () => {
  const place = (what: string) => ({ what, where: 'In the top menu', selector: 'a' });
  const found: ReportIssue = {
    id: 'x', kind: 'bug', title: 'Broken links', why: 'Error page.', fix: 'Correct it.', severity: 'high', penalty: 1, count: 4,
    pages: [{ url: 'https://client.example/private', count: 4, places: ['One', 'Two', 'Three', 'Four'].map(place) }],
  };
  const text = questionText(buildQuestion(found, () => null));
  expect(text).toContain('- Three. In the top menu');
  expect(text).not.toContain('Four');
  expect(text).not.toContain('client.example');
});
