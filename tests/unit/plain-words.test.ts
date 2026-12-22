import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { PLAIN_WORDS, RULE_TAGS } from '../../src/scanner/plain-words';

describe('accessibility wording', () => {
  const rules = axe.getRules(RULE_TAGS).map(({ ruleId }) => ruleId);

  it('has a simple version of every rule that can be reported', () => {
    expect(rules.length).toBeGreaterThan(50);
    expect(rules.filter((rule) => !PLAIN_WORDS[rule])).toEqual([]);
  });

  it('keeps code and technical terms out of the title and reason', () => {
    const technical = Object.entries(PLAIN_WORDS)
      .filter(([, { title, why }]) => /[<>]|\baria\b|\battribute|\belement/i.test(title + why))
      .map(([rule]) => rule);
    expect(technical).toEqual([]);
  });
});
