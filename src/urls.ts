// Opening these could change something on the site (log out, delete, buy...), so they are never visited.
const RISKY_WORDS =
  /(?:^|[^a-z])(?:log-?_?out|log-?_?off|sign-?_?out|sign-?_?off|delete|remove|destroy|unsubscribe|cancel|deactivate|revoke|reset|checkout|add[-_]?to[-_]?cart|purchase|buy[-_]?now|vote|approve|reject|impersonate)(?:[^a-z]|$)/i;

const FILE_EXTENSION =
  /\.(?:pdf|zip|rar|7z|gz|tar|dmg|exe|msi|apk|docx?|xlsx?|pptx?|csv|json|xml|rss|txt|ics|jpe?g|png|gif|webp|avif|svg|ico|mp[34]|webm|mov|wav|woff2?|css|js)$/i;

const TRACKING_PARAM = /^(?:utm_\w+|gclid|fbclid|msclkid|ref)$/i;

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function isRiskyUrl(url: URL): boolean {
  return RISKY_WORDS.test(decode(url.pathname + url.search));
}

/** Returns a clean http(s) address on the same origin, or null if it should not be requested. */
export function toSafeSameSiteUrl(href: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.origin !== origin || url.username || url.password || isRiskyUrl(url)) return null;
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

export function looksLikeFile(href: string): boolean {
  return FILE_EXTENSION.test(new URL(href).pathname);
}
