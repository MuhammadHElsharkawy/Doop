import {
  inspect,
  portableExport,
  RecoveryFailure,
  type Failure,
} from './read-only';
import { RecoveryError } from '../read-only-recovery/legacy-reader';
import type { Witness } from '../portable-v3/candidate-layout';

const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const status = element('status');
const notice = element('notice');
const retry = element<HTMLButtonElement>('retry');
const prepare = element<HTMLButtonElement>('prepare');
const cancel = element<HTMLButtonElement>('cancel');
const download = element<HTMLAnchorElement>('download');
const summary = element('summary');
const url = new URL(location.href);
const name = url.searchParams.get('db') ?? 'doop-workspace';
const requestedLanguage = url.searchParams.get('lang');
let language: 'en' | 'ar' = requestedLanguage === 'ar' ? 'ar' : 'en';
let active: AbortController | undefined;
let witness: Witness | undefined;
let fileUrl: string | undefined;
const translations = {
  en: {
    title: 'Workspace recovery',
    intro:
      'Review a verified workspace and prepare a portable copy in read-only mode.',
    'state-title': 'Workspace status',
    'tasks-label': 'Tasks',
    'habits-label': 'Habits',
    'sessions-label': 'Focus history records',
    prepare: 'Prepare Backup v3',
    retry: 'Check again',
    cancel: 'Cancel export',
    download: 'Download Backup v3',
    preserve:
      'Keep this browser profile to recover a live timer. Backup v3 includes saved Focus history. This page makes no changes to the workspace.',
    checking: 'Checking workspace compatibility.',
    supported: 'Compatible workspace verified. Read-only mode.',
    exporting: 'Preparing and validating Backup v3.',
    ready: 'Backup v3 ready. Download the verified snapshot to keep a copy.',
    cancelled: 'Export cancelled. Workspace unchanged.',
  },
  ar: {
    title: 'استرداد مساحة العمل',
    intro:
      'راجع مساحة العمل المتحقّق منها وجهّز نسخة قابلة للنقل في وضع القراءة فقط.',
    'state-title': 'حالة مساحة العمل',
    'tasks-label': 'المهام',
    'habits-label': 'العادات',
    'sessions-label': 'سجلات التركيز',
    prepare: 'تجهيز نسخة احتياطية بالإصدار 3',
    retry: 'إعادة التحقق',
    cancel: 'إلغاء التصدير',
    download: 'تنزيل النسخة الاحتياطية بالإصدار 3',
    preserve:
      'احتفظ بملف المتصفح الحالي. لا تغيّر صفحة الاسترداد هذه مساحة عملك.',
    checking: 'جارٍ التحقق من توافق مساحة العمل.',
    supported: 'تم التحقق من توافق مساحة العمل. وضع القراءة فقط.',
    exporting: 'جارٍ تجهيز النسخة الاحتياطية بالإصدار 3 والتحقق منها.',
    ready: 'النسخة الاحتياطية جاهزة. نزّل النسخة المتحقّق منها للاحتفاظ بها.',
    cancelled: 'أُلغي التصدير. لم تتغير مساحة العمل.',
  },
};
const errors: Record<Failure | 'export', [string, string]> = {
  missing: [
    'No existing workspace was found.',
    'لم يُعثر على مساحة عمل موجودة.',
  ],
  blocked: [
    'Storage is busy. Close other Doop tabs and check again.',
    'التخزين مشغول. أغلق علامات تبويب Doop الأخرى وأعد التحقق.',
  ],
  storage: [
    'Browser storage is unavailable. Check again in the original browser profile.',
    'تخزين المتصفح غير متاح. أعد التحقق في ملف المتصفح الأصلي.',
  ],
  version: [
    'This database version is unsupported by this recovery release.',
    'إصدار قاعدة البيانات غير مدعوم في إصدار الاسترداد هذا.',
  ],
  layout: [
    'The workspace layout is unsupported or the update is incomplete.',
    'بنية مساحة العمل غير مدعومة أو أن التحديث غير مكتمل.',
  ],
  marker: [
    'The workspace has no verifiable committed compatibility marker.',
    'لا توجد علامة توافق مؤكدة يمكن التحقق منها لمساحة العمل.',
  ],
  data: [
    'One or more workspace records could not be verified.',
    'تعذّر التحقق من سجل واحد أو أكثر في مساحة العمل.',
  ],
  local: [
    'Local recovery state is unsupported or unresolved. Keep the original profile.',
    'حالة الاسترداد المحلية غير مدعومة أو لم تُحسم. احتفظ بملف المتصفح الأصلي.',
  ],
  changed: [
    'The workspace changed. Check again before preparing a copy.',
    'تغيّرت مساحة العمل. أعد التحقق قبل تجهيز نسخة.',
  ],
  bounds: [
    'The workspace exceeds the limits of this recovery release.',
    'تتجاوز مساحة العمل حدود إصدار الاسترداد هذا.',
  ],
  export: [
    'A validated backup could not be prepared.',
    'تعذّر تجهيز نسخة احتياطية متحقّق منها.',
  ],
};

function text(key: keyof typeof translations.en) {
  return translations[language][key];
}
function localize() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  document.title = text('title');
  for (const key of [
    'title',
    'intro',
    'state-title',
    'tasks-label',
    'habits-label',
    'sessions-label',
    'prepare',
    'retry',
    'cancel',
    'download',
    'preserve',
  ] as const)
    element(key).textContent = text(key);
  const link = element<HTMLAnchorElement>('language');
  const target = new URL(url);
  link.lang = language === 'ar' ? 'en' : 'ar';
  link.textContent = language === 'ar' ? 'English' : 'العربية';
  target.searchParams.set('lang', link.lang);
  link.href = target.href;
}

function clearFile() {
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = undefined;
  download.hidden = true;
  download.removeAttribute('href');
}
function failed(error: unknown, operation: 'check' | 'export') {
  witness = undefined;
  prepare.disabled = true;
  summary.hidden = true;
  status.textContent = '';
  const code =
    error instanceof RecoveryFailure
      ? error.code
      : error instanceof RecoveryError
        ? 'bounds'
        : operation === 'check'
          ? 'storage'
          : 'export';
  notice.textContent = errors[code][language === 'ar' ? 1 : 0];
}

async function check() {
  if (active) return;
  const controller = new AbortController();
  active = controller;
  witness = undefined;
  retry.disabled = prepare.disabled = true;
  summary.hidden = true;
  clearFile();
  notice.textContent = '';
  status.textContent = text('checking');
  try {
    const snapshot = await inspect(name, controller.signal);
    if (requestedLanguage !== 'ar' && requestedLanguage !== 'en')
      language = snapshot.preferences.language;
    document.documentElement.dataset['appearance'] =
      snapshot.preferences.appearance;
    localize();
    for (const [index, id] of ['tasks', 'habits', 'sessions'].entries())
      element(id).textContent = new Intl.NumberFormat(language).format(
        snapshot.counts[index],
      );
    witness = snapshot.witness;
    summary.hidden = false;
    prepare.disabled = false;
    status.textContent = text('supported');
  } catch (error) {
    failed(error, 'check');
  } finally {
    retry.disabled = false;
    active = undefined;
  }
}

async function exportSnapshot() {
  if (active || !witness) return;
  const controller = new AbortController();
  active = controller;
  retry.disabled = prepare.disabled = true;
  cancel.hidden = false;
  clearFile();
  notice.textContent = '';
  status.textContent = text('exporting');
  try {
    const file = await portableExport(name, witness, controller.signal);
    controller.signal.throwIfAborted();
    fileUrl = URL.createObjectURL(file);
    download.href = fileUrl;
    download.hidden = false;
    status.textContent = text('ready');
  } catch (error) {
    if (controller.signal.aborted) status.textContent = text('cancelled');
    else failed(error, 'export');
  } finally {
    cancel.hidden = true;
    retry.disabled = false;
    prepare.disabled = !witness;
    active = undefined;
  }
}

localize();
retry.addEventListener('click', () => void check());
prepare.addEventListener('click', () => void exportSnapshot());
cancel.addEventListener('click', () => active?.abort());
addEventListener('pagehide', () => {
  active?.abort();
  clearFile();
});
addEventListener('pageshow', (event) => {
  if (event.persisted) void check();
});
void check();
