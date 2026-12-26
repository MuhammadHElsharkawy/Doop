export const dataOperationMessages = {
  en: {
    clear: 'Clear Productivity Data',
    factory: 'Factory Reset',
    replace: 'Protected Replace',
    merge: 'Merge',
    clearInfo:
      'Remove tasks, habits and Focus history. Keep current appearance, language, timer settings, sounds and daily goal.',
    factoryInfo:
      'Remove productivity data and settings and restore defaults in this workspace. A separate legacy workspace is kept.',
    replaceInfo:
      'Replace this workspace with the validated backup. Backups contain saved history and cycle information.',
    mergeInfo:
      'Combine compatible records with this workspace. Review conflicts before committing.',
    selected: 'Backup validated',
    counts: 'Tasks / habits / Focus sessions',
    current: 'Current',
    imported: 'Backup',
    conflicts: 'Conflicts',
    inspect: 'Compare saved values',
    keep: 'Keep current',
    use: 'Use backup',
    pick: 'Confirm choice',
    prefs: 'Import selected preferences',
    recover: 'Review records that may have been cleared',
    protectedHistory:
      'The backups have a clear-history boundary. Older or incomparable activity requires explicit recovery.',
    safety: 'Write and verify safety backup',
    safetyReady: 'Safety backup written, closed and verified.',
    empty: 'The current workspace was verified empty.',
    unavailable:
      'This browser cannot verify an external safety file for this operation.',
    coordinate:
      'Close other tabs for this workspace and try again. Doop could not confirm they are safe to replace.',
    coordinationUnavailable:
      'This browser cannot verify that other tabs have finished using the workspace.',
    focus:
      'Finish or resolve Focus, pending breaks and unsaved timer results before continuing.',
    drafts: 'Resolve saved drafts and close the open editor before continuing.',
    stale:
      'The workspace changed. Prepare the operation again and verify a new safety backup.',
    blocked:
      'Protected recovery is active. Retry storage validation before changing the workspace.',
    storageRetry: 'Retry storage',
    confirmation: 'Type DELETE to confirm',
    confirm: 'Confirm',
    check: 'Check operation status',
    confirmed: 'The operation was confirmed in storage.',
    missing:
      'No committed receipt was found. Review the workspace before preparing another operation.',
    unknown:
      'The outcome could not be verified. Check operation status before trying again.',
    unchanged: 'The compatible records are already present.',
    incompatible:
      'These selections cannot be applied together. Review the displayed conflicts.',
    invalid: 'This file is unsupported, incompatible or could not be verified.',
    failed:
      'The operation could not be completed. Review the workspace and try again.',
    safetyFailed:
      'The safety file could not be verified. Select an external file and try again.',
    recoveryCopy: 'Download validated Backup v3',
    downloadRequested: 'Backup download requested.',
    status: 'Doop development · IndexedDB v6 · Backup v3',
  },
  ar: {
    clear: 'مسح بيانات الإنتاجية',
    factory: 'إعادة ضبط المصنع',
    replace: 'استبدال محمي',
    merge: 'دمج',
    clearInfo:
      'تُزال المهام والعادات وسجل التركيز مع الاحتفاظ بالمظهر واللغة وإعدادات المؤقت والأصوات والهدف اليومي.',
    factoryInfo:
      'تُحذف بيانات الإنتاجية والإعدادات وتُستعاد القيم الافتراضية في مساحة العمل الحالية. تبقى مساحة العمل القديمة المنفصلة محفوظة.',
    replaceInfo:
      'تُستبدل مساحة العمل بهذه النسخة المتحقق منها. تحتفظ النسخ بالسجل المحفوظ ومعلومات دورة التركيز.',
    mergeInfo:
      'ادمج السجلات المتوافقة مع مساحة العمل الحالية وراجع التعارضات قبل الحفظ.',
    selected: 'تم التحقق من النسخة الاحتياطية',
    counts: 'المهام / العادات / جلسات التركيز',
    current: 'الحالي',
    imported: 'النسخة الاحتياطية',
    conflicts: 'التعارضات',
    inspect: 'مقارنة القيم المحفوظة',
    keep: 'الاحتفاظ بالحالي',
    use: 'استخدام النسخة الاحتياطية',
    pick: 'تأكيد الاختيار',
    prefs: 'استيراد التفضيلات المحددة',
    recover: 'مراجعة سجلات ربما مُسحت',
    protectedHistory:
      'توجد نقطة مسح للسجل. يلزم استرداد صريح للنشاط الأقدم أو غير القابل للمقارنة.',
    safety: 'كتابة نسخة أمان والتحقق منها',
    safetyReady: 'تمت كتابة نسخة الأمان وإغلاقها والتحقق منها.',
    empty: 'تم التحقق من أن مساحة العمل الحالية فارغة.',
    unavailable: 'لا يستطيع هذا المتصفح التحقق من ملف أمان خارجي لهذه العملية.',
    coordinate:
      'أغلق علامات تبويب مساحة العمل الأخرى وحاول مجددًا. تعذّر إثبات أمان استبدالها.',
    coordinationUnavailable:
      'لا يمكن لهذا المتصفح التحقق من انتهاء علامات التبويب الأخرى من استخدام مساحة العمل.',
    focus:
      'أنه جلسات التركيز والاستراحات المعلّقة أو راجع نتائج المؤقت غير المحفوظة قبل المتابعة.',
    drafts: 'راجع المسودات المحفوظة وأغلق المحرر المفتوح قبل المتابعة.',
    stale: 'تغيّرت مساحة العمل. أعد تحضير العملية وتحقق من نسخة أمان جديدة.',
    blocked:
      'الاسترداد المحمي نشط. أعد محاولة التحقق من التخزين قبل تغيير مساحة العمل.',
    storageRetry: 'إعادة محاولة التخزين',
    confirmation: 'اكتب DELETE للتأكيد',
    confirm: 'تأكيد',
    check: 'التحقق من حالة العملية',
    confirmed: 'تم التحقق من العملية في التخزين.',
    missing:
      'لا يوجد إيصال لعملية محفوظة. راجع مساحة العمل قبل تحضير عملية أخرى.',
    unknown: 'تعذّر التحقق من النتيجة. تحقّق من حالة العملية قبل إعادة المحاولة.',
    unchanged: 'السجلات المتوافقة موجودة بالفعل.',
    incompatible: 'لا يمكن تطبيق هذه الاختيارات معًا. راجع التعارضات المعروضة.',
    invalid: 'هذا الملف غير مدعوم أو غير متوافق أو تعذّر التحقق منه.',
    failed: 'تعذّر إكمال العملية. راجع مساحة العمل وحاول مجددًا.',
    safetyFailed: 'تعذّر التحقق من ملف الأمان. اختر ملفًا خارجيًا وحاول مجددًا.',
    recoveryCopy: 'تنزيل نسخة احتياطية متحقق منها بالإصدار ٣',
    downloadRequested: 'تم طلب تنزيل النسخة الاحتياطية.',
    status: 'Doop للتطوير · IndexedDB v6 · Backup v3',
  },
} as const;
