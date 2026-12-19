import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  RotateCcw,
  Save,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  VERSION_LABELS,
  getChoiceLabel,
  type AppSettings,
  type Exam,
  type GradedPage,
  type StudentSubmission,
} from '../types/exam';
import { detectFiducialMarkers } from '../lib/omr/markers';
import { applyManualOverride, gradeSheetImage } from '../lib/omr/grader';
import { playCaptureFeedback } from '../lib/omr/feedback';
import { getGradeLabel, recalculateSubmission, round2 } from '../lib/export';
import { getSubmissionsByExam, saveSubmission } from '../lib/db';
import { syncSubmissionToSheets } from '../lib/sheetsSync';

interface ScannerPageProps {
  exams: Exam[];
  password: string;
  settings: AppSettings;
  preselectedExamId?: string;
  onSubmissionSaved?: () => void;
}

export const ScannerPage: React.FC<ScannerPageProps> = ({
  exams,
  password,
  settings,
  preselectedExamId,
  onSubmissionSaved,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const lastAutoScanRef = useRef(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('اضغط تشغيل الكاميرا أو ارفع صورة للورقة');
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [markersLocked, setMarkersLocked] = useState(false);

  // Active graded result waiting for teacher review / save
  const [pendingPage, setPendingPage] = useState<GradedPage | null>(null);
  const [studentName, setStudentName] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [existingSubs, setExistingSubs] = useState<StudentSubmission[]>([]);
  const [saveMessage, setSaveMessage] = useState('');
  const [lastScannedKey, setLastScannedKey] = useState<string>('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setMarkersLocked(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const loadExamSubs = async (examId: string) => {
    const subs = await getSubmissionsByExam(examId);
    setExistingSubs(subs);
  };

  const handleGradedPage = async (page: GradedPage) => {
    const scanKey = `${page.examId}_${page.version}_${page.pageIndex}`;
    setLastScannedKey(scanKey);
    setPendingPage(page);
    setError('');
    setSaveMessage('');
    playCaptureFeedback(settings.soundEnabled, settings.vibrateEnabled);
    await loadExamSubs(page.examId);

    // Auto-suggest merging if there is an incomplete submission of the same exam/version missing this page
    const subs = await getSubmissionsByExam(page.examId);
    const candidate = subs.find(
      (s) => s.version === page.version && !(page.pageIndex in s.pages) && s.totalPages > 1,
    );
    if (candidate) {
      setMergeTargetId(candidate.id);
      setStudentName(candidate.studentName);
    } else {
      setMergeTargetId('');
      setStudentName('');
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setCameraStatus('وجّه الكاميرا نحو الورقة حتى تظهر الزوايا الأربع...');
    } catch (err) {
      setError(
        err instanceof Error
          ? `تعذّر فتح الكاميرا: ${err.message}`
          : 'تعذّر فتح الكاميرا. تأكد من السماح بالصلاحية أو استخدم رفع الصورة.',
      );
    }
  };

  // Auto-capture loop when camera is live
  useEffect(() => {
    if (!cameraActive || !settings.autoCaptureEnabled || pendingPage) return;

    const timer = window.setInterval(async () => {
      if (busyRef.current) return;
      if (Date.now() - lastAutoScanRef.current < 1600) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) return;

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const corners = detectFiducialMarkers(imgData);
      setMarkersLocked(Boolean(corners));
      if (!corners) {
        setCameraStatus('جاري البحث عن علامات الزوايا الأربع...');
        return;
      }

      setCameraStatus('تم قفل الزوايا! جاري التصحيح تلقائياً...');
      busyRef.current = true;
      lastAutoScanRef.current = Date.now();
      try {
        const result = await gradeSheetImage({
          imageData: imgData,
          password,
          corners,
          includeWarpedPreview: true,
        });
        await handleGradedPage(result.page);
      } catch (err) {
        // Keep scanning quietly on live camera unless password failed
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('كلمة السر')) {
          setError(msg);
        } else {
          setCameraStatus('تم رؤية الزوايا — ثبّت اليد قليلاً لقراءة رمز QR...');
        }
      } finally {
        busyRef.current = false;
      }
    }, 550);

    return () => window.clearInterval(timer);
  }, [cameraActive, settings.autoCaptureEnabled, pendingPage, password]);

  const handleManualSnap = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return;
    setProcessing(true);
    setError('');
    try {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = await gradeSheetImage({
        imageData: imgData,
        password,
        includeWarpedPreview: true,
      });
      await handleGradedPage(result.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تصحيح الصورة.');
    } finally {
      setProcessing(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessing(true);
    setError('');
    setSaveMessage('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = canvasRef.current ?? document.createElement('canvas');
      const maxDim = 1600;
      const scale = Math.max(bitmap.width, bitmap.height) > maxDim ? maxDim / Math.max(bitmap.width, bitmap.height) : 1;
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('تعذّر تجهيز الصورة.');
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const result = await gradeSheetImage({
        imageData: imgData,
        password,
        includeWarpedPreview: true,
      });
      await handleGradedPage(result.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر قراءة الصورة أو تصحيحها.');
    } finally {
      setProcessing(false);
    }
  };

  const handleOverride = (questionId: string, newIndex: number) => {
    if (!pendingPage) return;
    const updatedResults = pendingPage.results.map((r) =>
      r.questionId === questionId ? applyManualOverride(r, newIndex) : r,
    );
    const pageScore = round2(updatedResults.reduce((s, r) => s + r.earned, 0));
    const pageMaxScore = round2(updatedResults.reduce((s, r) => s + r.points, 0));
    setPendingPage({ ...pendingPage, results: updatedResults, pageScore, pageMaxScore });
  };

  const handleSaveSubmission = async () => {
    if (!pendingPage) return;
    const exam = exams.find((x) => x.id === pendingPage.examId) ?? exams.find((x) => x.id === preselectedExamId);
    const examTitle = exam?.title ?? `امتحان ${pendingPage.examId}`;
    const existing = mergeTargetId ? existingSubs.find((s) => s.id === mergeTargetId) : undefined;

    let sub: StudentSubmission;
    if (existing) {
      sub = recalculateSubmission({
        ...existing,
        studentName: studentName.trim() || existing.studentName,
        pages: { ...existing.pages, [pendingPage.pageIndex]: pendingPage },
      });
    } else {
      const nextNum = existingSubs.length + 1;
      const pct = pendingPage.totalExamPoints > 0
        ? Math.round((pendingPage.pageScore / pendingPage.totalExamPoints) * 1000) / 10
        : 0;
      sub = recalculateSubmission({
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        examId: pendingPage.examId,
        examTitle,
        studentName: studentName.trim() || `طالب ${nextNum}`,
        version: pendingPage.version,
        totalPages: pendingPage.totalPages,
        pages: { [pendingPage.pageIndex]: pendingPage },
        score: pendingPage.pageScore,
        maxScore: pendingPage.totalExamPoints || pendingPage.pageMaxScore,
        percentage: pct,
        gradeLabel: getGradeLabel(pct),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    await saveSubmission(sub);
    const syncStatus = await syncSubmissionToSheets(sub);
    const syncText =
      syncStatus === 'synced'
        ? ' وتم إرسالها إلى Google Sheets.'
        : syncStatus === 'queued'
          ? ' (تمت إضافتها لطابور المزامنة عند توفر الإنترنت).'
          : '';

    setSaveMessage(`تم حفظ نتيجة "${sub.studentName}" بنجاح (${sub.score}/${sub.maxScore})${syncText}`);
    setPendingPage(null);
    setStudentName('');
    setMergeTargetId('');
    onSubmissionSaved?.();
  };

  const pendingExam = pendingPage ? exams.find((x) => x.id === pendingPage.examId) : undefined;
  const showPct = pendingExam ? pendingExam.printConfig.showPercentageAndGrade : true;
  const pendingPct =
    pendingPage && pendingPage.pageMaxScore > 0
      ? Math.round((pendingPage.pageScore / pendingPage.pageMaxScore) * 1000) / 10
      : 0;
  const warningCount =
    pendingPage?.results.filter((r) => r.status === 'blank' || r.status === 'multi').length ?? 0;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">التصحيح السريع بالكاميرا</h1>
          <p className="text-xs text-slate-500 mt-0.5">{cameraStatus}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              onClick={startCamera}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              تشغيل الكاميرا
            </button>
          ) : (
            <button
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer"
            >
              <CameraOff className="w-4 h-4" />
              إيقاف الكاميرا
            </button>
          )}

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={processing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            {processing ? 'جاري الفحص...' : 'رفع صورة'}
          </button>
        </div>
      </div>

      {saveMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-medium flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
          <XCircle className="w-5 h-5 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Camera Viewfinder */}
      {!pendingPage && cameraActive && (
        <div className="relative bg-black rounded-2xl overflow-hidden shadow-md">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full max-h-[68vh] object-contain mx-auto"
          />
          <div
            className={`absolute inset-6 sm:inset-10 border-2 rounded-xl pointer-events-none transition ${
              markersLocked ? 'border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.2)]' : 'border-white/70 border-dashed'
            }`}
          />
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2">
            <button
              onClick={handleManualSnap}
              disabled={processing}
              className="px-5 py-2.5 rounded-full bg-white text-slate-900 font-bold text-sm shadow-lg hover:bg-slate-100 cursor-pointer"
            >
              {processing ? 'جاري التصحيح...' : 'التقاط وتصحيح الآن'}
            </button>
          </div>
        </div>
      )}

      {/* Idle State Tip */}
      {!pendingPage && !cameraActive && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
          <Camera className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="font-semibold text-slate-800">جاهز للتصحيح الفوري</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            شغّل الكاميرا للالتقاط التلقائي بمجرد ظهور علامات الزوايا الأربع، أو ارفع صورة واضحة للورقة المظللة.
          </p>
        </div>
      )}

      {/* Graded Result Review Card */}
      {pendingPage && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-slate-900 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-300">
                {pendingExam?.title ?? 'امتحان'} • {VERSION_LABELS[pendingPage.version] ?? pendingPage.version} • صفحة{' '}
                {pendingPage.pageIndex + 1} من {pendingPage.totalPages}
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="text-2xl font-extrabold inline-ltr">
                  {pendingPage.pageScore} / {pendingPage.pageMaxScore}
                </span>
                {showPct && (
                  <span className="text-sm font-semibold text-emerald-300">
                    {pendingPct}% — {getGradeLabel(pendingPct)}
                  </span>
                )}
              </div>
            </div>

            <button
              onClick={() => setPendingPage(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              إلغاء وتصوير ورقة أخرى
            </button>
          </div>

          {warningCount > 0 && (
            <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 text-xs text-amber-900 flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                يوجد {warningCount} سؤال فارغ أو مظلل بأكثر من إجابة (محسوب 0). يمكنك تعديل أي سؤال بالأسفل قبل الحفظ.
              </span>
            </div>
          )}

          <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Annotated Warped Sheet Image */}
            <div>
              <h3 className="text-sm font-bold text-slate-800 mb-2">الورقة بعد التصحيح</h3>
              {pendingPage.warpedImageDataUrl ? (
                <img
                  src={pendingPage.warpedImageDataUrl}
                  alt="الورقة المصححة"
                  className="w-full rounded-xl border border-slate-200 shadow-sm"
                />
              ) : (
                <div className="h-48 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-500">
                  لا توجد صورة معاينة
                </div>
              )}
              <p className="text-[11px] text-slate-500 mt-1.5">
                أخضر: صحيح • أحمر: خطأ • أصفر: أكثر من إجابة • دائرة متقطعة خضراء: الإجابة الصحيحة.
              </p>
            </div>

            {/* Question Breakdown + Manual Override + Save */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    اسم الطالب (اختياري)
                  </label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder={`طالب ${existingSubs.length + 1}`}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                {pendingPage.totalPages > 1 && existingSubs.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      تجميع مع طالب (متعدد الصفحات)
                    </label>
                    <select
                      value={mergeTargetId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setMergeTargetId(id);
                        const target = existingSubs.find((s) => s.id === id);
                        if (target) setStudentName(target.studentName);
                      }}
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                    >
                      <option value="">طالب جديد</option>
                      {existingSubs.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.studentName} ({VERSION_LABELS[s.version] ?? s.version})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {pendingPage.results.map((r) => {
                  const statusColor =
                    r.status === 'correct'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : r.status === 'multi'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : r.status === 'blank'
                          ? 'bg-slate-100 text-slate-700 border-slate-300'
                          : 'bg-red-50 text-red-800 border-red-200';
                  const statusLabel =
                    r.status === 'correct'
                      ? 'صحيح'
                      : r.status === 'multi'
                        ? 'مزدوج (0)'
                        : r.status === 'blank'
                          ? 'فارغ (0)'
                          : 'خطأ';
                  const labelStyle = r.type === 'tf' ? 'ar' : 'ar';

                  return (
                    <div key={r.questionId} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 w-7">س{r.questionNumber}</span>
                        <span className={`px-2 py-0.5 rounded-full border font-semibold ${statusColor}`}>
                          {statusLabel}
                        </span>
                        <span className="text-slate-500">
                          {r.earned}/{r.points}
                        </span>
                      </div>

                      {/* Manual Override Buttons */}
                      <div className="flex items-center gap-1">
                        {r.bubbles.map((_, ci) => {
                          const isSelected = r.selectedIndices.includes(ci);
                          const isCorrect = ci === r.correctIndex;
                          return (
                            <button
                              key={ci}
                              onClick={() => handleOverride(r.questionId, ci)}
                              className={`w-6 h-6 rounded-full border text-[11px] font-bold transition cursor-pointer ${
                                isSelected
                                  ? isCorrect
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-red-600 text-white border-red-600'
                                  : isCorrect
                                    ? 'border-emerald-500 text-emerald-700 bg-emerald-50'
                                    : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                              }`}
                              title="تعديل يدوي"
                            >
                              {r.type === 'tf'
                                ? ci === 0
                                  ? 'ص'
                                  : 'خ'
                                : getChoiceLabel(ci, labelStyle)}
                            </button>
                          );
                        })}
                        <button
                          onClick={() => handleOverride(r.questionId, -1)}
                          className="px-1.5 h-6 rounded border border-slate-300 text-slate-500 hover:bg-slate-100 text-[10px] cursor-pointer"
                          title="تعيين كفارغ"
                        >
                          فارغ
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {lastScannedKey && (
                <button
                  onClick={handleSaveSubmission}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  حفظ النتيجة والمتابعة
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
