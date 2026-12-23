// Runs with the page's own code, but only inside the hidden copy that buttons are tried in.
// Nothing pressed there may send data, leave the page or change what the website saved in this browser.
// Whatever is stopped is reported, because it proves that the button does something.
import { GUARD_MARK, GUARD_READY, USE_EVENT, type UseSignal } from './types';

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

function tell(signal: UseSignal): void {
  document.dispatchEvent(new CustomEvent(USE_EVENT, { detail: JSON.stringify(signal) }));
}

/** Swaps a browser function for one that only reports it was used. */
function stop(owner: object | undefined, names: string[], answer?: () => unknown): void {
  for (const name of names) {
    if (!owner || !(name in owner)) continue;
    Object.defineProperty(owner, name, {
      configurable: true, writable: true,
      value: () => {
        tell({ kind: 'stopped' });
        return answer?.();
      },
    });
  }
}

/** Lets a browser function run as normal, and reports it when `counts` agrees. */
function watch(owner: object, name: string, counts: () => boolean = () => true): void {
  const original = (owner as Record<string, unknown>)[name] as AnyFunction | undefined;
  if (!original) return;
  Object.defineProperty(owner, name, {
    configurable: true, writable: true,
    value(this: unknown, ...args: unknown[]) {
      if (counts()) tell({ kind: 'acted' });
      return original.apply(this, args);
    },
  });
}

async function guard(): Promise<void> {
  // From here on the browser itself refuses every request made by code, and every form.
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "connect-src 'none'; form-action 'none'";
  document.head.append(policy);
  document.addEventListener('securitypolicyviolation', () => tell({ kind: 'stopped' }));

  navigation.addEventListener('navigate', (event) => {
    if (event.cancelable) event.preventDefault();
    tell({ kind: 'moved', url: event.formData ? null : event.destination.url });
  });
  addEventListener('submit', (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    tell({ kind: 'stopped' });
  }, true);

  const never = () => new Promise(() => undefined);
  stop(window, ['open', 'alert', 'print', 'close'], () => null);
  stop(window, ['confirm'], () => false);
  stop(window, ['prompt'], () => null);
  // "Go back" would move the tab the visitor is using.
  stop(History.prototype, ['back', 'forward', 'go']);
  stop(HTMLFormElement.prototype, ['submit', 'requestSubmit']);
  stop(Storage.prototype, ['setItem', 'removeItem', 'clear']);
  stop(WebSocket.prototype, ['send']);
  stop(BroadcastChannel.prototype, ['postMessage']);
  stop(globalThis.ServiceWorker?.prototype, ['postMessage']);
  stop(globalThis.Clipboard?.prototype, ['write', 'writeText', 'read', 'readText'], () => Promise.resolve());
  stop(Document.prototype, ['execCommand'], () => true);
  stop(Navigator.prototype, ['share', 'sendBeacon'], never);
  stop(HTMLMediaElement.prototype, ['play'], () => Promise.resolve());
  stop(Element.prototype, ['requestFullscreen'], never);
  // These would also scroll the real page around the hidden copy.
  stop(Element.prototype, ['scrollIntoView']);
  for (const name of ['scrollTo', 'scrollBy', 'scroll']) {
    watch(window, name);
    watch(Element.prototype, name);
  }
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (options) {
    focus.call(this, { ...options, preventScroll: true });
  };
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: () => Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')?.get?.call(document) as string,
    set: () => tell({ kind: 'stopped' }),
  });
  stop((globalThis as { CookieStore?: { prototype: object } }).CookieStore?.prototype, ['set', 'delete'], () => Promise.resolve());

  // Changes planned for the next drawing never arrive in a background tab, so planning one counts there.
  // In a visible tab only the press itself counts, as animations plan drawings all the time.
  let isPressing = false;
  addEventListener('click', () => {
    isPressing = true;
    setTimeout(() => { isPressing = false; }, 0);
  }, true);
  watch(window, 'requestAnimationFrame', () => document.hidden || isPressing);

  const crash = (message: string, file: string, line: number) =>
    tell({ kind: 'crash', error: { message: message.slice(0, 200), file, line } });
  addEventListener('error', (event) => {
    if (event instanceof ErrorEvent) crash(event.message, event.filename, event.lineno);
  });

  // Proof that the block works, without sending anything: this address is only text.
  const isBlocked = await fetch('data:,').then(() => false, () => true);
  if (isBlocked) document.documentElement.setAttribute(GUARD_MARK, GUARD_READY);
}

if (window !== top && document.documentElement.getAttribute(GUARD_MARK) === '') void guard();
