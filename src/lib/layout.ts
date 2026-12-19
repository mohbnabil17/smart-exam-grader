import type {
  ExamVersion,
  FontSizeOption,
  PrintConfig,
  ResolvedOrientation,
  VersionedQuestion,
} from '../types/exam';

export interface PaginatedSheet {
  pageIndex: number;
  totalPages: number;
  orientation: ResolvedOrientation;
  mcqQuestions: VersionedQuestion[];
  tfQuestions: VersionedQuestion[];
  showHeader: boolean;
}

export interface OrientationRecommendation {
  recommended: ResolvedOrientation;
  reason: string;
  portraitPages: number;
  landscapePages: number;
}

function estimateQuestionUnits(q: VersionedQuestion, fontSize: FontSizeOption): number {
  const fontMult = fontSize === 'sm' ? 0.85 : fontSize === 'lg' ? 1.22 : 1.0;
  let units = 1.15;
  // Extra lines for long question text
  units += Math.floor(q.text.length / 75) * 0.45;
  // Code block lines
  if (q.codeBlock) {
    const codeLines = q.codeBlock.split('\n').length;
    units += 0.6 + codeLines * 0.48;
  }
  // T/F table rows are very compact
  if (q.type === 'tf') {
    units = 0.82 + Math.floor(q.text.length / 90) * 0.35 + (q.codeBlock ? q.codeBlock.split('\n').length * 0.45 : 0);
  }
  return units * fontMult;
}

function estimateHeaderUnits(config: PrintConfig): number {
  const h = config.header;
  let units = 0;
  if (h.showTitle || h.showSubject || h.showGrade || h.showSchool || h.showTeacher || h.showScoreBox) {
    units += 2.3;
  }
  if (h.showStudentName || h.showClass || h.showDate) {
    units += 1.0;
  }
  if (h.showInstructions) {
    units += 0.7;
  }
  return units;
}

function paginateForOrientation(
  version: ExamVersion,
  config: PrintConfig,
  orientation: ResolvedOrientation,
): PaginatedSheet[] {
  // Capacity calibrated conservatively to ensure zero clipping on A4 with fiducials + QR
  const baseCapacity = orientation === 'portrait' ? 19.5 : 15.0;
  const headerUnits = estimateHeaderUnits(config);
  const mcqs = version.questions.filter((q) => q.type === 'mcq');
  const tfs = version.questions.filter((q) => q.type === 'tf');

  const pages: PaginatedSheet[] = [];
  let currentMcq: VersionedQuestion[] = [];
  let currentTf: VersionedQuestion[] = [];
  let used = headerUnits;
  let isFirst = true;

  const flush = () => {
    pages.push({
      pageIndex: pages.length,
      totalPages: 0,
      orientation,
      mcqQuestions: currentMcq,
      tfQuestions: currentTf,
      showHeader: isFirst,
    });
    currentMcq = [];
    currentTf = [];
    used = 1.6; // compact continuation header + QR clearance
    isFirst = false;
  };

  // Place MCQ questions
  for (const q of mcqs) {
    const cost = estimateQuestionUnits(q, config.fontSize);
    if (currentMcq.length > 0 && used + cost > baseCapacity) {
      flush();
    }
    currentMcq.push(q);
    used += cost;
  }

  // Place True/False questions in compact table section
  if (tfs.length > 0) {
    // Section header cost
    if (currentMcq.length > 0 && used + 1.9 > baseCapacity) {
      flush();
    }
    used += 1.0;
    for (const q of tfs) {
      const cost = estimateQuestionUnits(q, config.fontSize);
      if ((currentMcq.length > 0 || currentTf.length > 0) && used + cost > baseCapacity) {
        flush();
        used += 0.9;
      }
      currentTf.push(q);
      used += cost;
    }
  }

  if (currentMcq.length > 0 || currentTf.length > 0 || pages.length === 0) {
    flush();
  }

  const total = pages.length;
  return pages.map((p) => ({ ...p, totalPages: total }));
}

export function recommendOrientation(version: ExamVersion, config: PrintConfig): OrientationRecommendation {
  const portrait = paginateForOrientation(version, config, 'portrait');
  const landscape = paginateForOrientation(version, config, 'landscape');

  const hasWideCode = version.questions.some(
    (q) => q.codeBlock && q.codeBlock.split('\n').some((line) => line.length > 48),
  );
  const hasManyChoices = version.questions.some((q) => q.type === 'mcq' && q.choices.length >= 5);

  if (landscape.length < portrait.length) {
    return {
      recommended: 'landscape',
      reason: `الاتجاه الأفقي يوفر الورق (${landscape.length} صفحة بدلاً من ${portrait.length}).`,
      portraitPages: portrait.length,
      landscapePages: landscape.length,
    };
  }

  if (hasWideCode) {
    return {
      recommended: 'landscape',
      reason: 'يوجد أسطر كود طويلة — الاتجاه الأفقي يمنح مساحة عرض أوضح للكود والدوائر.',
      portraitPages: portrait.length,
      landscapePages: landscape.length,
    };
  }

  if (hasManyChoices) {
    return {
      recommended: 'landscape',
      reason: 'بعض الأسئلة بها 5 اختيارات — الاتجاه الأفقي يرتّبها براحة أكبر.',
      portraitPages: portrait.length,
      landscapePages: landscape.length,
    };
  }

  return {
    recommended: 'portrait',
    reason:
      portrait.length === 1
        ? 'الاتجاه العمودي مثالي ويستوعب جميع الأسئلة في صفحة واحدة A4.'
        : `الاتجاه العمودي مناسب وأكثر ترتيباً (${portrait.length} صفحة).`,
    portraitPages: portrait.length,
    landscapePages: landscape.length,
  };
}

export function paginateExamVersion(
  version: ExamVersion,
  config: PrintConfig,
): { sheets: PaginatedSheet[]; recommendation: OrientationRecommendation } {
  const recommendation = recommendOrientation(version, config);
  const resolved: ResolvedOrientation =
    config.orientation === 'auto' ? recommendation.recommended : config.orientation;
  const sheets = paginateForOrientation(version, config, resolved);
  return { sheets, recommendation };
}
