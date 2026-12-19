import { useCallback, useEffect, useState } from 'react';
import { Camera, FolderOpen, Plus, Settings } from 'lucide-react';
import type { AppSettings, Exam, StudentSubmission } from './types/exam';
import {
  deleteExam,
  deleteSubmission,
  getAllExams,
  getAllSubmissions,
  getSettings,
  saveExam,
  saveSettings,
} from './lib/db';
import { loadRememberedPassword, verifyPassword } from './lib/crypto';
import { flushSyncQueue } from './lib/sheetsSync';
import { PasswordGate } from './components/PasswordGate';
import { ArchivePage } from './pages/ArchivePage';
import { ExamEditorPage } from './pages/ExamEditorPage';
import { PrintPreviewPage } from './pages/PrintPreviewPage';
import { ScannerPage } from './pages/ScannerPage';
import { SettingsPage } from './pages/SettingsPage';

type Route = 'archive' | 'editor' | 'print' | 'scanner' | 'settings';

export default function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<StudentSubmission[]>([]);
  const [route, setRoute] = useState<Route>('archive');
  const [activeExam, setActiveExam] = useState<Exam | null>(null);

  const reloadData = useCallback(async () => {
    const [exList, subList] = await Promise.all([getAllExams(), getAllSubmissions()]);
    setExams(exList);
    setSubmissions(subList);
  }, []);

  useEffect(() => {
    const init = async () => {
      const s = await getSettings();
      setSettings(s);
      if (s.passwordVerifier) {
        const cached = loadRememberedPassword();
        if (cached && (await verifyPassword(cached, s.passwordVerifier))) {
          setPassword(cached);
        }
      }
      await reloadData();
    };
    void init();
  }, [reloadData]);

  // Auto-flush offline Google Sheets sync queue when back online
  useEffect(() => {
    const onOnline = () => {
      void flushSyncQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  if (!settings) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm">
        جاري التحميل...
      </div>
    );
  }

  if (!password) {
    return (
      <PasswordGate
        settings={settings}
        onUnlocked={async (pwd, updated) => {
          if (updated) {
            await saveSettings(updated);
            setSettings(updated);
          }
          setPassword(pwd);
        }}
      />
    );
  }

  const handleSaveExam = async (exam: Exam, goToPrint?: boolean) => {
    await saveExam(exam);
    await reloadData();
    setActiveExam(exam);
    setRoute(goToPrint ? 'print' : 'archive');
  };

  const handleUpdateConfig = async (updated: Exam) => {
    await saveExam(updated);
    setActiveExam(updated);
    setExams((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleDeleteExam = async (id: string) => {
    await deleteExam(id);
    if (activeExam?.id === id) setActiveExam(null);
    await reloadData();
  };

  const handleDeleteSub = async (id: string) => {
    await deleteSubmission(id);
    await reloadData();
  };

  const handleSaveSettings = async (updated: AppSettings) => {
    await saveSettings(updated);
    setSettings(updated);
  };

  if (route === 'print' && activeExam) {
    return (
      <PrintPreviewPage
        exam={activeExam}
        password={password}
        onUpdateConfig={handleUpdateConfig}
        onEditQuestions={() => setRoute('editor')}
        onBack={() => setRoute('archive')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Main App Navbar */}
      <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2">
        <button
          onClick={() => setRoute('archive')}
          className="font-extrabold text-slate-900 text-base sm:text-lg tracking-tight cursor-pointer"
        >
          المصحح الذكي
        </button>

        <nav className="flex items-center gap-1 sm:gap-1.5">
          <NavBtn
            active={route === 'archive'}
            onClick={() => setRoute('archive')}
            icon={<FolderOpen className="w-4 h-4" />}
            label="امتحاناتي"
          />
          <NavBtn
            active={route === 'editor'}
            onClick={() => {
              setActiveExam(null);
              setRoute('editor');
            }}
            icon={<Plus className="w-4 h-4" />}
            label="جديد"
          />
          <NavBtn
            active={route === 'scanner'}
            onClick={() => setRoute('scanner')}
            icon={<Camera className="w-4 h-4" />}
            label="تصحيح"
          />
          <NavBtn
            active={route === 'settings'}
            onClick={() => setRoute('settings')}
            icon={<Settings className="w-4 h-4" />}
            label="الإعدادات"
          />
        </nav>
      </header>

      <div className="flex-1">
        {route === 'archive' && (
          <ArchivePage
            exams={exams}
            submissions={submissions}
            onCreateNew={() => {
              setActiveExam(null);
              setRoute('editor');
            }}
            onEditExam={(exam) => {
              setActiveExam(exam);
              setRoute('editor');
            }}
            onPrintExam={(exam) => {
              setActiveExam(exam);
              setRoute('print');
            }}
            onScanExam={(exam) => {
              setActiveExam(exam);
              setRoute('scanner');
            }}
            onDeleteExam={handleDeleteExam}
            onDeleteSubmission={handleDeleteSub}
            onReloadData={reloadData}
          />
        )}

        {route === 'editor' && (
          <ExamEditorPage
            initialExam={activeExam}
            onSave={handleSaveExam}
            onCancel={() => setRoute('archive')}
          />
        )}

        {route === 'scanner' && (
          <ScannerPage
            exams={exams}
            password={password}
            settings={settings}
            preselectedExamId={activeExam?.id}
            onSubmissionSaved={reloadData}
          />
        )}

        {route === 'settings' && (
          <SettingsPage
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onPasswordChanged={(pwd) => setPassword(pwd)}
          />
        )}
      </div>
    </div>
  );
}

function NavBtn({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
        active
          ? 'bg-slate-900 text-white'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
