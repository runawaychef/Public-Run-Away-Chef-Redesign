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
//   dateFmt — запись даты: 'mdy' = ММ/ДД/ГГГГ (США), 'iso' = ГГГГ-ММ-ДД (Канада, Литва), 'dmy' = ДД/ММ/ГГГГ (Великобритания, ОАЭ),
//           нет = ДД.ММ.ГГГГ; dateLoc — локаль браузера для дат и времени, если обычная по dateFmt не подходит;
//           ДОБАВЛЯЯ НОВУЮ СТРАНУ, ОБЯЗАТЕЛЬНО ПРОВЕРИТЬ, как в ней пишут дату в документах (правило Сержа 12.12);
//   weekStart — 0 = календарь начинается с воскресенья (v1044: США, Канада), нет = с понедельника;
//   paper — бумага документов (v1039): 'letter' (США, Канада), нет = A4;
//   cupMl — размер чашки в мл (чашки и ложки в рецептах), null — чашек нет;
//   req — подписи реквизитов (ключи словаря) и скрытие «Код НДС»; не указанное = как у большинства стран;
//   doc — особенности документов; src — источник и дата проверки (только для разработчика, пекарь не видит).
//   rates — (v1029, этап 2 налога) ставки страны для выбора у изделия и в строке заказа; только там, где их больше одной.
//           { kind, nameKey, rate?, from?, to?, hintKey? }: kind — ключ, который запоминают изделие и строка заказа;
//           у kind 'main' числа нет — это «Основная», ставка из настроек пекарни (organizations.vat_rate);
//           from/to — временная ставка (даты включительно, по дате заказа); вне срока вид считается как 'main'.
//           Нет rates — у страны одна ставка, выбора нигде нет (Литва и др.).
//
// vatRate у карточек DE, PL, GB, MD — ставка для выпечки (v1029, решение Сержа 10.12): подставляется при выборе страны.
//
// Остальные значения перенесены из сборки 1027 без изменений (company.js COUNTRY_OPTIONS, COUNTRY_DEFAULT_TIMEZONE,
// countryReqRules, applyCountryUnitUi, defaultIngredientUnit; cups.js; i18n-core.js TAX_TERMS; invoice.js).

const COUNTRIES = [
    { code: 'LT', label: 'Литва', labelEn: 'Lithuania', currency: 'EUR', vatRate: 0.21, tz: 'Europe/Vilnius', tax: 'vat', dateFmt: 'iso', dateLoc: 'lt-LT',
      req: { personalOwn: 'company_personal_code_label_lt' },
      doc: { personalCodeKey: 'company_personal_code_label_lt' },
      src: { checked: '2026-12-10', note: 'bns.lt (Сейм): 21 %, пониженные 12 % и 5 % — не еда' } },
    { code: 'LV', label: 'Латвия', labelEn: 'Latvia', currency: 'EUR', vatRate: 0.21, tz: 'Europe/Riga', tax: 'vat',
      rates: [ { kind: 'main', nameKey: 'vat_kind_main' },
               { kind: 'bread', nameKey: 'vat_kind_bread', rate: 0.12, from: '2026-07-01', to: '2027-06-30' } ],
      src: { checked: '2026-12-10', note: 'saeima.lv, fm.gov.lv: 12 % хлеб 01.07.2026–30.06.2027' } },
    { code: 'EE', label: 'Эстония', labelEn: 'Estonia', currency: 'EUR', vatRate: 0.24, tz: 'Europe/Tallinn', tax: 'vat',
      src: { checked: '2026-12-10', note: 'KPMG Tax Card 2026: 24 %, еда по основной' } },
    { code: 'DE', label: 'Германия', labelEn: 'Germany', currency: 'EUR', vatRate: 0.07, tz: 'Europe/Berlin', tax: 'vat',
      rates: [ { kind: 'main', nameKey: 'vat_kind_food' },
               { kind: 'drinks', nameKey: 'vat_kind_drinks', rate: 0.19 } ],
      src: { checked: '2026-12-10', note: 'IHK, ZDH: еда 7 %, напитки 19 %' } },
    { code: 'PL', label: 'Польша', labelEn: 'Poland', currency: 'PLN', vatRate: 0.05, tz: 'Europe/Warsaw', tax: 'vat',
      rates: [ { kind: 'main', nameKey: 'vat_kind_bakery' },
               { kind: 'catering', nameKey: 'vat_kind_catering', rate: 0.08 },
               { kind: 'other', nameKey: 'vat_kind_other', rate: 0.23 } ],
      src: { checked: '2026-12-10', note: 'podatki.gov.pl: хлеб и хлебобулочные 5 %' } },
    { code: 'RU', label: 'Россия', labelEn: 'Russia', currency: 'RUB', vatRate: 0.22, tz: 'Europe/Moscow', tax: 'vat',
      req: { personal: 'company_inn_label', reg: 'company_ogrn_label', vatCompany: 'company_inn_kpp_label', vatIndividual: 'company_ogrnip_label', bankRu: true },
      doc: { noteIndividual: 'orderDocumentRuNote' },
      rates: [ { kind: 'main', nameKey: 'vat_kind_main' },
               { kind: 'bread', nameKey: 'vat_kind_bread_bakery', rate: 0.10 } ],
      src: { checked: '2026-12-10', note: '22 % с 2026; 10 % хлеб и хлебобулочные (ст. 164 НК, перечень № 908; вторичные источники; утверждено Сержем 10.12)' } },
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
    { code: 'MD', label: 'Молдова', labelEn: 'Moldova', currency: 'MDL', vatRate: 0.08, tz: 'Europe/Chisinau', tax: 'vat',
      rates: [ { kind: 'main', nameKey: 'vat_kind_bakery' },
               { kind: 'other', nameKey: 'vat_kind_other', rate: 0.20 } ],
      src: { checked: '2026-12-10', note: 'gov.md: хлеб и хлебобулочные 8 %' } },
    { code: 'UA', label: 'Украина', labelEn: 'Ukraine', currency: 'UAH', vatRate: 0.20, tz: 'Europe/Kyiv', tax: 'vat',
      req: { personal: 'company_ipn_label', reg: 'company_edrpou_label', hideVat: true },
      doc: { note: 'orderDocumentUaNote' },
      src: { checked: '2026-12-10', note: '20 %; 5 % на хлеб с 2027 — законопроект, не принят' } },
    { code: 'GB', label: 'Великобритания', labelEn: 'United Kingdom', currency: 'GBP', vatRate: 0, tz: 'Europe/London', tax: 'vat', dateFmt: 'dmy', dateLoc: 'en-GB',
      rates: [ { kind: 'main', nameKey: 'vat_kind_bakery', hintKey: 'vat_kind_hint_gb_zero' },
               { kind: 'standard', nameKey: 'vat_kind_standard', rate: 0.20, hintKey: 'vat_kind_hint_gb_standard' } ],
      src: { checked: '2026-12-10', note: 'HMRC 701/14: хлеб, торты 0 %; горячее, печенье в шоколаде 20 %' } },
    { code: 'AE', label: 'ОАЭ', labelEn: 'United Arab Emirates', currency: 'AED', vatRate: 0.05, tz: 'Asia/Dubai', tax: 'vat', dateFmt: 'dmy', dateLoc: 'en-GB',
      src: { checked: '2026-12-10', note: '5 % — не проверено по официальным источникам' } },
    // США и Канада (v1021): налог с продаж / GST/HST, по умолчанию выключен; ставку вводит пекарь (vatRate 0)
    { code: 'US', label: 'США', labelEn: 'United States', currency: 'USD', vatRate: 0, tz: 'America/Los_Angeles', tax: 'sales',
      taxTerms: { en: { tax: 'sales tax', Tax: 'Sales tax', taxG: 'sales tax', taxI: 'sales tax' },
                  lt: { tax: 'pardavimo mokestis', Tax: 'Pardavimo mokestis', taxG: 'pardavimo mokesčio', taxI: 'pardavimo mokesčiu', taxA: 'pardavimo mokestį' },
                  uk: { tax: 'податок з продажу', Tax: 'Податок з продажу', taxG: 'податку з продажу', taxI: 'податком з продажу' },
                  ru: { tax: 'налог с продаж', Tax: 'Налог с продаж', taxG: 'налога с продаж', taxI: 'налогом с продаж' } },
      docLang: 'en', units: 'us', cupMl: 236.588, dateFmt: 'mdy', weekStart: 0, paper: 'letter',
      // у пекарни нет номера налога; у клиента — номер освобождения от налога (resale certificate)
      req: { vatCompany: 'customers_tax_exempt_label', vatIndividual: 'customers_tax_exempt_label', hideVatOwn: true },
      rates: [ { kind: 'main', nameKey: 'vat_kind_taxable' },
               { kind: 'exempt', nameKey: 'vat_kind_exempt', rate: 0, hintKey: 'vat_kind_hint_us_exempt' } ],
      src: { checked: '2026-12-10', note: 'по штатам; Невада NAC 372.605' } },
    { code: 'CA', label: 'Канада', labelEn: 'Canada', currency: 'CAD', vatRate: 0, tz: 'America/Toronto', tax: 'gst',
      taxTerms: { any: { tax: 'GST/HST', Tax: 'GST/HST', taxG: 'GST/HST', taxI: 'GST/HST', taxA: 'GST/HST' } },
      docLang: 'en', units: 'na', cupMl: 250, dateFmt: 'iso', weekStart: 0, paper: 'letter',
      req: { vatCompany: 'company_gst_number_label', vatIndividual: 'company_gst_number_label' },
      rates: [ { kind: 'main', nameKey: 'vat_kind_taxable' },
               { kind: 'zero', nameKey: 'vat_kind_basic', rate: 0, hintKey: 'vat_kind_hint_ca_basic' } ],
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
// Бумага документов по коду страны: 'letter' или 'a4' (v1039)
function paperForCountry(code) { return ((countryCard(code) || {}).paper === 'letter') ? 'letter' : 'a4'; }
// Вид налога страны: 'vat' | 'sales' | 'gst'; неизвестная страна — 'vat' (как раньше)
function countryTaxKind(code) { const c = countryCard(code); return (c && c.tax) || 'vat'; }
// США и Канада: налог с продаж / GST/HST (счёт INVOICE без колонок налога по строкам)
function isSalesTaxCountry(code) { return countryTaxKind(code) !== 'vat'; }

// ---- Ставки страны (v1029, этап 2 налога) ----
// Список ставок страны (пустой — одна ставка, выбора нет)
function countryRates(code) { const c = countryCard(code); return (c && c.rates) || []; }
// Есть ли выбор ставки (больше одной ставки)
function countryHasRateChoice(code) { return countryRates(code).length > 1; }
// Действует ли ставка на дату (ISO 'YYYY-MM-DD'); без даты — действует
function rateActiveOn(r, dateIso) {
    if (!r || !dateIso) return true;
    return (!r.from || dateIso >= r.from) && (!r.to || dateIso <= r.to);
}
// Ставки, которые ещё не закончились к дате (для показа и выбора): истёкшие временные не показываем
function countryRatesCurrent(code, dateIso) {
    return countryRates(code).filter(r => !r.to || !dateIso || dateIso <= r.to);
}
// Число ставки по виду на дату заказа. mainRate — ставка из настроек пекарни (доля).
// 'main', пустой, неизвестный вид или вид вне срока → mainRate («Основная»).
function rateForKind(code, kind, mainRate, dateIso) {
    const main = Number(mainRate) || 0;
    if (!kind || kind === 'main') return main;
    const r = countryRates(code).find(x => x.kind === kind);
    if (!r || r.rate == null || !rateActiveOn(r, dateIso)) return main;
    return Number(r.rate) || 0;
}

// ---- Поле «Ставка» у изделия и упаковки (v1030) ----
// Видно только при галке налога и если в стране пекарни ставок больше одной.
function vatKindChoiceVisible() {
    let payer = false;
    try { payer = typeof currentOrgVatPayer !== 'undefined' && !!currentOrgVatPayer; } catch (e) { payer = false; }
    return payer && countryHasRateChoice(orgCountryCode());
}
// Значение для базы: 'main' и пусто хранятся как null («Основная»)
function vatKindForDb(v) { return (!v || v === 'main') ? null : String(v); }
// Пункты списка «Ставка». Истёкшая временная ставка показывается только если она уже выбрана —
// с пометкой «срок истёк, считается N %» (считается как основная). Сохранённый вид, которого нет в стране, — «Основная».
function vatKindOptionsHtml(selectedKind) {
    const code = orgCountryCode();
    const rates = countryRates(code);
    const today = getLocalDateStr(0);
    const pctOf = x => Math.round((Number(x) || 0) * 10000) / 100;
    const mainPct = pctOf(typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0);
    const sel = rates.some(r => r.kind === selectedKind) ? selectedKind : 'main';
    return rates.filter(r => !(r.to && today > r.to) || r.kind === sel).map(r => {
        let label = t(r.nameKey) + ' — ';
        if (r.to && today > r.to) label += t('vat_kind_expired').replace('{p}', String(mainPct));
        else {
            label += (r.kind === 'main' ? mainPct : pctOf(r.rate)) + ' %';
            const when = [];
            if (r.from && r.from > today) when.push(t('vat_kind_from').replace('{d}', formatDateDMY(r.from)));
            if (r.to) when.push(t('vat_kind_to').replace('{d}', formatDateDMY(r.to)));
            if (when.length) label += ' (' + when.join(' ') + ')';
        }
        return `<option value="${escapeHtml(r.kind)}"${r.kind === sel ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
}

// Прежние имена — для совместимости с остальным кодом (значения теперь берутся из карточек)
const COUNTRY_OPTIONS = COUNTRIES.map(c => ({ code: c.code, label: c.label, labelEn: c.labelEn, currency: c.currency, vatRate: c.vatRate }));
const COUNTRY_DEFAULT_TIMEZONE = Object.fromEntries(COUNTRIES.map(c => [c.code, c.tz]));
