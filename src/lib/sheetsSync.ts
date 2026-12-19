import type { StudentSubmission } from '../types/exam';
import { VERSION_LABELS } from '../types/exam';
import { addSyncQueueItem, getSettings, getSyncQueue, removeSyncQueueItem, saveSubmission } from './db';

export const GOOGLE_APPS_SCRIPT_SNIPPET = `function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    var data = JSON.parse(e.postData.contents);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        'تاريخ التصحيح', 'الامتحان', 'اسم الطالب', 'النموذج',
        'الدرجة', 'الإجمالي', 'النسبة المئوية', 'التقدير', 'الصفحات'
      ]);
    }
    sheet.appendRow([
      data.date, data.examTitle, data.studentName, data.version,
      data.score, data.maxScore, data.percentage + '%', data.gradeLabel, data.pages
    ]);
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

function buildRowPayload(sub: StudentSubmission): Record<string, string | number> {
  return {
    submissionId: sub.id,
    date: new Date(sub.updatedAt).toLocaleString('ar-EG'),
    examTitle: sub.examTitle,
    studentName: sub.studentName || 'طالب بدون اسم',
    version: VERSION_LABELS[sub.version] ?? sub.version,
    score: sub.score,
    maxScore: sub.maxScore,
    percentage: sub.percentage,
    gradeLabel: sub.gradeLabel,
    pages: `${Object.keys(sub.pages).length}/${sub.totalPages}`,
  };
}

async function postToAppsScript(url: string, payload: Record<string, string | number>): Promise<void> {
  // Using text/plain avoids CORS preflight issues with Google Apps Script Web Apps
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
}

export async function syncSubmissionToSheets(sub: StudentSubmission): Promise<'synced' | 'queued' | 'disabled'> {
  const settings = await getSettings();
  const url = settings.sheetsWebhookUrl?.trim();
  if (!url) return 'disabled';

  const payload = buildRowPayload(sub);

  if (!navigator.onLine) {
    await addSyncQueueItem({
      id: `sync_${sub.id}`,
      submissionId: sub.id,
      payload,
      attempts: 0,
      createdAt: Date.now(),
    });
    return 'queued';
  }

  try {
    await postToAppsScript(url, payload);
    await saveSubmission({ ...sub, syncedToSheet: true });
    await removeSyncQueueItem(`sync_${sub.id}`);
    return 'synced';
  } catch (err) {
    await addSyncQueueItem({
      id: `sync_${sub.id}`,
      submissionId: sub.id,
      payload,
      attempts: 1,
      createdAt: Date.now(),
      lastError: err instanceof Error ? err.message : String(err),
    });
    return 'queued';
  }
}

export async function flushSyncQueue(): Promise<{ sent: number; remaining: number }> {
  const settings = await getSettings();
  const url = settings.sheetsWebhookUrl?.trim();
  if (!url || !navigator.onLine) {
    const queue = await getSyncQueue();
    return { sent: 0, remaining: queue.length };
  }

  const queue = await getSyncQueue();
  let sent = 0;
  for (const item of queue) {
    try {
      await postToAppsScript(url, item.payload);
      await removeSyncQueueItem(item.id);
      sent += 1;
    } catch {
      // Keep item in queue for next retry
    }
  }
  const after = await getSyncQueue();
  return { sent, remaining: after.length };
}
