import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { createPasswordVerifier, rememberPasswordLocally, verifyPassword } from '../lib/crypto';
import type { AppSettings } from '../types/exam';

interface PasswordGateProps {
  settings: AppSettings;
  onUnlocked: (password: string, updatedSettings?: AppSettings) => void;
}

export const PasswordGate: React.FC<PasswordGateProps> = ({ settings, onUnlocked }) => {
  const isFirstTime = !settings.passwordVerifier;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pwd = password.trim();
    if (pwd.length < 4) {
      setError('كلمة السر يجب أن تكون 4 أحرف أو أرقام على الأقل.');
      return;
    }

    setBusy(true);
    try {
      if (isFirstTime) {
        if (pwd !== confirm.trim()) {
          setError('كلمتا السر غير متطابقتين.');
          return;
        }
        const verifier = await createPasswordVerifier(pwd);
        const updated: AppSettings = { ...settings, passwordVerifier: verifier };
        if (remember) rememberPasswordLocally(pwd);
        onUnlocked(pwd, updated);
      } else {
        const ok = await verifyPassword(pwd, settings.passwordVerifier!);
        if (!ok) {
          setError('كلمة السر غير صحيحة.');
          return;
        }
        if (remember) rememberPasswordLocally(pwd);
        onUnlocked(pwd);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center mb-3">
            {isFirstTime ? <ShieldCheck className="w-7 h-7" /> : <Lock className="w-7 h-7" />}
          </div>
          <h1 className="text-2xl font-bold text-slate-900">المصحح الذكي</h1>
          <p className="text-sm text-slate-600 mt-1">
            {isFirstTime
              ? 'أنشئ كلمة سر خاصة بك لتشفير الإجابات داخل الـ QR Code في كل ورقة امتحان.'
              : 'أدخل كلمة السر لفتح التطبيق وفك تشفير أوراقك.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {isFirstTime ? 'كلمة السر الجديدة' : 'كلمة السر'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="مثال: 123456 أو كلمة سر قوية"
                className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900"
                autoFocus
              />
            </div>
          </div>

          {isFirstTime && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">تأكيد كلمة السر</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="أعد كتابة كلمة السر"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900"
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>حفظ كلمة السر على هذا الجهاز للدخول السريع</span>
          </label>

          {error && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2.5 rounded-xl transition disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'جاري التحقق...' : isFirstTime ? 'حفظ كلمة السر وبدء الاستخدام' : 'دخول'}
          </button>

          {isFirstTime && (
            <p className="text-xs text-slate-500 leading-relaxed text-center pt-1">
              احتفظ بكلمة السر في مكان آمن — ستحتاج نفس كلمة السر إذا أردت تصحيح أوراقك من جهاز آخر.
            </p>
          )}
        </form>
      </div>
    </div>
  );
};
