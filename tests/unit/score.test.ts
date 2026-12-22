import { describe, expect, it } from 'vitest';
import { average, rate, repeatedPenalty, scoreFromIssues } from '../../src/score';

describe('scores', () => {
  it('starts at 100 and never goes below 0', () => {
    expect(scoreFromIssues([])).toBe(100);
    expect(scoreFromIssues([{ kind: 'bug', penalty: 15 }, { kind: 'bug', penalty: 10 }])).toBe(75);
    expect(scoreFromIssues([{ kind: 'bug', penalty: 80 }, { kind: 'bug', penalty: 80 }])).toBe(0);
  });

  it('stays good however many suggestions there are, unless there is a real bug', () => {
    const tips = Array.from({ length: 30 }, () => ({ kind: 'tip' as const, penalty: 10 }));
    expect(rate(scoreFromIssues(tips))).toBe('good');
    expect(scoreFromIssues([...tips, { kind: 'bug', penalty: 10 }])).toBe(70);
  });

  it('charges a little more for repeats, up to a limit', () => {
    expect(repeatedPenalty(10, 0, 25)).toBe(0);
    expect(repeatedPenalty(10, 1, 25)).toBe(10);
    expect(repeatedPenalty(10, 3, 25)).toBe(13);
    expect(repeatedPenalty(10, 500, 25)).toBe(25);
  });

  it('leaves out areas that could not be measured instead of counting them as 0 or 100', () => {
    expect(average([80, null, 60])).toBe(70);
    expect(average([null, null])).toBeNull();
  });

  it('rates each score', () => {
    expect([100, 80, 79, 50, 49, 0, null].map(rate)).toEqual([
      'good', 'good', 'fair', 'fair', 'poor', 'poor', 'unknown',
    ]);
  });
});
