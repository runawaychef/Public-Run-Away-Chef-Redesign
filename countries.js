// countries.js — карточки стран (v1028, Программа-23). ВСЁ, что зависит от страны пекарни, — здесь, в одном месте.
// Новая страна = новая карточка в COUNTRIES; код в других файлах трогать не нужно.
// Меняет файл только разработчик (через заливку приложения). Пекарь карточки не меняет:
// значения лишь подставляются при выборе страны, дальше пекарь правит свои настройки сам.
//
// Поля карточки:
//   code, label (ru), labelEn — код ISO и название;
//   currency — валюта по умолчанию; vatRate — ставка по умолчанию (доля, 0.21); tz — часовой пояс по умолчанию;
//   tax — вид налога: 'vat' (НДС), 'sales' (налог с продаж, США), 'gst' (GST/HST, Канада);
//   taxTerms — названия налога для механизма 'ключ@tax' в i18n-core.js (только для tax ≠ 'vat');
//   docLang — язык документов и писем клиенту, если он задан страной ('en'), иначе null (выбирает пекарь);
//   units — 'us' (американские единицы первыми, новое сырьё в фунтах, цена «за фунт»),
//           'na' (метрические первыми, цена «за фунт»), null (как обычно);
//   cupMl — размер чашки в мл (чашки и ложки в рецептах), null — чашек нет;
//   req — подписи реквизитов (ключи словаря) и скрытие «Код НДС»; не указанное = как у большинства стран;
//   doc — особенности документов; src — источник и дата проверки (только для разработчика, пекарь не видит).
// Этап 2 налога (ставки по позициям) добавит сюда «другие ставки» с полем «действует до».
//
// Значения перенесены из сборки 1027 без изменений (company.js COUNTRY_OPTIONS, COUNTRY_DEFAULT_TIMEZONE,
// countryReqRules, applyCountryUnitUi, defaultIngredientUnit; cups.js; i18n-core.js TAX_TERMS; invoice.js).

const COUNTRIES = [
    { code: 'LT', label: 'Литва', labelEn: 'Lithuania', currency: 'EUR', vatRate: 0.21, tz: 'Europe/Vilnius', tax: 'vat',
      req: { personalOwn: 'company_personal_code_label_lt' },
      doc: { personalCodeKey: 'company_personal_code_label_lt' },
      src: { checked: '2026-12-10', note: 'bns.lt (Сейм): 21 %, пониженные 12 % и 5 % — не еда' } },
    { code: 'LV', label: 'Латвия', labelEn: 'Latvia', currency: 'EUR', vatRate: 0.21, tz: 'Europe/Riga', tax: 'vat',
      src: { checked: '2026-12-10', note: 'saeima.lv, fm.gov.lv: 12 % хлеб 01.07.2026–30.06.2027 (этап 2)' } },
    { code: 'EE', label: 'Эстония', labelEn: 'Estonia', currency: 'EUR', vatRate: 0.24, tz: 'Europe/Tallinn', tax: 'vat',
      src: { checked: '2026-12-10', note: 'KPMG Tax Card 2026: 24 %, еда по основной' } },
    { code: 'DE', label: 'Германия', labelEn: 'Germany', currency: 'EUR', vatRate: 0.19, tz: 'Europe/Berlin', tax: 'vat',
      src: { checked: '2026-12-10', note: 'IHK, ZDH: еда 7 %, напитки 19 % (этап 2)' } },
    { code: 'PL', label: 'Польша', labelEn: 'Poland', currency: 'PLN', vatRate: 0.23, tz: 'Europe/Warsaw', tax: 'vat',
      src: { checked: '2026-12-10', note: 'podatki.gov.pl: хлеб и хлебобулочные 5 % (этап 2)' } },
    { code: 'RU', label: 'Россия', labelEn: 'Russia', currency: 'RUB', vatRate: 0.22, tz: 'Europe/Moscow', tax: 'vat',
      req: { personal: 'company_inn_label', reg: 'company_ogrn_label', vatCompany: 'company_inn_kpp_label', vatIndividual: 'company_ogrnip_label', bankRu: true },
      doc: { noteIndividual: 'orderDocumentRuNote' },
      src: { checked: '2026-12-10', note: '22 % с 2026; 10 % хлеб — уточнить по перечню № 908' } },
    { code: 'BY', label: 'Беларусь', labelEn: 'Belarus', currency: 'BYN', vatRate: 0.20, tz: 'Europe/Minsk', tax: 'vat',
      req: { personal: 'company_unp_label', reg: 'company_unp_label', hideVat: true },
      doc: { directorPosition: true, signatureLine: true },
      src: { checked: '2026-12-10', note: '10 % по приложению 26 НК — уточнить выпечку' } },
    { code: 'KZ', label: 'Казахстан', labelEn: 'Kazakhstan', currency: 'KZT', vatRate: 0.16, tz: 'Asia/Almaty', tax: 'vat',
      src: { checked: '2026-12-10', note: '16 % с 2026; 10 % на продукты — только обсуждается' } },
    { code: 'KG', label: 'Киргизия', labelEn: 'Kyrgyzstan', currency: 'KGS', vatRate: 0.12, tz: 'Asia/Bishkek', tax: 'vat',
      src: { checked: '2026-12-10', note: '12 % (вторичные источники)' } },
    { code: 'UZ', label: 'Узбекистан', labelEn: 'Uzbekistan', currency: 'UZS', vatRate: 0.12, tz: 'Asia/Tashkent', tax: 'vat',
      src: { checked: '2026-12-10', note: 'PwC: 12 %; упрощённый режим 6 % — выбор режима, не ставка изделия' } },
    { code: 'TJ', label: 'Таджикистан', labelEn: 'Tajikistan', currency: 'TJS', vatRate: 0.14, tz: 'Asia/Dushanbe', tax: 'vat',
      src: { checked: '2026-12-10', note: '14 % (13 % с 2027)' } },
    { code: 'TM', label: 'Туркменистан', labelEn: 'Turkmenistan', currency: 'TMT', vatRate: 0.15, tz: 'Asia/Ashgabat', tax: 'vat',
      src: { checked: '2026-12-10', note: '15 %' } },
    { code: 'AZ', label: 'Азербайджан', labelEn: 'Azerbaijan', currency: 'AZN', vatRate: 0.18, tz: 'Asia/Baku', tax: 'vat',
      src: { checked: '2026-12-10', note: '18 % — не проверено по официальным источникам' } },
    { code: 'AM', label: 'Армения', labelEn: 'Armenia', currency: 'AMD', vatRate: 0.20, tz: 'Asia/Yerevan', tax: 'vat',
      src: { checked: '2026-12-10', note: '20 %, пониженных нет' } },
    { code: 'GE', label: 'Грузия', labelEn: 'Georgia', currency: 'GEL', vatRate: 0.18, tz: 'Asia/Tbilisi', tax: 'vat',
      src: { checked: '2026-12-10', note: '18 % — не проверено по официальным источникам' } },
    { code: 'MD', label: 'Молдова', labelEn: 'Moldova', currency: 'MDL', vatRate: 0.20, tz: 'Europe/Chisinau', tax: 'vat',
      src: { checked: '2026-12-10', note: 'gov.md: хлеб и хлебобулочные 8 % (этап 2)' } },
    { code: 'UA', label: 'Украина', labelEn: 'Ukraine', currency: 'UAH', vatRate: 0.20, tz: 'Europe/Kyiv', tax: 'vat',
      req: { personal: 'company_ipn_label', reg: 'company_edrpou_label', hideVat: true },
      doc: { note: 'orderDocumentUaNote' },
      src: { checked: '2026-12-10', note: '20 %; 5 % на хлеб с 2027 — законопроект, не принят' } },
    { code: 'GB', label: 'Великобритания', labelEn: 'United Kingdom', currency: 'GBP', vatRate: 0.20, tz: 'Europe/London', tax: 'vat',
      src: { checked: '2026-12-10', note: 'HMRC 701/14: хлеб, торты 0 %; горячее, печенье в шоколаде 20 % (этап 2)' } },
    { code: 'AE', label: 'ОАЭ', labelEn: 'United Arab Emirates', currency: 'AED', vatRate: 0.05, tz: 'Asia/Dubai', tax: 'vat',
      src: { checked: '2026-12-10', note: '5 % — не проверено по официальным источникам' } },
    // США и Канада (v1021): налог с продаж / GST/HST, по умолчанию выключен; ставку вводит пекарь (vatRate 0)
    { code: 'US', label: 'США', labelEn: 'United States', currency: 'USD', vatRate: 0, tz: 'America/Los_Angeles', tax: 'sales',
      taxTerms: { en: { tax: 'sales tax', Tax: 'Sales tax', taxG: 'sales tax', taxI: 'sales tax' },
                  ru: { tax: 'налог с продаж', Tax: 'Налог с продаж', taxG: 'налога с продаж', taxI: 'налогом с продаж' } },
      docLang: 'en', units: 'us', cupMl: 236.588,
      // у пекарни нет номера налога; у клиента — номер освобождения от налога (resale certificate)
      req: { vatCompany: 'customers_tax_exempt_label', vatIndividual: 'customers_tax_exempt_label', hideVatOwn: true },
      src: { checked: '2026-12-10', note: 'по штатам; Невада NAC 372.605' } },
    { code: 'CA', label: 'Канада', labelEn: 'Canada', currency: 'CAD', vatRate: 0, tz: 'America/Toronto', tax: 'gst',
      taxTerms: { any: { tax: 'GST/HST', Tax: 'GST/HST', taxG: 'GST/HST', taxI: 'GST/HST' } },
      docLang: 'en', units: 'na', cupMl: 250,
      req: { vatCompany: 'company_gst_number_label', vatIndividual: 'company_gst_number_label' },
      src: { checked: '2026-12-10', note: 'CRA мемо 4.3, Revenu Québec' } }
];

// ---- Чтение карточек ----
function countryCard(code) { return (code && COUNTRIES.find(c => c.code === code)) || null; }
// Код страны текущей пекарни (currentOrgCountry объявлен в employees.js, загружается позже — читаем безопасно)
function orgCountryCode() {
    try { return (typeof currentOrgCountry !== 'undefined' && currentOrgCountry) || null; }
    catch (e) { return null; }
}
function orgCountryCard() { return countryCard(orgCountryCode()); }
// Вид налога страны: 'vat' | 'sales' | 'gst'; неизвестная страна — 'vat' (как раньше)
function countryTaxKind(code) { const c = countryCard(code); return (c && c.tax) || 'vat'; }
// США и Канада: налог с продаж / GST/HST (счёт INVOICE без колонок налога по строкам)
function isSalesTaxCountry(code) { return countryTaxKind(code) !== 'vat'; }

// Прежние имена — для совместимости с остальным кодом (значения теперь берутся из карточек)
const COUNTRY_OPTIONS = COUNTRIES.map(c => ({ code: c.code, label: c.label, labelEn: c.labelEn, currency: c.currency, vatRate: c.vatRate }));
const COUNTRY_DEFAULT_TIMEZONE = Object.fromEntries(COUNTRIES.map(c => [c.code, c.tz]));
