// Finds computer code and server errors that visitors can read on the page, because somebody pasted them in the wrong place.
import { issue, repeatedPenalty } from '../score';
import type { Issue, Place } from '../types';
import { isVisible, shorten } from './dom';
import { placeOf, placeOfText } from './place';

const MAX_TEXTS = 6_000;
/** Pages about programming show code on purpose. */
const CODE_BOXES = 'code, pre, kbd, samp, textarea, [contenteditable], .highlight, .CodeMirror, .monaco-editor, [class*="language-"], [class*="hljs"]';
const MESSAGE = '(?:Warning|Notice|Deprecated|Fatal error|Parse error)';

/** Each one is written in a way that normal sentences are not. */
const CODE = [
  // import Script from 'next/script';
  /^\s*import\s+(?:type\s+)?(?:[\w$]+|\{[^}]*\}|\*\s+as\s+\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s+['"‘’“”][^'"‘’“”]+['"‘’“”]/,
  // const price = 5;
  /^\s*(?:const|let|var)\s+[\w$]+\s*=\s*\S.*;/,
  /\bwindow\.dataLayer\b|\b(?:gtag|fbq)\(\s*['"‘’“”]|\bdocument\.(?:getElementById|querySelector|write)\(/,
  // <?php echo ?>, <%= name %>, {% if user %}
  /<\?(?:php\b|=)|<%[=-]?\s*\S[^%]*%>|\{%\s*\w+[^%]*%\}/,
  // <b>Sale</b>, <a href="...">, or a line that is only tags or ends in one
  /<([a-z][a-z0-9]*)(?:\s[^<>]*)?>[^<]*<\/\1>|<[a-z][a-z0-9]*\s+[\w-]+=["'‘’“”″][^<>]*>|^\s*(?:<\/?[a-z][^<>]*>\s*)+$|<br\s*\/?>\s*$/i,
  // .button { color: red; }
  /[\w-]\s*\{\s*[\w-]+\s*:\s*[^{}]+;\s*\}/,
  // [vc_row], [contact-form-7 id="12"]
  /\[\/?(?:vc|et_pb)_\w+[^\]]*\]|\[(?:contact-form-7|elementor-template|rev_slider|wpforms|ninja_form|gravityform)\s[^\]]*\]/,
  new RegExp(`\\b${MESSAGE}:\\s.+\\sin\\s\\S+\\.php\\son\\sline\\s\\d+`),
];

export const isCode = (text: string): boolean => CODE.some((pattern) => pattern.test(text));

/** PHP writes "<b>Warning</b>: ... in <b>/home/shop/index.php</b> on line <b>12</b>", so the words are in separate parts. */
function serverErrorAt(node: Text): Place | null {
  const label = node.parentElement;
  if (label?.localName !== 'b' || !new RegExp(`^${MESSAGE}$`).test(node.data.trim())) return null;
  let words = '';
  for (let next = label.nextSibling; next && words.length < 400; next = next.nextSibling) words += next.textContent ?? '';
  return /\sin\s+\S+\.php\s+on line\s+\d+/.test(words)
    ? { ...placeOf(label), what: `Error message "${shorten(node.data + words, 60)}"` }
    : null;
}

export function findVisibleCode(): Issue[] {
  if (document.querySelector('pre code, pre.highlight')) return [];
  const places: Place[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let count = 0; count < MAX_TEXTS && walker.nextNode(); count += 1) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent || !node.data.trim() || !(isCode(node.data) || serverErrorAt(node))) continue;
    if (parent.closest(CODE_BOXES) || !isVisible(parent)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    // Text parked outside the page is not seen by anyone.
    if (box.width < 4 || box.height < 4 || box.right <= 0 || box.bottom + scrollY <= 0) continue;
    places.push(serverErrorAt(node) ?? placeOfText(node));
  }
  if (places.length === 0) return [];
  return [issue({
    id: 'visible-code', kind: 'bug', severity: 'high', penalty: repeatedPenalty(22, places.length, 40), count: places.length,
    title: 'Computer code is showing on your page',
    why: 'Strange code between the normal text. The website looks broken.',
    fix: 'Ask your developer to delete this code from the page.',
    developer: 'This is printed on the page instead of being run. Remove it, or move it to where the code belongs. ' +
      'For an error message, correct the cause and turn off showing errors to visitors.',
    places,
  })];
}
