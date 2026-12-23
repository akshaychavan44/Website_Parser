/** Buttons that could buy, send, delete or change something. They are never pressed, even in the safe copy. */
const RISKY = new RegExp(`\\b(?:${[
  'buy', 'pay', 'payment', 'purchase', 'order', 'checkout', 'check out', 'cart', 'basket', 'bag', 'wishlist', 'book', 'reserve', 'donate',
  'subscribe', 'unsubscribe', 'join', 'register', 'enrol', 'enroll', 'upgrade', 'trial', 'claim', 'redeem',
  'log ?in', 'log ?out', 'log ?off', 'sign ?in', 'sign ?up', 'sign ?out', 'sign ?off', 'deactivate', 'disconnect', 'connect',
  'delete', 'remove', 'erase', 'clear', 'reset', 'cancel', 'destroy', 'trash', 'archive', 'block', 'revoke',
  'send', 'submit', 'save', 'confirm', 'publish', 'post', 'reply', 'comment', 'vote', 'like', 'follow', 'share', 'invite', 'report', 'rate',
  'agree', 'accept', 'reject', 'decline', 'allow', 'deny', 'approve', 'cookies?', 'consent', 'got it',
  'upload', 'download', 'install', 'call', 'apply', 'update', 'edit', 'add', 'create',
].join('|')})\\b`, 'i');

/** Forms about money, accounts or changing something are read, but never filled in. */
const RISKY_FORM = new RegExp(`\\b(?:${[
  'buy', 'pay', 'payment', 'purchase', 'order', 'checkout', 'check out', 'cart', 'basket', 'donate', 'card', 'cvv', 'cvc', 'iban', 'coupon',
  'log ?in', 'log ?out', 'sign ?in', 'sign ?out', 'password', 'otp', 'delete', 'remove', 'cancel', 'deactivate', 'unsubscribe', 'reset',
  'save', 'update', 'edit', 'publish', 'upload', 'search', 'filter', 'vote',
].join('|')})\\b`, 'i');

export const isSafeToFill = (text: string): boolean => !RISKY_FORM.test(words(text.replace(STYLING, ' ')));

export const isSendButton = (name: string): boolean =>
  /\b(?:send|submit|subscribe|enquir[ey]|inquir[ey]|contact|request|register|sign up|join|apply|get|book|notify|message)\b/i.test(words(name));

/** Doing nothing can be right for these: at the first slide, at the top of the page, or with an empty search box. */
const MAY_DO_NOTHING = /\b(?:prev(?:ious)?|next|back|slides?|carousel|arrow|top|search|find|go|filter|play|pause|mute|unmute|chat|zoom|refresh)\b/i;

const words = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_\s]+/g, ' ').trim();

/** Styling classes that only look like risky words, such as Bootstrap's "btn-block" and Tailwind's "order-1". */
const STYLING = /(?:^|\s)(?:[\w-]+:)*(?:(?:btn-|inline-)?block|order-(?:\d+|first|last|none)|clear-\w+|clearfix)(?=\s|$)/g;

/** `name` is what people read; `code` is its id, class and hidden name. */
export function isSafeToPress(name: string, code: string): boolean {
  const all = words(`${name} ${code.replace(STYLING, ' ')}`);
  // Words in another alphabet cannot be judged, so those buttons are left alone.
  return /[a-z]{2}/i.test(name) && !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(name) && !RISKY.test(all);
}

/** `label` is its id and hidden name. Classes are left out: "top-0" says nothing about what a button does. */
export const mayDoNothing = (name: string, label: string, classes: string): boolean =>
  MAY_DO_NOTHING.test(words(`${name} ${label}`)) || /prev|next|arrow|slide|swiper|carousel|scroll-?(?:to-?)?top/i.test(classes);

/** The tab or choice that is already chosen. "active:scale-95" is only styling. */
export const isChosen = (classes: string): boolean => /(?:^|[\s_-])(?:active|selected|current)(?=\s|$)/.test(classes.replace(/\b(?:text|bg|border|fill|stroke)-current\b/g, ''));

export const isMenuButton = (text: string): boolean =>
  /\b(?:menu|burger|hamburger|drawer|off ?canvas|nav(?:bar|igation)? ?toggle[r]?)\b/i.test(words(text));

export const isCloseButton = (text: string): boolean => /\b(?:close|dismiss)\b|^\s*[×✕✖x]\s*$/i.test(words(text));
