// Runs inside pages opened by a whole website scan, before the page's own code, and notes its errors.
import { READ_ERRORS, SEND_ERRORS, type PageError } from './types';

const MAX_ERRORS = 20;
const errors: PageError[] = [];

function note(message: string, file: string, line: number): void {
  if (errors.length < MAX_ERRORS) errors.push({ message: message.slice(0, 200), file, line });
}

addEventListener('error', (event) => {
  if (event instanceof ErrorEvent) note(event.message, event.filename, event.lineno);
});

addEventListener('unhandledrejection', (event) => {
  const reason: unknown = event.reason;
  if (!(reason instanceof Error)) return;
  const [, file = '', line = '0'] = /((?:https?|chrome-extension):\/\/[^\s)]+?):(\d+):\d+/.exec(reason.stack ?? '') ?? [];
  note(`${reason.name}: ${reason.message}`, file, Number(line));
});

addEventListener(READ_ERRORS, () => {
  dispatchEvent(new CustomEvent(SEND_ERRORS, { detail: JSON.stringify(errors) }));
});
