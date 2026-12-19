import type { AppSettings, Exam, StudentSubmission, SyncQueueItem } from '../types/exam';

const DB_NAME = 'smart_exam_grader_db';
const DB_VERSION = 1;

const STORES = {
  exams: 'exams',
  submissions: 'submissions',
  settings: 'settings',
  syncQueue: 'syncQueue',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.exams)) {
        db.createObjectStore(STORES.exams, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.submissions)) {
        const store = db.createObjectStore(STORES.submissions, { keyPath: 'id' });
        store.createIndex('examId', 'examId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.syncQueue)) {
        db.createObjectStore(STORES.syncQueue, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllExams(): Promise<Exam[]> {
  const db = await openDb();
  const tx = db.transaction(STORES.exams, 'readonly');
  const rows = await reqPromise(tx.objectStore(STORES.exams).getAll() as IDBRequest<Exam[]>);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getExamById(id: string): Promise<Exam | undefined> {
  const db = await openDb();
  const tx = db.transaction(STORES.exams, 'readonly');
  return reqPromise(tx.objectStore(STORES.exams).get(id) as IDBRequest<Exam | undefined>);
}

export async function saveExam(exam: Exam): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.exams, 'readwrite');
  tx.objectStore(STORES.exams).put(exam);
  await txDone(tx);
}

export async function deleteExam(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORES.exams, STORES.submissions], 'readwrite');
  tx.objectStore(STORES.exams).delete(id);
  const subStore = tx.objectStore(STORES.submissions);
  const idx = subStore.index('examId');
  const keysReq = idx.getAllKeys(id);
  const keys = await reqPromise(keysReq);
  for (const k of keys) {
    subStore.delete(k);
  }
  await txDone(tx);
}

export async function getAllSubmissions(): Promise<StudentSubmission[]> {
  const db = await openDb();
  const tx = db.transaction(STORES.submissions, 'readonly');
  const rows = await reqPromise(
    tx.objectStore(STORES.submissions).getAll() as IDBRequest<StudentSubmission[]>,
  );
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getSubmissionsByExam(examId: string): Promise<StudentSubmission[]> {
  const db = await openDb();
  const tx = db.transaction(STORES.submissions, 'readonly');
  const idx = tx.objectStore(STORES.submissions).index('examId');
  const rows = await reqPromise(idx.getAll(examId) as IDBRequest<StudentSubmission[]>);
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveSubmission(sub: StudentSubmission): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.submissions, 'readwrite');
  tx.objectStore(STORES.submissions).put(sub);
  await txDone(tx);
}

export async function deleteSubmission(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.submissions, 'readwrite');
  tx.objectStore(STORES.submissions).delete(id);
  await txDone(tx);
}

export async function getSettings(): Promise<AppSettings> {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, 'readonly');
  const found = await reqPromise(
    tx.objectStore(STORES.settings).get('default') as IDBRequest<AppSettings | undefined>,
  );
  return (
    found ?? {
      id: 'default',
      soundEnabled: true,
      vibrateEnabled: true,
      autoCaptureEnabled: true,
    }
  );
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, 'readwrite');
  tx.objectStore(STORES.settings).put({ ...settings, id: 'default' });
  await txDone(tx);
}

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await openDb();
  const tx = db.transaction(STORES.syncQueue, 'readonly');
  return reqPromise(tx.objectStore(STORES.syncQueue).getAll() as IDBRequest<SyncQueueItem[]>);
}

export async function addSyncQueueItem(item: SyncQueueItem): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.syncQueue, 'readwrite');
  tx.objectStore(STORES.syncQueue).put(item);
  await txDone(tx);
}

export async function removeSyncQueueItem(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.syncQueue, 'readwrite');
  tx.objectStore(STORES.syncQueue).delete(id);
  await txDone(tx);
}

export interface BackupData {
  app: 'smart-exam-grader';
  version: 1;
  exportedAt: number;
  exams: Exam[];
  submissions: StudentSubmission[];
  settings: Partial<AppSettings>;
}

export async function exportFullBackup(): Promise<BackupData> {
  const [exams, submissions, settings] = await Promise.all([
    getAllExams(),
    getAllSubmissions(),
    getSettings(),
  ]);
  return {
    app: 'smart-exam-grader',
    version: 1,
    exportedAt: Date.now(),
    exams,
    submissions,
    settings,
  };
}

export async function importFullBackup(data: BackupData): Promise<{ exams: number; submissions: number }> {
  if (data.app !== 'smart-exam-grader' || !Array.isArray(data.exams)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح.');
  }
  const db = await openDb();
  const tx = db.transaction([STORES.exams, STORES.submissions, STORES.settings], 'readwrite');
  const examStore = tx.objectStore(STORES.exams);
  const subStore = tx.objectStore(STORES.submissions);
  for (const exam of data.exams) examStore.put(exam);
  for (const sub of data.submissions ?? []) subStore.put(sub);
  if (data.settings) {
    const existing = await getSettings();
    tx.objectStore(STORES.settings).put({
      ...existing,
      ...data.settings,
      id: 'default',
    });
  }
  await txDone(tx);
  return { exams: data.exams.length, submissions: (data.submissions ?? []).length };
}
