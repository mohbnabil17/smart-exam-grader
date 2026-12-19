import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  getChoiceLabel,
  type Exam,
  type ExamVersion,
  type PrintConfig,
  type QrPayload,
  type QrQuestionMeta,
} from '../types/exam';
import type { PaginatedSheet } from '../lib/layout';
import { encryptQrPayload } from '../lib/crypto';
import { RichText } from './RichText';

interface SheetPageProps {
  exam: Exam;
  version: ExamVersion;
  sheet: PaginatedSheet;
  config: PrintConfig;
  totalExamPoints: number;
  password: string;
}

/**
 * Exact A4 printable exam sheet with:
 * - 4 square-in-square fiducial markers
 * - Customizable B&W header + fraction score box (student score / total points)
 * - MCQ questions with inline bubble circles (normal or large)
 * - True/False questions in a compact, clean table column
 * - AES-GCM encrypted QR code carrying exact measured bubble coordinates
 */
export const SheetPage: React.FC<SheetPageProps> = ({
  exam,
  version,
  sheet,
  config,
  totalExamPoints,
  password,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const tlRef = useRef<HTMLDivElement>(null);
  const trRef = useRef<HTMLDivElement>(null);
  const brRef = useRef<HTMLDivElement>(null);
  const blRef = useRef<HTMLDivElement>(null);
  const bubbleRefs = useRef<Record<string, Record<number, HTMLSpanElement | null>>>({});

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');

  const allQuestionsOnSheet = [...sheet.mcqQuestions, ...sheet.tfQuestions];
  const isLargeBubble = config.bubbleSize === 'large';
  const bubblePxClass = isLargeBubble ? 'w-6 h-6 text-[11px]' : 'w-4.5 h-4.5 text-[10px]';

  const fontSizeClass =
    config.fontSize === 'sm' ? 'text-[11px]' : config.fontSize === 'lg' ? 'text-[14px]' : 'text-[12.5px]';

  useEffect(() => {
    let cancelled = false;

    const buildQr = async () => {
      try {
        // Allow layout to settle before reading bounding rects
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (cancelled) return;

        const tl = tlRef.current?.getBoundingClientRect();
        const tr = trRef.current?.getBoundingClientRect();
        const bl = blRef.current?.getBoundingClientRect();
        if (!tl || !tr || !bl) return;

        const originX = tl.left + tl.width / 2;
        const originY = tl.top + tl.height / 2;
        const spanW = tr.left + tr.width / 2 - originX;
        const spanH = bl.top + bl.height / 2 - originY;
        if (spanW <= 0 || spanH <= 0) return;

        const qMetas: QrQuestionMeta[] = [];

        for (const q of allQuestionsOnSheet) {
          const qBubbles = bubbleRefs.current[q.originalId] ?? {};
          const centers: [number, number][] = [];
          let rx = 12;
          let ry = 12;

          for (let ci = 0; ci < q.choices.length; ci++) {
            const el = qBubbles[ci];
            if (!el) {
              centers.push([0, 0]);
              continue;
            }
            const rect = el.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const nx = Math.round(((cx - originX) / spanW) * 1000);
            const ny = Math.round(((cy - originY) / spanH) * 1000);
            centers.push([nx, ny]);
            rx = Math.round((rect.width / 2 / spanW) * 1000);
            ry = Math.round((rect.height / 2 / spanH) * 1000);
          }

          qMetas.push({
            n: q.displayNumber,
            id: q.originalId,
            t: q.type === 'tf' ? 1 : 0,
            p: q.points,
            c: q.correctIndex,
            b: centers,
            r: [rx, ry],
          });
        }

        const payload: QrPayload = {
          v: 1,
          e: exam.id,
          ver: version.code,
          pg: sheet.pageIndex,
          tp: sheet.totalPages,
          o: sheet.orientation === 'landscape' ? 'l' : 'p',
          tot: totalExamPoints,
          q: qMetas,
        };

        const token = await encryptQrPayload(payload, password);
        const url = await QRCode.toDataURL(token, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: 240,
          color: { dark: '#000000', light: '#ffffff' },
        });
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError('');
        }
      } catch (err) {
        if (!cancelled) {
          setQrError(err instanceof Error ? err.message : 'تعذّر توليد رمز QR');
        }
      }
    };

    buildQr();
    return () => {
      cancelled = true;
    };
  }, [exam, version, sheet, config.fontSize, config.bubbleSize, config.header, totalExamPoints, password]);

  const registerBubble = (qId: string, ci: number) => (el: HTMLSpanElement | null) => {
    if (!bubbleRefs.current[qId]) bubbleRefs.current[qId] = {};
    bubbleRefs.current[qId][ci] = el;
  };

  const h = config.header;

  return (
    <div
      ref={sheetRef}
      dir="rtl"
      className={`exam-sheet ${sheet.orientation} ${fontSizeClass} shadow-md border border-slate-300 mx-auto`}
    >
      {/* 4 Corner Fiducial Markers */}
      <div ref={tlRef} className="fiducial-marker fiducial-tl" aria-hidden="true" />
      <div ref={trRef} className="fiducial-marker fiducial-tr" aria-hidden="true" />
      <div ref={brRef} className="fiducial-marker fiducial-br" aria-hidden="true" />
      <div ref={blRef} className="fiducial-marker fiducial-bl" aria-hidden="true" />

      {/* Inner safe area respecting markers */}
      <div
        className="w-full h-full flex flex-col justify-between box-border"
        style={{ padding: '18mm 14mm 18mm 14mm' }}
      >
        <div>
          {/* Header Row */}
          {sheet.showHeader ? (
            <div className="border-b-2 border-black pb-2 mb-2.5 flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mb-1">
                  {h.showTitle && (
                    <h2 className="text-[1.25em] font-extrabold leading-tight">
                      {h.title || exam.title}
                    </h2>
                  )}
                  <span className="border border-black px-2 py-0.5 text-[0.82em] font-bold">
                    {version.label}
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[0.88em]">
                  {h.showSchool && h.school && <span>المدرسة: {h.school}</span>}
                  {h.showTeacher && h.teacher && <span>المعلم: {h.teacher}</span>}
                  {h.showSubject && h.subject && <span>المادة: {h.subject}</span>}
                  {h.showGrade && h.grade && <span>الصف: {h.grade}</span>}
                </div>

                {(h.showStudentName || h.showClass || h.showDate) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[0.9em]">
                    {h.showStudentName && (
                      <div className="flex items-end gap-1 flex-1 min-w-[42mm]">
                        <span className="font-bold whitespace-nowrap">اسم الطالب:</span>
                        <span className="border-b border-dotted border-black flex-1 h-4" />
                      </div>
                    )}
                    {h.showClass && (
                      <div className="flex items-end gap-1 w-[28mm]">
                        <span className="font-bold whitespace-nowrap">الفصل:</span>
                        <span className="border-b border-dotted border-black flex-1 h-4" />
                      </div>
                    )}
                    {h.showDate && (
                      <div className="flex items-end gap-1 w-[32mm]">
                        <span className="font-bold whitespace-nowrap">التاريخ:</span>
                        {h.dateText ? (
                          <span className="inline-ltr border-b border-dotted border-black flex-1 text-center">
                            {h.dateText}
                          </span>
                        ) : (
                          <span className="border-b border-dotted border-black flex-1 h-4" />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {h.showInstructions && h.instructionsText && (
                  <p className="mt-1.5 text-[0.78em] border border-black/60 px-2 py-0.5 leading-snug">
                    <strong>تعليمات:</strong> {h.instructionsText}
                  </p>
                )}
              </div>

              {/* Right/Left block: Fraction Score Box + Encrypted QR */}
              <div className="flex items-start gap-2 shrink-0">
                {h.showScoreBox && (
                  <div className="border-2 border-black w-[18mm] text-center flex flex-col justify-between">
                    <div className="bg-black text-white text-[0.7em] font-bold py-0.5">الدرجة</div>
                    <div className="px-1 py-1 flex flex-col items-center justify-center leading-none">
                      <span className="h-5 w-full block" />
                      <span className="border-t-2 border-black w-full block my-0.5" />
                      <span className="font-extrabold text-[1.1em] inline-ltr">{totalExamPoints}</span>
                    </div>
                  </div>
                )}

                <div className="w-[24mm] h-[24mm] border border-black flex items-center justify-center bg-white p-0.5">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="QR" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[8px] text-center leading-tight">
                      {qrError || '...'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="border-b border-black pb-1.5 mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-[0.9em] font-bold">
                <span>{h.title || exam.title}</span>
                <span className="border border-black px-1.5 py-0.5 text-[0.8em]">{version.label}</span>
                <span className="text-[0.85em] font-normal">
                  تابع صفحة {sheet.pageIndex + 1} من {sheet.totalPages}
                </span>
              </div>
              <div className="w-[22mm] h-[22mm] border border-black flex items-center justify-center bg-white p-0.5">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR" className="w-full h-full object-contain" />
                ) : (
                  <span className="text-[8px] text-center">{qrError || '...'}</span>
                )}
              </div>
            </div>
          )}

          {/* MCQ Section */}
          {sheet.mcqQuestions.length > 0 && (
            <div className="mb-3">
              <h3 className="text-[0.92em] font-extrabold border-b border-black pb-0.5 mb-1.5">
                أولاً: اختر الإجابة الصحيحة (ظلّل الدائرة بالكامل)
              </h3>
              <div className="space-y-1.5">
                {sheet.mcqQuestions.map((q) => (
                  <div
                    key={q.originalId}
                    className="border-b border-black/25 pb-1.5 flex items-start justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold leading-snug">
                        <span className="inline-block ml-1 font-extrabold">{q.displayNumber}.</span>
                        <RichText text={q.text} />
                        {q.points !== 1 && (
                          <span className="text-[0.78em] font-normal mr-1.5">
                            ({q.points} درجات)
                          </span>
                        )}
                      </div>

                      {q.codeBlock && (
                        <pre className="code-ltr font-mono text-[0.84em] leading-tight border border-black/70 px-2 py-1 mt-1 bg-white">
                          {q.codeBlock}
                        </pre>
                      )}

                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-[0.92em]">
                        {q.choices.map((c, ci) => (
                          <div key={c.id} className="inline-flex items-baseline gap-1">
                            <span className="font-bold">({getChoiceLabel(ci, q.labelStyle)})</span>
                            {c.isCode ? (
                              <code className="inline-ltr font-mono text-[0.92em]">{c.text}</code>
                            ) : (
                              <RichText text={c.text} />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Inline Answer Bubbles */}
                    <div
                      className="flex items-center gap-1.5 shrink-0 pt-0.5"
                      style={{ direction: q.labelStyle === 'en' ? 'ltr' : 'rtl' }}
                    >
                      {q.choices.map((c, ci) => (
                        <span
                          key={c.id}
                          ref={registerBubble(q.originalId, ci)}
                          className={`${bubblePxClass} rounded-full border-[1.75px] border-black inline-flex items-center justify-center font-bold leading-none select-none`}
                        >
                          {getChoiceLabel(ci, q.labelStyle)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* True / False Table Section */}
          {sheet.tfQuestions.length > 0 && (
            <div>
              <h3 className="text-[0.92em] font-extrabold border-b border-black pb-0.5 mb-1.5">
                {sheet.mcqQuestions.length > 0
                  ? 'ثانياً: ظلّل دائرة (صح) أو (خطأ) أمام كل عبارة'
                  : 'ظلّل دائرة (صح) أو (خطأ) أمام كل عبارة'}
              </h3>
              <table className="w-full border-collapse text-[0.94em]">
                <thead>
                  <tr className="border-b-2 border-black text-[0.86em]">
                    <th className="py-1 px-1 text-right w-7">#</th>
                    <th className="py-1 px-1 text-right">العبارة</th>
                    <th className="py-1 px-1 text-center w-14">صح / T</th>
                    <th className="py-1 px-1 text-center w-14">خطأ / F</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.tfQuestions.map((q) => (
                    <tr key={q.originalId} className="border-b border-black/30">
                      <td className="py-1.5 px-1 font-bold align-middle">{q.displayNumber}</td>
                      <td className="py-1.5 px-1 align-middle">
                        <RichText text={q.text} />
                        {q.points !== 1 && (
                          <span className="text-[0.78em] mr-1">({q.points})</span>
                        )}
                        {q.codeBlock && (
                          <pre className="code-ltr font-mono text-[0.84em] leading-tight border border-black/70 px-2 py-0.5 mt-1">
                            {q.codeBlock}
                          </pre>
                        )}
                      </td>
                      <td className="py-1.5 px-1 text-center align-middle">
                        <span
                          ref={registerBubble(q.originalId, 0)}
                          className={`${bubblePxClass} rounded-full border-[1.75px] border-black inline-flex items-center justify-center font-bold leading-none`}
                        >
                          {q.labelStyle === 'en' ? 'T' : 'ص'}
                        </span>
                      </td>
                      <td className="py-1.5 px-1 text-center align-middle">
                        <span
                          ref={registerBubble(q.originalId, 1)}
                          className={`${bubblePxClass} rounded-full border-[1.75px] border-black inline-flex items-center justify-center font-bold leading-none`}
                        >
                          {q.labelStyle === 'en' ? 'F' : 'خ'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-1.5 border-t border-black/30 flex items-center justify-between text-[0.76em] text-black/80">
          <span>{version.label} — {exam.title}</span>
          <span>
            صفحة {sheet.pageIndex + 1} من {sheet.totalPages}
          </span>
        </div>
      </div>
    </div>
  );
};
