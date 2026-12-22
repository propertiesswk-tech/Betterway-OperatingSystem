/**
 * Words banks print on statements, in the languages clients bring: column headings, and the banking words in the
 * transaction lines. Headings only help to name a column; which column is debit, credit or balance is always
 * checked with the arithmetic in `statement-layout.ts`. The line words give the English version of each line when
 * no AI translation is asked for, and let the same rules (salary, own transfer, loan…) work in every language.
 */

export type ColumnRole = 'date' | 'valueDate' | 'description' | 'debit' | 'credit' | 'amount' | 'balance' | 'marker' | 'reference'

/** A heading belongs to a role when it starts with one of these (compared without case, accents or punctuation). */
const HEADINGS: Array<[ColumnRole, string[]]> = [
  ['valueDate', ['value date', 'val date', 'value dt', 'effective date', 'تاريخ الاستحقاق', 'تاريخ القيمة', 'تاريخ الحق', 'date de valeur', 'date valeur', 'valeur', 'fecha valor', 'data valor', 'data valuta', 'valuta', 'wertstellung', 'valör', 'дата валютирования', 'дата проводки', 'मूल्य तिथि', 'تاریخ ارزش', '起息日']],
  ['marker', ['dr/cr', 'cr/dr', 'd/c', 'c/d', 'dr cr', 'cr dr', 'debit/credit indicator', 'type dr/cr', 'مدين/دائن', '借贷标志', '借贷']],
  ['amount', ['amount', 'transaction amount', 'txn amount', 'debit/credit', 'credit/debit', 'debit credit', 'withdrawal/deposit', 'المبلغ', 'مبلغ', 'قيمة العملية', 'مبلغ العملية', 'montant', 'importe', 'monto', 'valor', 'valor r$', 'betrag', 'umsatz', 'importo', 'tutar', 'islem tutari', 'сумма', 'сумма операции', 'राशि', 'পরিমাণ', 'தொகை', 'തുക', '金额', '交易金额', '发生额']],
  ['debit', ['debit', 'debits', 'dr', 'withdrawal', 'withdrawals', 'withdrawn', 'paid out', 'money out', 'payments', 'payment', 'charges', 'outflow', 'debit amount', 'amount debited', 'مدين', 'المدين', 'المبلغ المدين', 'سحب', 'السحب', 'السحوبات', 'المسحوبات', 'مسحوبات', 'مبالغ مدينة', 'خصم', 'الخصم', 'debits (-)', 'retrait', 'retraits', 'depenses', 'sorties', 'cargo', 'cargos', 'debe', 'debito', 'debitos', 'retiros', 'adeudos', 'saidas', 'soll', 'lastschrift', 'belastung', 'ausgang', 'dare', 'addebiti', 'uscite', 'borc', 'cikan', 'расход', 'списание', 'списано', 'дебет', 'निकासी', 'नामे', 'आहरण', 'بدهکار', 'برداشت', 'نکالی گئی رقم', 'ডেবিট', 'উত্তোলন', 'பற்று', 'എടുത്തത്', '支出', '借方', '取款', '付出']],
  ['credit', ['credit', 'credits', 'cr', 'deposit', 'deposits', 'deposited', 'paid in', 'money in', 'receipts', 'inflow', 'credit amount', 'amount credited', 'دائن', 'الدائن', 'المبلغ الدائن', 'إيداع', 'ايداع', 'الإيداع', 'الايداع', 'الإيداعات', 'الايداعات', 'إيداعات', 'مبالغ دائنة', 'إضافة', 'اضافة', 'versement', 'versements', 'recettes', 'entrees', 'abono', 'abonos', 'haber', 'credito', 'creditos', 'depositos', 'ingresos', 'entradas', 'haben', 'gutschrift', 'eingang', 'avere', 'accrediti', 'entrate', 'alacak', 'giren', 'yatan', 'приход', 'поступление', 'зачисление', 'зачислено', 'кредит', 'जमा', 'بستانکار', 'واریز', 'جمع', 'জমা', 'ক্রেডিট', 'வரவு', 'നിക്ഷേപം', '收入', '贷方', '存款', '存入']],
  ['balance', ['balance', 'running balance', 'closing balance', 'available balance', 'account balance', 'ledger balance', 'bal', 'الرصيد', 'رصيد', 'الرصيد الجاري', 'الرصيد بعد العملية', 'solde', 'saldo', 'kontostand', 'bakiye', 'остаток', 'баланс', 'शेष', 'शेष राशि', 'موجودی', 'مانده', 'بیلنس', 'ব্যালেন্স', 'স্থিতি', 'இருப்பு', 'ബാലൻസ്', 'ബാക്കി', '余额', '账户余额', '結餘']],
  ['date', ['date', 'txn date', 'transaction date', 'trans date', 'tran date', 'posting date', 'post date', 'posted', 'booking date', 'book date', 'entry date', 'التاريخ', 'تاريخ', 'تاريخ العملية', 'تاريخ المعاملة', 'تاريخ القيد', 'date operation', 'date de comptabilisation', 'fecha', 'fecha operacion', 'data', 'data contabile', 'data operazione', 'datum', 'buchungstag', 'buchungsdatum', 'tarih', 'islem tarihi', 'дата', 'дата операции', 'तिथि', 'दिनांक', 'تاریخ', 'তারিখ', 'தேதி', 'തീയതി', '日期', '交易日期', '记账日期']],
  ['reference', ['reference', 'ref', 'ref no', 'cheque no', 'chq no', 'cheque', 'chq', 'instrument', 'transaction id', 'المرجع', 'رقم المرجع', 'رقم الشيك', 'reference no', 'referencia', 'referenz', 'belegnr', 'referans', 'dekont no', 'номер', '凭证号', '流水号']],
  ['description', ['description', 'details', 'particulars', 'narration', 'narrative', 'transaction', 'transaction details', 'transaction description', 'remarks', 'memo', 'التفاصيل', 'البيان', 'الوصف', 'تفاصيل العملية', 'libelle', 'operation', 'operations', 'nature', 'concepto', 'descripcion', 'detalle', 'historico', 'descricao', 'verwendungszweck', 'buchungstext', 'beschreibung', 'vorgang', 'descrizione', 'causale', 'aciklama', 'назначение', 'назначение платежа', 'описание', 'विवरण', 'شرح', 'تفصیل', 'تفصیلات', 'বিবরণ', 'விவரம்', 'വിവരണം', '摘要', '说明', '交易说明', '备注']],
]

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}/$]+/gu, ' ')
    .trim()

const HEADING_LIST: Array<{ role: ColumnRole; key: string }> = HEADINGS.flatMap(([role, words]) => words.map((w) => ({ role, key: fold(w) }))).sort(
  (a, b) => b.key.length - a.key.length,
)
const HEADING_EXACT = new Map(HEADING_LIST.map((h) => [h.key, h.role]))
/** What may follow a heading: a currency, a sign or a unit. */
const HEADING_TAIL = /^(aed|usd|eur|gbp|sar|qar|inr|pkr|dr|cr|rs|\$|amount|amt|in|out|no|درهم|بالدرهم)*$/

/** The role of a column heading, or null when it is not one we know. */
export function headingRole(raw: string): ColumnRole | null {
  const key = fold(raw)
  if (!key || key.length > 48) return null
  const exact = HEADING_EXACT.get(key)
  if (exact) return exact
  for (const h of HEADING_LIST) {
    if (key.startsWith(`${h.key} `) && HEADING_TAIL.test(key.slice(h.key.length).replace(/\s+/g, ''))) return h.role
  }
  return null
}

// ---------------------------------------------------------------- languages

export type StatementLanguage = 'en' | 'ar' | 'fa' | 'ur' | 'fr' | 'es' | 'pt' | 'de' | 'it' | 'tr' | 'ru' | 'hi' | 'bn' | 'ta' | 'ml' | 'zh'

export const LANGUAGE_NAMES: Record<StatementLanguage, string> = {
  en: 'English', ar: 'Arabic', fa: 'Persian', ur: 'Urdu', fr: 'French', es: 'Spanish', pt: 'Portuguese', de: 'German', it: 'Italian',
  tr: 'Turkish', ru: 'Russian', hi: 'Hindi', bn: 'Bengali', ta: 'Tamil', ml: 'Malayalam', zh: 'Chinese',
}
export const isStatementLanguage = (v: unknown): v is StatementLanguage => typeof v === 'string' && v in LANGUAGE_NAMES

/** Words that tell the Latin-script languages apart. English wins a tie. */
const LATIN_HINTS: Array<[StatementLanguage, RegExp]> = [
  ['en', /\b(balance|statement|date|withdrawals?|deposits?|description|account|transfer|payment|opening|closing|period|salary|purchase|from|charges?|the|and|of)\b/gi],
  ['fr', /\b(solde|relev[ée]|compte|virement|retrait|libell[ée]|versement|montant|d[ée]bit|cr[ée]dit|pr[ée]l[èe]vement|du|au|salaire|achat|carte|frais|esp[èe]ces)\b/gi],
  ['es', /\b(saldo|cuenta|fecha|transferencia|cargo|abono|concepto|importe|n[óo]mina|retiro|pago|compra|tarjeta|comisi[óo]n|efectivo|extracto|del|recibo)\b/gi],
  ['pt', /\b(saldo|conta|data|transfer[êe]ncia|lan[çc]amento|hist[óo]rico|sal[áa]rio|saque|pagamento|compra|cart[ãa]o|tarifa|extrato|dep[óo]sito|cr[ée]dito|d[ée]bito|do|da)\b/gi],
  ['de', /\b(kontostand|konto|datum|[üu]berweisung|lastschrift|gutschrift|betrag|gehalt|lohn|verwendungszweck|buchungstag|saldo|soll|haben|geb[üu]hr|auszug|kontoauszug|und|von|kartenzahlung|miete|bargeld\w*)\b/gi],
  ['it', /\b(saldo|conto|data|bonifico|prelievo|addebito|accredito|importo|stipendio|causale|descrizione|pagamento|carta|commissione|estratto|del|versamento|contanti)\b/gi],
  ['tr', /\b(bakiye|hesap|tarih|havale|eft|a[çc][ıi]klama|tutar|maa[şs]|para|[çc]ekme|yat[ıi]rma|[öo]deme|kart|[üu]cret|ekstre|bor[çc]|alacak|kira|fatura)\b/gi],
]

/** The main language of the text besides digits. English when unsure. */
export function detectLanguage(text: string): StatementLanguage {
  const t = text.slice(0, 200_000)
  const count = (re: RegExp) => (t.match(re) ?? []).length
  const latin = count(/[A-Za-z\u00C0-\u024F]/g)
  const scripts: Array<[StatementLanguage, number]> = [
    ['ar', count(/[\u0600-\u06FF\uFB50-\uFEFC]/g)],
    ['ru', count(/[\u0400-\u04FF]/g)],
    ['hi', count(/[\u0900-\u097F]/g)],
    ['bn', count(/[\u0980-\u09FF]/g)],
    ['ta', count(/[\u0B80-\u0BFF]/g)],
    ['ml', count(/[\u0D00-\u0D7F]/g)],
    ['zh', count(/[\u4E00-\u9FFF]/g) * 3],
  ]
  scripts.sort((a, b) => b[1] - a[1])
  const [script, n] = scripts[0]!
  // A statement with English headings and foreign lines is still a foreign-language statement for the reader.
  if (n >= 12 && n >= latin * 0.12) {
    if (script !== 'ar') return script
    if (count(/[ٹڈڑںےہ]/g) >= 3) return 'ur'
    return count(/[پچژگ]|ی/g) >= Math.max(4, n * 0.03) ? 'fa' : 'ar'
  }
  let best: StatementLanguage = 'en'
  let top = 0
  for (const [lang, re] of LATIN_HINTS) {
    const hits = count(re)
    if (hits > top * (best === 'en' ? 1.2 : 1)) {
      best = lang
      top = hits
    }
  }
  return best
}

// ---------------------------------------------------------------- English version of a line (no outside service)

type Pairs = Record<string, string>
const G: Partial<Record<StatementLanguage, Pairs>> = {
  ar: {
    'حوالة واردة': 'inward transfer', 'حوالة صادرة': 'outward transfer', 'تحويل وارد': 'inward transfer', 'تحويل صادر': 'outward transfer',
    'تحويل ذاتي': 'own account transfer', 'بين حساباتي': 'between my accounts', 'تحويل بين الحسابات': 'transfer between accounts', 'تحويل داخلي': 'internal transfer', 'من حسابي': 'from my account', 'الى حسابي': 'to my account',
    'تحويل راتب': 'salary transfer', 'راتب شهر': 'salary for', 'إيداع راتب': 'salary deposit', 'ايداع راتب': 'salary deposit', راتب: 'salary', رواتب: 'salaries', الراتب: 'salary',
    'إيداع نقدي': 'cash deposit', 'ايداع نقدي': 'cash deposit', 'سحب نقدي': 'cash withdrawal', 'سحب صراف آلي': 'ATM withdrawal', 'سحب صراف الي': 'ATM withdrawal', 'صراف آلي': 'ATM', 'جهاز الصراف': 'ATM', 'الصراف الآلي': 'ATM',
    'إيداع شيك': 'cheque deposit', 'ايداع شيك': 'cheque deposit', 'شيك مرتجع': 'returned cheque', 'شيك مرتد': 'returned cheque', 'شيك راجع': 'returned cheque', شيك: 'cheque', الشيك: 'cheque', مرتجع: 'returned',
    'قسط قرض': 'loan instalment', 'قسط تمويل': 'finance instalment', 'قسط شهري': 'monthly instalment', 'صرف قرض': 'loan disbursement', 'قرض شخصي': 'personal loan', 'تمويل شخصي': 'personal finance', 'تمويل عقاري': 'home finance', 'تمويل سيارة': 'car finance', قسط: 'instalment', قرض: 'loan', القرض: 'loan', تمويل: 'finance',
    'بطاقة ائتمان': 'credit card', 'البطاقة الائتمانية': 'credit card', 'سداد بطاقة': 'card payment', 'بطاقة الخصم': 'debit card', بطاقة: 'card', البطاقة: 'card',
    'نقاط البيع': 'point of sale', 'نقطة بيع': 'point of sale', 'شراء عبر الإنترنت': 'online purchase', شراء: 'purchase', مشتريات: 'purchases', 'رسوم التحويل': 'transfer fee', 'رسوم خدمة': 'service fee', 'رسوم شهرية': 'monthly fee', رسوم: 'fees', الرسوم: 'fees', عمولة: 'commission',
    'ضريبة القيمة المضافة': 'VAT', ضريبة: 'tax', 'فاتورة كهرباء': 'electricity bill', 'كهرباء ومياه': 'electricity and water', فاتورة: 'bill', فواتير: 'bills', كهرباء: 'electricity', مياه: 'water', هاتف: 'telephone', اتصالات: 'telecom',
    إيجار: 'rent', ايجار: 'rent', سداد: 'payment', دفع: 'payment', دفعة: 'payment', مدفوعات: 'payments', استرداد: 'refund', عكس: 'reversal', 'عكس قيد': 'reversal', أرباح: 'profit', ارباح: 'profit', فائدة: 'interest', مكافأة: 'bonus', بدل: 'allowance', عمولات: 'commissions',
    'رصيد افتتاحي': 'opening balance', 'الرصيد الافتتاحي': 'opening balance', 'رصيد سابق': 'previous balance', 'الرصيد السابق': 'previous balance', 'الرصيد الختامي': 'closing balance', 'رصيد ختامي': 'closing balance', 'الرصيد المرحل': 'balance carried forward', 'رصيد مرحل': 'balance carried forward', الرصيد: 'balance', رصيد: 'balance', المجموع: 'total', الإجمالي: 'total', الاجمالي: 'total', إجمالي: 'total',
    'كشف حساب': 'account statement', 'كشف الحساب': 'account statement', 'رقم الحساب': 'account number', 'اسم العميل': 'customer name', 'اسم صاحب الحساب': 'account holder', 'صاحب الحساب': 'account holder', 'نوع الحساب': 'account type', 'رقم الآيبان': 'IBAN', 'رقم الايبان': 'IBAN', العملة: 'currency', الفرع: 'branch', فرع: 'branch', التاريخ: 'date', البيان: 'description', التفاصيل: 'details', الوصف: 'description', مدين: 'debit', دائن: 'credit', 'تاريخ القيمة': 'value date', المرجع: 'reference', مرجع: 'reference', رقم: 'number', 'للفترة من': 'for the period from', الفترة: 'period', صفحة: 'page', 'درهم إماراتي': 'UAE dirham', درهم: 'dirham', ريال: 'riyal', دولار: 'dollar',
    تحويل: 'transfer', حوالة: 'transfer', إيداع: 'deposit', ايداع: 'deposit', سحب: 'withdrawal', خصم: 'debit', حساب: 'account', الحساب: 'account', حسابي: 'my account', حساباتي: 'my accounts', عميل: 'customer', العميل: 'customer',
    شركة: 'company', الشركة: 'company', مؤسسة: 'establishment', مكتب: 'office', بنك: 'bank', البنك: 'bank', مصرف: 'bank', حكومة: 'government', وزارة: 'ministry', هيئة: 'authority', دائرة: 'department', مدرسة: 'school', مستشفى: 'hospital', صيدلية: 'pharmacy', مطعم: 'restaurant', سوق: 'market', عيادة: 'clinic', محطة: 'station', وقود: 'fuel', بترول: 'petrol', تأمين: 'insurance', سيارات: 'cars', سيارة: 'car', عقارات: 'real estate', للعقارات: 'real estate', التجارية: 'trading', للتجارة: 'trading', 'للمقاولات': 'contracting', المحدودة: 'limited', 'ذ.م.م': 'LLC', 'ش.م.ع': 'PJSC',
    شهر: 'month of', من: 'from', إلى: 'to', الى: 'to', عن: 'for', على: 'on', في: 'in', عبر: 'via', و: 'and', لصالح: 'in favour of', باسم: 'in the name of', السيد: 'Mr', السيدة: 'Mrs',
    يناير: 'January', فبراير: 'February', مارس: 'March', أبريل: 'April', ابريل: 'April', إبريل: 'April', مايو: 'May', يونيو: 'June', يوليو: 'July', أغسطس: 'August', اغسطس: 'August', سبتمبر: 'September', أكتوبر: 'October', اكتوبر: 'October', نوفمبر: 'November', ديسمبر: 'December',
    دبي: 'Dubai', 'أبوظبي': 'Abu Dhabi', 'ابوظبي': 'Abu Dhabi', 'أبو ظبي': 'Abu Dhabi', الشارقة: 'Sharjah', عجمان: 'Ajman', الفجيرة: 'Fujairah', 'رأس الخيمة': 'Ras Al Khaimah', الإمارات: 'Emirates', الامارات: 'Emirates', الرياض: 'Riyadh', جدة: 'Jeddah', الراجحي: 'Al Rajhi',
    محمد: 'Mohammed', أحمد: 'Ahmed', احمد: 'Ahmed', محمود: 'Mahmoud', علي: 'Ali', حسن: 'Hassan', حسين: 'Hussein', عمر: 'Omar', خالد: 'Khalid', سعيد: 'Saeed', سالم: 'Salem', يوسف: 'Youssef', إبراهيم: 'Ibrahim', ابراهيم: 'Ibrahim', 'عبد الله': 'Abdullah', عبدالله: 'Abdullah', 'عبد الرحمن': 'Abdulrahman', عبدالرحمن: 'Abdulrahman', عبدالعزيز: 'Abdulaziz', راشد: 'Rashid', سلطان: 'Sultan', حمد: 'Hamad', حمدان: 'Hamdan', ماجد: 'Majid', فهد: 'Fahad', ناصر: 'Nasser', مصطفى: 'Mustafa', فاطمة: 'Fatima', مريم: 'Mariam', عائشة: 'Aisha', نورة: 'Noura', سارة: 'Sara', ليلى: 'Layla', المنصوري: 'Al Mansoori', المهيري: 'Al Muhairi', الهاشمي: 'Al Hashemi', السويدي: 'Al Suwaidi', النعيمي: 'Al Nuaimi', الشامسي: 'Al Shamsi', الزعابي: 'Al Zaabi', الكعبي: 'Al Kaabi', المري: 'Al Marri', بن: 'bin', بنت: 'bint',
  },
  ur: { تنخواہ: 'salary', 'نقد جمع': 'cash deposit', 'نقد رقم نکلوانا': 'cash withdrawal', 'رقم منتقلی': 'funds transfer', منتقلی: 'transfer', جمع: 'deposit', نکلوانا: 'withdrawal', قرض: 'loan', قسط: 'instalment', 'واپس چیک': 'returned cheque', چیک: 'cheque', کرایہ: 'rent', بل: 'bill', فیس: 'fee', خریداری: 'purchase', ادائیگی: 'payment', بیلنس: 'balance', 'ابتدائی بیلنس': 'opening balance', اکاؤنٹ: 'account', 'اپنے اکاؤنٹ': 'own account', بینک: 'bank', سے: 'from', کو: 'to', کا: 'of', کی: 'of', میں: 'in', رقم: 'amount', تاریخ: 'date', تفصیل: 'details', کمپنی: 'company' },
  fa: { حقوق: 'salary', 'واریز نقدی': 'cash deposit', 'برداشت نقدی': 'cash withdrawal', واریز: 'deposit', برداشت: 'withdrawal', 'انتقال وجه': 'funds transfer', انتقال: 'transfer', وام: 'loan', قسط: 'instalment', 'چک برگشتی': 'returned cheque', چک: 'cheque', اجاره: 'rent', قبض: 'bill', کارمزد: 'fee', خرید: 'purchase', پرداخت: 'payment', موجودی: 'balance', مانده: 'balance', 'مانده اولیه': 'opening balance', حساب: 'account', 'حساب خود': 'own account', بانک: 'bank', از: 'from', به: 'to', شرکت: 'company', مبلغ: 'amount', تاریخ: 'date', شرح: 'details', دستگاه: 'machine' },
  fr: { 'virement recu': 'transfer received', 'virement emis': 'transfer sent', 'virement interne': 'internal transfer', 'virement permanent': 'standing order', 'virement de compte a compte': 'own account transfer', virement: 'transfer', vir: 'transfer', salaire: 'salary', paie: 'salary', 'depot especes': 'cash deposit', 'versement especes': 'cash deposit', 'retrait especes': 'cash withdrawal', 'retrait dab': 'ATM withdrawal', retrait: 'withdrawal', versement: 'deposit', depot: 'deposit', 'cheque impaye': 'returned cheque', 'cheque rejete': 'returned cheque', cheque: 'cheque', remise: 'deposit', 'echeance pret': 'loan instalment', 'pret personnel': 'personal loan', 'deblocage pret': 'loan disbursement', pret: 'loan', echeance: 'instalment', prelevement: 'direct debit', 'achat carte': 'card purchase', 'paiement carte': 'card payment', 'carte de credit': 'credit card', carte: 'card', achat: 'purchase', paiement: 'payment', frais: 'fees', cotisation: 'subscription', loyer: 'rent', facture: 'bill', electricite: 'electricity', eau: 'water', assurance: 'insurance', impot: 'tax', impots: 'taxes', remboursement: 'refund', annulation: 'reversal', interets: 'interest', 'solde initial': 'opening balance', 'solde precedent': 'previous balance', 'ancien solde': 'previous balance', 'solde final': 'closing balance', 'nouveau solde': 'closing balance', solde: 'balance', 'releve de compte': 'account statement', compte: 'account', 'mon compte': 'my account', 'numero de compte': 'account number', titulaire: 'account holder', periode: 'period', libelle: 'description', montant: 'amount', 'date de valeur': 'value date', societe: 'company', banque: 'bank', de: 'from', du: 'from', des: 'of', a: 'to', au: 'to', vers: 'to', pour: 'for', le: 'on', la: 'the', les: 'the', et: 'and', par: 'by', janvier: 'January', fevrier: 'February', mars: 'March', avril: 'April', mai: 'May', juin: 'June', juillet: 'July', aout: 'August', septembre: 'September', octobre: 'October', novembre: 'November', decembre: 'December' },
  es: { 'transferencia recibida': 'transfer received', 'transferencia enviada': 'transfer sent', 'transferencia entre cuentas propias': 'own account transfer', 'traspaso entre cuentas': 'own account transfer', 'cuenta propia': 'own account', transferencia: 'transfer', traspaso: 'transfer', nomina: 'salary', salario: 'salary', sueldo: 'salary', 'ingreso en efectivo': 'cash deposit', 'deposito en efectivo': 'cash deposit', 'retiro de efectivo': 'cash withdrawal', 'retirada cajero': 'ATM withdrawal', 'cajero automatico': 'ATM', cajero: 'ATM', retiro: 'withdrawal', reintegro: 'withdrawal', ingreso: 'deposit', deposito: 'deposit', 'cheque devuelto': 'returned cheque', cheque: 'cheque', devuelto: 'returned', 'cuota prestamo': 'loan instalment', 'prestamo personal': 'personal loan', 'abono prestamo': 'loan disbursement', prestamo: 'loan', hipoteca: 'mortgage', cuota: 'instalment', 'tarjeta de credito': 'credit card', tarjeta: 'card', compra: 'purchase', pago: 'payment', recibo: 'bill', factura: 'bill', comision: 'fee', alquiler: 'rent', luz: 'electricity', agua: 'water', seguro: 'insurance', impuesto: 'tax', devolucion: 'refund', reembolso: 'refund', anulacion: 'reversal', intereses: 'interest', 'saldo inicial': 'opening balance', 'saldo anterior': 'previous balance', 'saldo final': 'closing balance', saldo: 'balance', 'extracto de cuenta': 'account statement', cuenta: 'account', titular: 'account holder', periodo: 'period', concepto: 'description', importe: 'amount', fecha: 'date', empresa: 'company', banco: 'bank', de: 'from', del: 'of the', a: 'to', en: 'in', por: 'by', para: 'for', la: 'the', el: 'the', y: 'and', enero: 'January', febrero: 'February', marzo: 'March', abril: 'April', mayo: 'May', junio: 'June', julio: 'July', agosto: 'August', septiembre: 'September', octubre: 'October', noviembre: 'November', diciembre: 'December' },
  pt: { 'transferencia recebida': 'transfer received', 'transferencia enviada': 'transfer sent', 'transferencia entre contas proprias': 'own account transfer', transferencia: 'transfer', salario: 'salary', vencimento: 'salary', 'deposito em dinheiro': 'cash deposit', 'saque': 'cash withdrawal', levantamento: 'cash withdrawal', deposito: 'deposit', 'cheque devolvido': 'returned cheque', cheque: 'cheque', 'prestacao emprestimo': 'loan instalment', 'emprestimo pessoal': 'personal loan', emprestimo: 'loan', prestacao: 'instalment', 'cartao de credito': 'credit card', cartao: 'card', compra: 'purchase', pagamento: 'payment', fatura: 'bill', tarifa: 'fee', comissao: 'fee', aluguel: 'rent', renda: 'rent', energia: 'electricity', agua: 'water', seguro: 'insurance', imposto: 'tax', estorno: 'reversal', reembolso: 'refund', juros: 'interest', 'saldo inicial': 'opening balance', 'saldo anterior': 'previous balance', 'saldo final': 'closing balance', saldo: 'balance', extrato: 'statement', conta: 'account', titular: 'account holder', periodo: 'period', empresa: 'company', banco: 'bank', de: 'from', da: 'of the', do: 'of the', para: 'to', em: 'in', por: 'by', e: 'and' },
  de: { 'eigene ueberweisung': 'own account transfer', 'umbuchung': 'own account transfer', 'ueberweisung': 'transfer', uberweisung: 'transfer', 'dauerauftrag': 'standing order', gehalt: 'salary', lohn: 'salary', 'lohn gehalt': 'salary', bareinzahlung: 'cash deposit', einzahlung: 'deposit', barauszahlung: 'cash withdrawal', geldautomat: 'ATM', auszahlung: 'withdrawal', gutschrift: 'credit', lastschrift: 'direct debit', rucklastschrift: 'returned direct debit', scheck: 'cheque', 'ruckscheck': 'returned cheque', kreditrate: 'loan instalment', darlehen: 'loan', 'auszahlung darlehen': 'loan disbursement', kredit: 'loan', rate: 'instalment', kreditkarte: 'credit card', kartenzahlung: 'card payment', karte: 'card', einkauf: 'purchase', zahlung: 'payment', gebuhr: 'fee', entgelt: 'fee', miete: 'rent', rechnung: 'bill', strom: 'electricity', wasser: 'water', versicherung: 'insurance', steuer: 'tax', erstattung: 'refund', storno: 'reversal', zinsen: 'interest', anfangssaldo: 'opening balance', 'alter kontostand': 'previous balance', endsaldo: 'closing balance', 'neuer kontostand': 'closing balance', kontostand: 'balance', saldo: 'balance', kontoauszug: 'account statement', konto: 'account', kontoinhaber: 'account holder', zeitraum: 'period', betrag: 'amount', datum: 'date', verwendungszweck: 'description', firma: 'company', von: 'from', vom: 'from', an: 'to', bis: 'to', fur: 'for', und: 'and', im: 'in', januar: 'January', februar: 'February', marz: 'March', mai: 'May', juni: 'June', juli: 'July', oktober: 'October', dezember: 'December' },
  it: { 'bonifico ricevuto': 'transfer received', 'bonifico a vostro favore': 'transfer received', 'bonifico inviato': 'transfer sent', giroconto: 'own account transfer', bonifico: 'transfer', stipendio: 'salary', emolumenti: 'salary', 'versamento contanti': 'cash deposit', versamento: 'deposit', 'prelievo contanti': 'cash withdrawal', 'prelievo bancomat': 'ATM withdrawal', prelievo: 'withdrawal', 'assegno insoluto': 'returned cheque', 'assegno impagato': 'returned cheque', assegno: 'cheque', 'rata prestito': 'loan instalment', 'rata mutuo': 'mortgage instalment', 'erogazione prestito': 'loan disbursement', 'prestito personale': 'personal loan', prestito: 'loan', mutuo: 'mortgage', rata: 'instalment', 'carta di credito': 'credit card', carta: 'card', acquisto: 'purchase', pagamento: 'payment', addebito: 'debit', accredito: 'credit', commissione: 'fee', commissioni: 'fees', canone: 'fee', affitto: 'rent', bolletta: 'bill', fattura: 'bill', assicurazione: 'insurance', imposta: 'tax', rimborso: 'refund', storno: 'reversal', interessi: 'interest', 'saldo iniziale': 'opening balance', 'saldo precedente': 'previous balance', 'saldo finale': 'closing balance', saldo: 'balance', 'estratto conto': 'account statement', conto: 'account', intestatario: 'account holder', periodo: 'period', importo: 'amount', data: 'date', societa: 'company', banca: 'bank', di: 'of', da: 'from', dal: 'from', a: 'to', al: 'to', per: 'for', e: 'and' },
  tr: { 'gelen havale': 'inward transfer', 'giden havale': 'outward transfer', 'gelen eft': 'inward transfer', 'giden eft': 'outward transfer', 'hesaplar arasi virman': 'own account transfer', 'kendi hesabina': 'to own account', virman: 'own account transfer', havale: 'transfer', maas: 'salary', 'maas odemesi': 'salary payment', 'para yatirma': 'cash deposit', 'nakit yatirma': 'cash deposit', 'para cekme': 'cash withdrawal', 'nakit cekme': 'cash withdrawal', yatirma: 'deposit', cekme: 'withdrawal', 'karsiliksiz cek': 'returned cheque', cek: 'cheque', 'kredi taksiti': 'loan instalment', 'kredi kullandirim': 'loan disbursement', 'ihtiyac kredisi': 'personal loan', 'kredi karti': 'credit card', kredi: 'loan', taksit: 'instalment', kart: 'card', alisveris: 'purchase', odeme: 'payment', odemesi: 'payment', ucret: 'fee', ucreti: 'fee', komisyon: 'fee', kira: 'rent', fatura: 'bill', elektrik: 'electricity', su: 'water', sigorta: 'insurance', vergi: 'tax', iade: 'refund', iptal: 'reversal', faiz: 'interest', 'acilis bakiyesi': 'opening balance', 'devreden bakiye': 'balance brought forward', 'kapanis bakiyesi': 'closing balance', bakiye: 'balance', 'hesap ozeti': 'account statement', ekstre: 'statement', hesap: 'account', donem: 'period', aciklama: 'description', tutar: 'amount', tarih: 'date', sirket: 'company', banka: 'bank', ocak: 'January', subat: 'February', mart: 'March', nisan: 'April', mayis: 'May', haziran: 'June', temmuz: 'July', agustos: 'August', eylul: 'September', ekim: 'October', kasim: 'November', aralik: 'December' },
  ru: { 'входящий перевод': 'inward transfer', 'исходящий перевод': 'outward transfer', 'перевод между своими счетами': 'own account transfer', 'между своими счетами': 'between own accounts', перевод: 'transfer', 'заработная плата': 'salary', зарплата: 'salary', аванс: 'advance salary', 'внесение наличных': 'cash deposit', 'взнос наличных': 'cash deposit', 'снятие наличных': 'cash withdrawal', 'выдача наличных': 'cash withdrawal', наличных: 'cash', банкомат: 'ATM', зачисление: 'credit', списание: 'debit', пополнение: 'deposit', 'возвращенный чек': 'returned cheque', чек: 'cheque', 'погашение кредита': 'loan repayment', 'выдача кредита': 'loan disbursement', 'потребительский кредит': 'personal loan', 'кредитная карта': 'credit card', кредита: 'loan', кредит: 'loan', ипотека: 'mortgage', платеж: 'payment', платёж: 'payment', оплата: 'payment', покупка: 'purchase', карта: 'card', карты: 'card', комиссия: 'fee', аренда: 'rent', счет: 'account', счёт: 'account', счета: 'account', электроэнергия: 'electricity', вода: 'water', страхование: 'insurance', налог: 'tax', возврат: 'refund', отмена: 'reversal', проценты: 'interest', 'входящий остаток': 'opening balance', 'исходящий остаток': 'closing balance', остаток: 'balance', 'выписка по счету': 'account statement', выписка: 'statement', 'владелец счета': 'account holder', период: 'period', сумма: 'amount', дата: 'date', итого: 'total', компания: 'company', ооо: 'LLC', банк: 'bank', от: 'from', из: 'from', на: 'to', в: 'in', за: 'for', с: 'from', по: 'to', и: 'and', для: 'for', январь: 'January', февраль: 'February', март: 'March', апрель: 'April', май: 'May', июнь: 'June', июль: 'July', август: 'August', сентябрь: 'September', октябрь: 'October', ноябрь: 'November', декабрь: 'December' },
  hi: { वेतन: 'salary', 'नकद जमा': 'cash deposit', 'नकद निकासी': 'cash withdrawal', 'एटीएम निकासी': 'ATM withdrawal', एटीएम: 'ATM', जमा: 'deposit', निकासी: 'withdrawal', 'स्वयं के खाते': 'own account', अंतरण: 'transfer', ट्रांसफर: 'transfer', हस्तांतरण: 'transfer', 'ऋण किस्त': 'loan instalment', 'व्यक्तिगत ऋण': 'personal loan', ऋण: 'loan', किस्त: 'instalment', 'चेक वापसी': 'returned cheque', चेक: 'cheque', किराया: 'rent', बिल: 'bill', बिजली: 'electricity', शुल्क: 'fee', खरीद: 'purchase', भुगतान: 'payment', वापसी: 'refund', ब्याज: 'interest', 'प्रारंभिक शेष': 'opening balance', 'अंतिम शेष': 'closing balance', शेष: 'balance', 'खाता विवरण': 'account statement', खाता: 'account', बैंक: 'bank', कंपनी: 'company', से: 'from', को: 'to', का: 'of', में: 'in', तिथि: 'date', विवरण: 'details', राशि: 'amount', कार्ड: 'card' },
  bn: { বেতন: 'salary', 'নগদ জমা': 'cash deposit', 'নগদ উত্তোলন': 'cash withdrawal', জমা: 'deposit', উত্তোলন: 'withdrawal', স্থানান্তর: 'transfer', ঋণ: 'loan', কিস্তি: 'instalment', চেক: 'cheque', ভাড়া: 'rent', বিল: 'bill', ফি: 'fee', ক্রয়: 'purchase', পরিশোধ: 'payment', ব্যালেন্স: 'balance', 'প্রারম্ভিক ব্যালেন্স': 'opening balance', হিসাব: 'account', ব্যাংক: 'bank', তারিখ: 'date', থেকে: 'from' },
  ta: { சம்பளம்: 'salary', 'பண வைப்பு': 'cash deposit', 'பணம் எடுத்தல்': 'cash withdrawal', வைப்பு: 'deposit', எடுத்தல்: 'withdrawal', பரிமாற்றம்: 'transfer', கடன்: 'loan', தவணை: 'instalment', காசோலை: 'cheque', வாடகை: 'rent', கட்டணம்: 'fee', கொள்முதல்: 'purchase', இருப்பு: 'balance', 'தொடக்க இருப்பு': 'opening balance', கணக்கு: 'account', வங்கி: 'bank', தேதி: 'date' },
  ml: { ശമ്പളം: 'salary', 'പണം നിക്ഷേപം': 'cash deposit', 'പണം പിൻവലിക്കൽ': 'cash withdrawal', നിക്ഷേപം: 'deposit', പിൻവലിക്കൽ: 'withdrawal', കൈമാറ്റം: 'transfer', വായ്പ: 'loan', ഗഡു: 'instalment', ചെക്ക്: 'cheque', വാടക: 'rent', ബിൽ: 'bill', ഫീസ്: 'fee', വാങ്ങൽ: 'purchase', ബാലൻസ്: 'balance', അക്കൗണ്ട്: 'account', ബാങ്ക്: 'bank', തീയതി: 'date' },
  zh: { 工资: ' salary ', 薪资: ' salary ', 代发工资: ' salary ', 奖金: ' bonus ', 现金存入: ' cash deposit ', 现金存款: ' cash deposit ', 现金支取: ' cash withdrawal ', 取现: ' cash withdrawal ', 自动取款机: ' ATM ', 本人账户转账: ' own account transfer ', 本人转账: ' own account transfer ', 转账: ' transfer ', 汇款: ' remittance ', 汇入: ' inward transfer ', 汇出: ' outward transfer ', 转入: ' transfer in ', 转出: ' transfer out ', 贷款发放: ' loan disbursement ', 贷款还款: ' loan repayment ', 还款: ' repayment ', 个人贷款: ' personal loan ', 贷款: ' loan ', 信用卡: ' credit card ', 退票: ' returned cheque ', 支票: ' cheque ', 消费: ' purchase ', 购物: ' purchase ', 支付: ' payment ', 付款: ' payment ', 手续费: ' fee ', 房租: ' rent ', 租金: ' rent ', 电费: ' electricity bill ', 水费: ' water bill ', 保险: ' insurance ', 税: ' tax ', 退款: ' refund ', 冲正: ' reversal ', 利息: ' interest ', 期初余额: ' opening balance ', 上期余额: ' previous balance ', 期末余额: ' closing balance ', 余额: ' balance ', 对账单: ' statement ', 账户: ' account ', 户名: ' account holder ', 账号: ' account number ', 日期: ' date ', 摘要: ' description ', 金额: ' amount ', 收入: ' credit ', 支出: ' debit ', 币种: ' currency ', 有限公司: ' Co Ltd ', 公司: ' company ', 银行: ' bank ', 合计: ' total ' },
}

const AR_LETTERS: Pairs = { ا: 'a', أ: 'a', إ: 'i', آ: 'aa', ب: 'b', پ: 'p', ت: 't', ث: 'th', ج: 'j', چ: 'ch', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', ژ: 'zh', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ک: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n', ه: 'h', ة: 'a', و: 'w', ؤ: 'o', ي: 'y', ی: 'i', ى: 'a', ئ: 'e', ء: '', ٹ: 't', ڈ: 'd', ڑ: 'r', ں: 'n', ے: 'e', ہ: 'h', ھ: 'h' }
const RU_LETTERS: Pairs = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' }

function transliterate(word: string): string {
  const src = word.normalize('NFKC').replace(/[\u064b-\u065f\u0640]/g, '')
  const map = /[\u0600-\u06FF]/.test(src) ? AR_LETTERS : /[\u0400-\u04FF]/.test(src) ? RU_LETTERS : null
  if (!map) return word
  let out = ''
  let rest = src
  let prefix = ''
  if (map === AR_LETTERS && /^ال.{2,}/.test(src)) {
    prefix = 'Al '
    rest = src.slice(2)
  }
  // و and ي between two consonants are the vowels "ou" and "i": النور is Al Nour, سليم is Slim.
  if (map === AR_LETTERS) rest = rest.replace(/(?<=[^اأإآويىةء\s])[وي](?=[^اأإآويىةء\s])/g, (v) => (v === 'و' ? 'ou' : 'i'))
  for (const ch of rest.toLowerCase()) out += map[ch] ?? ch
  return prefix + (out ? out[0]!.toUpperCase() + out.slice(1) : '')
}

export interface EnglishLine {
  text: string
  /** Every word was a known banking word, a known name or already English; false when some were only spelled out. */
  complete: boolean
}

const latinFold = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/ß/g, 'ss').toLowerCase()
const arFold = (s: string) => s.normalize('NFKC').replace(/[\u064b-\u065f\u0640]/g, '')
const LATIN = new Set<StatementLanguage>(['fr', 'es', 'pt', 'de', 'it', 'tr'])
const foldFor = (lang: StatementLanguage) => (LATIN.has(lang) ? latinFold : lang === 'ru' ? (s: string) => s.toLowerCase() : arFold)
const compiled = new Map<StatementLanguage, { map: Map<string, string>; longest: number }>()

function glossary(lang: StatementLanguage) {
  let c = compiled.get(lang)
  if (!c) {
    const f = foldFor(lang)
    const src: Pairs = lang === 'ur' || lang === 'fa' ? { ...G.ar, ...G[lang] } : (G[lang] ?? {})
    const map = new Map(Object.entries(src).map(([k, v]) => [f(k), v]))
    c = { map, longest: Math.max(1, ...[...map.keys()].map((k) => k.split(' ').length)) }
    compiled.set(lang, c)
  }
  return c
}

/**
 * The English version of a line from the built-in banking words. Numbers, references and words already in English
 * stay as printed. Names not in the list are spelled out in English letters.
 */
export function toEnglish(text: string, lang: StatementLanguage): EnglishLine {
  if (lang === 'en' || !text.trim()) return { text, complete: true }
  if (!LATIN.has(lang) && !/[^\u0000-\u024F\u2000-\u20CF]/.test(text)) return { text, complete: true }
  const g = glossary(lang)
  if (lang === 'zh') {
    let out = text
    for (const [k, v] of [...g.map].sort((a, b) => b[0].length - a[0].length)) out = out.split(k).join(v)
    out = out.replace(/\s+/g, ' ').trim()
    return { text: out, complete: !/[\u4E00-\u9FFF]/.test(out) }
  }
  const f = foldFor(lang)
  const parts = text.split(/\s+/).filter(Boolean)
  // Punctuation around a word is kept: "(راتب)" -> "(salary)".
  const split = parts.map((p) => {
    const m = /^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su.exec(p)!
    return { pre: m[1]!, core: m[2]!, post: m[3]! }
  })
  const out: string[] = []
  let complete = true
  for (let i = 0; i < split.length; ) {
    let used = 0
    for (let n = Math.min(g.longest, split.length - i); n > 0; n--) {
      const hit = g.map.get(f(split.slice(i, i + n).map((s) => s.core).join(' ')))
      if (hit) {
        out.push(split[i]!.pre + hit + split[i + n - 1]!.post)
        used = n
        break
      }
    }
    if (!used) {
      const s = split[i]!
      used = 1
      const foreign = /[^\u0000-\u024F]/.test(s.core)
      if (!foreign) {
        // A Latin-script word we do not know may be a name or a word: keep it, and say the line is not fully covered.
        if (LATIN.has(lang) && /^[\p{Ll}\u00C0-\u024F]{4,}$/u.test(s.core)) complete = false
        out.push(s.pre + s.core + s.post)
      } else {
        // Arabic joins "and / with / for / the" to the word: try the word without them before spelling it out.
        const joined = lang === 'ar' ? /^(و|ب|ل|لل|ال|بال|وال)(.{2,})$/.exec(arFold(s.core)) : null
        const hit = joined ? g.map.get(joined[2]!) ?? g.map.get(`ال${joined[2]!}`) : undefined
        if (hit) out.push(s.pre + (joined![1]!.startsWith('و') ? 'and ' : /^(ل|لل)$/.test(joined![1]!) ? 'for ' : '') + hit + s.post)
        else {
          complete = false
          out.push(s.pre + transliterate(s.core) + s.post)
        }
      }
    }
    i += used
  }
  const joined = out.join(' ')
  return { text: joined ? joined[0]!.toUpperCase() + joined.slice(1) : joined, complete }
}
