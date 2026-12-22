import { expect, it } from 'vitest';
import { pageName } from '../../src/page-name';

it.each([
  ['https://a.example/', 'Home page'],
  ['https://a.example/index.html', 'Home page'],
  ['https://a.example/about', 'About page'],
  ['https://a.example/journal/swiss-lace-guide/', 'Swiss lace guide page'],
  ['https://a.example/caf%C3%A9.php?x=1', 'Café page'],
  ['https://a.example/100%', '100% page'],
])('names %s as %s', (address, name) => expect(pageName(address)).toBe(name));
