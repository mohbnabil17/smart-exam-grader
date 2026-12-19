export type QuestionType = 'mcq' | 'tf';
export type OrientationSetting = 'auto' | 'portrait' | 'landscape';
export type ResolvedOrientation = 'portrait' | 'landscape';
export type FontSizeOption = 'sm' | 'md' | 'lg';
export type BubbleSizeOption = 'normal' | 'large';
export type ChoiceLabelStyle = 'ar' | 'en' | 'num';

export interface Choice {
  id: string;
  text: string;
  isCode?: boolean;
}

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  codeBlock?: string;
  choices: Choice[];
  correctIndex: number;
  points: number;
  pinChoices?: boolean;
  labelStyle?: ChoiceLabelStyle;
}

export interface SheetHeaderConfig {
  showTitle: boolean;
  title: string;
  showSubject: boolean;
  subject: string;
  showGrade: boolean;
  grade: string;
  showSchool: boolean;
  school: string;
  showTeacher: boolean;
  teacher: string;
  showStudentName: boolean;
  showClass: boolean;
  showDate: boolean;
  dateText: string;
  showScoreBox: boolean;
  showInstructions: boolean;
  instructionsText: string;
}

export interface PrintConfig {
  orientation: OrientationSetting;
  fontSize: FontSizeOption;
  bubbleSize: BubbleSizeOption;
  versionCount: number; // 1..4
  showPercentageAndGrade: boolean;
  header: SheetHeaderConfig;
}

export interface Exam {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  questions: Question[];
  printConfig: PrintConfig;
}

export interface VersionedQuestion {
  originalId: string;
  displayNumber: number;
  type: QuestionType;
  text: string;
  codeBlock?: string;
  choices: Choice[];
  correctIndex: number;
  points: number;
  labelStyle: ChoiceLabelStyle;
}

export interface ExamVersion {
  code: string; // 'A' | 'B' | 'C' | 'D'
  label: string; // 'نموذج أ' | ...
  questions: VersionedQuestion[];
}

export interface NormalizedBubble {
  /** Center X in 0..1000 relative to fiducial center rectangle */
  x: number;
  /** Center Y in 0..1000 relative to fiducial center rectangle */
  y: number;
  /** Radius X in 0..1000 relative to fiducial width */
  rx: number;
  /** Radius Y in 0..1000 relative to fiducial height */
  ry: number;
}

export interface QrQuestionMeta {
  /** Original question number (display number on sheet) */
  n: number;
  /** Original question ID (short index into exam.questions or id) */
  id: string;
  /** Question type: 0 = mcq, 1 = tf */
  t: 0 | 1;
  /** Points */
  p: number;
  /** Correct choice index */
  c: number;
  /** Bubble centers normalized to 0..1000 inside fiducial center box */
  b: [number, number][];
  /** Bubble radius normalized (rx, ry) in 0..1000 */
  r: [number, number];
}

export interface QrPayload {
  /** Format version */
  v: 1;
  /** Exam ID */
  e: string;
  /** Version label code (A/B/C/D) */
  ver: string;
  /** 0-based page index */
  pg: number;
  /** Total pages in this exam version */
  tp: number;
  /** Orientation: 'p' = portrait, 'l' = landscape */
  o: 'p' | 'l';
  /** Total exam points across all pages */
  tot: number;
  /** Questions placed on this page */
  q: QrQuestionMeta[];
}

export type GradedQuestionStatus = 'correct' | 'wrong' | 'blank' | 'multi';

export interface GradedQuestionResult {
  questionNumber: number;
  questionId: string;
  type: QuestionType;
  points: number;
  earned: number;
  correctIndex: number;
  selectedIndices: number[];
  /** Manual override index (-1 means blank, null means not overridden) */
  overrideIndex: number | null;
  status: GradedQuestionStatus;
  fillRatios: number[];
  bubbles: [number, number][];
  radius: [number, number];
}

export interface GradedPage {
  id: string;
  examId: string;
  version: string;
  pageIndex: number;
  totalPages: number;
  orientation: ResolvedOrientation;
  totalExamPoints: number;
  pageScore: number;
  pageMaxScore: number;
  results: GradedQuestionResult[];
  /** JPEG data URL of the perspective-warped image */
  warpedImageDataUrl?: string;
  scannedAt: number;
}

export interface StudentSubmission {
  id: string;
  examId: string;
  examTitle: string;
  studentName: string;
  version: string;
  totalPages: number;
  pages: Record<number, GradedPage>;
  score: number;
  maxScore: number;
  percentage: number;
  gradeLabel: string;
  createdAt: number;
  updatedAt: number;
  syncedToSheet?: boolean;
}

export interface SyncQueueItem {
  id: string;
  submissionId: string;
  payload: Record<string, string | number>;
  attempts: number;
  createdAt: number;
  lastError?: string;
}

export interface AppSettings {
  id: 'default';
  passwordVerifier?: string;
  sheetsWebhookUrl?: string;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  autoCaptureEnabled: boolean;
}

export const DEFAULT_HEADER: SheetHeaderConfig = {
  showTitle: true,
  title: 'اختبار قصير',
  showSubject: true,
  subject: 'البرمجة / الحاسب الآلي',
  showGrade: true,
  grade: 'الصف الرابع الابتدائي',
  showSchool: false,
  school: '',
  showTeacher: false,
  teacher: '',
  showStudentName: true,
  showClass: true,
  showDate: true,
  dateText: '',
  showScoreBox: true,
  showInstructions: true,
  instructionsText: 'ظلّل الدائرة بالكامل بقلم جاف أو رصاص غامق. اختر إجابة واحدة فقط لكل سؤال.',
};

export const DEFAULT_PRINT_CONFIG: PrintConfig = {
  orientation: 'auto',
  fontSize: 'md',
  bubbleSize: 'large',
  versionCount: 1,
  showPercentageAndGrade: true,
  header: DEFAULT_HEADER,
};

export const VERSION_CODES = ['A', 'B', 'C', 'D'] as const;
export const VERSION_LABELS: Record<string, string> = {
  A: 'نموذج أ',
  B: 'نموذج ب',
  C: 'نموذج ج',
  D: 'نموذج د',
};

export function getChoiceLabel(index: number, style: ChoiceLabelStyle = 'ar'): string {
  if (style === 'en') return ['A', 'B', 'C', 'D', 'E'][index] ?? String(index + 1);
  if (style === 'num') return String(index + 1);
  return ['أ', 'ب', 'ج', 'د', 'هـ'][index] ?? String(index + 1);
}
