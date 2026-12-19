import {
  VERSION_CODES,
  VERSION_LABELS,
  type ChoiceLabelStyle,
  type Exam,
  type ExamVersion,
  type VersionedQuestion,
} from '../types/exam';

/** Deterministic PRNG (Mulberry32) so re-printing version B/C yields identical layout */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shuffleWithSeed<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function defaultLabelStyle(text: string, fallback?: ChoiceLabelStyle): ChoiceLabelStyle {
  if (fallback) return fallback;
  return !/[\u0600-\u06FF]/.test(text) && /[a-zA-Z]/.test(text) ? 'en' : 'ar';
}

export function buildExamVersions(exam: Exam): ExamVersion[] {
  const count = Math.max(1, Math.min(4, exam.printConfig.versionCount || 1));
  const versions: ExamVersion[] = [];

  for (let v = 0; v < count; v++) {
    const code = VERSION_CODES[v] ?? String.fromCharCode(65 + v);
    const label = VERSION_LABELS[code] ?? `نموذج ${code}`;

    // Version A always preserves original order
    const rng = mulberry32(hashString(`${exam.id}::${code}`));

    // Keep MCQ and True/False grouped neatly (MCQ first, then T/F)
    const mcqOrig = exam.questions.filter((q) => q.type === 'mcq');
    const tfOrig = exam.questions.filter((q) => q.type === 'tf');

    const mcqs = v === 0 ? mcqOrig : shuffleWithSeed(mcqOrig, rng);
    const tfs = v === 0 ? tfOrig : shuffleWithSeed(tfOrig, rng);

    const ordered = [...mcqs, ...tfs];

    const versionedQuestions: VersionedQuestion[] = ordered.map((q, idx) => {
      let choices = q.choices;
      let correctIndex = q.correctIndex;

      if (v > 0 && q.type === 'mcq' && !q.pinChoices && q.choices.length > 1) {
        const indexed = q.choices.map((c, ci) => ({ c, ci }));
        const shuffled = shuffleWithSeed(indexed, rng);
        choices = shuffled.map((x) => x.c);
        correctIndex = shuffled.findIndex((x) => x.ci === q.correctIndex);
      }

      return {
        originalId: q.id,
        displayNumber: idx + 1,
        type: q.type,
        text: q.text,
        codeBlock: q.codeBlock,
        choices,
        correctIndex,
        points: q.points,
        labelStyle: defaultLabelStyle(q.text, q.labelStyle),
      };
    });

    versions.push({ code, label, questions: versionedQuestions });
  }

  return versions;
}

export function getTotalExamPoints(exam: Exam): number {
  return exam.questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
}
