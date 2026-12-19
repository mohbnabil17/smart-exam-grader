import type { Choice, ChoiceLabelStyle, Question } from '../types/exam';

function uid(prefix = 'q'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

const AR_LETTER_MAP: Record<string, number> = {
  أ: 0,
  ا: 0,
  إ: 0,
  آ: 0,
  ب: 1,
  ج: 2,
  د: 3,
  ه: 4,
  هـ: 4,
};

const EN_LETTER_MAP: Record<string, number> = {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
};

function looksLikeCode(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^`[^`]+`$/.test(trimmed)) return true;
  if (/[()[\]{}=;<>]/.test(trimmed) && !/[\u0600-\u06FF]/.test(trimmed)) return true;
  if (/^(True|False|None|int|str|float|list|dict|print|def|return|for|while|if|elif|else)\b/.test(trimmed)) {
    return true;
  }
  return false;
}

function detectLabelStyle(rawLabels: string[], questionText: string): ChoiceLabelStyle {
  if (rawLabels.some((l) => /^[a-e]$/i.test(l))) return 'en';
  if (rawLabels.some((l) => /^[1-5]$/.test(l))) return 'num';
  if (!/[\u0600-\u06FF]/.test(questionText) && /[a-zA-Z]/.test(questionText)) return 'en';
  return 'ar';
}

function parseAnswerIndex(answerToken: string): number | null {
  const clean = answerToken.trim().replace(/[()[\].،:]/g, '');
  if (!clean) return null;
  if (/^(صح|صحيح|true|t|✓|✔)$/i.test(clean)) return 0;
  if (/^(خطأ|غلط|false|f|✗|×)$/i.test(clean)) return 1;
  if (clean in AR_LETTER_MAP) return AR_LETTER_MAP[clean];
  const lower = clean.toLowerCase();
  if (lower in EN_LETTER_MAP) return EN_LETTER_MAP[lower];
  const num = Number(clean);
  if (Number.isInteger(num) && num >= 1 && num <= 5) return num - 1;
  return null;
}

export interface ParseResult {
  questions: Question[];
  warnings: string[];
}

/**
 * Flexible parser for pasted exam questions supporting:
 * - Arabic, English, and numbers
 * - Fenced code blocks (```python ... ```)
 * - Numbered questions (1. / 1- / Q1: / س1:)
 * - Choices (أ) / A) / 1) / -) with optional `*` or `✓` marking the correct answer
 * - Trailing `الإجابة: ب` or `Answer: B` lines
 * - True / False questions (صح/غلط or True/False)
 * - Optional points like `[2]` or `(درجتان)` at end of question line
 */
export function parseQuestionsFromText(rawText: string): ParseResult {
  const warnings: string[] = [];
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return { questions: [], warnings: ['لا يوجد نص لتحليله.'] };

  // Extract fenced code blocks first so internal blank lines/numbering don't split questions
  const codeBlocks: string[] = [];
  const masked = normalized.replace(/```(?:[a-zA-Z0-9_+-]*)?\n([\s\S]*?)```/g, (_m, code: string) => {
    const idx = codeBlocks.length;
    codeBlocks.push(code.replace(/\n$/, ''));
    return `__CODE_BLOCK_${idx}__`;
  });

  // Split by blank lines first; if only 1 chunk with multiple numbered questions, split by question headers
  let chunks = masked
    .split(/\n\s*\n+/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (chunks.length === 1) {
    const lines = chunks[0].split('\n');
    const grouped: string[] = [];
    let current: string[] = [];
    const qStartRe = /^(?:س\s*\d+|Q\s*\d+|\d+)\s*[.):\-–]\s+/i;
    for (const line of lines) {
      if (qStartRe.test(line.trim()) && current.length > 0 && current.some((l) => /^(\s*[-•*]|\s*[أابجدهـa-eA-E]\s*[).\-])/.test(l))) {
        grouped.push(current.join('\n'));
        current = [line];
      } else {
        current.push(line);
      }
    }
    if (current.length > 0) grouped.push(current.join('\n'));
    chunks = grouped;
  }

  const questions: Question[] = [];

  for (let idx = 0; idx < chunks.length; idx++) {
    const chunk = chunks[idx];
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    let questionLines: string[] = [];
    let codeBlock: string | undefined;
    const rawChoices: { label: string; text: string; marked: boolean }[] = [];
    let explicitAnswer: string | null = null;
    let points = 1;
    let pinChoices = false;

    const choiceLineRe = /^(?:([*✓✔])\s*)?(?:([أابجدهـa-eA-E1-5])\s*[).\-–:]\s*|[-•]\s+)(.+)$/;
    const answerLineRe = /^(?:الإجابة|الاجابة|الجواب|Answer|Ans)\s*[:\-–]\s*(.+)$/i;
    const qPrefixRe = /^(?:س\s*\d+|Q\s*\d+|\d+)\s*[.):\-–]\s*/i;

    for (const line of lines) {
      const codeMatch = line.match(/^__CODE_BLOCK_(\d+)__$/);
      if (codeMatch) {
        const blockIdx = Number(codeMatch[1]);
        codeBlock = codeBlock ? `${codeBlock}\n${codeBlocks[blockIdx]}` : codeBlocks[blockIdx];
        continue;
      }

      const ansMatch = line.match(answerLineRe);
      if (ansMatch) {
        explicitAnswer = ansMatch[1].trim();
        continue;
      }

      const cMatch = line.match(choiceLineRe);
      if (cMatch && questionLines.length > 0) {
        let marked = Boolean(cMatch[1]);
        const label = cMatch[2] ?? '';
        let text = cMatch[3].trim();
        if (/\s*([*✓✔])$/.test(text)) {
          marked = true;
          text = text.replace(/\s*([*✓✔])$/, '').trim();
        }
        rawChoices.push({ label, text, marked });
        continue;
      }

      if (questionLines.length === 0) {
        questionLines.push(line.replace(qPrefixRe, '').trim());
      } else if (rawChoices.length === 0) {
        // Handle inline code token embedded inside a line
        const restoredLine = line.replace(/__CODE_BLOCK_(\d+)__/g, (_m, n: string) => {
          codeBlock = codeBlock ? `${codeBlock}\n${codeBlocks[Number(n)]}` : codeBlocks[Number(n)];
          return '';
        }).trim();
        if (restoredLine) questionLines.push(restoredLine);
      }
    }

    let questionText = questionLines.join(' ').trim();
    // Restore inline code block if it appeared inside the first line
    questionText = questionText.replace(/__CODE_BLOCK_(\d+)__/g, (_m, n: string) => {
      codeBlock = codeBlock ? `${codeBlock}\n${codeBlocks[Number(n)]}` : codeBlocks[Number(n)];
      return '';
    }).trim();

    // Extract optional points marker e.g. [2] or (2 درجة)
    const ptsMatch = questionText.match(/\[\s*(\d+(?:\.\d+)?)\s*\]|\(\s*(\d+(?:\.\d+)?)\s*(?:درجة|درجات|pt|pts)?\s*\)$/i);
    if (ptsMatch) {
      const parsedPts = Number(ptsMatch[1] ?? ptsMatch[2]);
      if (parsedPts > 0) {
        points = parsedPts;
        questionText = questionText.replace(ptsMatch[0], '').trim();
      }
    }

    if (!questionText && !codeBlock) continue;

    // Determine True/False vs MCQ
    const isTfQuestion =
      rawChoices.length === 0 ||
      (rawChoices.length === 2 &&
        rawChoices.every((c) => /^(صح|صحيح|خطأ|غلط|true|false)$/i.test(c.text.trim())));

    if (isTfQuestion) {
      const isEnglish = !/[\u0600-\u06FF]/.test(questionText) && /[a-zA-Z]/.test(questionText);
      const tfChoices: Choice[] = isEnglish
        ? [
            { id: uid('c'), text: 'True' },
            { id: uid('c'), text: 'False' },
          ]
        : [
            { id: uid('c'), text: 'صح' },
            { id: uid('c'), text: 'خطأ' },
          ];
      let correctIndex = 0;
      const markedIdx = rawChoices.findIndex((c) => c.marked);
      if (markedIdx >= 0) {
        correctIndex = markedIdx;
      } else if (explicitAnswer) {
        const parsed = parseAnswerIndex(explicitAnswer);
        if (parsed !== null && parsed <= 1) correctIndex = parsed;
      } else {
        warnings.push(`السؤال ${idx + 1} (صح/غلط): لم تُحدد الإجابة الصحيحة، تم اختيار "${tfChoices[0].text}" افتراضياً.`);
      }

      questions.push({
        id: uid('q'),
        type: 'tf',
        text: questionText,
        codeBlock,
        choices: tfChoices,
        correctIndex,
        points,
        pinChoices: true,
        labelStyle: isEnglish ? 'en' : 'ar',
      });
      continue;
    }

    // MCQ with 2..5 choices
    const trimmedChoices = rawChoices.slice(0, 5);
    if (rawChoices.length > 5) {
      warnings.push(`السؤال ${idx + 1}: يحتوي على أكثر من 5 اختيارات، تم أخذ أول 5 فقط.`);
    }

    const choices: Choice[] = trimmedChoices.map((c) => {
      const clean = c.text.replace(/^`([^`]+)`$/, '$1');
      return {
        id: uid('c'),
        text: clean,
        isCode: looksLikeCode(c.text),
      };
    });

    if (choices.some((c) => /(جميع ما سبق|كل ما سبق|لا شيء مما سبق|all of the above|none of the above)/i.test(c.text))) {
      pinChoices = true;
    }

    let correctIndex = trimmedChoices.findIndex((c) => c.marked);
    if (correctIndex < 0 && explicitAnswer) {
      const parsed = parseAnswerIndex(explicitAnswer);
      if (parsed !== null && parsed < choices.length) {
        correctIndex = parsed;
      }
    }
    if (correctIndex < 0) {
      correctIndex = 0;
      warnings.push(`السؤال ${idx + 1}: لم تُحدد الإجابة الصحيحة، تم اختيار الأول افتراضياً.`);
    }

    questions.push({
      id: uid('q'),
      type: 'mcq',
      text: questionText,
      codeBlock,
      choices,
      correctIndex,
      points,
      pinChoices,
      labelStyle: detectLabelStyle(
        trimmedChoices.map((c) => c.label),
        questionText,
      ),
    });
  }

  return { questions, warnings };
}

export const SAMPLE_PASTE_TEXT = `1. ما ناتج تنفيذ الكود التالي في بايثون؟ [2]
\`\`\`python
x = [1, 2, 3]
print(len(x) + x[0])
\`\`\`
أ) 3
ب) 4 *
ج) 5
د) 6

2. أي دالة تُستخدم لطباعة النصوص على الشاشة؟
أ) input()
ب) print() *
ج) len()

3. Choose the correct output of \`3 ** 2\`:
A) 6
B) 9 *
C) 8
D) 12

4. أي من التالي يُعتبر نوع بيانات في بايثون؟
أ) int
ب) str
ج) list
د) جميع ما سبق *

5. المتغير في بايثون يجب أن يبدأ برقم.
الإجابة: خطأ

6. In Python, lists are mutable.
Answer: True`;
