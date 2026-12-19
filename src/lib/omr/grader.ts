import jsQR from 'jsqr';
import type { GradedPage, GradedQuestionResult, GradedQuestionStatus, QrPayload } from '../../types/exam';
import { decryptQrPayload } from '../crypto';
import { round2 } from '../export';
import { warpPerspective, type Point2D } from './homography';
import { detectFiducialMarkers, toGrayscale } from './markers';

export interface GradeSheetOptions {
  imageData: ImageData;
  password: string;
  /** Optional pre-detected corners to avoid redundant work in live camera loop */
  corners?: [Point2D, Point2D, Point2D, Point2D];
  includeWarpedPreview?: boolean;
}

export interface GradeSheetResult {
  page: GradedPage;
  corners: [Point2D, Point2D, Point2D, Point2D];
  payload: QrPayload;
}

/**
 * Measures average darkness (0 = pure white, 1 = pure black) inside an ellipse
 * centered at normalized coordinates (nx, ny) with radius (nrx, nry) in 0..1000 space.
 * Samples only the inner 68% radius to exclude the printed circle outline.
 */
function measureBubbleFill(
  gray: Uint8Array,
  width: number,
  height: number,
  nx: number,
  ny: number,
  nrx: number,
  nry: number,
): number {
  const cx = (nx / 1000) * width;
  const cy = (ny / 1000) * height;
  const rx = Math.max(2, (nrx / 1000) * width * 0.68);
  const ry = Math.max(2, (nry / 1000) * height * 0.68);

  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(width - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(height - 1, Math.ceil(cy + ry));

  let sumDark = 0;
  let count = 0;

  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    const rowOff = y * width;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      if (dx * dx + dy * dy <= 1) {
        sumDark += 1 - gray[rowOff + x] / 255;
        count++;
      }
    }
  }

  return count > 0 ? sumDark / count : 0;
}

/**
 * Grades a rectified sheet using a decoded QrPayload.
 * Exported directly so unit tests can also exercise it on synthetic ImageData.
 */
export function evaluateRectifiedBubbles(warped: ImageData, payload: QrPayload): GradedQuestionResult[] {
  const gray = toGrayscale(warped);
  const { width, height } = warped;

  // Estimate page paper brightness baseline from a light percentile of all bubbles
  const allRatios: number[] = [];
  const rawByQ: number[][] = payload.q.map((q) => {
    const ratios = q.b.map(([bx, by]) => measureBubbleFill(gray, width, height, bx, by, q.r[0], q.r[1]));
    allRatios.push(...ratios);
    return ratios;
  });

  const sorted = [...allRatios].sort((a, b) => a - b);
  const baseline = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.25)] : 0.05;
  const maxDark = sorted.length > 0 ? sorted[sorted.length - 1] : 0.5;

  // Adaptive fill threshold handles dim lighting, pencil, and pen reliably
  const absoluteMin = baseline + 0.16;
  const relativeFloor = baseline + (maxDark - baseline) * 0.45;
  const threshold = Math.max(0.22, Math.min(0.45, maxDark > baseline + 0.25 ? Math.max(absoluteMin, relativeFloor) : absoluteMin));

  return payload.q.map((q, idx) => {
    const fillRatios = rawByQ[idx];
    const selectedIndices: number[] = [];
    fillRatios.forEach((ratio, ci) => {
      if (ratio >= threshold) selectedIndices.push(ci);
    });

    let status: GradedQuestionStatus;
    let earned = 0;

    if (selectedIndices.length === 0) {
      status = 'blank';
    } else if (selectedIndices.length > 1) {
      status = 'multi';
    } else if (selectedIndices[0] === q.c) {
      status = 'correct';
      earned = q.p;
    } else {
      status = 'wrong';
    }

    return {
      questionNumber: q.n,
      questionId: q.id,
      type: q.t === 1 ? 'tf' : 'mcq',
      points: q.p,
      earned,
      correctIndex: q.c,
      selectedIndices,
      overrideIndex: null,
      status,
      fillRatios: fillRatios.map((r) => round2(r)),
      bubbles: q.b,
      radius: q.r,
    };
  });
}

function tryDecodeQr(img: ImageData): string | null {
  const result = jsQR(img.data, img.width, img.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ?? null;
}

function renderPreviewDataUrl(warped: ImageData, results: GradedQuestionResult[]): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = warped.width;
  canvas.height = warped.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  ctx.putImageData(warped, 0, 0);

  // Draw crisp green/red/amber annotations directly over the bubbles
  for (const r of results) {
    const rx = Math.max(6, (r.radius[0] / 1000) * warped.width);
    const ry = Math.max(6, (r.radius[1] / 1000) * warped.height);

    // Highlight correct choice in green ring when wrong/blank/multi
    if (r.status !== 'correct' && r.bubbles[r.correctIndex]) {
      const [cx, cy] = r.bubbles[r.correctIndex];
      ctx.beginPath();
      ctx.ellipse((cx / 1000) * warped.width, (cy / 1000) * warped.height, rx * 1.15, ry * 1.15, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Highlight selected choices
    for (const sel of r.selectedIndices) {
      const pt = r.bubbles[sel];
      if (!pt) continue;
      ctx.beginPath();
      ctx.ellipse((pt[0] / 1000) * warped.width, (pt[1] / 1000) * warped.height, rx * 1.18, ry * 1.18, 0, 0, Math.PI * 2);
      if (r.status === 'correct') {
        ctx.strokeStyle = '#16a34a';
        ctx.fillStyle = 'rgba(22, 163, 74, 0.2)';
      } else if (r.status === 'multi') {
        ctx.strokeStyle = '#d97706';
        ctx.fillStyle = 'rgba(217, 119, 6, 0.22)';
      } else {
        ctx.strokeStyle = '#dc2626';
        ctx.fillStyle = 'rgba(220, 38, 38, 0.2)';
      }
      ctx.lineWidth = 4;
      ctx.fill();
      ctx.stroke();
    }
  }

  return canvas.toDataURL('image/jpeg', 0.8);
}

/**
 * Full end-to-end grading pipeline:
 * 1. Locate 4 fiducial markers
 * 2. Warp to standard portrait/landscape frame
 * 3. Read & decrypt AES-GCM QR payload
 * 4. Re-warp to exact orientation if needed
 * 5. Evaluate bubble darkness and generate annotated preview
 */
export async function gradeSheetImage(options: GradeSheetOptions): Promise<GradeSheetResult> {
  const { imageData, password, includeWarpedPreview = true } = options;

  const corners = options.corners ?? detectFiducialMarkers(imageData);
  if (!corners) {
    throw new Error('لم يتم العثور على علامات الزوايا الأربع للورقة. تأكد من إضاءة واضحة وظهور الورقة كاملة.');
  }

  // Initial orientation guess based on marker bounding span
  const spanW = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
  const spanH = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
  const initialLandscape = spanW > spanH * 1.08;
  const initW = initialLandscape ? 1414 : 1000;
  const initH = initialLandscape ? 1000 : 1414;

  let warped = warpPerspective(imageData, corners, initW, initH);
  if (!warped) {
    throw new Error('تعذّر تعديل ميلان الصورة. حاول التصوير بشكل أوضح.');
  }

  // Decode QR from warped image first, fallback to raw frame
  const qrToken = tryDecodeQr(warped) ?? tryDecodeQr(imageData);
  if (!qrToken) {
    throw new Error('لم يتم العثور على رمز QR في الورقة. تأكد من عدم تغطيته ووضوح الصورة.');
  }

  const payload = await decryptQrPayload(qrToken, password);
  const isLandscape = payload.o === 'l';
  const targetW = isLandscape ? 1414 : 1000;
  const targetH = isLandscape ? 1000 : 1414;

  if (targetW !== warped.width || targetH !== warped.height) {
    const rewarped = warpPerspective(imageData, corners, targetW, targetH);
    if (rewarped) warped = rewarped;
  }

  const results = evaluateRectifiedBubbles(warped, payload);
  const pageScore = round2(results.reduce((s, r) => s + r.earned, 0));
  const pageMaxScore = round2(results.reduce((s, r) => s + r.points, 0));

  const page: GradedPage = {
    id: `pg_${payload.e}_${payload.ver}_${payload.pg}_${Date.now()}`,
    examId: payload.e,
    version: payload.ver,
    pageIndex: payload.pg,
    totalPages: payload.tp,
    orientation: isLandscape ? 'landscape' : 'portrait',
    totalExamPoints: payload.tot,
    pageScore,
    pageMaxScore,
    results,
    warpedImageDataUrl: includeWarpedPreview ? renderPreviewDataUrl(warped, results) : undefined,
    scannedAt: Date.now(),
  };

  return { page, corners, payload };
}

export function applyManualOverride(result: GradedQuestionResult, newIndex: number | null): GradedQuestionResult {
  if (newIndex === null) {
    return result;
  }
  const selectedIndices = newIndex === -1 ? [] : [newIndex];
  let status: GradedQuestionStatus;
  let earned = 0;
  if (newIndex === -1) {
    status = 'blank';
  } else if (newIndex === result.correctIndex) {
    status = 'correct';
    earned = result.points;
  } else {
    status = 'wrong';
  }
  return {
    ...result,
    overrideIndex: newIndex,
    selectedIndices,
    status,
    earned,
  };
}
