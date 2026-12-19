import { VERSION_LABELS, type Exam, type GradedPage, type StudentSubmission } from '../types/exam';

export function getGradeLabel(percentage: number): string {
  if (percentage >= 90) return 'ممتاز';
  if (percentage >= 80) return 'جيد جداً';
  if (percentage >= 70) return 'جيد';
  if (percentage >= 60) return 'مقبول';
  return 'يحتاج مراجعة';
}

export function recalculateSubmission(sub: StudentSubmission): StudentSubmission {
  const pages = Object.values(sub.pages);
  let score = 0;
  let maxScore = 0;
  for (const p of pages) {
    let pageScore = 0;
    let pageMax = 0;
    for (const r of p.results) {
      pageMax += r.points;
      pageScore += r.earned;
    }
    p.pageScore = round2(pageScore);
    p.pageMaxScore = round2(pageMax);
    score += pageScore;
    maxScore += pageMax;
  }
  const roundedScore = round2(score);
  const roundedMax = round2(maxScore || pages[0]?.totalExamPoints || 0);
  const percentage = roundedMax > 0 ? Math.round((roundedScore / roundedMax) * 1000) / 10 : 0;
  return {
    ...sub,
    score: roundedScore,
    maxScore: roundedMax,
    percentage,
    gradeLabel: getGradeLabel(percentage),
    updatedAt: Date.now(),
  };
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function csvEscape(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSubmissionsCsv(exam: Exam, submissions: StudentSubmission[]): string {
  const header = [
    'م',
    'اسم الطالب',
    'النموذج',
    'الدرجة',
    'إجمالي الدرجات',
    'الكسر',
    'النسبة المئوية',
    'التقدير',
    'عدد الصفحات المصححة',
    'تاريخ التصحيح',
  ];

  // Add per-question columns by original question index
  const qHeaders = exam.questions.map((_q, i) => `س${i + 1}`);
  const rows: string[][] = [[...header, ...qHeaders]];

  submissions.forEach((sub, idx) => {
    const allResults = Object.values(sub.pages).flatMap((p) => p.results);
    const byId = new Map(allResults.map((r) => [r.questionId, r]));

    const qCols = exam.questions.map((q) => {
      const r = byId.get(q.id);
      if (!r) return '';
      if (r.status === 'correct') return String(r.earned);
      if (r.status === 'blank') return 'فارغ (0)';
      if (r.status === 'multi') return 'إجابتان (0)';
      return '0';
    });

    rows.push([
      String(idx + 1),
      sub.studentName || `طالب ${idx + 1}`,
      VERSION_LABELS[sub.version] ?? sub.version,
      String(sub.score),
      String(sub.maxScore),
      `${sub.score}/${sub.maxScore}`,
      `${sub.percentage}%`,
      sub.gradeLabel,
      `${Object.keys(sub.pages).length}/${sub.totalPages}`,
      new Date(sub.updatedAt).toLocaleString('ar-EG'),
      ...qCols,
    ]);
  });

  // UTF-8 BOM ensures Excel opens Arabic correctly
  return '\uFEFF' + rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface QuestionStat {
  questionId: string;
  label: string;
  text: string;
  wrongCount: number;
  blankCount: number;
  multiCount: number;
  totalAttempts: number;
  errorRate: number;
}

export function computeQuestionStats(exam: Exam, submissions: StudentSubmission[]): QuestionStat[] {
  const map = new Map<string, QuestionStat>();
  exam.questions.forEach((q, idx) => {
    map.set(q.id, {
      questionId: q.id,
      label: `س${idx + 1}`,
      text: q.text || (q.codeBlock ? 'سؤال برمجي' : ''),
      wrongCount: 0,
      blankCount: 0,
      multiCount: 0,
      totalAttempts: 0,
      errorRate: 0,
    });
  });

  for (const sub of submissions) {
    const pages: GradedPage[] = Object.values(sub.pages);
    for (const p of pages) {
      for (const r of p.results) {
        const stat = map.get(r.questionId);
        if (!stat) continue;
        stat.totalAttempts += 1;
        if (r.status === 'wrong') stat.wrongCount += 1;
        else if (r.status === 'blank') stat.blankCount += 1;
        else if (r.status === 'multi') stat.multiCount += 1;
      }
    }
  }

  const list = Array.from(map.values()).map((s) => {
    const errors = s.wrongCount + s.blankCount + s.multiCount;
    return {
      ...s,
      errorRate: s.totalAttempts > 0 ? Math.round((errors / s.totalAttempts) * 100) : 0,
    };
  });

  return list.sort((a, b) => b.errorRate - a.errorRate);
}
