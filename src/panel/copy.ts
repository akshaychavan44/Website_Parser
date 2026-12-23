import { h } from './view';

/** Copies text from a button press. `near` is a place in the box for a helper on sites where Chrome blocks the usual way. */
export async function copyText(text: string, near: Element): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text); // Missing on http:// websites, and some sites forbid it.
    return true;
  } catch {
    const helper = h('textarea', { class: 'copy-helper', 'aria-hidden': 'true', tabindex: '-1' });
    helper.value = text;
    near.append(helper);
    helper.select();
    const copied = document.execCommand('copy');
    helper.remove();
    return copied;
  }
}
