import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Edit3, ImageDown, Lightbulb, Printer } from 'lucide-react';
import { toPng } from 'html-to-image';
import type {
  BubbleSizeOption,
  Exam,
  FontSizeOption,
  OrientationSetting,
  PrintConfig,
  SheetHeaderConfig,
} from '../types/exam';
import { buildExamVersions, getTotalExamPoints } from '../lib/shuffle';
import { paginateExamVersion } from '../lib/layout';
import { buildZipBlob, triggerBlobDownload, type ZipEntry } from '../lib/zip';
import { SheetPage } from '../components/SheetPage';

interface PrintPreviewPageProps {
  exam: Exam;
  password: string;
  onUpdateConfig: (updated: Exam) => Promise<void>;
  onEditQuestions: () => void;
  onBack: () => void;
}

export const PrintPreviewPage: React.FC<PrintPreviewPageProps> = ({
  exam,
  password,
  onUpdateConfig,
  onEditQuestions,
  onBack,
}) => {
  const [config, setConfig] = useState<PrintConfig>(exam.printConfig);
  const [previewScale, setPreviewScale] = useState(0.72);
  const [activeVersionTab, setActiveVersionTab] = useState<'all' | string>('all');
  const [exportingImages, setExportingImages] = useState(false);
  const sheetContainersRef = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setConfig(exam.printConfig);
  }, [exam.id]);

  // Adjust scale for narrower screens
  useEffect(() => {
    const updateScale = () => {
      const avail = window.innerWidth - 360;
      if (window.innerWidth < 1024) {
        setPreviewScale(Math.max(0.38, Math.min(0.85, (window.innerWidth - 40) / 800)));
      } else {
        setPreviewScale(Math.max(0.5, Math.min(0.9, avail / 820)));
      }
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  const examWithConfig = useMemo(() => ({ ...exam, printConfig: config }), [exam, config]);
  const versions = useMemo(() => buildExamVersions(examWithConfig), [examWithConfig]);
  const totalPoints = useMemo(() => getTotalExamPoints(exam), [exam]);

  const paginatedByVersion = useMemo(
    () => versions.map((ver) => ({ version: ver, ...paginateExamVersion(ver, config) })),
    [versions, config],
  );

  const recommendation = paginatedByVersion[0]?.recommendation;
  const resolvedOrientation =
    config.orientation === 'auto' ? recommendation?.recommended ?? 'portrait' : config.orientation;

  const commitConfig = (next: PrintConfig) => {
    setConfig(next);
    void onUpdateConfig({ ...exam, printConfig: next, updatedAt: Date.now() });
  };

  const updateHeader = (patch: Partial<SheetHeaderConfig>) => {
    commitConfig({ ...config, header: { ...config.header, ...patch } });
  };

  const handlePrint = () => {
    // Inject dynamic @page size rule so browser print defaults to portrait/landscape automatically
    let styleEl = document.getElementById('dynamic-page-orientation');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-orientation';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: A4 ${resolvedOrientation}; margin: 0; } }`;
    window.print();
  };

  const handleExportImages = async () => {
    setExportingImages(true);
    try {
      const entries: ZipEntry[] = [];
      for (const { version, sheets } of visibleVersions) {
        for (const sheet of sheets) {
          const key = `${version.code}_${sheet.pageIndex}`;
          const wrapper = sheetContainersRef.current[key];
          const sheetEl = wrapper?.querySelector('.exam-sheet') as HTMLElement | null;
          if (!sheetEl) continue;

          const dataUrl = await toPng(sheetEl, {
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            cacheBust: true,
            style: {
              transform: 'none',
              margin: '0',
              boxShadow: 'none',
              border: 'none',
            },
          });

          const res = await fetch(dataUrl);
          const bytes = new Uint8Array(await res.arrayBuffer());
          entries.push({
            name: `${exam.title}-نموذج-${version.code}-صفحة-${sheet.pageIndex + 1}.png`,
            data: bytes,
          });
        }
      }

      if (entries.length === 0) {
        alert('لم يتم العثور على صفحات لتصديرها.');
        return;
      }

      if (entries.length === 1) {
        const singleBlob = new Blob([entries[0].data.slice().buffer as ArrayBuffer], {
          type: 'image/png',
        });
        triggerBlobDownload(singleBlob, entries[0].name);
      } else {
        const zipBlob = buildZipBlob(entries);
        triggerBlobDownload(zipBlob, `${exam.title}-صور.zip`);
      }
    } catch (err) {
      alert(err instanceof Error ? `تعذّر تصدير الصور: ${err.message}` : 'تعذّر تصدير الصور.');
    } finally {
      setExportingImages(false);
    }
  };

  const visibleVersions =
    activeVersionTab === 'all'
      ? paginatedByVersion
      : paginatedByVersion.filter((item) => item.version.code === activeVersionTab);

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Top Toolbar (hidden on print) */}
      <div className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            رجوع
          </button>
          <span className="font-bold text-slate-900 truncate max-w-[200px] sm:max-w-xs">
            معاينة الطباعة: {exam.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onEditQuestions}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            تعديل الأسئلة
          </button>
          <button
            onClick={handleExportImages}
            disabled={exportingImages}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            <ImageDown className="w-4 h-4" />
            {exportingImages ? 'جاري التصدير...' : 'تحميل صور (ZIP)'}
          </button>
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            طباعة / حفظ PDF
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row">
        {/* Controls Sidebar (hidden on print) */}
        <aside className="no-print w-full lg:w-[340px] shrink-0 bg-white border-b lg:border-b-0 lg:border-l border-slate-200 p-4 space-y-5 overflow-y-auto lg:h-[calc(100vh-61px)]">
          {/* Smart Orientation Suggestion */}
          {recommendation && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex gap-2">
              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <div className="font-bold mb-0.5">
                  الاقتراح الذكي: {recommendation.recommended === 'landscape' ? 'أفقي' : 'عمودي'}
                </div>
                <p>{recommendation.reason}</p>
              </div>
            </div>
          )}

          {/* Layout Options */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">إعدادات الورقة</h3>

            <div>
              <label className="block text-xs text-slate-600 mb-1">اتجاه الصفحة</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['auto', 'تلقائي'],
                    ['portrait', 'عمودي'],
                    ['landscape', 'أفقي'],
                  ] as [OrientationSetting, string][]
                ).map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => commitConfig({ ...config, orientation: val })}
                    className={`py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      config.orientation === val
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">حجم الخط</label>
                <select
                  value={config.fontSize}
                  onChange={(e) =>
                    commitConfig({ ...config, fontSize: e.target.value as FontSizeOption })
                  }
                  className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="sm">صغير</option>
                  <option value="md">متوسط</option>
                  <option value="lg">كبير</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-600 mb-1">حجم الدوائر</label>
                <select
                  value={config.bubbleSize}
                  onChange={(e) =>
                    commitConfig({ ...config, bubbleSize: e.target.value as BubbleSizeOption })
                  }
                  className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="normal">عادي</option>
                  <option value="large">كبير (للابتدائي)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">عدد النماذج (منع الغش)</label>
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    onClick={() => commitConfig({ ...config, versionCount: n })}
                    className={`py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      config.versionCount === n
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {n === 1 ? '1' : `${n} نماذج`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Customizable Header Toggles */}
          <div className="space-y-2.5 border-t border-slate-200 pt-4">
            <h3 className="text-sm font-bold text-slate-900">عناصر رأس الورقة (Header)</h3>

            <HeaderToggle
              label="عنوان الامتحان"
              checked={config.header.showTitle}
              onChange={(v) => updateHeader({ showTitle: v })}
              inputValue={config.header.title}
              onInputChange={(t) => updateHeader({ title: t })}
              placeholder="مثال: اختبار قصير"
            />
            <HeaderToggle
              label="المادة"
              checked={config.header.showSubject}
              onChange={(v) => updateHeader({ showSubject: v })}
              inputValue={config.header.subject}
              onInputChange={(t) => updateHeader({ subject: t })}
              placeholder="مثال: البرمجة"
            />
            <HeaderToggle
              label="الصف الدراسي"
              checked={config.header.showGrade}
              onChange={(v) => updateHeader({ showGrade: v })}
              inputValue={config.header.grade}
              onInputChange={(t) => updateHeader({ grade: t })}
              placeholder="مثال: الرابع الابتدائي"
            />
            <HeaderToggle
              label="اسم المدرسة"
              checked={config.header.showSchool}
              onChange={(v) => updateHeader({ showSchool: v })}
              inputValue={config.header.school}
              onInputChange={(t) => updateHeader({ school: t })}
              placeholder="اختياري"
            />
            <HeaderToggle
              label="اسم المعلم"
              checked={config.header.showTeacher}
              onChange={(v) => updateHeader({ showTeacher: v })}
              inputValue={config.header.teacher}
              onInputChange={(t) => updateHeader({ teacher: t })}
              placeholder="اختياري"
            />

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.header.showStudentName}
                  onChange={(e) => updateHeader({ showStudentName: e.target.checked })}
                />
                <span>اسم الطالب</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.header.showClass}
                  onChange={(e) => updateHeader({ showClass: e.target.checked })}
                />
                <span>الفصل</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.header.showDate}
                  onChange={(e) => updateHeader({ showDate: e.target.checked })}
                />
                <span>التاريخ</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.header.showScoreBox}
                  onChange={(e) => updateHeader({ showScoreBox: e.target.checked })}
                />
                <span>مربع الدرجة (كسر)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer col-span-2">
                <input
                  type="checkbox"
                  checked={config.header.showInstructions}
                  onChange={(e) => updateHeader({ showInstructions: e.target.checked })}
                />
                <span>سطر تعليمات التظليل</span>
              </label>
            </div>

            {config.header.showDate && (
              <input
                type="text"
                value={config.header.dateText}
                onChange={(e) => updateHeader({ dateText: e.target.value })}
                placeholder="تاريخ ثابت (اتركه فارغاً لسطر نقط)"
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
              />
            )}
          </div>

          {/* Version Filter for Preview */}
          {versions.length > 1 && (
            <div className="border-t border-slate-200 pt-3">
              <div className="text-xs font-semibold text-slate-600 mb-1.5">عرض النماذج:</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setActiveVersionTab('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                    activeVersionTab === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'border-slate-300'
                  }`}
                >
                  الكل
                </button>
                {versions.map((v) => (
                  <button
                    key={v.code}
                    onClick={() => setActiveVersionTab(v.code)}
                    className={`px-2.5 py-1 rounded-lg text-xs border cursor-pointer ${
                      activeVersionTab === v.code
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-300'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Zoom slider */}
          <div className="border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
              <span>تكبير المعاينة</span>
              <span>{Math.round(previewScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={previewScale}
              onChange={(e) => setPreviewScale(Number(e.target.value))}
              className="w-full"
            />
          </div>
        </aside>

        {/* Preview Canvas (and Print Container) */}
        <main className="print-only-container flex-1 p-4 sm:p-8 overflow-auto space-y-6 flex flex-col items-center">
          {visibleVersions.map(({ version, sheets }) =>
            sheets.map((sheet) => (
              <div
                key={`${version.code}_${sheet.pageIndex}`}
                className="print-sheet-item flex flex-col items-center"
              >
                <div className="no-print text-xs font-semibold text-slate-500 mb-2">
                  {version.label} — صفحة {sheet.pageIndex + 1} من {sheet.totalPages} (
                  {sheet.orientation === 'landscape' ? 'أفقي' : 'عمودي'})
                </div>
                <div
                  ref={(el) => {
                    sheetContainersRef.current[`${version.code}_${sheet.pageIndex}`] = el;
                  }}
                  className="print-scale-wrapper"
                  style={{
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top center',
                    marginBottom: `calc((${sheet.orientation === 'landscape' ? '210mm' : '297mm'}) * ${
                      previewScale - 1
                    })`,
                  }}
                >
                  <SheetPage
                    exam={examWithConfig}
                    version={version}
                    sheet={sheet}
                    config={config}
                    totalExamPoints={totalPoints}
                    password={password}
                  />
                </div>
              </div>
            )),
          )}
        </main>
      </div>
    </div>
  );
};

interface HeaderToggleProps {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  inputValue: string;
  onInputChange: (val: string) => void;
  placeholder: string;
}

const HeaderToggle: React.FC<HeaderToggleProps> = ({
  label,
  checked,
  onChange,
  inputValue,
  onInputChange,
  placeholder,
}) => (
  <div className="space-y-1">
    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
    {checked && (
      <input
        type="text"
        value={inputValue}
        onChange={(e) => onInputChange(e.target.value)}
        placeholder={placeholder}
        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
      />
    )}
  </div>
);
