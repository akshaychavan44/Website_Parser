import { describe, expect, it } from 'vitest';
import { ownErrors } from '../../src/scanner/errors';
import { isDefaultTitle, isSampleEmail, isSamplePhone, isUnfilledValue, oldCopyrightYear } from '../../src/scanner/leftovers';

describe('values that failed to fill in', () => {
  it.each(['₹NaN', 'undefined', 'Hello undefined', '[object Object]', 'Hi {{ first_name }}', 'Invalid Date', 'Price: NaN'])(
    'flags %s', (text) => expect(isUnfilledValue(text)).toBe(true));
  it.each(['₹1,999', 'Nan bread', 'Nancy', 'The word undefined has a long and interesting history in mathematics', 'null'])(
    'leaves %s alone', (text) => expect(isUnfilledValue(text)).toBe(false));
});

describe('sample contact details', () => {
  it.each(['tel:1234567890', 'tel:+911234567890', 'tel:0000000000', 'tel:'])('flags %s', (link) => expect(isSamplePhone(link)).toBe(true));
  it.each(['tel:+919876543210', 'tel:112', 'tel:1800-266-1234'])('accepts %s', (link) => expect(isSamplePhone(link)).toBe(false));
  it.each(['mailto:info@example.com', 'mailto:your@company.in', 'mailto:hello', 'mailto:'])('flags %s', (link) => expect(isSampleEmail(link)).toBe(true));
  it.each(['mailto:sales@acme.in', 'mailto:sales@acme.in?subject=Hi', 'mailto:?subject=Look', 'mailto:sales%40acme.in'])(
    'accepts %s', (link) => expect(isSampleEmail(link)).toBe(false));
});

describe('copyright year', () => {
  const december = new Date(2026, 11, 22);
  it('flags an old year, using the last one in a range', () => {
    expect(oldCopyrightYear('© 2023 Acme', december)).toBe(2023);
    expect(oldCopyrightYear('Copyright 2019 - 2024 Acme', december)).toBe(2024);
  });
  it.each(['© 2026 Acme', '© 2019–2026 Acme', '© 2015-present Acme', 'Since 1998', 'Acme 2020 report'])(
    'accepts %s', (text) => expect(oldCopyrightYear(text, december)).toBeNull());
  it('gives companies until April to update it', () => {
    expect(oldCopyrightYear('© 2026 Acme', new Date(2027, 0, 5))).toBeNull();
    expect(oldCopyrightYear('© 2026 Acme', new Date(2027, 4, 5))).toBe(2026);
  });
});

it('knows sample page titles', () => {
  expect(['React App', 'Vite + React + TS', 'Create Next App', 'Document'].every(isDefaultTitle)).toBe(true);
  expect(['Acme | Home', 'Reaction Apparel', 'Documentary films'].some(isDefaultTitle)).toBe(false);
});

it("counts only errors in the website's own code, once each", () => {
  const error = (message: string, file: string) => ({ message, file, line: 1 });
  expect(ownErrors([
    error('x is not defined', 'https://a.example/app.js'), error('x is not defined', 'https://a.example/app.js'),
    error('boom', 'https://ads.example/t.js'), error('boom', 'chrome-extension://abc/x.js'), error('Script error.', ''),
    error('ResizeObserver loop limit exceeded', 'https://a.example/app.js'), error('y', 'https://a.example.evil/app.js'),
  ], 'https://a.example')).toHaveLength(1);
});
