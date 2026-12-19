import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, Sheet, Volume2 } from 'lucide-react';
import type { AppSettings } from '../types/exam';
import { clearRememberedPassword, createPasswordVerifier, rememberPasswordLocally } from '../lib/crypto';
import { getSyncQueue } from '../lib/db';
import { flushSyncQueue, GOOGLE_APPS_SCRIPT_SNIPPET } from '../lib/sheetsSync';

interface SettingsPageProps {
  settings: AppSettings;
  onSaveSettings: (updated: AppSettings) => Promise<void>;
  onPasswordChanged: (newPassword: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  onSaveSettings,
  onPasswordChanged,
}) => {
  const [webhookUrl, setWebhookUrl] = useState(settings.sheetsWebhookUrl ?? '');
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [vibrateEnabled, setVibrateEnabled] = useState(settings.vibrateEnabled);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(settings.autoCaptureEnabled);
  const [queueCount, setQueueCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState('');
  const [copied, setCopied] = useState(false);

  const [newPwd, setNewPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    void getSyncQueue().then((q) => setQueueCount(q.length));
  }, []);

  const handleSave = async () => {
    await onSaveSettings({
      ...settings,
      sheetsWebhookUrl: webhookUrl.trim(),
      soundEnabled,
      vibrateEnabled,
      autoCaptureEnabled,
    });
    setSavedMsg('تم حفظ الإعدادات بنجاح.');
    setTimeout(() => setSavedMsg(''), 2500);
  };

  const handleFlushQueue = async () => {
    setSyncStatus('جاري المزامنة...');
    const res = await flushSyncQueue();
    setQueueCount(res.remaining);
    setSyncStatus(
      res.sent > 0
        ? `تم إرسال ${res.sent} نتيجة إلى Google Sheets (المتبقي: ${res.remaining}).`
        : `لم يتم إرسال نتائج جديدة (المتبقي: ${res.remaining}).`,
    );
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert('تعذّر النسخ تلقائياً، انسخ الكود يدوياً.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.trim().length < 4) {
      setPwdMsg('كلمة السر الجديدة يجب أن تكون 4 أحرف على الأقل.');
      return;
    }
    const verifier = await createPasswordVerifier(newPwd.trim());
    await onSaveSettings({ ...settings, passwordVerifier: verifier });
    rememberPasswordLocally(newPwd.trim());
    onPasswordChanged(newPwd.trim());
    setNewPwd('');
    setPwdMsg('تم تحديث كلمة السر (تذكر أن الأوراق القديمة تظل مشفرة بكلمة السر السابقة).');
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">الإعدادات</h1>

      {/* Camera & Feedback */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Volume2 className="w-5 h-5" />
          <span>إعدادات الكاميرا والتصحيح</span>
        </div>

        <label className="flex items-center justify-between text-sm cursor-pointer">
          <span>التقاط وتصحيح تلقائي بمجرد رؤية الزوايا الأربع</span>
          <input
            type="checkbox"
            checked={autoCaptureEnabled}
            onChange={(e) => setAutoCaptureEnabled(e.target.checked)}
            className="w-4 h-4"
          />
        </label>

        <label className="flex items-center justify-between text-sm cursor-pointer">
          <span>صوت "بيب" خفيف عند التقاط الورقة</span>
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
            className="w-4 h-4"
          />
        </label>

        <label className="flex items-center justify-between text-sm cursor-pointer">
          <span>اهتزاز خفيف على الموبايل عند التصحيح</span>
          <input
            type="checkbox"
            checked={vibrateEnabled}
            onChange={(e) => setVibrateEnabled(e.target.checked)}
            className="w-4 h-4"
          />
        </label>

        <div className="pt-2 flex items-center gap-3">
          <button
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
          >
            حفظ الإعدادات
          </button>
          {savedMsg && <span className="text-xs text-emerald-700 font-semibold">{savedMsg}</span>}
        </div>
      </div>

      {/* Google Sheets Integration */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Sheet className="w-5 h-5 text-emerald-600" />
          <span>ربط Google Sheets (اختياري)</span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          افتح ملف Google Sheet → Extensions → Apps Script → الصق الكود أدناه → Deploy كـ Web App (Anyone) ثم ضع الرابط هنا.
        </p>

        <input
          type="url"
          value={webhookUrl}
          onChange={(e) => setWebhookUrl(e.target.value)}
          placeholder="https://script.google.com/macros/s/.../exec"
          dir="ltr"
          className="w-full text-xs font-mono border border-slate-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-slate-900"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            حفظ الرابط
          </button>
          <button
            onClick={handleFlushQueue}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            مزامنة الطابور ({queueCount})
          </button>
          {syncStatus && <span className="text-xs text-slate-600">{syncStatus}</span>}
        </div>

        <div className="relative">
          <button
            onClick={handleCopyScript}
            className="absolute left-2 top-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'تم النسخ' : 'نسخ الكود'}
          </button>
          <pre className="code-ltr font-mono text-[11px] bg-slate-900 text-slate-100 rounded-xl p-3 pt-9 overflow-x-auto leading-relaxed">
            {GOOGLE_APPS_SCRIPT_SNIPPET}
          </pre>
        </div>
      </div>

      {/* Password Management */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <KeyRound className="w-5 h-5" />
          <span>كلمة سر تشفير الـ QR Code</span>
        </div>

        <form onSubmit={handleChangePassword} className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
            placeholder="كلمة سر جديدة (للأوراق القادمة)"
            className="flex-1 min-w-[200px] border border-slate-300 rounded-xl px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold cursor-pointer"
          >
            تغيير كلمة السر
          </button>
        </form>

        {pwdMsg && <p className="text-xs text-slate-600">{pwdMsg}</p>}

        <button
          onClick={() => {
            clearRememberedPassword();
            window.location.reload();
          }}
          className="text-xs text-red-600 hover:underline font-medium cursor-pointer"
        >
          تسجيل الخروج ومسح كلمة السر المحفوظة من هذا الجهاز
        </button>
      </div>
    </div>
  );
};
