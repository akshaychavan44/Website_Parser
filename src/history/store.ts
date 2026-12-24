import type { Picture } from '../picture';
import type { Report } from '../types';
import { summarize, type SavedScan, type ScanSummary } from './scans';

// Kept in the extension's own database, which websites cannot open. Summaries are apart from the
// full reports and pictures, so the list of websites opens fast however much is saved.
const NAME = 'webaudit';
const SUMMARIES = 'summaries';
const REPORTS = 'reports';
const PICTURES = 'pictures';
const ALL = [SUMMARIES, REPORTS, PICTURES];
/** The oldest scans of a website make room for new ones. */
export const SCANS_KEPT = 50;

export type Pictures = Record<string, Picture>;

const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function use<T>(stores: string[], mode: IDBTransactionMode, work: (open: (name: string) => IDBObjectStore) => Promise<T>): Promise<T> {
  const opening = indexedDB.open(NAME, 1);
  opening.onupgradeneeded = () => {
    const database = opening.result;
    database.createObjectStore(SUMMARIES, { keyPath: 'id', autoIncrement: true }).createIndex('site', 'site');
    database.createObjectStore(REPORTS);
    database.createObjectStore(PICTURES);
  };
  const database = await answer(opening);
  try {
    const transaction = database.transaction(stores, mode);
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving was stopped'));
    });
    finished.catch(() => undefined); // Reported below, unless the work itself fails first.
    const result = await work((name) => transaction.objectStore(name));
    await finished;
    return result;
  } finally {
    database.close();
  }
}

async function removeIds(open: (name: string) => IDBObjectStore, ids: number[]): Promise<void> {
  await Promise.all(ids.flatMap((id) => ALL.map((name) => answer(open(name).delete(id)))));
}

async function add(open: (name: string) => IDBObjectStore, { report, savedAt }: SavedScan): Promise<number> {
  const summary = summarize(report, savedAt);
  const id = Number(await answer(open(SUMMARIES).add(summary)));
  await answer(open(REPORTS).add(report, id));
  const own = await answer<ScanSummary[]>(open(SUMMARIES).index('site').getAll(summary.site));
  const oldest = own.sort((a, b) => b.savedAt - a.savedAt || b.id - a.id).slice(SCANS_KEPT);
  await removeIds(open, oldest.map((scan) => scan.id));
  return id;
}

export const saveScan = (report: Report, savedAt = Date.now()): Promise<number> =>
  use(ALL, 'readwrite', (open) => add(open, { report, savedAt }));

/** Does nothing when the scan was deleted in the meantime. */
export const savePictures = (id: number, pictures: Pictures): Promise<void> =>
  use([SUMMARIES, PICTURES], 'readwrite', async (open) => {
    if (await answer(open(SUMMARIES).getKey(id))) await answer(open(PICTURES).put(pictures, id));
  });

export const listScans = (): Promise<ScanSummary[]> => use([SUMMARIES], 'readonly', (open) => answer(open(SUMMARIES).getAll()));

export const readReport = (id: number): Promise<Report | undefined> => use([REPORTS], 'readonly', (open) => answer(open(REPORTS).get(id)));

/** Older scans saved only the address of each picture. */
export const readPictures = async (id: number): Promise<Pictures> => {
  const saved = await use([PICTURES], 'readonly', (open) => answer<Record<string, Picture | string> | undefined>(open(PICTURES).get(id)));
  return Object.fromEntries(Object.entries(saved ?? {}).map(([problem, picture]) =>
    [problem, typeof picture === 'string' ? { image: picture } : picture]));
};

export const deleteScans = (ids: number[]): Promise<void> => use(ALL, 'readwrite', (open) => removeIds(open, ids));

export const allScans = (): Promise<SavedScan[]> => use([SUMMARIES, REPORTS], 'readonly', async (open) => {
  const summaries = await answer<ScanSummary[]>(open(SUMMARIES).getAll());
  return Promise.all(summaries.map(async ({ id, savedAt }) => ({ savedAt, report: await answer<Report>(open(REPORTS).get(id)) })));
});

/** Adds scans that are not here yet, all or none. Returns how many were new. */
export const restoreScans = (scans: SavedScan[]): Promise<number> => use(ALL, 'readwrite', async (open) => {
  const key = ({ savedAt, url }: { savedAt: number; url: string }) => `${savedAt} ${url}`;
  const known = new Set((await answer<ScanSummary[]>(open(SUMMARIES).getAll())).map(key));
  let added = 0;
  for (const scan of scans) {
    const own = key({ savedAt: scan.savedAt, url: scan.report.url });
    if (known.has(own)) continue;
    known.add(own);
    await add(open, scan);
    added += 1;
  }
  return added;
});
