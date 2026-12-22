/** Turns an address into a name people recognise: "/journal/swiss-lace" -> "Swiss lace". */
export function pageName(address: string): string {
  const last = new URL(address).pathname.split('/').filter(Boolean).at(-1);
  if (!last) return 'Home page';
  let text = last;
  try {
    text = decodeURIComponent(last);
  } catch {
    // Keep the address as written when it is not valid.
  }
  const words = text.replace(/\.(?:html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
  if (!words || /^index$/i.test(words)) return 'Home page';
  return `${words[0]?.toUpperCase()}${words.slice(1)} page`;
}
