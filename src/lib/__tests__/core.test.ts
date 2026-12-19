import { describe, expect, it } from 'vitest';
import {
  createPasswordVerifier,
  decryptQrPayload,
  encryptQrPayload,
  verifyPassword,
} from '../crypto';
import { parseQuestionsFromText, SAMPLE_PASTE_TEXT } from '../parser';
import { buildExamVersions } from '../shuffle';
import { applyHomography, computeHomography, type Point2D } from '../omr/homography';
import { evaluateRectifiedBubbles } from '../omr/grader';
import { detectFiducialMarkers } from '../omr/markers';
import { DEFAULT_PRINT_CONFIG, type Exam, type QrPayload } from '../../types/exam';

function createSyntheticImage(width: number, height: number, fillWhite = true): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fillWhite) data.fill(255);
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

function drawRect(img: ImageData, x0: number, y0: number, w: number, h: number, gray: number) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = gray;
      img.data[i + 1] = gray;
      img.data[i + 2] = gray;
      img.data[i + 3] = 255;
    }
  }
}

function drawFiducial(img: ImageData, cx: number, cy: number, size: number) {
  const half = Math.round(size / 2);
  drawRect(img, cx - half, cy - half, size, size, 0); // outer black
  const mid = Math.round(size * 0.5);
  drawRect(img, cx - Math.round(mid / 2), cy - Math.round(mid / 2), mid, mid, 255); // middle white
  const dot = Math.max(4, Math.round(size * 0.22));
  drawRect(img, cx - Math.round(dot / 2), cy - Math.round(dot / 2), dot, dot, 0); // center black
}

function drawFilledCircle(img: ImageData, cx: number, cy: number, r: number, gray: number) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const i = (y * img.width + x) * 4;
        img.data[i] = gray;
        img.data[i + 1] = gray;
        img.data[i + 2] = gray;
        img.data[i + 3] = 255;
      }
    }
  }
}

describe('crypto', () => {
  it('verifies password hash accurately', async () => {
    const v = await createPasswordVerifier('teacher-2026');
    expect(await verifyPassword('teacher-2026', v)).toBe(true);
    expect(await verifyPassword('wrong', v)).toBe(false);
  });

  it('encrypts and decrypts QrPayload with AES-GCM and rejects wrong password', async () => {
    const payload: QrPayload = {
      v: 1,
      e: 'ex_1',
      ver: 'A',
      pg: 0,
      tp: 1,
      o: 'p',
      tot: 5,
      q: [{ n: 1, id: 'q1', t: 0, p: 2, c: 1, b: [[200, 300], [260, 300]], r: [15, 11] }],
    };

    const token = await encryptQrPayload(payload, 'secret-pin');
    expect(token.startsWith('SEG1:')).toBe(true);

    const decoded = await decryptQrPayload(token, 'secret-pin');
    expect(decoded).toEqual(payload);

    await expect(decryptQrPayload(token, 'bad-pin')).rejects.toThrow();
  });
});

describe('parser', () => {
  it('parses mixed Arabic, English, Python code blocks, and True/False', () => {
    const res = parseQuestionsFromText(SAMPLE_PASTE_TEXT);
    expect(res.questions.length).toBe(6);

    // Q1: Python MCQ with 2 points
    expect(res.questions[0].type).toBe('mcq');
    expect(res.questions[0].points).toBe(2);
    expect(res.questions[0].codeBlock).toContain('print(len(x) + x[0])');
    expect(res.questions[0].correctIndex).toBe(1);

    // Q2: 3 choices
    expect(res.questions[1].choices.length).toBe(3);
    expect(res.questions[1].correctIndex).toBe(1);

    // Q3: English MCQ
    expect(res.questions[2].labelStyle).toBe('en');
    expect(res.questions[2].correctIndex).toBe(1);

    // Q4: Auto-pinned because of "جميع ما سبق"
    expect(res.questions[3].pinChoices).toBe(true);
    expect(res.questions[3].correctIndex).toBe(3);

    // Q5 & Q6: True / False
    expect(res.questions[4].type).toBe('tf');
    expect(res.questions[4].correctIndex).toBe(1); // خطأ
    expect(res.questions[5].type).toBe('tf');
    expect(res.questions[5].correctIndex).toBe(0); // True
  });
});

describe('shuffle', () => {
  it('generates deterministic versions and preserves pinned choices', () => {
    const exam: Exam = {
      id: 'ex_test',
      title: 'Test',
      createdAt: 1,
      updatedAt: 1,
      printConfig: { ...DEFAULT_PRINT_CONFIG, versionCount: 3 },
      questions: [
        {
          id: 'q1',
          type: 'mcq',
          text: 'Pinned?',
          choices: [
            { id: 'c1', text: 'A' },
            { id: 'c2', text: 'B' },
            { id: 'c3', text: 'All of the above' },
          ],
          correctIndex: 2,
          points: 1,
          pinChoices: true,
        },
        {
          id: 'q2',
          type: 'mcq',
          text: 'Free?',
          choices: [
            { id: 'd1', text: '1' },
            { id: 'd2', text: '2' },
            { id: 'd3', text: '3' },
            { id: 'd4', text: '4' },
          ],
          correctIndex: 1,
          points: 1,
          pinChoices: false,
        },
      ],
    };

    const versions = buildExamVersions(exam);
    expect(versions.length).toBe(3);

    for (const ver of versions) {
      const q1 = ver.questions.find((q) => q.originalId === 'q1')!;
      expect(q1.choices[2].text).toBe('All of the above');
      expect(q1.correctIndex).toBe(2);

      const q2 = ver.questions.find((q) => q.originalId === 'q2')!;
      expect(q2.choices[q2.correctIndex].text).toBe('2');
    }
  });
});

describe('omr geometry & grading', () => {
  it('computes accurate 3x3 homography for skewed corners', () => {
    const src: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 50, y: 40 },
      { x: 450, y: 65 },
      { x: 470, y: 610 },
      { x: 25, y: 590 },
    ];
    const dst: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1414 },
      { x: 0, y: 1414 },
    ];
    const H = computeHomography(src, dst);
    expect(H).not.toBeNull();
    for (let i = 0; i < 4; i++) {
      const mapped = applyHomography(H!, src[i]);
      expect(Math.abs(mapped.x - dst[i].x)).toBeLessThan(0.5);
      expect(Math.abs(mapped.y - dst[i].y)).toBeLessThan(0.5);
    }
  });

  it('detects 4 synthetic square-in-square fiducial markers', () => {
    const img = createSyntheticImage(600, 800, true);
    const size = 44;
    drawFiducial(img, 50, 50, size);
    drawFiducial(img, 550, 50, size);
    drawFiducial(img, 550, 750, size);
    drawFiducial(img, 50, 750, size);

    const detected = detectFiducialMarkers(img);
    expect(detected).not.toBeNull();
    expect(Math.abs(detected![0].x - 50)).toBeLessThan(4);
    expect(Math.abs(detected![0].y - 50)).toBeLessThan(4);
    expect(Math.abs(detected![2].x - 550)).toBeLessThan(4);
    expect(Math.abs(detected![2].y - 750)).toBeLessThan(4);
  });

  it('grades correct, wrong, blank, and multi-filled bubbles accurately', () => {
    const W = 500;
    const H = 700;
    const img = createSyntheticImage(W, H, true);

    const payload: QrPayload = {
      v: 1,
      e: 'ex_syn',
      ver: 'A',
      pg: 0,
      tp: 1,
      o: 'p',
      tot: 4,
      q: [
        // Q1: correct (choice 1 filled, correct = 1)
        { n: 1, id: 'q1', t: 0, p: 1, c: 1, b: [[200, 200], [320, 200], [440, 200]], r: [24, 17] },
        // Q2: wrong (choice 0 filled, correct = 2)
        { n: 2, id: 'q2', t: 0, p: 1, c: 2, b: [[200, 350], [320, 350], [440, 350]], r: [24, 17] },
        // Q3: blank (none filled)
        { n: 3, id: 'q3', t: 1, p: 1, c: 0, b: [[200, 500], [320, 500]], r: [24, 17] },
        // Q4: multi (choices 0 & 1 filled)
        { n: 4, id: 'q4', t: 0, p: 1, c: 0, b: [[200, 650], [320, 650]], r: [24, 17] },
      ],
    };

    const fill = (nx: number, ny: number) => {
      drawFilledCircle(img, (nx / 1000) * W, (ny / 1000) * H, 11, 20);
    };

    fill(320, 200); // Q1 correct
    fill(200, 350); // Q2 wrong
    // Q3 blank
    fill(200, 650); // Q4 multi
    fill(320, 650);

    const results = evaluateRectifiedBubbles(img, payload);
    expect(results[0].status).toBe('correct');
    expect(results[0].earned).toBe(1);
    expect(results[1].status).toBe('wrong');
    expect(results[1].earned).toBe(0);
    expect(results[2].status).toBe('blank');
    expect(results[2].earned).toBe(0);
    expect(results[3].status).toBe('multi');
    expect(results[3].earned).toBe(0);
  });
});
