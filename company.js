// ==================== ИНФОРМАЦИЯ О КОМПАНИИ ====================
// Карточка реквизитов организации: физ./юр. лицо, контакты, банковские
// реквизиты, валюта расчёта. Открывается из Настроек (только владелец).
// Зависит от: db (supabaseClient.js), currentOrgId, currentOrgName,
// currentOrgCurrency, currentOrgVatRate (employees.js), showLoading/hideLoading/showInfo,
// updateChecked (helpers.js),
// showAutosaveToast, updateHeaderOrgName (employees.js), logActivity.

let _companyEntityType = 'company'; // текущее выбранное значение в открытой карточке
let _cmpVatPayer = false;            // отображаемое состояние галки «Плательщик НДС» (29.10.2026)
let _cmpCurrentCountryCode = null;   // код текущей страны — для обновления подписи при смене языка
let _cmpCurrentCurrencyCode = null;  // код текущей валюты — аналогично

// Евро/доллар — по умолчанию, остальные — валюты русскоязычных стран
// (страны бывшего СССР; страны Прибалтики уже покрываются евро) + польский злотый.
const CURRENCY_OPTIONS = [
    { code: 'EUR', label: 'Евро (€)', labelEn: 'Euro (€)' },
    { code: 'USD', label: 'Доллар США ($)', labelEn: 'US Dollar ($)' },
    { code: 'PLN', label: 'Польский злотый (zł)', labelEn: 'Polish Zloty (zł)' },
    { code: 'RUB', label: 'Российский рубль (₽)', labelEn: 'Russian Ruble (₽)' },
    { code: 'BYN', label: 'Белорусский рубль (Br)', labelEn: 'Belarusian Ruble (Br)' },
    { code: 'KZT', label: 'Казахстанский тенге (₸)', labelEn: 'Kazakhstani Tenge (₸)' },
    { code: 'KGS', label: 'Киргизский сом (с)', labelEn: 'Kyrgyzstani Som (с)' },
    { code: 'UZS', label: 'Узбекский сум', labelEn: 'Uzbekistani Som' },
    { code: 'TJS', label: 'Таджикский сомони', labelEn: 'Tajikistani Somoni' },
    { code: 'TMT', label: 'Туркменский манат (m)', labelEn: 'Turkmenistani Manat (m)' },
    { code: 'AZN', label: 'Азербайджанский манат (₼)', labelEn: 'Azerbaijani Manat (₼)' },
    { code: 'AMD', label: 'Армянский драм (֏)', labelEn: 'Armenian Dram (֏)' },
    { code: 'GEL', label: 'Грузинский лари (₾)', labelEn: 'Georgian Lari (₾)' },
    { code: 'MDL', label: 'Молдавский лей (L)', labelEn: 'Moldovan Leu (L)' },
    { code: 'UAH', label: 'Украинская гривна (₴)', labelEn: 'Ukrainian Hryvnia (₴)' },
    { code: 'CAD', label: 'Канадский доллар ($)', labelEn: 'Canadian Dollar ($)' },
];

// Выбирает подпись на текущем языке приложения (i18n.js задаёт currentLang
// глобально) — используется и для валют, и для стран ниже.
function _localizedLabel(option) {
    return (typeof currentLang !== 'undefined' && currentLang === 'en' && option.labelEn) ? option.labelEn : option.label;
}

function currencyLabel(code) {
    const found = CURRENCY_OPTIONS.find(c => c.code === code);
    return found ? _localizedLabel(found) : code;
}

// ==================== СТРАНА (определяет валюту и ставку НДС по умолчанию) ====================
// Стартовый набор: несколько стран ЕС (первый рынок) + весь список русскоязычных
// стран бывшего СССР (обязательный охват). Ставки НДС актуальны на 2026 год и могут
// меняться — при выборе страны они лишь подставляются как отправная точка,
// после чего остаются полностью редактируемыми вручную (см. selectCountry()).
const COUNTRY_OPTIONS = [
    { code: 'LT', label: 'Литва', labelEn: 'Lithuania', currency: 'EUR', vatRate: 0.21 },
    { code: 'LV', label: 'Латвия', labelEn: 'Latvia', currency: 'EUR', vatRate: 0.21 },
    { code: 'EE', label: 'Эстония', labelEn: 'Estonia', currency: 'EUR', vatRate: 0.24 },
    { code: 'DE', label: 'Германия', labelEn: 'Germany', currency: 'EUR', vatRate: 0.19 },
    { code: 'PL', label: 'Польша', labelEn: 'Poland', currency: 'PLN', vatRate: 0.23 },
    { code: 'RU', label: 'Россия', labelEn: 'Russia', currency: 'RUB', vatRate: 0.22 },
    { code: 'BY', label: 'Беларусь', labelEn: 'Belarus', currency: 'BYN', vatRate: 0.20 },
    { code: 'KZ', label: 'Казахстан', labelEn: 'Kazakhstan', currency: 'KZT', vatRate: 0.16 },
    { code: 'KG', label: 'Киргизия', labelEn: 'Kyrgyzstan', currency: 'KGS', vatRate: 0.12 },
    { code: 'UZ', label: 'Узбекистан', labelEn: 'Uzbekistan', currency: 'UZS', vatRate: 0.12 },
    { code: 'TJ', label: 'Таджикистан', labelEn: 'Tajikistan', currency: 'TJS', vatRate: 0.14 },
    { code: 'TM', label: 'Туркменистан', labelEn: 'Turkmenistan', currency: 'TMT', vatRate: 0.15 },
    { code: 'AZ', label: 'Азербайджан', labelEn: 'Azerbaijan', currency: 'AZN', vatRate: 0.18 },
    { code: 'AM', label: 'Армения', labelEn: 'Armenia', currency: 'AMD', vatRate: 0.20 },
    { code: 'GE', label: 'Грузия', labelEn: 'Georgia', currency: 'GEL', vatRate: 0.18 },
    { code: 'MD', label: 'Молдова', labelEn: 'Moldova', currency: 'MDL', vatRate: 0.20 },
    { code: 'UA', label: 'Украина', labelEn: 'Ukraine', currency: 'UAH', vatRate: 0.20 },
    { code: 'GB', label: 'Великобритания', labelEn: 'United Kingdom', currency: 'GBP', vatRate: 0.20 },
    { code: 'AE', label: 'ОАЭ', labelEn: 'United Arab Emirates', currency: 'AED', vatRate: 0.05 },
    // США и Канада (v1021): налог с продаж / GST/HST, по умолчанию выключен; ставку вводит пекарь (vatRate 0)
    { code: 'US', label: 'США', labelEn: 'United States', currency: 'USD', vatRate: 0 },
    { code: 'CA', label: 'Канада', labelEn: 'Canada', currency: 'CAD', vatRate: 0 },
    // (прежняя заметка) США и Канада сознательно пока не добавлены: там не НДС, а другой по механике
    // налог (sales tax в США — без единой ставки, по штатам; GST/HST в Канаде —
    // федеральный + провинциальный). Слово "НДС"/"VAT" сейчас зашито ~в 20 местах
    // интерфейса, включая сам счёт-фактуру ("VAT INVOICE" и т.п.) — добавлять эти
    // страны нужно вместе с веткой терминологии (Sales Tax/Tax invoice), а не просто
    // строкой в этом списке. Сделать в течение 14-дневного окна тестирования.
];

// Подписи некоторых полей зависят от страны:
// — Литва: "Личный код" → "Номер свидетельства о деятельности" (individual activity)
// — Беларусь: и для юрлица, и для физлица/ИП основной идентификатор — единый
//   УНП (учётный номер плательщика), поэтому отдельное поле "Код НДС / PVM"
//   для Беларуси скрывается целиком (не дублируем один и тот же номер),
//   а "Рег. номер"/"Личный код" переименовываются в "УНП".
// — Украина: "Личный код" → "ІПН" (у ФОП это основной идентификатор,
//   отдельного номера для юрлиц не бывает), "Рег. номер" → "ЄДРПОУ" (только
//   для юрлиц/ТОВ). Поле "Код НДС" скрыто по той же причине, что и в
//   Беларуси — в Украине НДС-номер = тот же ІПН, отдельного кода нет.
// Значение в БД (personal_code/reg_number/vat_code) при этом не меняется —
// меняются только подписи и видимость полей.
// Единые правила подписей реквизитов по стране — для пекарни (own=true) и для клиента (own=false).
// Возвращает ключи i18n и признак «поле Код НДС скрыто». Значения в БД не затрагиваются.
function countryReqRules(code, own) {
    const isBY = code === 'BY', isLT = code === 'LT', isRU = code === 'RU', isUA = code === 'UA';
    const isUS = code === 'US', isCA = code === 'CA';
    return {
        personalKey: isBY ? 'company_unp_label' : isRU ? 'company_inn_label' : isUA ? 'company_ipn_label' : (isLT && own) ? 'company_personal_code_label_lt' : 'company_personal_code_label',
        regKey: isBY ? 'company_unp_label' : isRU ? 'company_ogrn_label' : isUA ? 'company_edrpou_label' : 'company_reg_number_label',
        // США: у пекарни нет номера налога; у клиента — номер освобождения от налога (resale certificate). Канада: GST/HST number.
        vatCompanyKey: isRU ? 'company_inn_kpp_label' : isUS ? 'customers_tax_exempt_label' : isCA ? 'company_gst_number_label' : 'company_vat_code_label',
        vatIndividualKey: isRU ? 'company_ogrnip_label' : isUS ? 'customers_tax_exempt_label' : isCA ? 'company_gst_number_label' : 'company_vat_code_label',
        hideVat: isBY || isUA || (isUS && own)
    };
}

// v1022: единицы по стране. США: американские единицы первыми (lb, oz, fl oz, gal), метрические остаются;
// Канада: порядок прежний (метрические + американские уже есть). Цена изделия «за фунт» — только США и Канада.
function applyCountryUnitUi() {
    const c = (typeof currentOrgCountry !== 'undefined') ? currentOrgCountry : null;
    const us = c === 'US', na = us || c === 'CA';
    const order = ['lb', 'oz', 'fl_oz', 'gal', 'pcs', 'g', 'kg', 'ml', 'l'];
    ['idUnitInput', 'sfdUnit', 'qaiUnit'].forEach(id => {
        const s = document.getElementById(id);
        if (!s || !us) return;
        const cur = s.value, opts = Array.from(s.options);
        order.forEach(v => { const o = opts.find(x => x.value === v); if (o) s.appendChild(o); });
        s.value = cur;
    });
    _cupUiHook();   // v1023: выбор единицы в рецептах и «1 чашка = …» в сырье
    const pd = document.getElementById('pdUnit');
    if (pd) {
        const has = Array.from(pd.options).find(o => o.value === 'lb');
        const used = typeof products !== 'undefined' && Array.isArray(products) && products.some(p => p.unit === 'lb');
        if ((na || used) && !has) {
            const o = document.createElement('option'); o.value = 'lb'; o.setAttribute('data-i18n', 'prod_unit_lb_option'); o.textContent = t('prod_unit_lb_option');
            pd.appendChild(o);
        } else if (!na && !used && has) has.remove();
    }
}
// Единица по умолчанию для нового сырья: США — фунт, остальные — грамм
function _cupUiHook() { if (typeof refreshCupSelects === 'function') refreshCupSelects(); }
function defaultIngredientUnit() { return (typeof currentOrgCountry !== 'undefined' && currentOrgCountry === 'US') ? 'lb' : 'g'; }

function updateCountrySpecificLabels() {
    const personalCodeLabelEl = document.getElementById('cmpPersonalCodeLabel');
    const regNumberLabelEl = document.getElementById('cmpRegNumberLabel');
    const vatCodeCompanyWrap = document.getElementById('cmpVatCodeCompanyWrap');
    const vatCodeCompanyLabelEl = document.getElementById('cmpVatCodeCompanyLabel');
    const vatCodeIndividualWrap = document.getElementById('cmpVatCodeIndividualWrap');
    const vatCodeIndividualLabelEl = document.getElementById('cmpVatCodeIndividualLabel');
    const bankAccountLabelEl = document.getElementById('cmpBankAccountLabel');
    const bankSwiftLabelEl = document.getElementById('cmpBankSwiftLabel');
    if (!personalCodeLabelEl) return;

    const isRU = _cmpCurrentCountryCode === 'RU';
    const r = countryReqRules(_cmpCurrentCountryCode, true);

    personalCodeLabelEl.textContent = t(r.personalKey);
    regNumberLabelEl.textContent = t(r.regKey);
    vatCodeCompanyLabelEl.textContent = t(r.vatCompanyKey);
    vatCodeIndividualLabelEl.textContent = t(r.vatIndividualKey);
    const hideVatCode = r.hideVat || !_cmpVatPayer;   // «Код НДС» нужен только плательщику НДС (29.10.2026)
    vatCodeCompanyWrap.classList.toggle('hidden', hideVatCode);
    vatCodeIndividualWrap.classList.toggle('hidden', hideVatCode);
    document.getElementById('cmpRegNumber')?.parentElement?.classList.toggle('col-span-2', hideVatCode);
    document.getElementById('cmpPersonalCode')?.parentElement?.classList.toggle('col-span-2', hideVatCode);

    if (bankAccountLabelEl) bankAccountLabelEl.textContent = isRU ? t('company_bank_account_label_ru') : t('company_bank_account_label');
    if (bankSwiftLabelEl) bankSwiftLabelEl.textContent = isRU ? t('company_bank_swift_label_ru') : t('company_bank_swift_label');
}

// Прогрессивное раскрытие карточки компании: пока страна не выбрана ни разу
// (org.country ещё NULL в базе), показываем только "Название" и "Страна" —
// остальные поля появляются сразу после выбора страны. При всех следующих
// открытиях карточки (страна уже сохранена) форма сразу полная — состояние
// выводится из данных, отдельного флага в БД не заводим.
function updateProgressiveFieldsVisibility(hasCountry) {
    ['cmpProgressiveFields', 'cmpProgressiveFields2', 'cmpProgressiveFields3', 'cmpProgressiveFields4', 'cmpCompanyFields', 'cmpIndividualFields']
        .forEach(id => document.getElementById(id)?.classList.toggle('hidden', !hasCountry));
}

function countryLabel(code) {
    const found = COUNTRY_OPTIONS.find(c => c.code === code);
    if (found) return _localizedLabel(found);
    return (typeof t === 'function') ? t('company_country_not_specified') : 'Не указана';
}

function renderCurrencyDropdown() {
    const dropdown = document.getElementById('cmpCurrencyDropdown');
    dropdown.innerHTML = CURRENCY_OPTIONS.map(c =>
        `<div onclick="selectCurrency('${c.code}')" class="table-text px-2 py-1.5 rounded hover:bg-gray-100 cursor-pointer">${_localizedLabel(c)}</div>`
    ).join('');
}

function toggleCurrencyDropdown() {
    document.getElementById('cmpCurrencyDropdown').classList.toggle('hidden');
}

function selectCurrency(code) {
    _cmpCurrentCurrencyCode = code;
    document.getElementById('cmpCurrencyLabel').textContent = currencyLabel(code);
    document.getElementById('cmpCurrencyDropdown').classList.add('hidden');
    saveCompanyInfo('currency_code', code);
}

// ── Часовой пояс организации ─────────────────────────────────────────────────
// Все бизнес-даты (дата заказа, счёта, «сегодня», недели/месяцы) считаются по этому поясу.
// null = "по устройству" (как было раньше).
const TIMEZONE_OPTIONS = [
    'Europe/Vilnius', 'Europe/Riga', 'Europe/Tallinn', 'Europe/Warsaw', 'Europe/Berlin',
    'Europe/London', 'Europe/Kyiv', 'Europe/Chisinau', 'Europe/Minsk', 'Europe/Moscow',
    'Asia/Tbilisi', 'Asia/Yerevan', 'Asia/Baku', 'Asia/Dubai', 'Asia/Tashkent',
    'Asia/Ashgabat', 'Asia/Dushanbe', 'Asia/Almaty', 'Asia/Bishkek',
    'America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles',
    'America/Anchorage', 'Pacific/Honolulu',
    'America/Toronto', 'America/Winnipeg', 'America/Edmonton', 'America/Vancouver', 'America/Halifax', 'America/St_Johns'
];

// Пояс по умолчанию для страны (подставляется при выборе страны, если пояс ещё не задан)
const COUNTRY_DEFAULT_TIMEZONE = {
    LT: 'Europe/Vilnius', LV: 'Europe/Riga', EE: 'Europe/Tallinn', DE: 'Europe/Berlin',
    PL: 'Europe/Warsaw', RU: 'Europe/Moscow', BY: 'Europe/Minsk', KZ: 'Asia/Almaty',
    KG: 'Asia/Bishkek', UZ: 'Asia/Tashkent', TJ: 'Asia/Dushanbe', TM: 'Asia/Ashgabat',
    AZ: 'Asia/Baku', AM: 'Asia/Yerevan', GE: 'Asia/Tbilisi', MD: 'Europe/Chisinau',
    UA: 'Europe/Kyiv', GB: 'Europe/London', AE: 'Asia/Dubai',
    US: 'America/Los_Angeles', CA: 'America/Toronto'
};

function _tzOffsetLabel(tz) {
    try {
        const part = new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'shortOffset' })
            .formatToParts(new Date()).find(p => p.type === 'timeZoneName');
        return part ? part.value.replace('GMT', 'UTC') : '';
    } catch (e) { return ''; }
}

function timezoneLabel(tz) {
    if (!tz) return t('company_timezone_device');
    const city = tz.split('/').pop().replace(/_/g, ' ');
    const off = _tzOffsetLabel(tz);
    return off ? `${city} (${off})` : city;
}

function renderTimezoneDropdown() {
    const dropdown = document.getElementById('cmpTimezoneDropdown');
    if (!dropdown) return;
    const list = [null, ...TIMEZONE_OPTIONS];
    if (currentOrgTimezone && !TIMEZONE_OPTIONS.includes(currentOrgTimezone)) list.splice(1, 0, currentOrgTimezone);
    dropdown.innerHTML = list.map(tz =>
        `<div onclick="selectTimezone(${tz ? `'${tz}'` : 'null'})" class="table-text px-2 py-1.5 rounded hover:bg-gray-100 cursor-pointer">${timezoneLabel(tz)}</div>`
    ).join('');
}

function toggleTimezoneDropdown() {
    document.getElementById('cmpTimezoneDropdown').classList.toggle('hidden');
}

// Подпись выбранного пояса + строка «Сейчас в пекарне: дата, время»
function updateTimezoneUI() {
    const lbl = document.getElementById('cmpTimezoneLabel');
    if (lbl) lbl.textContent = timezoneLabel(currentOrgTimezone);
    const now = document.getElementById('cmpTimezoneNow');
    if (now) {
        const d = orgNowDate();
        const pad = n => String(n).padStart(2, '0');
        const dateStr = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        now.textContent = t('company_timezone_now').replace('{time}', dateStr);
    }
}

async function selectTimezone(tz) {
    document.getElementById('cmpTimezoneDropdown').classList.add('hidden');
    currentOrgTimezone = tz;
    updateTimezoneUI();
    await saveCompanyInfo('timezone', tz);
    updateTimezoneUI();
}

function renderCountryDropdown() {
    const dropdown = document.getElementById('cmpCountryDropdown');
    dropdown.innerHTML = COUNTRY_OPTIONS.map(c =>
        `<div onclick="selectCountry('${c.code}')" class="table-text px-2 py-1.5 rounded hover:bg-gray-100 cursor-pointer">${_localizedLabel(c)}</div>`
    ).join('');
}

function toggleCountryDropdown() {
    document.getElementById('cmpCountryDropdown').classList.toggle('hidden');
}

// Выбор страны: сохраняет саму страну и одновременно подставляет валюту
// и ставку НДС по умолчанию для неё. Оба поля остаются редактируемыми
// вручную сразу после этого — подстановка лишь отправная точка.
async function selectCountry(code) {
    const found = COUNTRY_OPTIONS.find(c => c.code === code);
    _cmpCurrentCountryCode = code;
    currentOrgCountry = code;
    if (typeof applyI18n === 'function') applyI18n();   // v1021: названия налога по стране
    if (typeof applyCountryUnitUi === 'function') applyCountryUnitUi();   // v1022
    document.getElementById('cmpCountryLabel').textContent = countryLabel(code);
    document.getElementById('cmpCountryDropdown').classList.add('hidden');
    updateCountrySpecificLabels();
    updateProgressiveFieldsVisibility(true);

    if (!found) { await saveCompanyInfo('country', code); return; }

    // Пояс подставляем только если он ещё не задан — уже выбранный не трогаем
    const defaultTz = !currentOrgTimezone ? COUNTRY_DEFAULT_TIMEZONE[code] : null;

    _cmpCurrentCurrencyCode = found.currency;
    document.getElementById('cmpCurrencyLabel').textContent = currencyLabel(found.currency);
    document.getElementById('cmpVatRate').value = (found.vatRate * 100).toString();

    showLoading(t('common_saving'));
    try {
        await updateChecked(db.from('organizations')
            .update(Object.assign({ country: code, currency_code: found.currency, vat_rate: found.vatRate }, defaultTz ? { timezone: defaultTz } : {}))
            .eq('id', currentOrgId));
        currentOrgCurrency = found.currency;
        currentOrgVatRate = found.vatRate;
        if (defaultTz) { currentOrgTimezone = defaultTz; renderTimezoneDropdown(); updateTimezoneUI(); }
        logActivity('system', `${t('log_country_changed')}: ${found.label}`);
        showAutosaveToast();
        offerVatBulkAfterChange();   // v1011: этап 6 (страна меняет и ставку)
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_country'));
    } finally {
        hideLoading();
    }
}

// Ставка НДС хранится в базе как доля (0.21), а вводится пользователем в процентах (21).
// ==================== ПЛАТЕЛЬЩИК НДС (29.10.2026) ====================
// Галка и «с даты» хранятся в organizations.vat_payer / vat_payer_from. Менять может только владелец
// (триггер в базе); у защищённой организации (id1) — только просмотр. Расчёт сумм и документы пока не менялись.
function updateVatPayerUI() {
    const locked = !!currentOrgProtected;
    const cb = document.getElementById('cmpVatPayer');
    if (!cb) return;
    cb.checked = _cmpVatPayer;
    cb.disabled = locked;
    document.getElementById('cmpVatPayerRow')?.style.setProperty('opacity', locked ? '.7' : '1');
    // v1012 (этап 7): у защищённой пекарни (id1) ставку может менять владелец (через rpc_set_org_vat_rate); галка и «с даты» закреплены
    const rateOpen = locked && !!(currentEmployee && currentEmployee.is_owner);
    ['cmpVatPayerFrom', 'cmpVatPayerFromBtn'].forEach(id => { const e = document.getElementById(id); if (e) e.disabled = locked; });
    const rateEl = document.getElementById('cmpVatRate');
    if (rateEl) rateEl.disabled = locked && !rateOpen;
    document.getElementById('cmpVatPayerFields')?.classList.toggle('hidden', !_cmpVatPayer);
    const hint = document.getElementById('cmpVatPayerHint');
    if (hint) hint.textContent = t(locked ? (rateOpen ? 'company_vat_payer_hint_locked_owner' : 'company_vat_payer_hint_locked') : (_cmpVatPayer ? 'company_vat_payer_hint_on' : 'company_vat_payer_hint_off'));
    updateCountrySpecificLabels();
    refreshVatBulkButton();
}

async function _saveVatPayerField(patch, onOk, onFail) {
    try {
        await updateChecked(db.from('organizations').update(patch).eq('id', currentOrgId));
        onOk();
        if (typeof refreshVatLabels === 'function') refreshVatLabels();   // v934: подписи «с НДС» сразу после смены галки
        if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
        logActivity('system', `${t('log_field_changed')} «${Object.keys(patch)[0]}» ${t('log_in_company_info')}`);
        showAutosaveToast();
        offerVatBulkAfterChange();   // v1011: этап 6
    } catch (e) {
        console.error(e);
        onFail();
        showInfo(t('error_save_check_connection'));
    }
}

async function toggleVatPayer(on) {
    if (currentOrgProtected) { updateVatPayerUI(); return; }
    const prev = _cmpVatPayer;
    _cmpVatPayer = !!on;
    updateVatPayerUI();
    await _saveVatPayerField({ vat_payer: _cmpVatPayer },
        () => { currentOrgVatPayer = _cmpVatPayer; },
        () => { _cmpVatPayer = prev; updateVatPayerUI(); });
}

async function saveVatPayerFrom(value) {
    if (currentOrgProtected) return;
    const v = value || null;
    const prev = currentOrgVatPayerFrom;
    await _saveVatPayerField({ vat_payer_from: v },
        () => { currentOrgVatPayerFrom = v; },
        () => { calSetFieldValue('cmpVatPayerFrom', 'cmpVatPayerFromLabel', prev || ''); });
}

function saveVatRatePercent(percentStr) {
    const pct = parseFloat(String(percentStr).replace(',', '.'));
    if (isNaN(pct) || pct < 0 || pct > 100) {
        showInfo(t('vat_rate_invalid'));
        if (currentOrgProtected) _restoreVatRateField();
        return;
    }
    if (currentOrgProtected) { setProtectedVatRate(pct); return; }
    saveCompanyInfo('vat_rate', pct / 100);
}

// ==================== СТАВКА НДС ОСНОВНОЙ ПЕКАРНИ (этап 7, v1012) ====================
// У защищённой пекарни (id1) прямое сохранение ставки закрыто в базе. Владелец меняет её через rpc_set_org_vat_rate
// после одного окна подтверждения. Прошлые заказы, оплаты и документы не меняются; будущие заказы можно перевести окном «Ставка НДС у заказов».
function _restoreVatRateField() {
    const el = document.getElementById('cmpVatRate');
    if (el) el.value = currentOrgVatRate != null ? String(Math.round(Number(currentOrgVatRate) * 10000) / 100) : '0';
}

async function setProtectedVatRate(pct) {
    const rate = Math.round(pct * 100) / 10000;   // доля с точностью до 4 знаков (23.5% → 0.235), как в базе
    const cur = Number(currentOrgVatRate) || 0;
    if (Math.abs(rate - cur) < 1e-9) { _restoreVatRateField(); return; }
    if (!(currentEmployee && currentEmployee.is_owner)) {
        _restoreVatRateField();
        showInfo(t('vat_rate_protected_owner_only'));
        return;
    }
    const oldPct = Math.round(cur * 10000) / 100, newPct = Math.round(rate * 10000) / 100;
    const ok = await showConfirm(
        t('vat_rate_protected_confirm').replace('{old}', String(oldPct)).replace('{new}', String(newPct)),
        { ok: t('vat_rate_protected_ok') });
    if (!ok) { _restoreVatRateField(); return; }
    showLoading(t('common_saving'));
    try {
        const { data, error } = await db.rpc('rpc_set_org_vat_rate', { p_org_id: currentOrgId, p_rate: rate });
        if (error) throw error;
        currentOrgVatRate = Number(data != null ? data : rate);
        _restoreVatRateField();
        if (typeof refreshVatLabels === 'function') refreshVatLabels();
        if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
        logActivity('system', t('vat_rate_protected_log').replace('{old}', String(oldPct)).replace('{new}', String(newPct)));
        showAutosaveToast();
    } catch (e) {
        console.error(e);
        _restoreVatRateField();
        hideLoading();
        const m = String((e && (e.message || e.details)) || '');
        showInfo(m.includes('VAT_OWNER_ONLY') ? t('vat_rate_protected_owner_only')
               : m.includes('VAT_RATE_RANGE') ? t('vat_rate_invalid')
               : t('error_save_check_connection'));
        return;
    } finally {
        hideLoading();
    }
    offerVatBulkAfterChange();
}

// Закрытие выпадающего списка валют по клику снаружи (как у фильтра заказов)
document.addEventListener('click', function(e) {
    const dropdown = document.getElementById('cmpCurrencyDropdown');
    const btn = document.getElementById('cmpCurrencyBtn');
    if (!dropdown || dropdown.classList.contains('hidden')) return;
    if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
        dropdown.classList.add('hidden');
    }
});

// Закрытие выпадающего списка стран по клику снаружи — тот же паттерн
document.addEventListener('click', function(e) {
    const dropdown = document.getElementById('cmpCountryDropdown');
    const btn = document.getElementById('cmpCountryBtn');
    if (!dropdown || dropdown.classList.contains('hidden')) return;
    if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
        dropdown.classList.add('hidden');
    }
});

// Закрытие выпадающего списка часовых поясов по клику снаружи
document.addEventListener('click', function(e) {
    const dropdown = document.getElementById('cmpTimezoneDropdown');
    const btn = document.getElementById('cmpTimezoneBtn');
    if (!dropdown || dropdown.classList.contains('hidden')) return;
    if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
        dropdown.classList.add('hidden');
    }
});

async function openCompanyInfoModal() {
    showLoading();
    try {
        const { data, error } = await db.from('organizations')
            .select('name, currency_code, country, vat_rate, vat_payer, vat_payer_from, invoicing_from, entity_type, phone, email, address, legal_name, reg_number, vat_code, director_name, director_position, personal_code, bank_name, bank_account, bank_swift, logo_data_url, logo_on_documents, bcc_self_on_send, timezone')
            .eq('id', currentOrgId)
            .single();
        if (error) throw error;

        document.getElementById('cmpOrgName').value      = data.name || '';
        _cmpCurrentCountryCode = data.country || null;
        currentOrgCountry = data.country || null;
        _cmpCurrentCurrencyCode = data.currency_code || 'EUR';
        renderCountryDropdown();
        document.getElementById('cmpCountryLabel').textContent = countryLabel(data.country);
        renderCurrencyDropdown();
        document.getElementById('cmpCurrencyLabel').textContent = currencyLabel(data.currency_code || 'EUR');
        currentOrgTimezone = data.timezone || null;
        renderTimezoneDropdown();
        updateTimezoneUI();
        _cmpVatPayer = !!data.vat_payer;
        currentOrgVatPayer = _cmpVatPayer;
        currentOrgVatPayerFrom = data.vat_payer_from || null;
        currentOrgInvoicingFrom = data.invoicing_from || null;
        calSetFieldValue('cmpVatPayerFrom', 'cmpVatPayerFromLabel', data.vat_payer_from || '');
        document.getElementById('cmpVatRate').value = data.vat_rate != null ? (Number(data.vat_rate) * 100).toString() : '0';
        document.getElementById('cmpPhone').value        = data.phone || '';
        document.getElementById('cmpEmail').value        = data.email || '';
        document.getElementById('cmpAddress').value      = data.address || '';
        document.getElementById('cmpBccSelf').checked    = !!data.bcc_self_on_send;
        currentOrgBccSelf = !!data.bcc_self_on_send;
        document.getElementById('cmpLegalName').value    = data.legal_name || '';
        document.getElementById('cmpLegalNameIndividual').value = data.legal_name || '';
        document.getElementById('cmpRegNumber').value    = data.reg_number || '';
        document.getElementById('cmpVatCode').value      = data.vat_code || '';
        document.getElementById('cmpDirectorName').value = data.director_name || '';
        document.getElementById('cmpDirectorPosition').value = data.director_position || '';
        document.getElementById('cmpPersonalCode').value = data.personal_code || '';
        document.getElementById('cmpVatCodeIndividual').value = data.vat_code || '';
        document.getElementById('cmpBankName').value     = data.bank_name || '';
        document.getElementById('cmpBankAccount').value  = data.bank_account || '';
        document.getElementById('cmpBankSwift').value    = data.bank_swift || '';
        updateVatPayerUI();
        if (typeof refreshPaymentModeUI === 'function') refreshPaymentModeUI();
        renderCompanyLogoUI(data.logo_data_url || '', !!data.logo_on_documents);
        updateProgressiveFieldsVisibility(!!data.country);

        setCompanyEntityType(data.entity_type || 'company', /*skipSave*/ true);
        openAppPage('companyInfoPage'); // страница вместо окна (22.10)
    } catch (e) {
        console.error(e);
        showInfo(t('company_load_error'));
    } finally {
        hideLoading();
    }
}

// «Назад» со страницы (кнопка и системная «назад» Android): поля сохраняются по onblur,
// поэтому сначала снимаем фокус с активного поля — иначе набранное, но не покинутое поле
// не успело бы сохраниться (22.10).
function closeCompanyInfoPage() {
    const el = document.activeElement;
    if (el && el.closest && el.closest('#companyInfoPage') && typeof el.blur === 'function') el.blur();
    if (appPageTop() === 'companyInfoPage') closeAppPage();
}

// Переключение Физ. лицо / Юр. лицо — показывает нужный блок полей
// и (если это не просто отрисовка при открытии) сохраняет выбор.
function setCompanyEntityType(type, skipSave) {
    _companyEntityType = type;
    const isCompany = type === 'company';

    document.getElementById('cmpCompanyFields').classList.toggle('hidden', !isCompany);
    document.getElementById('cmpIndividualFields').classList.toggle('hidden', isCompany);

    const companyBtn    = document.getElementById('cmpEntityCompanyBtn');
    const individualBtn = document.getElementById('cmpEntityIndividualBtn');
    companyBtn.classList.toggle('active', isCompany);
    individualBtn.classList.toggle('active', !isCompany);

    if (!skipSave) saveCompanyInfo('entity_type', type);
}

// Универсальное сохранение одного поля карточки компании.
async function saveCompanyInfo(field, value) {
    try {
        await updateChecked(db.from('organizations').update({ [field]: value }).eq('id', currentOrgId));

        // Локально обновляем то, что используется в остальном приложении
        if (field === 'name') {
            currentOrgName = value;
            updateHeaderOrgName();
        }
        if (field === 'currency_code') {
            currentOrgCurrency = value;
        }
        if (field === 'timezone') {
            currentOrgTimezone = value || null;
            if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
            if (typeof displayOrders === 'function') displayOrders();
        }
        if (field === 'vat_rate') {
            currentOrgVatRate = Number(value);
        }
        if (field === 'vat_payer') currentOrgVatPayer = !!value;
        if (field === 'vat_payer_from') currentOrgVatPayerFrom = value || null;
        if ((field === 'vat_rate' || field === 'vat_payer' || field === 'vat_payer_from') && typeof refreshVatLabels === 'function') refreshVatLabels();   // v934
        if (field === 'legal_name') {
            const other = document.getElementById('cmpLegalName').id === document.activeElement?.id ? 'cmpLegalNameIndividual' : 'cmpLegalName';
            const otherEl = document.getElementById(other);
            if (otherEl) otherEl.value = value;
        }
        if (field === 'bcc_self_on_send') {
            currentOrgBccSelf = !!value;
        }

        logActivity('system', `${t('log_field_changed')} «${field}» ${t('log_in_company_info')}`);
        showAutosaveToast();
        if (field === 'vat_rate') offerVatBulkAfterChange();   // v1011: этап 6
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    }
}

// Вызывается из setLang() (i18n.js), если окно "Информация о компании" открыто —
// подписи страны/валюты собираются в JS из COUNTRY_OPTIONS/CURRENCY_OPTIONS, поэтому
// applyI18n() (который работает только с data-i18n атрибутами) их не подхватывает.
function refreshCompanyLangDependentUI() {
    const countryLabelEl = document.getElementById('cmpCountryLabel');
    if (!countryLabelEl) return; // окно сейчас не открыто — нечего обновлять
    countryLabelEl.textContent = countryLabel(_cmpCurrentCountryCode);
    document.getElementById('cmpCurrencyLabel').textContent = currencyLabel(_cmpCurrentCurrencyCode);
    renderCountryDropdown();
    renderCurrencyDropdown();
    renderTimezoneDropdown();
    updateTimezoneUI();
    updateCountrySpecificLabels();
}

// ==================== ЛОГОТИП ДЛЯ ДОКУМЕНТОВ ====================
// Хранится как base64 прямо в organizations.logo_data_url (не в Storage —
// это единственная небольшая картинка на организацию, не список файлов).
// Итоговый файл всегда квадратный ~240×240px — независимо от того, что
// именно загрузил пользователь, за счёт кроп-инструмента ниже.

const LOGO_CROP_OUTPUT_SIZE = 400; // финальный размер сохранённого логотипа, px (увеличено под больший размер на документе)
const LOGO_CROP_CANVAS_SIZE = 260; // размер видимой рамки кроп-инструмента, px
const LOGO_MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 МБ — ограничение на входной файл

let _logoCropImg = null;
let _logoCropBaseScale = 1;   // масштаб, при котором картинка ровно закрывает рамку ("cover")
let _logoCropOffsetX = 0;
let _logoCropOffsetY = 0;
let _logoCropDragging = false;
let _logoCropLastX = 0;
let _logoCropLastY = 0;

// Отрисовывает превью в самой карточке "Информация о компании" (не в кроп-окне)
function renderCompanyLogoUI(dataUrl, onDocuments) {
    const img = document.getElementById('cmpLogoPreview');
    const placeholder = document.getElementById('cmpLogoPlaceholder');
    const removeBtn = document.getElementById('cmpLogoRemoveBtn');
    const checkbox = document.getElementById('cmpLogoOnDocuments');
    if (dataUrl) {
        img.src = dataUrl;
        img.style.display = 'block';
        placeholder.style.display = 'none';
        removeBtn.classList.remove('hidden');
    } else {
        img.style.display = 'none';
        placeholder.style.display = 'block';
        removeBtn.classList.add('hidden');
    }
    checkbox.checked = onDocuments;
    checkbox.disabled = !dataUrl;
}

function handleLogoFileSelected(input) {
    const file = input.files && input.files[0];
    input.value = ''; // чтобы повторный выбор того же файла тоже сработал
    if (!file) return;
    if (file.size > LOGO_MAX_UPLOAD_BYTES) {
        showInfo(t('company_logo_too_large'));
        return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => openLogoCropModal(img);
        img.onerror = () => showInfo(t('company_logo_load_error'));
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function openLogoCropModal(img) {
    _logoCropImg = img;
    const size = LOGO_CROP_CANVAS_SIZE;
    // "cover"-масштаб: минимальный, при котором картинка полностью закрывает квадрат рамки
    _logoCropBaseScale = Math.max(size / img.width, size / img.height);
    // стартуем по центру картинки
    _logoCropOffsetX = (size - img.width * _logoCropBaseScale) / 2;
    _logoCropOffsetY = (size - img.height * _logoCropBaseScale) / 2;
    document.getElementById('logoCropZoom').value = 100;
    drawLogoCropCanvas();
    document.getElementById('logoCropModal').style.display = 'flex';
}

function closeLogoCropModal() {
    document.getElementById('logoCropModal').style.display = 'none';
    _logoCropImg = null;
}

function currentLogoCropScale() {
    const zoomPct = Number(document.getElementById('logoCropZoom').value) || 100;
    return _logoCropBaseScale * (zoomPct / 100);
}

// Держит картинку так, чтобы она всегда полностью закрывала рамку — не даёт
// утащить её так, что по краям появится пустое место.
function clampLogoCropOffset() {
    const size = LOGO_CROP_CANVAS_SIZE;
    const scale = currentLogoCropScale();
    const w = _logoCropImg.width * scale;
    const h = _logoCropImg.height * scale;
    _logoCropOffsetX = Math.min(0, Math.max(size - w, _logoCropOffsetX));
    _logoCropOffsetY = Math.min(0, Math.max(size - h, _logoCropOffsetY));
}

function drawLogoCropCanvas() {
    if (!_logoCropImg) return;
    clampLogoCropOffset();
    const canvas = document.getElementById('logoCropCanvas');
    const ctx = canvas.getContext('2d');
    const scale = currentLogoCropScale();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(_logoCropImg, _logoCropOffsetX, _logoCropOffsetY, _logoCropImg.width * scale, _logoCropImg.height * scale);
}

(function initLogoCropInteractions() {
    document.addEventListener('DOMContentLoaded', () => {
        const canvas = document.getElementById('logoCropCanvas');
        const zoomSlider = document.getElementById('logoCropZoom');
        if (!canvas || !zoomSlider) return;

        canvas.addEventListener('pointerdown', (e) => {
            _logoCropDragging = true;
            _logoCropLastX = e.clientX;
            _logoCropLastY = e.clientY;
            canvas.setPointerCapture(e.pointerId);
            canvas.style.cursor = 'grabbing';
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!_logoCropDragging) return;
            _logoCropOffsetX += e.clientX - _logoCropLastX;
            _logoCropOffsetY += e.clientY - _logoCropLastY;
            _logoCropLastX = e.clientX;
            _logoCropLastY = e.clientY;
            drawLogoCropCanvas();
        });
        const stopDrag = (e) => {
            _logoCropDragging = false;
            canvas.style.cursor = 'grab';
        };
        canvas.addEventListener('pointerup', stopDrag);
        canvas.addEventListener('pointercancel', stopDrag);
        canvas.addEventListener('pointerleave', stopDrag);

        zoomSlider.addEventListener('input', () => drawLogoCropCanvas());
    });
})();

async function applyLogoCrop() {
    if (!_logoCropImg) return;
    const out = document.createElement('canvas');
    out.width = LOGO_CROP_OUTPUT_SIZE;
    out.height = LOGO_CROP_OUTPUT_SIZE;
    const ctx = out.getContext('2d');
    const ratio = LOGO_CROP_OUTPUT_SIZE / LOGO_CROP_CANVAS_SIZE;
    const scale = currentLogoCropScale() * ratio;
    ctx.drawImage(_logoCropImg, _logoCropOffsetX * ratio, _logoCropOffsetY * ratio, _logoCropImg.width * scale, _logoCropImg.height * scale);
    const dataUrl = out.toDataURL('image/png');

    closeLogoCropModal();
    showLoading();
    try {
        await updateChecked(db.from('organizations').update({ logo_data_url: dataUrl, logo_on_documents: true }).eq('id', currentOrgId));
        renderCompanyLogoUI(dataUrl, true);
        logActivity('system', `${t('log_field_changed')} «${t('company_logo_label')}» ${t('log_in_company_info')}`);
        showAutosaveToast();
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    } finally {
        hideLoading();
    }
}

async function removeCompanyLogo() {
    showLoading();
    try {
        await updateChecked(db.from('organizations').update({ logo_data_url: null, logo_on_documents: false }).eq('id', currentOrgId));
        renderCompanyLogoUI('', false);
        logActivity('system', `${t('log_field_changed')} «${t('company_logo_label')}» ${t('log_in_company_info')}`);
        showAutosaveToast();
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    } finally {
        hideLoading();
    }
}

async function toggleLogoOnDocuments() {
    const checked = document.getElementById('cmpLogoOnDocuments').checked;
    try {
        await updateChecked(db.from('organizations').update({ logo_on_documents: checked }).eq('id', currentOrgId));
        showAutosaveToast();
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    }
}

// ==================== СТАВКА НДС У ПРОШЛЫХ ЗАКАЗОВ (этап 6, v1011) ====================
// Заказ хранит свою ставку, настройки её сами не меняют. После смены настроек владелец выбирает дату заказа и
// видит список заказов без оплаты и документов, у которых ставка по настройкам отличается от записанной.
// Список и сам перевод делает база (rpc_vat_rate_candidates / rpc_apply_vat_rate): перевод идёт одной транзакцией,
// «всё или ничего». Суммы «было → станет» считает приложение (money.js). У id1 (v1012) окно тоже есть, но только для будущих заказов (дата не раньше сегодняшней, база отклоняет иначе).
let _vatBulk = { from: '', rows: [], loaded: false, error: '', busy: false };

function _vatBulkAllowed() {
    return !!(currentEmployee && currentEmployee.is_owner);   // v1012: и у защищённой пекарни (только будущие заказы)
}

function refreshVatBulkButton() {
    const b = document.getElementById('cmpVatBulkBtn');
    if (!b) return;
    b.style.display = _vatBulkAllowed() ? '' : 'none';
    // v1013: у основной пекарни меняются только будущие заказы — другое название
    const key = currentOrgProtected ? 'vat_bulk_btn_protected' : 'vat_bulk_btn';
    b.setAttribute('data-i18n', key);
    b.textContent = t(key);
}

function _vatBulkErrText(e) {
    const m = String((e && (e.message || e.details)) || '');
    if (m.includes('VAT_OWNER_ONLY')) return t('vat_bulk_owner_only');
    if (m.includes('VAT_PAST_DATE')) return t('vat_bulk_past_date');
    if (m.includes('VAT_PROTECTED')) return t('vat_bulk_protected');
    return t('error_save_check_connection');
}

function openVatBulk() {
    if (!_vatBulkAllowed()) return;
    const modal = document.getElementById('vatBulkModal');
    if (!modal) return;
    _vatBulk = { from: '', rows: [], loaded: false, error: '', busy: false };
    calSetFieldValue('vatBulkFrom', 'vatBulkFromLabel', '');
    const title = document.getElementById('vatBulkTitle');
    if (title) { const tk = currentOrgProtected ? 'vat_bulk_title_protected' : 'vat_bulk_title'; title.setAttribute('data-i18n', tk); title.textContent = t(tk); }
    const intro = document.getElementById('vatBulkIntro');
    if (intro) intro.textContent = t(currentOrgProtected ? 'vat_bulk_intro_protected' : 'vat_bulk_intro');
    _vatBulkRender();
    modal.style.zIndex = '170';   // выше страницы настроек
    modal.style.display = 'flex';
    // Основная пекарня: меняются только будущие заказы — сразу показываем список с сегодняшней даты (записи нет, пока не нажато «Обновить»)
    if (currentOrgProtected) vatBulkLoad(getLocalDateStr());
}

function closeVatBulk() {
    if (typeof closeAllCalendarPopups === 'function') closeAllCalendarPopups();
    const modal = document.getElementById('vatBulkModal');
    if (modal) modal.style.display = 'none';
}

// После сохранения настройки НДС: окно показываем, только если есть заказы, которые могут измениться
async function offerVatBulkAfterChange() {
    try {
        if (!_vatBulkAllowed()) return;
        const modal = document.getElementById('vatBulkModal');
        if (modal && modal.style.display === 'flex') return;
        const { data, error } = await db.rpc('rpc_vat_rate_candidates', { p_org_id: currentOrgId, p_from: currentOrgProtected ? getLocalDateStr() : '1900-01-01' });
        if (error) throw error;
        if ((data || []).some(r => !r.blocked)) openVatBulk();
    } catch (e) { console.error('предложение обновить ставку у прошлых заказов', e); }
}

async function vatBulkLoad(iso) {
    if (!iso) return;
    _vatBulk.from = iso; _vatBulk.rows = []; _vatBulk.loaded = false; _vatBulk.error = '';
    calSetFieldValue('vatBulkFrom', 'vatBulkFromLabel', iso);
    _vatBulkRender();
    try {
        const { data, error } = await db.rpc('rpc_vat_rate_candidates', { p_org_id: currentOrgId, p_from: iso });
        if (error) throw error;
        if (_vatBulk.from !== iso) return;   // за это время выбрали другую дату
        _vatBulk.rows = (data || []).map(r => ({
            id: Number(r.order_id), date: r.order_date,
            oldRate: Number(r.old_rate), newRate: Number(r.new_rate), blocked: !!r.blocked
        }));
        _vatBulk.loaded = true;
    } catch (e) {
        console.error(e);
        if (_vatBulk.from !== iso) return;
        _vatBulk.error = _vatBulkErrText(e);
    }
    _vatBulkRender();
}

// Строки для показа: заказ из памяти приложения; суммы — по записанной в базе и по новой ставке
function _vatBulkLine(r) {
    const o = (typeof orders !== 'undefined' ? orders : []).find(x => x.id === r.id);
    const head = (o ? orderLogNum(o) : '#' + r.id) + ' · ' + formatDateDMY(r.date) + ' · ' + vatPctText(r.oldRate) + ' → ' + vatPctText(r.newRate);
    if (!o) return { text: head, a: null, b: null };
    const a = _orderTotals(Object.assign({}, o, { vat_rate: r.oldRate })).grand;
    const b = _orderTotals(Object.assign({}, o, { vat_rate: r.newRate })).grand;
    return { text: head + ' · ' + formatMoney(a) + ' → ' + formatMoney(b), a, b };
}

function _vatBulkRender() {
    const body = document.getElementById('vatBulkBody');
    const okBtn = document.getElementById('vatBulkOkBtn');
    if (!body || !okBtn) return;
    const setOk = (on) => { okBtn.disabled = !on; okBtn.style.opacity = on ? '' : '.45'; };
    setOk(false);
    if (!_vatBulk.from) { body.innerHTML = '<p class="text-gray-400">' + escapeHtml(t('vat_bulk_pick')) + '</p>'; return; }
    if (_vatBulk.error) { body.innerHTML = '<p style="color:#8b3a3a;">' + escapeHtml(_vatBulk.error) + '</p>'; return; }
    if (!_vatBulk.loaded) { body.innerHTML = '<p class="text-gray-400">' + escapeHtml(t('common_loading')) + '</p>'; return; }
    const ready = _vatBulk.rows.filter(r => !r.blocked);
    const manual = _vatBulk.rows.filter(r => r.blocked);
    let html = '';
    if (!ready.length) {
        html += '<p class="text-gray-500">' + escapeHtml(t('vat_bulk_none')) + '</p>';
    } else {
        const lines = ready.map(_vatBulkLine);
        const sumA = lines.reduce((s, l) => s + (l.a || 0), 0);
        const sumB = lines.reduce((s, l) => s + (l.b || 0), 0);
        const summary = t('vat_bulk_summary').replace('{n}', String(ready.length)).replace('{a}', formatMoney(sumA)).replace('{b}', formatMoney(sumB));
        html += '<p class="font-semibold mb-1" style="white-space:pre-line;">' + escapeHtml(summary) + '</p>';
        html += '<div class="text-[12px]">' + lines.slice(0, 50).map(l => '<div class="py-0.5 border-b border-gray-100">' + escapeHtml(l.text) + '</div>').join('') + '</div>';
        if (lines.length > 50) html += '<p class="text-gray-400 text-[12px] mt-1">' + escapeHtml(t('vat_bulk_more').replace('{k}', String(lines.length - 50))) + '</p>';
        setOk(true);
    }
    if (manual.length) {
        const nums = manual.slice(0, 50).map(r => { const o = (typeof orders !== 'undefined' ? orders : []).find(x => x.id === r.id); return o ? orderLogNum(o) : '#' + r.id; }).join(', ')
            + (manual.length > 50 ? ' …' : '');
        const txt = t('vat_bulk_manual').replace('{n}', String(manual.length)).replace('{list}', nums);
        html += '<p class="text-[12px] mt-3" style="white-space:pre-line;color:#8d6a2f;">' + escapeHtml(txt) + '</p>';
    }
    body.innerHTML = html;
}

async function vatBulkApply() {
    if (_vatBulk.busy || !_vatBulk.loaded) return;
    const ready = _vatBulk.rows.filter(r => !r.blocked);
    if (!ready.length) return;
    const from = _vatBulk.from;
    _vatBulk.busy = true;
    let changed = false;
    try {
        suppressRealtimeFor3s();
        showLoading();
        let n;
        try {
            const { data, error } = await db.rpc('rpc_apply_vat_rate', { p_org_id: currentOrgId, p_from: from, p_order_ids: ready.map(r => r.id) });
            if (error) throw error;
            n = Number(data) || ready.length;
        } finally { hideLoading(); }
        ready.forEach(r => { const o = (typeof orders !== 'undefined' ? orders : []).find(x => x.id === r.id); if (o) o.vat_rate = r.newRate; });
        logActivity('system', t('vat_bulk_log').replace('{n}', String(n)).replace('{date}', formatDateDMY(from)));
        closeVatBulk();
        if (typeof refreshVatLabels === 'function') refreshVatLabels();
        if (typeof displayOrders === 'function') displayOrders();
        if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
        showAutosaveToast();
        await showInfo(t('vat_bulk_done').replace('{n}', String(n)));
    } catch (e) {
        console.error(e);
        if (String((e && e.message) || '').includes('VAT_CHANGED')) {
            changed = true;
            await showInfo(t('vat_bulk_changed'));
        } else {
            await showInfo(_vatBulkErrText(e));
        }
    } finally {
        _vatBulk.busy = false;
    }
    if (changed) vatBulkLoad(from);
}
