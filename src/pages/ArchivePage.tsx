import React, { useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Download,
  Edit3,
  FileJson,
  FolderOpen,
  Plus,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react';
import { VERSION_LABELS, type Exam, type StudentSubmission } from '../types/exam';
import { buildSubmissionsCsv, computeQuestionStats, downloadTextFile } from '../lib/export';
import { exportFullBackup, importFullBackup, type BackupData } from '../lib/db';

interface ArchivePageProps {
  exams: Exam[];
  submissions: StudentSubmission[];
  onCreateNew: () => void;
  onEditExam: (exam: Exam) => void;
  onPrintExam: (exam: Exam) => void;
  onScanExam: (exam: Exam) => void;
  onDeleteExam: (examId: string) => Promise<void>;
  onDeleteSubmission: (subId: string) => Promise<void>;
  onReloadData: () => Promise<void>;
}

export const ArchivePage: React.FC<ArchivePageProps> = ({
  exams,
  submissions,
  onCreateNew,
  onEditExam,
  onPrintExam,
  onScanExam,
  onDeleteExam,
  onDeleteSubmission,
  onReloadData,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<string | null>(exams[0]?.id ?? null);
  const [statusMsg, setStatusMsg] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const selectedExam = exams.find((e) => e.id === selectedExamId) ?? exams[0] ?? null;
  const selectedSubs = selectedExam
    ? submissions.filter((s) => s.examId === selectedExam.id)
    : [];
  const stats = selectedExam ? computeQuestionStats(selectedExam, selectedSubs) : [];
  const topMissed = stats.filter((s) => s.totalAttempts > 0 && s.errorRate > 0).slice(0, 3);

  const handleExportCsv = (exam: Exam) => {
    const subs = submissions.filter((s) => s.examId === exam.id);
    if (subs.length === 0) {
      alert('لا توجد نتائج مصححة لهذا الامتحان بعد.');
      return;
    }
    const csv = buildSubmissionsCsv(exam, subs);
    downloadTextFile(`${exam.title}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportJson = async () => {
    const backup = await exportFullBackup();
    downloadTextFile(
      `smart-exam-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
      'application/json;charset=utf-8',
    );
    setStatusMsg('تم تنزيل النسخة الاحتياطية بنجاح.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupData;
      const res = await importFullBackup(parsed);
      await onReloadData();
      setStatusMsg(`تم استيراد ${res.exams} امتحان و ${res.submissions} نتيجة بنجاح.`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'ملف غير صالح.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json"
        onChange={handleImportJson}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">امتحاناتي</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            أرشيف الامتحانات والنتائج — محفوظة محلياً وتعمل بدون إنترنت
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <FileJson className="w-4 h-4" />
            تصدير نسخة احتياطية
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            استيراد نسخة
          </button>
          <button
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            امتحان جديد
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-2.5 text-sm">
          {statusMsg}
        </div>
      )}

      {exams.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
          <FolderOpen className="w-12 h-12 text-slate-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-800">لا توجد امتحانات بعد</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            ابدأ بإنشاء أول امتحان لك — اكتب الأسئلة أو الصقها، واطبع الورقة بعلامات التصحيح، ثم صوّرها بالكاميرا لتصحيحها فوراً.
          </p>
          <button
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            إنشاء أول امتحان
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Exam List */}
          <div className="lg:col-span-5 space-y-3">
            {exams.map((exam) => {
              const subCount = submissions.filter((s) => s.examId === exam.id).length;
              const totalPts = exam.questions.reduce((s, q) => s + q.points, 0);
              const isSelected = selectedExam?.id === exam.id;

              return (
                <div
                  key={exam.id}
                  onClick={() => setSelectedExamId(exam.id)}
                  className={`bg-white rounded-2xl border p-4 shadow-sm cursor-pointer transition space-y-3 ${
                    isSelected ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-slate-900">{exam.title}</h3>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {exam.questions.length} سؤال • {totalPts} درجة • {subCount} طالب مصحح
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`هل تريد حذف "${exam.title}" وجميع نتائجه؟`)) {
                          void onDeleteExam(exam.id);
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      title="حذف الامتحان"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onPrintExam(exam);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      طباعة / معاينة
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onScanExam(exam);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      تصحيح
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditExam(exam);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleExportCsv(exam);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Exam Details & Analytics */}
          <div className="lg:col-span-7 space-y-4">
            {selectedExam && (
              <>
                {/* Most-Missed Question Analytics */}
                {topMissed.length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
                    <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                      <BarChart3 className="w-4 h-4 text-amber-600" />
                      <span>أكثر الأسئلة خطأً (تحتاج مراجعة مع الطلاب)</span>
                    </div>
                    <div className="space-y-2">
                      {topMissed.map((s) => (
                        <div key={s.questionId} className="text-xs bg-amber-50/70 border border-amber-200 rounded-xl p-2.5">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-bold text-slate-900">
                              {s.label}: <span className="font-medium text-slate-700">{s.text.slice(0, 75)}</span>
                            </span>
                            <span className="font-bold text-amber-800 shrink-0">{s.errorRate}% خطأ</span>
                          </div>
                          <div className="w-full h-1.5 bg-amber-200 rounded-full overflow-hidden">
                            <div className="h-full bg-amber-600 rounded-full" style={{ width: `${s.errorRate}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Results Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-slate-900">
                      نتائج الطلاب — {selectedExam.title} ({selectedSubs.length})
                    </h3>
                    {selectedSubs.length > 0 && (
                      <button
                        onClick={() => handleExportCsv(selectedExam)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        تنزيل CSV
                      </button>
                    )}
                  </div>

                  {selectedSubs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      لم يتم تصحيح أي ورقة لهذا الامتحان بعد.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2 px-3">اسم الطالب</th>
                            <th className="py-2 px-2">النموذج</th>
                            <th className="py-2 px-2">الدرجة</th>
                            {selectedExam.printConfig.showPercentageAndGrade && (
                              <th className="py-2 px-2">النسبة والتقدير</th>
                            )}
                            <th className="py-2 px-2">الصفحات</th>
                            <th className="py-2 px-2 w-8" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedSubs.map((sub) => (
                            <tr key={sub.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-semibold text-slate-900">{sub.studentName}</td>
                              <td className="py-2 px-2 text-slate-600">
                                {VERSION_LABELS[sub.version] ?? sub.version}
                              </td>
                              <td className="py-2 px-2 font-bold inline-ltr">
                                {sub.score}/{sub.maxScore}
                              </td>
                              {selectedExam.printConfig.showPercentageAndGrade && (
                                <td className="py-2 px-2 text-slate-700">
                                  {sub.percentage}% — {sub.gradeLabel}
                                </td>
                              )}
                              <td className="py-2 px-2 text-slate-500">
                                {Object.keys(sub.pages).length}/{sub.totalPages}
                              </td>
                              <td className="py-2 px-2">
                                <button
                                  onClick={() => {
                                    if (confirm(`حذف نتيجة "${sub.studentName}"؟`)) {
                                      void onDeleteSubmission(sub.id);
                                    }
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
