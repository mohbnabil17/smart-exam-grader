import type { Point2D } from './homography';

export interface MarkerCandidate {
  x: number;
  y: number;
  width: number;
  height: number;
  area: number;
  score: number;
}

/**
 * Converts RGBA ImageData to grayscale Uint8Array.
 */
export function toGrayscale(imageData: ImageData): Uint8Array {
  const { width, height, data } = imageData;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return gray;
}

/**
 * Fast adaptive threshold using an integral image.
 * Returns Uint8Array where 1 = dark (foreground), 0 = light (background).
 */
export function adaptiveThreshold(gray: Uint8Array, width: number, height: number, windowRadius = 15, bias = 12): Uint8Array {
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = y * width;
    const iRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < width; x++) {
      rowSum += gray[rowOff + x];
      integral[iRow + x + 1] = integral[prevRow + x + 1] + rowSum;
    }
  }

  const binary = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - windowRadius);
    const y1 = Math.min(height - 1, y + windowRadius);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - windowRadius);
      const x1 = Math.min(width - 1, x + windowRadius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0];
      binary[rowOff + x] = gray[rowOff + x] < sum / count - bias ? 1 : 0;
    }
  }
  return binary;
}

/**
 * Checks whether a candidate bounding box matches our square-in-square-in-square fiducial:
 * - Outer ring (dark)
 * - Middle ring (light)
 * - Center dot (dark)
 */
function scoreFiducialProfile(binary: Uint8Array, width: number, height: number, minX: number, minY: number, maxX: number, maxY: number): number {
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const sampleMean = (rxNorm: number, ryNorm: number): number => {
    const px = Math.round(cx + rxNorm * (bw / 2));
    const py = Math.round(cy + ryNorm * (bh / 2));
    if (px < 0 || py < 0 || px >= width || py >= height) return 0;
    return binary[py * width + px];
  };

  // Outer black ring around +/- 0.78
  const outerSamples = [
    sampleMean(-0.78, 0),
    sampleMean(0.78, 0),
    sampleMean(0, -0.78),
    sampleMean(0, 0.78),
    sampleMean(-0.76, -0.76),
    sampleMean(0.76, -0.76),
    sampleMean(0.76, 0.76),
    sampleMean(-0.76, 0.76),
  ];
  const outerDark = outerSamples.reduce((a, b) => a + b, 0) / outerSamples.length;

  // Inner white ring around +/- 0.38
  const midSamples = [
    sampleMean(-0.38, 0),
    sampleMean(0.38, 0),
    sampleMean(0, -0.38),
    sampleMean(0, 0.38),
  ];
  const midLight = 1 - midSamples.reduce((a, b) => a + b, 0) / midSamples.length;

  // Center black dot
  const centerDark = sampleMean(0, 0);

  if (outerDark < 0.7 || midLight < 0.7 || centerDark < 0.8) {
    return 0;
  }

  return outerDark * 0.4 + midLight * 0.35 + centerDark * 0.25;
}

/**
 * Orders 4 corner points as [topLeft, topRight, bottomRight, bottomLeft].
 */
export function orderCorners(points: [Point2D, Point2D, Point2D, Point2D]): [Point2D, Point2D, Point2D, Point2D] {
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const byDiff = [...points].sort((a, b) => a.y - a.x - (b.y - b.x));
  const tr = byDiff[0];
  const bl = byDiff[3];
  return [tl, tr, br, bl];
}

/**
 * Detects the 4 corner fiducial markers in an ImageData frame.
 * Works best on downscaled frames (~640-1000px wide) for real-time speed.
 */
export function detectFiducialMarkers(imageData: ImageData): [Point2D, Point2D, Point2D, Point2D] | null {
  const { width, height } = imageData;
  const maxDim = Math.max(width, height);
  const scale = maxDim > 800 ? 800 / maxDim : 1;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);

  // Downscale cleanly via simple sampling (fast in both browser and Node tests)
  let workGray: Uint8Array;
  if (scale < 1) {
    workGray = new Uint8Array(w * h);
    const data = imageData.data;
    for (let y = 0; y < h; y++) {
      const sy = Math.min(height - 1, Math.floor(y / scale));
      const rowOff = sy * width;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(width - 1, Math.floor(x / scale));
        const p = (rowOff + sx) * 4;
        workGray[y * w + x] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
      }
    }
  } else {
    workGray = toGrayscale(imageData);
  }

  const win = Math.max(10, Math.round(Math.min(w, h) * 0.035));
  const binary = adaptiveThreshold(workGray, w, h, win, 14);

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const candidates: MarkerCandidate[] = [];

  const minSize = Math.max(10, Math.min(w, h) * 0.02);
  const maxSize = Math.min(w, h) * 0.14;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      if (binary[idx] === 0 || visited[idx]) continue;

      let sp = 0;
      stack[sp++] = idx;
      visited[idx] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (sp > 0) {
        const cur = stack[--sp];
        const cy = Math.floor(cur / w);
        const cx = cur - cy * w;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0 && binary[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          stack[sp++] = cur - 1;
        }
        if (cx < w - 1 && binary[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          stack[sp++] = cur + 1;
        }
        if (cy > 0 && binary[cur - w] && !visited[cur - w]) {
          visited[cur - w] = 1;
          stack[sp++] = cur - w;
        }
        if (cy < h - 1 && binary[cur + w] && !visited[cur + w]) {
          visited[cur + w] = 1;
          stack[sp++] = cur + w;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minSize || bh < minSize || bw > maxSize || bh > maxSize) continue;
      const aspect = bw / bh;
      if (aspect < 0.6 || aspect > 1.65) continue;

      const boxArea = bw * bh;
      const fillRatio = area / boxArea;
      // Outer black square with hollow interior has ~0.55 - 0.88 fill ratio
      if (fillRatio < 0.45 || fillRatio > 0.9) continue;

      const profileScore = scoreFiducialProfile(binary, w, h, minX, minY, maxX, maxY);
      if (profileScore <= 0) continue;

      candidates.push({
        x: ((minX + maxX) / 2) / scale,
        y: ((minY + maxY) / 2) / scale,
        width: bw / scale,
        height: bh / scale,
        area: area / (scale * scale),
        score: profileScore,
      });
    }
  }

  if (candidates.length < 4) return null;

  // Pick best candidate nearest to each corner quadrant
  const quadrants: { cx: number; cy: number }[] = [
    { cx: 0, cy: 0 },
    { cx: width, cy: 0 },
    { cx: width, cy: height },
    { cx: 0, cy: height },
  ];

  const picked: Point2D[] = [];
  const used = new Set<number>();

  for (const q of quadrants) {
    let bestIdx = -1;
    let bestMetric = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (used.has(i)) continue;
      const c = candidates[i];
      const dist = Math.hypot(c.x - q.cx, c.y - q.cy);
      // Slight preference for stronger fiducial score
      const metric = dist * (1.2 - c.score * 0.3);
      if (metric < bestMetric) {
        bestMetric = metric;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return null;
    used.add(bestIdx);
    picked.push({ x: candidates[bestIdx].x, y: candidates[bestIdx].y });
  }

  const ordered = orderCorners(picked as [Point2D, Point2D, Point2D, Point2D]);

  // Basic geometric sanity check: rectangle shouldn't be collapsed
  const topW = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
  const botW = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);
  const leftH = Math.hypot(ordered[3].x - ordered[0].x, ordered[3].y - ordered[0].y);
  const rightH = Math.hypot(ordered[2].x - ordered[1].x, ordered[2].y - ordered[1].y);

  if (Math.min(topW, botW, leftH, rightH) < Math.min(width, height) * 0.25) {
    return null;
  }

  return ordered;
}
