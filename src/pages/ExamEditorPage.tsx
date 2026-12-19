import React, { useState } from 'react';
import {
  ClipboardPaste,
  Code2,
  Pin,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_PRINT_CONFIG,
  getChoiceLabel,
  type ChoiceLabelStyle,
  type Exam,
  type Question,
  type QuestionType,
} from '../types/exam';
import { parseQuestionsFromText, SAMPLE_PASTE_TEXT } from '../lib/parser';
import { RichText } from '../components/RichText';

interface ExamEditorPageProps {
  initialExam?: Exam | null;
  onSave: (exam: Exam, goToPrint?: boolean) => Promise<void>;
  onCancel: () => void;
}

function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyQuestion(type: QuestionType = 'mcq'): Question {
  if (type === 'tf') {
    return {
      id: uid('q'),
      type: 'tf',
      text: '',
      choices: [
        { id: uid('c'), text: 'صح' },
        { id: uid('c'), text: 'خطأ' },
      ],
      correctIndex: 0,
      points: 1,
      pinChoices: true,
      labelStyle: 'ar',
    };
  }
  return {
    id: uid('q'),
    type: 'mcq',
    text: '',
    choices: [
      { id: uid('c'), text: '' },
      { id: uid('c'), text: '' },
      { id: uid('c'), text: '' },
      { id: uid('c'), text: '' },
    ],
    correctIndex: 0,
    points: 1,
    pinChoices: false,
    labelStyle: 'ar',
  };
}

export const ExamEditorPage: React.FC<ExamEditorPageProps> = ({
  initialExam,
  onSave,
  onCancel,
}) => {
  const [title, setTitle] = useState(initialExam?.title ?? 'اختبار جديد');
  const [questions, setQuestions] = useState<Question[]>(
    initialExam?.questions?.length ? initialExam.questions : [createEmptyQuestion('mcq')],
  );
  const [tab, setTab] = useState<'manual' | 'paste'>('manual');
  const [pasteText, setPasteText] = useState('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const totalPoints = questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);

  const updateQuestion = (id: string, patch: Partial<Question>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const addQuestion = (type: QuestionType) => {
    setQuestions((prev) => [...prev, createEmptyQuestion(type)]);
  };

  const removeQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const addChoice = (qId: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || q.choices.length >= 5) return q;
        return { ...q, choices: [...q.choices, { id: uid('c'), text: '' }] };
      }),
    );
  };

  const removeChoice = (qId: string, cIndex: number) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || q.choices.length <= 2) return q;
        const choices = q.choices.filter((_, i) => i !== cIndex);
        const correctIndex = Math.min(q.correctIndex, choices.length - 1);
        return { ...q, choices, correctIndex };
      }),
    );
  };

  const handleParsePaste = (replaceAll: boolean) => {
    const res = parseQuestionsFromText(pasteText);
    setParseWarnings(res.warnings);
    if (res.questions.length === 0) return;
    setQuestions((prev) => (replaceAll ? res.questions : [...prev, ...res.questions]));
    setTab('manual');
  };

  const handleSave = async (goToPrint: boolean) => {
    const cleanQuestions = questions.filter((q) => q.text.trim() || q.codeBlock?.trim());
    if (cleanQuestions.length === 0) {
      alert('أضف سؤالاً واحداً على الأقل قبل الحفظ.');
      return;
    }

    setSaving(true);
    try {
      const now = Date.now();
      const exam: Exam = {
        id: initialExam?.id ?? uid('ex'),
        title: title.trim() || 'اختبار بدون عنوان',
        createdAt: initialExam?.createdAt ?? now,
        updatedAt: now,
        questions: cleanQuestions,
        printConfig: initialExam?.printConfig
          ? {
              ...initialExam.printConfig,
              header: {
                ...initialExam.printConfig.header,
                title: title.trim() || initialExam.printConfig.header.title,
              },
            }
          : {
              ...DEFAULT_PRINT_CONFIG,
              header: {
                ...DEFAULT_PRINT_CONFIG.header,
                title: title.trim() || 'اختبار قصير',
              },
            },
      };
      await onSave(exam, goToPrint);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex-1 min-w-[220px]">
          <label className="block text-xs font-medium text-slate-500 mb-1">اسم الامتحان</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: اختبار بايثون - الوحدة الأولى"
            className="w-full text-lg font-bold text-slate-900 border border-slate-300 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </div>

        <div className="flex items-center gap-2 text-sm text-slate-600 bg-slate-100 px-3 py-2 rounded-xl">
          <span>{questions.length} سؤال</span>
          <span className="text-slate-300">|</span>
          <span className="font-bold text-slate-900">{totalPoints} درجة</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium cursor-pointer"
          >
            إلغاء
          </button>
          <button
            disabled={saving}
            onClick={() => handleSave(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 text-sm font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            حفظ
          </button>
          <button
            disabled={saving}
            onClick={() => handleSave(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            حفظ ومعاينة الطباعة
          </button>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="flex items-center gap-2 bg-slate-200/70 p-1 rounded-xl w-fit">
        <button
          onClick={() => setTab('manual')}
          className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
            tab === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          تعديل يدوي ({questions.length})
        </button>
        <button
          onClick={() => setTab('paste')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-semibold transition cursor-pointer ${
            tab === 'paste' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <ClipboardPaste className="w-4 h-4" />
          لصق أسئلة نصية
        </button>
      </div>

      {parseWarnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900 space-y-1">
          <div className="font-bold">ملاحظات بعد تحليل النص:</div>
          <ul className="list-disc pr-5 space-y-0.5">
            {parseWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'paste' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-slate-900">الصق الأسئلة من Word أو WhatsApp أو PDF</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                يدعم العربي والإنجليزي وأكواد Python داخل <code>```python ... ```</code> وعلامة <code>*</code> للإجابة الصحيحة.
              </p>
            </div>
            <button
              onClick={() => setPasteText(SAMPLE_PASTE_TEXT)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              إدراج مثال جاهز (عربي + إنجليزي + بايثون)
            </button>
          </div>

          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={14}
            placeholder="الصق الأسئلة هنا..."
            className="w-full font-mono text-sm border border-slate-300 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-slate-900 leading-relaxed"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleParsePaste(false)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
            >
              إضافة للأسئلة الحالية
            </button>
            <button
              onClick={() => handleParsePaste(true)}
              className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold cursor-pointer"
            >
              استبدال كل الأسئلة
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, qIdx) => (
            <div
              key={q.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3"
            >
              {/* Question Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-slate-900 text-white text-sm font-bold inline-flex items-center justify-center">
                    {qIdx + 1}
                  </span>

                  <select
                    value={q.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuestionType;
                      if (nextType === 'tf') {
                        updateQuestion(q.id, {
                          type: 'tf',
                          choices: [
                            { id: uid('c'), text: q.labelStyle === 'en' ? 'True' : 'صح' },
                            { id: uid('c'), text: q.labelStyle === 'en' ? 'False' : 'خطأ' },
                          ],
                          correctIndex: 0,
                          pinChoices: true,
                        });
                      } else {
                        updateQuestion(q.id, {
                          type: 'mcq',
                          choices: [
                            { id: uid('c'), text: '' },
                            { id: uid('c'), text: '' },
                            { id: uid('c'), text: '' },
                            { id: uid('c'), text: '' },
                          ],
                          correctIndex: 0,
                          pinChoices: false,
                        });
                      }
                    }}
                    className="text-xs font-semibold border border-slate-300 rounded-lg px-2 py-1 bg-slate-50"
                  >
                    <option value="mcq">اختيار من متعدد</option>
                    <option value="tf">صح / خطأ</option>
                  </select>

                  <select
                    value={q.labelStyle ?? 'ar'}
                    onChange={(e) =>
                      updateQuestion(q.id, { labelStyle: e.target.value as ChoiceLabelStyle })
                    }
                    className="text-xs border border-slate-300 rounded-lg px-2 py-1 bg-white"
                    title="أسلوب ترقيم الاختيارات"
                  >
                    <option value="ar">أ / ب / ج / د</option>
                    <option value="en">A / B / C / D</option>
                    <option value="num">1 / 2 / 3 / 4</option>
                  </select>

                  <label className="inline-flex items-center gap-1 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                    <span>الدرجة:</span>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={q.points}
                      onChange={(e) =>
                        updateQuestion(q.id, { points: Math.max(0.5, Number(e.target.value) || 1) })
                      }
                      className="w-12 text-center font-bold bg-transparent focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  {q.type === 'mcq' && (
                    <button
                      onClick={() => updateQuestion(q.id, { pinChoices: !q.pinChoices })}
                      className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                        q.pinChoices
                          ? 'bg-amber-50 border-amber-300 text-amber-800 font-semibold'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                      title="تثبيت ترتيب الاختيارات عند عمل أكثر من نموذج (مثل جميع ما سبق)"
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {q.pinChoices ? 'الاختيارات مثبتة' : 'تثبيت الترتيب'}
                    </button>
                  )}

                  <button
                    onClick={() =>
                      updateQuestion(q.id, {
                        codeBlock: q.codeBlock === undefined ? 'print("Hello")' : undefined,
                      })
                    }
                    className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                      q.codeBlock !== undefined
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    كود
                  </button>

                  <button
                    onClick={() => removeQuestion(q.id)}
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 cursor-pointer"
                    title="حذف السؤال"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Question Text */}
              <div>
                <textarea
                  value={q.text}
                  onChange={(e) => updateQuestion(q.id, { text: e.target.value })}
                  rows={2}
                  placeholder="اكتب نص السؤال هنا... (يمكن استخدام `print(x)` للكود المضمّن)"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                {q.text.includes('`') && (
                  <div className="mt-1 text-xs text-slate-500">
                    معاينة: <RichText text={q.text} className="text-slate-800 font-medium" />
                  </div>
                )}
              </div>

              {/* Optional Python Code Block */}
              {q.codeBlock !== undefined && (
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    كود Python / برمجة (اتجاه LTR معزول تلقائياً)
                  </label>
                  <textarea
                    value={q.codeBlock}
                    onChange={(e) => updateQuestion(q.id, { codeBlock: e.target.value })}
                    rows={4}
                    dir="ltr"
                    className="w-full code-ltr font-mono text-xs bg-slate-50 border border-slate-300 rounded-xl p-2.5 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}

              {/* Choices */}
              <div className="space-y-2">
                {q.choices.map((c, ci) => (
                  <div key={c.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateQuestion(q.id, { correctIndex: ci })}
                      className={`w-8 h-8 rounded-full border-2 text-xs font-bold shrink-0 transition cursor-pointer ${
                        q.correctIndex === ci
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 text-slate-600 hover:border-slate-500'
                      }`}
                      title="انقر لتحديد الإجابة الصحيحة"
                    >
                      {getChoiceLabel(ci, q.labelStyle)}
                    </button>

                    <input
                      type="text"
                      value={c.text}
                      dir={c.isCode ? 'ltr' : 'auto'}
                      onChange={(e) => {
                        const updated = q.choices.map((ch, idx) =>
                          idx === ci ? { ...ch, text: e.target.value } : ch,
                        );
                        updateQuestion(q.id, { choices: updated });
                      }}
                      placeholder={`الاختيار ${getChoiceLabel(ci, q.labelStyle)}`}
                      className={`flex-1 border border-slate-300 rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 ${
                        c.isCode ? 'font-mono code-ltr' : ''
                      }`}
                    />

                    {q.type === 'mcq' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = q.choices.map((ch, idx) =>
                              idx === ci ? { ...ch, isCode: !ch.isCode } : ch,
                            );
                            updateQuestion(q.id, { choices: updated });
                          }}
                          className={`text-[11px] px-2 py-1 rounded-lg border shrink-0 cursor-pointer ${
                            c.isCode
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'border-slate-200 text-slate-500'
                          }`}
                          title="عرض الاختيار ككود LTR"
                        >
                          {'</>'}
                        </button>

                        {q.choices.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeChoice(q.id, ci)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="حذف الاختيار"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ))}

                {q.type === 'mcq' && q.choices.length < 5 && (
                  <button
                    type="button"
                    onClick={() => addChoice(q.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 pt-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة اختيار ({q.choices.length}/5)
                  </button>
                )}
              </div>
            </div>
          ))}

          {/* Add Question Buttons */}
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              onClick={() => addQuestion('mcq')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-dashed border-slate-400 hover:border-slate-900 text-slate-800 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة سؤال اختيار من متعدد
            </button>
            <button
              onClick={() => addQuestion('tf')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-dashed border-slate-400 hover:border-slate-900 text-slate-800 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة سؤال صح / خطأ
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
