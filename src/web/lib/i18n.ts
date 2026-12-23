import { useEffect, useState } from 'react';

export type Lang = 'en' | 'ar';

const LANG_KEY = 'bwos_lang';
const listeners = new Set<() => void>();

function readStoredLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

let currentLang: Lang = typeof window !== 'undefined' ? readStoredLang() : 'en';

export function applyLangToDocument(lang: Lang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.setAttribute('data-lang', lang);
}

export function getLang(): Lang {
  return currentLang;
}

export function setLang(next: Lang): void {
  currentLang = next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    // ignore storage failures
  }
  applyLangToDocument(next);
  listeners.forEach((fn) => fn());
}

export function toggleLang(): Lang {
  const next: Lang = currentLang === 'ar' ? 'en' : 'ar';
  setLang(next);
  return next;
}

const AR_DICT: Record<string, string> = {
  'Betterway OS': 'نظام بيترواي',
  'All Apps': 'جميع التطبيقات',
  'Home': 'الرئيسية',
  'Owner Home': 'رئيسية الملاك',
  'Decisions': 'القرارات',
  'Advisor Desk': 'مكتب المستشار',
  'Eligibility & Bank Offers': 'مكتب الرهن العقاري',
  'Coordinator': 'منسق الملفات',
  'Pipeline': 'مسار المعاملات',
  'Sales & Disbursal': 'المبيعات والصرف',
  'Calculators': 'الحاسبات العقارية',
  'Demo Scenarios': 'سيناريوهات التدريب',
  'Betterway Academy': 'أكاديمية بيترواي',
  'Letters & Templates': 'استوديو المستندات',
  'Inside': 'تطبيق بيترواي الداخلي',
  'Search': 'بحث',
  'Sign Out': 'تسجيل الخروج',
  'Sign In': 'تسجيل الدخول',
  'Notifications': 'الإشعارات',
  'Profile': 'الملف الشخصي',
  'Settings': 'الإعدادات',
  'Mortgage Workflow': 'مسار الرهن العقاري',
  'Executive Dashboard, Company Overview & Comms': 'لوحة القيادة وجناح الملاك والاتصالات',
  'Money, Documents & Compliance': 'المالية والمستندات والامتثال',
  'Team & Field': 'الفريق والعمل الميداني',
  'Website & Partners': 'الموقع والشركاء',
  'Tools, AI & Settings': 'الأدوات والذكاء الاصطناعي والإعدادات',
  'Quick Create': 'إنشاء سريع',
  'UAE Resident': 'مقيم في الإمارات',
  'Non-Resident': 'غير مقيم',
  'Property Price': 'سعر العقار',
  'Monthly Income': 'الدخل الشهري',
  'Loan Amount': 'مبلغ التمويل',
  'Down Payment': 'الدفعة الأولى',
  'Monthly EMI': 'القسط الشهري',
  'Tenure (Years)': 'مدة التمويل (سنوات)',
  'Conventional': 'تقليدي',
  'Islamic': 'إسلامي',
  'Approved': 'معتمد',
  'Rejected': 'مرفوض',
  'Pending': 'قيد الانتظار',
  'Enquiry': 'استفسار',
  'Qualification': 'تأهيل',
  'Pre-Approval': 'الموافقة المبدئية',
  'Property Valuation': 'تقييم العقار',
  'FOL Processing': 'معالجة خطاب العرض النهائي',
  'Bank Signing': 'توقيع البنك',
  'Property Transfer (DLD)': 'نقل الملكية - أراضي دبي',
  'Disbursed': 'تم الصرف',
  'Client Care': 'رعاية العميل',
  'Refresh': 'تحديث',
  'Save': 'حفظ',
  'Cancel': 'إلغاء',
  'Create': 'إنشاء',
  'Delete': 'حذف',
  'Export': 'تصدير',
  'Print': 'طباعة',
  'Dark Mode': 'الوضع الداكن',
  'Light Mode': 'الوضع الفاتح',
  'Arabic RTL': 'العربية RTL',
  'English LTR': 'الإنجليزية LTR',
};

export function translateText(key: string, lang: Lang = currentLang): string {
  if (lang === 'en') return key;
  return AR_DICT[key] || key;
}

export function useT() {
  const [lang, setLocalLang] = useState<Lang>(currentLang);

  useEffect(() => {
    applyLangToDocument(currentLang);
    const onChange = () => setLocalLang(currentLang);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return {
    lang,
    isRtl: lang === 'ar',
    setLang,
    toggleLang,
    t: (text: string) => translateText(text, lang),
  };
}
