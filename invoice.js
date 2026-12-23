// ==================== СЧЁТ / НАКЛАДНАЯ ПО ЗАКАЗУ ====================
// Формирует PDF-документ (счёт или накладная) на основе данных заказа,
// реквизитов пекарни (organizations) и реквизитов клиента (customers).
//
// Номер документа и даты (выставления/оплаты) "замораживаются" при первом
// формировании — сохраняются в orders.invoice_snapshot / delivery_note_snapshot
// (jsonb) и переиспользуются при повторных открытиях. Остальное содержимое
// (реквизиты сторон, позиции, суммы) пересчитывается заново при КАЖДОМ
// открытии предпросмотра из актуальных данных — документ всегда отражает
// текущее состояние заказа/реквизитов, а не то, что было в момент первого
// формирования. Полный пересчитанный снимок целиком перезаписывает
// сохранённый (кроме номера/дат, которые остаются прежними).
//
// Зависит от: db, currentOrgId, orders/customers (orders.js/customers.js),
// currentOrgVatRate (employees.js), formatDateDMY (dates.js),
// escapeHtml/showLoading/hideLoading/showInfo/updateChecked (helpers.js).

// CURRENCY_SYMBOLS — общая таблица, теперь в money.js (загружается раньше).

let _docPreview = null; // { docType, snapshot, lang } — состояние открытого предпросмотра

// Перевод для документа — в отличие от обычного t(key), берёт язык явным
// параметром, а не из текущих настроек интерфейса приложения. Нужно, чтобы
// пользователь мог сформировать документ на языке, отличном от того, на
// котором сейчас работает само приложение (например, интерфейс на русском,
// а документ для клиента — на английском).
function tDoc(key, lang) {
    const dict = I18N[lang] || I18N.en || {};
    if (dict[key] !== undefined) return dict[key];
    const base = I18N.en;
    if (base && base[key] !== undefined) return base[key];
    return key;
}

// США и Канада (v1021): налог с продаж / GST/HST. В счёте нет колонок налога по строкам:
// «Subtotal», затем одна строка налога со ставкой, затем итог. Остальные страны — как раньше.
// v1028: вид налога — из карточки страны (countries.js, поле tax): 'sales' (США), 'gst' (Канада).
function isSalesTaxOrg(org) { return !!org && isSalesTaxCountry(org.country); }
function vatCodeLabelDoc(org, lang) {
    if (!isSalesTaxOrg(org)) return tDoc('inv_vat_code', lang);
    return tDoc(countryTaxKind(org.country) === 'gst' ? 'company_gst_number_label' : 'customers_tax_exempt_label', lang);
}
function taxTotalLabel(org, kind, lang, pct) {
    if (!isSalesTaxOrg(org)) return tDoc(kind === 'sub' ? 'inv_total_no_vat' : 'inv_vat_sum', lang);
    if (kind === 'sub') return tDoc('inv_subtotal', lang);
    return tDoc(countryTaxKind(org.country) === 'gst' ? 'inv_tax_line_ca' : 'inv_tax_line_us', lang) + (pct ? ` (${pct})` : '');
}

// v1074: название строки; «Доставка» печатается на языке документа, даже если снимок сохранён на другом
function docItemName(item, lang) {
    return (item && item.delivery) ? tDoc('order_delivery_line', lang) : (item && item.product);
}

// Единица измерения на нужном языке документа (независимо от языка интерфейса).
function unitAbbrevDoc(code, lang) {
    const map = { g: 'unit_g', kg: 'unit_kg', ml: 'unit_ml', l: 'unit_l', pcs: 'unit_pcs', lb: 'unit_lb', oz: 'unit_oz', fl_oz: 'unit_fl_oz', gal: 'unit_gal' };
    return map[code] ? tDoc(map[code], lang) : (code || '');
}

function snapshotField(docType) {
    return docType === 'invoice' ? 'invoice_snapshot' : 'delivery_note_snapshot';
}

// Старое окно выбора документа и openOrderDocumentPreview удалены 14.10.2026: тот путь
// присваивал номер документа уже при просмотре. Сейчас номер — только при отправке
// (форма «Документ», send-document.js).

// v1022: США и Канада — документы и письма клиенту только на английском (интерфейс может быть на русском).
// Возвращает язык, заданный страной ('en'), иначе null (язык выбирается как раньше).
// v1028: язык — из карточки страны (countries.js, поле docLang).
// v1034: язык просмотра выставленного документа — записанный при выставлении; у старых — как раньше
function snapshotViewLang(snapshot) {
    const l = snapshot && snapshot.docLang;
    if (docLangFixed()) return docLangFixed();
    if (l && (typeof AVAILABLE_LANGS === 'undefined' || AVAILABLE_LANGS.includes(l))) return l;
    return currentLang;
}
async function snapshotViewLangLoaded(snapshot) {
    const l = snapshotViewLang(snapshot);
    if (l !== currentLang && typeof ensureLangLoaded === 'function') { try { await ensureLangLoaded(l); } catch (e) { return currentLang; } }
    return l;
}
function docLangFixed() { return (orgCountryCard() || {}).docLang || null; }

// Переключает язык ТЕКУЩЕГО открытого документа независимо от языка
// интерфейса приложения — просто перерисовывает превью на новом языке,
// без похода в базу (снимок с данными уже загружен).
async function setDocumentLang(lang) {
    if (!_docPreview || (lang !== BASE_LANG && lang !== currentLang)) return;
    if (typeof ensureLangLoaded === 'function') await ensureLangLoaded(lang);
    _docPreview.lang = lang;
    renderDocumentPreviewThumbnail();
    updateDocumentLangSwitcherUI();
}

function updateDocumentLangSwitcherUI() {
    if (!_docPreview) return;
    const container = document.getElementById('docLangSwitchContainer');
    // Предпросмотр из формы «Документ»: язык задаётся в самой форме, переключатель не нужен
    if (_docPreview.readOnly) {
        if (container) container.innerHTML = '';
        const dnBtnRo = document.getElementById('generateDeliveryNoteBtn');
        if (dnBtnRo) dnBtnRo.style.display = 'none';
        return;
    }
    if (container) {
        // Показываем переключатель, только если язык интерфейса не английский
        // (иначе оба варианта совпали бы — нечего переключать).
        if (currentLang === BASE_LANG || docLangFixed()) {
            container.innerHTML = '';
        } else if (typeof renderLangSwitcher === 'function') {
            renderLangSwitcher('docLangSwitchContainer', [currentLang, BASE_LANG], _docPreview.lang, 'setDocumentLang');
        }
    }

    // Кнопка "Сформировать Delivery Note" видна только когда открыт Invoice —
    // из накладной генерировать накладную же незачем.
    const dnBtn = document.getElementById('generateDeliveryNoteBtn');
    if (dnBtn) dnBtn.style.display = _docPreview.docType === 'invoice' ? 'block' : 'none';
}

// Собирает снимок данных из текущего состояния заказа/компании/клиента,
// присваивает номер (если ещё не присвоен) и сохраняет в orders.*_snapshot.
// ==================== СУММА ПРОПИСЬЮ ====================
// Конвертер целого числа в текст (кардинальные числительные) для RU и EN.
// Поддерживает величины до миллиардов — с большим запасом для нужд пекарни.

const _RU_ONES_M = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const _RU_ONES_F = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const _RU_TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const _RU_TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const _RU_HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

// Склонение слова по числу (1/2-4/5-20,0 и т.д.) — стандартное правило РЯ.
function ruPlural(n, one, few, many) {
    const n100 = n % 100;
    const n10 = n % 10;
    if (n100 >= 11 && n100 <= 14) return many;
    if (n10 === 1) return one;
    if (n10 >= 2 && n10 <= 4) return few;
    return many;
}

// Число от 0 до 999 словами (femenine=true — для групп типа "тысяча").
function ruTriplet(n, feminine) {
    const parts = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h) parts.push(_RU_HUNDREDS[h]);
    if (rest >= 10 && rest <= 19) {
        parts.push(_RU_TEENS[rest - 10]);
    } else {
        const t = Math.floor(rest / 10);
        const o = rest % 10;
        if (t) parts.push(_RU_TENS[t]);
        if (o) parts.push((feminine ? _RU_ONES_F : _RU_ONES_M)[o]);
    }
    return parts.join(' ');
}

function numberToWordsRu(n) {
    n = Math.round(n);
    if (n === 0) return 'ноль';
    const groups = [
        { div: 1000000000, one: 'миллиард', few: 'миллиарда', many: 'миллиардов', feminine: false },
        { div: 1000000, one: 'миллион', few: 'миллиона', many: 'миллионов', feminine: false },
        { div: 1000, one: 'тысяча', few: 'тысячи', many: 'тысяч', feminine: true },
    ];
    let remaining = n;
    const words = [];
    for (const g of groups) {
        const count = Math.floor(remaining / g.div);
        if (count > 0) {
            words.push(ruTriplet(count, g.feminine));
            words.push(ruPlural(count, g.one, g.few, g.many));
            remaining %= g.div;
        }
    }
    if (remaining > 0 || words.length === 0) words.push(ruTriplet(remaining, false));
    return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

const _EN_ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const _EN_TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const _EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function enTriplet(n) {
    const parts = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h) parts.push(_EN_ONES[h] + ' hundred');
    if (rest >= 10 && rest <= 19) {
        parts.push(_EN_TEENS[rest - 10]);
    } else {
        const t = Math.floor(rest / 10);
        const o = rest % 10;
        if (t) parts.push(_EN_TENS[t] + (o ? ' ' + _EN_ONES[o] : ''));
        else if (o) parts.push(_EN_ONES[o]);
    }
    return parts.join(' ');
}

function numberToWordsEn(n) {
    n = Math.round(n);
    if (n === 0) return 'zero';
    const groups = [
        { div: 1000000000, word: 'billion' },
        { div: 1000000, word: 'million' },
        { div: 1000, word: 'thousand' },
    ];
    let remaining = n;
    const words = [];
    for (const g of groups) {
        const count = Math.floor(remaining / g.div);
        if (count > 0) {
            words.push(enTriplet(count) + ' ' + g.word);
            remaining %= g.div;
        }
    }
    if (remaining > 0 || words.length === 0) words.push(enTriplet(remaining));
    return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

// ---- Литовский (30.10.2026): склонение по числу — 1 (кроме 11) → ед.ч.; 0, 10–19 → родит. мн.ч.; 2–9 → им. мн.ч.
const _LT_ONES = ['', 'vienas', 'du', 'trys', 'keturi', 'penki', 'šeši', 'septyni', 'aštuoni', 'devyni'];
const _LT_TEENS = ['dešimt', 'vienuolika', 'dvylika', 'trylika', 'keturiolika', 'penkiolika', 'šešiolika', 'septyniolika', 'aštuoniolika', 'devyniolika'];
const _LT_TENS = ['', '', 'dvidešimt', 'trisdešimt', 'keturiasdešimt', 'penkiasdešimt', 'šešiasdešimt', 'septyniasdešimt', 'aštuoniasdešimt', 'devyniasdešimt'];

function ltPlural(n, one, few, many) {
    const n100 = n % 100, n10 = n % 10;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 === 0 || (n100 >= 11 && n100 <= 19)) return many;
    return few;
}

function ltTriplet(n) {
    const parts = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h) parts.push(h === 1 ? 'šimtas' : _LT_ONES[h] + ' šimtai');
    if (rest >= 10 && rest <= 19) {
        parts.push(_LT_TEENS[rest - 10]);
    } else {
        const t = Math.floor(rest / 10), o = rest % 10;
        if (t) parts.push(_LT_TENS[t]);
        if (o) parts.push(_LT_ONES[o]);
    }
    return parts.join(' ');
}

function numberToWordsLt(n) {
    n = Math.round(n);
    if (n === 0) return 'nulis';
    const groups = [
        { div: 1000000000, one: 'milijardas', few: 'milijardai', many: 'milijardų' },
        { div: 1000000, one: 'milijonas', few: 'milijonai', many: 'milijonų' },
        { div: 1000, one: 'tūkstantis', few: 'tūkstančiai', many: 'tūkstančių', omitOne: true },
    ];
    let remaining = n;
    const words = [];
    for (const g of groups) {
        const count = Math.floor(remaining / g.div);
        if (count > 0) {
            if (!(count === 1 && g.omitOne)) words.push(ltTriplet(count));
            words.push(ltPlural(count, g.one, g.few, g.many));
            remaining %= g.div;
        }
    }
    if (remaining > 0) words.push(ltTriplet(remaining));
    return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

const _LT_CURRENCY_MAJOR = { EUR: { one: 'euras', few: 'eurai', many: 'eurų' } };

// Название валюты для RU-варианта суммы прописью — только известные валюты
// склоняются по-русски (сейчас только EUR, основной кейс). Для остальных —
// используется сам код валюты как есть (без склонения), это безопасный
// fallback без риска грамматической ошибки.
const _RU_CURRENCY_MAJOR = { EUR: { one: 'евро', few: 'евро', many: 'евро' } };

// Собирает строку "Сумма прописью" на нужном языке.
// amount — число (например 142.30), currencyCode — 'EUR' и т.п., lang — 'ru'/'en'.
function amountInWords(amount, currencyCode, lang) {
    const rounded = Math.round((amount + Number.EPSILON) * 100) / 100;
    const intPart = Math.floor(rounded);
    const cents = Math.round((rounded - intPart) * 100);

    if (lang === 'ru') {
        const major = _RU_CURRENCY_MAJOR[currencyCode];
        const majorWord = major ? ruPlural(intPart, major.one, major.few, major.many) : currencyCode;
        const centsWord = ruPlural(cents, 'цент', 'цента', 'центов');
        return `${numberToWordsRu(intPart)} ${majorWord} и ${cents ? numberToWordsRu(cents) : 'ноль'} ${centsWord}`;
    }
    if (lang === 'lt') {
        const major = _LT_CURRENCY_MAJOR[currencyCode];
        const majorWord = major ? ltPlural(intPart, major.one, major.few, major.many) : currencyCode;
        const centsWord = ltPlural(cents, 'centas', 'centai', 'centų');
        return `${numberToWordsLt(intPart)} ${majorWord} ir ${numberToWordsLt(cents)} ${centsWord}`;
    }
    // EN — валюта всегда как код, чтобы не собирать словарь под все валюты сразу.
    const centsWordEn = 'cents';
    return `${numberToWordsEn(intPart)} ${currencyCode} and ${cents ? numberToWordsEn(cents) : 'zero'} ${centsWordEn}`;
}

// ---- Годовые правила документов (31.10.2026) ----
// Номер документа несёт год ДАТЫ ДОКУМЕНТА. Выставлять можно за текущий год и за прошлый — до 15 января.
function docYearOfIso(iso) { const y = Number(String(iso || '').slice(0, 4)); return y || orgNowDate().getFullYear(); }
function docYearAllowed(year) {
    const now = orgNowDate(), cur = now.getFullYear();
    if (Number(year) === cur) return true;
    return Number(year) === cur - 1 && now.getMonth() === 0 && now.getDate() <= 15;
}
function docYearError(year) {
    const e = new Error(t('doc_year_not_allowed').replace('{y}', year));
    e.docYear = true; // сообщение понятное само по себе — без приставки «Не удалось сформировать документ»
    return e;
}
// Дата документа по умолчанию: сегодня, но в пределах года заказа
function docDefaultIssueDate(orderIso) {
    const today = getLocalDateStr(0), y = docYearOfIso(orderIso);
    if (Number(today.slice(0, 4)) > y) return y + '-12-31';
    if (Number(today.slice(0, 4)) < y) return y + '-01-01';
    return today;
}

// opts (необязательно): { preview:true } — собрать снимок ТОЛЬКО в памяти (без номера из счётчика,
// номер-заглушка «…», без записи в базу); { issueDate, dueDate } — даты для ещё не выставленного
// документа (выбраны в предпросмотре), у уже выставленного даты остаются прежними.
async function freezeDocumentSnapshot(order, docType, existing, opts) {
    const productIds = [...new Set((order.items || []).map(it => it.product_id).filter(Boolean))];
    const [{ data: org, error: orgErr }, { data: cust, error: custErr }, { data: prods, error: prodErr }] = await Promise.all([
        db.from('organizations').select('*').eq('id', currentOrgId).single(),
        order.customer_id
            ? db.from('customers').select('*').eq('id', order.customer_id).single()
            : Promise.resolve({ data: null, error: null }),
        productIds.length
            ? db.from('products').select('id, unit').in('id', productIds)
            : Promise.resolve({ data: [], error: null }),
    ]);
    if (orgErr) throw orgErr;
    if (custErr) throw custErr;
    if (prodErr) throw prodErr;
    const unitById = {};
    (prods || []).forEach(p => { unitById[p.id] = p.unit; });

    let number = existing ? existing.number : undefined;
    if (!number && opts && opts.preview) {
        number = '…';
    } else if (!number) {
        // 31.10.2026: год номера = год ДАТЫ ДОКУМЕНТА (счётчики по годам, get_next_doc_number)
        const _docDate = (opts && opts.issueDate) || getLocalDateStr(0);
        const _docYear = Number(String(_docDate).slice(0, 4));
        if (!docYearAllowed(_docYear)) throw docYearError(_docYear);
        const { data, error } = await db.rpc('get_next_doc_number', { p_org_id: currentOrgId, p_doc_type: docType === 'invoice' ? 'invoice' : 'delivery_note', p_year: _docYear });
        if (error) throw (/Year not allowed/i.test(String(error.message || '')) ? docYearError(_docYear) : error);
        number = data;
    }

    // Дата счёта и срок оплаты фиксируются ОДИН РАЗ при первом выставлении
    // документа и дальше переиспользуются вместе с номером — иначе при
    // каждом повторном открытии старого счёта дата "уезжала" бы на сегодня.
    let issueDate, dueDate;
    if (existing && existing.issueDate) {
        issueDate = existing.issueDate;
        dueDate = existing.dueDate;
    } else {
        const termDays = (cust && cust.payment_term_days != null) ? Number(cust.payment_term_days) : ((cust && cust.entity_type === 'individual') ? 0 : 7);
        issueDate = (opts && opts.issueDate) || getLocalDateStr(0);
        dueDate = (opts && opts.dueDate) || getLocalDateStr(termDays);
    }

    const snapshot = {
        builtAt: new Date().toISOString(),   // v992: когда собрана эта версия (сравнивается со временем отправки)
        number,
        issueDate,
        dueDate,
        customerNameFallback: order.customer || '—',
        ...(opts && opts.lang ? { docLang: opts.lang } : {}),   // v1034: язык, на котором документ выставлен
        orderDate: order.date || null,   // v943: дата заказа на момент выставления (для сравнения «заказ изменён»)
        order: {
            // v1033: у строки со своей ставкой (этап 2 налога) в снимок пишется и ставка строки
            // v1074: доставка — с флагом delivery (в расчёт скидки не входит) и названием на языке документа
            items: orderBillItems(order, opts && opts.lang).map(it => Object.assign({ product: it.product, quantity: it.quantity, price: it.price, unit: it._mat ? (it.unit || null) : (it.product_id ? (unitById[it.product_id] || null) : null) },
                lineOwnVatRate(it) !== null ? { vat_rate: lineOwnVatRate(it) } : {}, it._delivery ? { delivery: true } : {}, docItemPid(it))),
            discount: order.discount,
            vat_exempt: orderVatExempt(order),
        },
        // Версия формулы расчёта сумм. Документы, выставленные ДО введения единого
        // расчёта в центах (calc не задан), остаются на прежней формуле и со ставкой
        // НДС организации; новые получают calc: 2 и фиксируют ставку НДС на момент выставления.
        // Вид документа по НДС (30.10.2026): у id1 поле не пишется (печать как раньше); у остальных — 'none'/'vat'.
        // У уже выставленного документа сохраняется прежнее значение.
        ...(existing ? (existing.vat_mode ? { vat_mode: existing.vat_mode } : {}) : (currentOrgProtected ? {} : { vat_mode: orderVatExempt(order) ? 'none' : 'vat' })),
        // У нового документа ставка берётся из заказа; у уже выставленного сохраняется ставка документа.
        // Документ на прежней формуле (без calc 2) не переводится на новую, но записанную в нём ставку не теряет.
        ...(existing && existing.calc !== 2
            ? (existing.vat_rate != null ? { vat_rate: Number(existing.vat_rate) } : {})
            : {
                calc: 2,
                vat_rate: (existing && existing.vat_rate != null) ? Number(existing.vat_rate) : orderVatRate(order),
            }),
        org: {
            name: org.name, legal_name: org.legal_name, entity_type: org.entity_type,
            personal_code: org.personal_code, reg_number: org.reg_number, vat_code: org.vat_code,
            address: org.address, phone: org.phone, email: org.email,
            bank_name: org.bank_name, bank_account: org.bank_account, bank_swift: org.bank_swift,
            director_name: org.director_name, director_position: org.director_position, currency_code: org.currency_code,
            country: org.country,
            logo_data_url: org.logo_data_url || null, logo_on_documents: !!org.logo_on_documents,
        },
        cust: cust ? {
            name: cust.name, entity_type: cust.entity_type, personal_code: cust.personal_code,
            reg_number: cust.reg_number, vat_code: cust.vat_code, address: cust.address, contact: cust.contact,
        } : null,
    };

    if (opts && opts.preview) return snapshot;

    const field = snapshotField(docType);
    await updateChecked(db.from('orders').update({ [field]: snapshot }).eq('id', order.id));
    order[field] = snapshot;
    order[docType === 'invoice' ? 'inv_no' : 'dn_no'] = snapshot.number;   // колонки inv_no/dn_no в базе вычисляются из снимка (30.10.2026)
    if (docType === 'invoice') order.inv_due_date = snapshot.dueDate || null;   // v994
    // Держим кэш мгновенного запуска (cache.js) в курсе присвоенного номера
    // немедленно — иначе при сворачивании приложения (Android часто выгружает
    // процесс из памяти) следующий запуск может подставить старый снимок без
    // этого номера, и следующее открытие документа "не увидит" его и создаст
    // новый вместо переиспользования.
    if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
    return snapshot;
}

// Показывает документ в предпросмотре как уменьшенную копию целой страницы (A4 или Letter по стране)
// (настоящий размер 794px используется только "под капотом" — на экране
// телефона он умещается целиком за счёт CSS-трансформации масштаба).
// Точечная правка даты выставления документа для ОДНОГО конкретного счёта/накладной —
// не меняет ни дату заказа, ни другие документы. Доступна и для счёта, и для накладной.
// Использует общий попап-календарь (calendar.js), а не системный <input type="date">.
function promptEditIssueDate() {
    if (!_docPreview || !_docPreview.snapshot) return;
    document.getElementById('editIssueDateInput').value = _docPreview.snapshot.issueDate || '';
    toggleCustomCalendar('globalCalendarPopup', 'editIssueDateInput', 'editIssueDateLabelUnused', { onPick: applyEditIssueDate });
}

async function applyEditIssueDate(newDate) {
    if (!newDate || !_docPreview) return;
    // Ещё не выставленный документ (предпросмотр из формы): дата только запоминается
    // и применится при отправке; в базу сейчас ничего не пишем.
    if (_docPreview.persisted === false) {
        _docPreview.snapshot.issueDate = newDate;
        // Та же дата — на плашке страницы «Отправить документ»; у счёта срок пересчитается (21.10)
        if (typeof _sendSetDate === 'function' && typeof _sendSheetState !== 'undefined' && _sendSheetState) {
            _sendSetDate(_docPreview.docType === 'invoice' ? 'inv_issue' : 'dn_issue', newDate);
            if (_docPreview.docType === 'invoice') _docPreview.snapshot.dueDate = _sendSheetState.dates.invoice.dueDate;
        }
        renderDocumentPreviewThumbnail();
        return;
    }
    showLoading();
    try {
        if (_docPreview.snapshot.issueDate !== newDate) _docPreview.snapshot.builtAt = new Date().toISOString(); // v992
        _docPreview.snapshot.issueDate = newDate;
        if (_docPreview.consolidatedId) {
            await updateChecked(db.from('consolidated_invoices').update({ snapshot: _docPreview.snapshot, issue_date: newDate }).eq('id', _docPreview.consolidatedId));
        } else {
            const field = snapshotField(_docPreview.docType);
            await updateChecked(db.from('orders').update({ [field]: _docPreview.snapshot }).eq('id', _docPreview.orderId || currentOrderId));
        }
        renderDocumentPreviewThumbnail();
        showAutosaveToast();
        if (typeof refreshDocSummaryAfterEdit === 'function') refreshDocSummaryAfterEdit(); // v992
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    } finally {
        hideLoading();
    }
}

// Точечная правка срока оплаты для ОДНОГО конкретного, уже выставленного
// счёта — не меняет ни отсрочку клиента по умолчанию, ни другие счета.
function promptEditDueDate() {
    if (!_docPreview || !_docPreview.snapshot) return;
    document.getElementById('editDueDateInput').value = _docPreview.snapshot.dueDate || '';
    toggleCustomCalendar('globalCalendarPopup', 'editDueDateInput', 'editDueDateLabelUnused', { onPick: applyEditDueDate });
}

async function applyEditDueDate(newDate) {
    if (!newDate || !_docPreview) return;
    // Ещё не выставленный документ (предпросмотр из формы): дата только запоминается
    // и применится при отправке; в базу сейчас ничего не пишем.
    if (_docPreview.persisted === false) {
        _docPreview.snapshot.dueDate = newDate;
        if (typeof _sendSetDate === 'function' && typeof _sendSheetState !== 'undefined' && _sendSheetState) _sendSetDate('inv_due', newDate);
        renderDocumentPreviewThumbnail();
        return;
    }
    showLoading();
    try {
        if (_docPreview.snapshot.dueDate !== newDate) _docPreview.snapshot.builtAt = new Date().toISOString(); // v992
        _docPreview.snapshot.dueDate = newDate;
        if (_docPreview.consolidatedId) {
            await updateChecked(db.from('consolidated_invoices').update({ snapshot: _docPreview.snapshot, due_date: newDate }).eq('id', _docPreview.consolidatedId));
        } else {
            const field = snapshotField(_docPreview.docType);
            await updateChecked(db.from('orders').update({ [field]: _docPreview.snapshot }).eq('id', _docPreview.orderId || currentOrderId));
        }
        renderDocumentPreviewThumbnail();
        showAutosaveToast();
        if (typeof refreshDocSummaryAfterEdit === 'function') refreshDocSummaryAfterEdit(); // v992
    } catch (e) {
        console.error(e);
        showInfo(t('error_save_check_connection'));
    } finally {
        hideLoading();
    }
}

function renderDocumentPreviewThumbnail() {
    const { org } = _docPreview.snapshot;
    // v1028: пометки под документом — из карточки страны (doc.noteIndividual — только у ИП, doc.note — всегда)
    const cDoc = (countryCard(org.country) || {}).doc || {};
    ['orderDocumentRuNote', 'orderDocumentUaNote'].forEach(id => {
        const show = cDoc.note === id || (cDoc.noteIndividual === id && org.entity_type === 'individual');
        document.getElementById(id).classList.toggle('hidden', !show);
    });

    const container = document.getElementById('orderDocumentContent');
    container.innerHTML = `<div id="orderDocumentPreviewWrap" style="overflow:hidden;margin:0 auto;background:#f4f1ea;">
        <div id="orderDocumentInner" style="transform-origin:top left;">${buildDocumentHtml(_docPreview.docType, _docPreview.snapshot, _docPreview.lang)}</div>
    </div>`;

    requestAnimationFrame(() => {
        const inner = document.getElementById('orderDocumentInner');
        const wrap = document.getElementById('orderDocumentPreviewWrap');
        const trueWidth = inner.scrollWidth;
        const trueHeight = inner.scrollHeight;
        const targetWidth = Math.min(340, container.clientWidth || 340);
        const scale = targetWidth / trueWidth;
        inner.style.transform = `scale(${scale})`;
        wrap.style.width = Math.round(trueWidth * scale) + 'px';
        wrap.style.height = Math.round(trueHeight * scale) + 'px';
    });
    updateDocumentLangSwitcherUI();
    if (typeof renderRegistryDocActions === 'function') renderRegistryDocActions();
}

// Строит HTML-разметку документа из ЗАМОРОЖЕННОГО снимка (не из текущих
// живых данных) — используется и для предпросмотра, и для снимка в PDF.
// lang — язык ЭТОГО документа, независимый от языка интерфейса приложения.
// Для Беларуси по закону (ст.10 №57-З) первичный документ должен содержать
// должность + ФИО + подпись ответственного лица — для остальных стран
// оставляем как было (просто ФИО, без отдельной строки подписи).
function issuedByLineText(org, sellerName, lang) {
    const name = org.director_name || sellerName;
    if (((countryCard(org.country) || {}).doc || {}).directorPosition && org.director_position) {   // v1028: Беларусь
        return `${name}, ${org.director_position}`;
    }
    return name;
}

// Суммы документа из снимка — ОДНА точка для HTML-просмотра и PDF.
// calc === 2: единый расчёт в центах (money.js, calcTotals) со ставкой НДС из снимка.
// Иначе (старые документы): прежняя формула без округления; ставка из снимка, а если её там нет —
// текущая у организации. Старые счета намеренно не пересчитываются.
// v1033: метка «T» у облагаемой строки (США/Канада, только если в документе есть и облагаемые, и необлагаемые строки)
function docTaxMark(multi, noCols, line) {
    return (multi && noCols && line && Number(line.rate) > 0) ? ' T' : '';
}
// v1033: строки итогов над «Итого к оплате» — [[подпись, сумма]]. Одна ставка — как раньше (две строки).
// Несколько ставок: Европа — «Итого без НДС (7%)» и «Сумма НДС (7%)» по каждой ставке, затем общие;
// США/Канада — Subtotal, затем налог по каждой ненулевой ставке.
function docTotalsRows(org, lang, dt, money) {
    if (!dt.multi) return [
        [taxTotalLabel(org, 'sub', lang, dt.vatPctLabel), money(dt.afterDiscountAll)],
        [taxTotalLabel(org, 'tax', lang, dt.vatPctLabel), money(dt.vatAll)],
    ];
    if (isSalesTaxOrg(org)) {
        return [[taxTotalLabel(org, 'sub', lang, ''), money(dt.afterDiscountAll)]]
            .concat(dt.byRate.filter(g => g.rate > 0).map(g => [taxTotalLabel(org, 'tax', lang, docPctLabel(g.rate)), money(g.vat)]));
    }
    const rows = [];
    dt.byRate.forEach(g => {
        rows.push([`${tDoc('inv_total_no_vat', lang)} (${docPctLabel(g.rate)})`, money(g.net)]);
        rows.push([`${tDoc('inv_vat_sum', lang)} (${docPctLabel(g.rate)})`, money(g.vat)]);
    });
    rows.push([tDoc('inv_total_no_vat', lang), money(dt.afterDiscountAll)]);
    rows.push([tDoc('inv_vat_sum', lang), money(dt.vatAll)]);
    return rows;
}
// v1033: подпись ставки «7%» / «8.25%»
function docPctLabel(r) { return (+((Number(r) || 0) * 100).toFixed(2)) + '%'; }
// v1033 (этап 2 налога): byRate — итоги по ставкам [{rate, net, vat}], multi — в документе несколько ставок.
// Документ с одной ставкой выглядит как раньше.
function documentTotals(snapshot) {
    if (snapshot.consolidated) {
        const c = snapshot.consolidated;
        const byRate = Array.isArray(c.totals.byRate) ? c.totals.byRate : null;
        const multi = !!(byRate && byRate.length > 1);
        return {
            lines: c.rows.map(r => ({ net: r.net, vat: r.vat, gross: r.gross, rate: r.rate })),
            afterDiscountAll: c.totals.net, vatAll: c.totals.vat, grandAll: c.totals.grand,
            vatPctLabel: multi ? byRate.filter(g => g.rate > 0).map(g => docPctLabel(g.rate)).join(', ') : ((c.rows[0] && c.rows[0].vatPct) || ''),
            byRate, multi,
        };
    }
    const order = snapshot.order;
    const items = order.items || [];
    if (snapshot.calc === 2) {
        const vatRate = Number(snapshot.vat_rate) || 0;
        const tt = calcTotals(items, order.discount, !!order.vat_exempt, vatRate);
        const multi = !order.vat_exempt && tt.byRate.length > 1;
        return {
            lines: tt.lines, afterDiscountAll: tt.net, vatAll: tt.vat, grandAll: tt.grand,
            vatPctLabel: order.vat_exempt ? '0%' : (multi ? tt.byRate.filter(g => g.rate > 0).map(g => docPctLabel(g.rate)).join(', ') : docPctLabel(tt.byRate[0].rate)),
            byRate: tt.byRate, multi,
        };
    }
    const subtotalAll = items.reduce((s, it) => s + it.quantity * it.price, 0);
    const discountAll = subtotalAll * (Number(order.discount) || 0) / 100;
    const afterDiscountAll = subtotalAll - discountAll;
    const vatRate = snapshot.vat_rate != null
        ? (Number(snapshot.vat_rate) || 0)
        : (typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0);
    const vatAll = order.vat_exempt ? 0 : afterDiscountAll * vatRate;
    const lines = items.map(item => {
        const lineNet = item.quantity * item.price;
        const discShare = subtotalAll > 0 ? (lineNet / subtotalAll) * discountAll : 0;
        const net = lineNet - discShare;
        const vat = order.vat_exempt ? 0 : net * vatRate;
        return { net, vat, gross: net + vat };
    });
    return {
        lines, afterDiscountAll, vatAll, grandAll: afterDiscountAll + vatAll,
        vatPctLabel: order.vat_exempt ? '0%' : (+(vatRate * 100).toFixed(2)) + '%',
    };
}

function buildDocumentHtml(docType, snapshot, lang) {
    const { order, org, cust, number, issueDate, dueDate, customerNameFallback } = snapshot;
    const isInvoice = docType === 'invoice';
    // Вид документа (30.10.2026): vat_mode 'none' — пекарня не плательщик НДС / заказ до «с даты»: без колонок и строк НДС.
    // Снимки без vat_mode (старые и все документы id1) печатаются как раньше.
    const noVat = snapshot.vat_mode === 'none';
    const noCols = noVat || isSalesTaxOrg(org);   // США/Канада: без колонок налога по строкам, налог одной строкой в итогах
    const title = isInvoice ? ((!noVat && !isSalesTaxOrg(org) && (snapshot.vat_mode === 'vat' || org.vat_code)) ? tDoc('inv_title_vat_invoice', lang) : tDoc('inv_title_invoice', lang)) : tDoc('inv_title_delivery_note', lang);
    const numberPrefix = isInvoice ? 'INV-' : 'DN-';
    const sym = CURRENCY_SYMBOLS[org.currency_code] || org.currency_code || '€';
    const money = n => moneyWithSym(Number(n).toFixed(2), org.currency_code || 'EUR');
    const personalCodeLabel = tDoc(((countryCard(org.country) || {}).doc || {}).personalCodeKey || 'inv_personal_code', lang);   // v1028: Литва

    // ---- Продавец ----
    const sellerName = org.legal_name || org.name || '';
    const sellerIdLine = org.entity_type === 'individual'
        ? (org.personal_code ? `${personalCodeLabel}: ${escapeHtml(org.personal_code)}` : '')
        : (org.reg_number ? `${tDoc('inv_reg_number', lang)}: ${escapeHtml(org.reg_number)}` : '');
    const sellerLines = [
        sellerIdLine,
        org.vat_code ? `${vatCodeLabelDoc(org, lang)}: ${escapeHtml(org.vat_code)}` : '',
        org.address ? escapeHtml(org.address) : '',
        [org.phone, org.email].filter(Boolean).map(escapeHtml).join(' · '),
        org.bank_name ? `${escapeHtml(org.bank_name)}${org.bank_account ? ' — ' + escapeHtml(org.bank_account) : ''}` : '',
        org.bank_swift ? `SWIFT: ${escapeHtml(org.bank_swift)}` : '',
    ].filter(Boolean);

    // ---- Покупатель ----
    const buyerName = cust ? cust.name : customerNameFallback;
    const buyerIdLine = cust && cust.entity_type === 'individual'
        ? (cust.personal_code ? `${tDoc('inv_personal_code', lang)}: ${escapeHtml(cust.personal_code)}` : '')
        : (cust && cust.reg_number ? `${tDoc('inv_reg_number', lang)}: ${escapeHtml(cust.reg_number)}` : '');
    const buyerLines = cust ? [
        buyerIdLine,
        cust.vat_code ? `${vatCodeLabelDoc(org, lang)}: ${escapeHtml(cust.vat_code)}` : '',
        cust.address ? escapeHtml(cust.address) : '',
        cust.contact ? escapeHtml(cust.contact) : '',
    ].filter(Boolean) : [];

    // ---- Позиции с распределением скидки и НДС по строкам ----
    const cons = snapshot.consolidated || null;
    const items = cons ? _consDocItems(cons, lang) : (order.items || []);
    const dt = documentTotals(snapshot);
    const { lines: docLines, afterDiscountAll, vatAll, grandAll, vatPctLabel } = dt;
    const multi = !noVat && !!dt.multi;   // v1033: несколько ставок в документе

    let itemsHtml = '';
    let totalQty = 0;
    items.forEach((item, idx) => {
        const lineNetAfterDiscount = docLines[idx].net;
        const lineVat = docLines[idx].vat;
        const lineSubtotal = docLines[idx].gross;
        totalQty += Number(item.quantity);
        itemsHtml += `<tr>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(docItemName(item, lang))}${docTaxMark(multi, noCols, docLines[idx])}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:center;">${item.quantity}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:center;">${escapeHtml(unitAbbrevDoc(item.unit, lang))}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${item.price == null ? '—' : money(item.price)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money(lineNetAfterDiscount)}</td>
            ${noCols ? '' : `<td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money(lineVat)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:center;">${item.vatPct || (multi ? docPctLabel(docLines[idx].rate) : vatPctLabel)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money(lineSubtotal)}</td>`}
        </tr>`;
    });

    const issueDateRow = `${tDoc('history_col_date', lang)}: ${formatDateDMY(issueDate)}`; // v993: карандаши убраны, выставленный документ в просмотре не редактируется

    const dueDateRow = isInvoice
        ? `<div>${tDoc('inv_due_date', lang)}: ${formatDateDMY(dueDate)}</div>`
        : '';

    const paperLetter = typeof paperForCountry === 'function' && paperForCountry(org.country) === 'letter';   // v1039: Letter 816×1056 px, A4 794×1123 px
    const amountWords = amountInWords(grandAll, org.currency_code || 'EUR', lang);

    // Макет рассчитан на реальную ширину A4 при 96dpi (794px) — не под экран
    // телефона. На телефоне эта разметка показывается уменьшенной копией
    // (см. renderDocumentPreviewThumbnail), а для PDF снимок делается с
    // нетронутого, полноразмерного варианта — поэтому шрифты и отступы
    // подобраны как для печатной страницы, а не для мобильного экрана.
    return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;width:${paperLetter ? 816 : 794}px;min-height:${paperLetter ? 1056 : 1123}px;box-sizing:border-box;padding:56px;font-size:16px;background:white;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:28px;">
            <div style="display:flex;align-items:center;gap:12px;">
                ${org.logo_on_documents && org.logo_data_url ? `<img src="${org.logo_data_url}" style="width:96px;height:96px;border-radius:6px;object-fit:cover;flex-shrink:0;">` : ''}
                <h1 style="font-size:26px;margin:0;">${title}</h1>
            </div>
            <div style="text-align:right;font-size:15px;color:#374151;">
                <div>${tDoc('inv_number', lang)}: ${numberPrefix}${escapeHtml(number)}</div>
                <div>${issueDateRow}</div>
                ${dueDateRow}
            </div>
        </div>

        <div style="display:flex;gap:32px;margin-bottom:28px;">
            <div style="flex:1;">
                <div style="font-size:13px;color:#6b7280;font-weight:600;margin-bottom:4px;">${tDoc('inv_seller', lang)}</div>
                <div style="font-weight:600;font-size:16px;">${escapeHtml(sellerName)}</div>
                ${sellerLines.map(l => `<div style="font-size:15px;color:#374151;">${l}</div>`).join('')}
            </div>
            <div style="flex:1;">
                <div style="font-size:13px;color:#6b7280;font-weight:600;margin-bottom:4px;">${tDoc('inv_buyer', lang)}</div>
                <div style="font-weight:600;font-size:16px;">${escapeHtml(buyerName)}</div>
                ${buyerLines.map(l => `<div style="font-size:15px;color:#374151;">${l}</div>`).join('')}
            </div>
        </div>

        <table class="table-clean" style="width:100%;border-collapse:separate;border-spacing:0;font-size:15px;table-layout:fixed;">
            <thead>
                <tr style="background:#e3e8df;">
                    <th style="padding:10px 8px;text-align:left;width:${noCols ? 40 : 26}%;">${tDoc('inv_col_name', lang)}</th>
                    <th style="padding:10px 8px;text-align:center;width:${noCols ? 12 : 8}%;">${tDoc('inv_col_qty', lang)}</th>
                    <th style="padding:10px 8px;text-align:center;width:${noCols ? 12 : 8}%;">${tDoc('inv_col_unit', lang)}</th>
                    <th style="padding:10px 8px;text-align:right;width:${noCols ? 18 : 13}%;">${tDoc(noCols ? 'inv_col_price' : 'inv_col_price_no_vat', lang)}</th>
                    <th style="padding:10px 8px;text-align:right;width:${noCols ? 18 : 13}%;">${tDoc(noCols ? 'inv_col_sum' : 'inv_col_sum_no_vat', lang)}</th>
                    ${noCols ? '' : `<th style="padding:10px 8px;text-align:right;width:12%;">${tDoc('inv_col_vat', lang)}</th>
                    <th style="padding:10px 8px;text-align:center;width:8%;">${tDoc('inv_col_vat_pct', lang)}</th>
                    <th style="padding:10px 8px;text-align:right;width:12%;">${tDoc('inv_col_total', lang)}</th>`}
                </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
        </table>

        <div style="margin-top:20px;text-align:right;font-size:15px;">
            <div>${tDoc('inv_total_qty', lang)}: <b>${totalQty}</b></div>
            ${noVat ? '' : docTotalsRows(org, lang, dt, money).map(r => `<div>${escapeHtml(r[0])}: <b>${r[1]}</b></div>`).join('')}
            ${multi && noCols ? `<div style="font-size:13px;color:#6b7280;">${escapeHtml(tDoc('inv_taxable_legend', lang))}</div>` : ''}
            <div style="font-size:19px;margin-top:6px;">${tDoc('inv_total_due', lang)}: <b>${money(grandAll)}</b></div>
        </div>

        <div style="margin-top:18px;font-size:13px;color:#4b5563;">
            ${tDoc('inv_amount_in_words', lang)}: ${escapeHtml(amountWords)}
        </div>
        ${(cons || docType === 'invoice') ? `<div style="margin-top:14px;font-size:14px;color:#374151;line-height:1.6;">
            ${cons && _consDnLine(cons, lang) ? `<div>${escapeHtml(_consDnLine(cons, lang))}</div>` : ''}
            <div>${escapeHtml(tDoc('inv_payment_ref', lang).replace('{ref}', 'INV-' + number))}</div>
        </div>` : ''}

        <div style="margin-top:56px;display:flex;justify-content:space-between;font-size:15px;">
            <div>
                <div>${tDoc('inv_issued_by', lang)}: ${escapeHtml(issuedByLineText(org, sellerName, lang))}</div>
                ${((countryCard(org.country) || {}).doc || {}).signatureLine ? `<div style="margin-top:8px;">${tDoc('inv_signature', lang)}: _______________________</div>` : ''}
            </div>
            <div>${tDoc('inv_accepted', lang)}: _______________________</div>
        </div>
    </div>`;
}

// Строит счёт/накладную нативно через jsPDF+autoTable (см. helpers.js) —
// используется для скачивания/отправки; buildDocumentHtml() выше остаётся
// только для превью на экране телефона (это HTML, ему не нужна точность PDF).
async function buildDocumentPdf(docType, snapshot, lang) {
    const { order, org, cust, number, issueDate, dueDate, customerNameFallback } = snapshot;
    const isInvoice = docType === 'invoice';
    // Вид документа (30.10.2026): vat_mode 'none' — пекарня не плательщик НДС / заказ до «с даты»: без колонок и строк НДС.
    // Снимки без vat_mode (старые и все документы id1) печатаются как раньше.
    const noVat = snapshot.vat_mode === 'none';
    const noCols = noVat || isSalesTaxOrg(org);   // США/Канада: без колонок налога по строкам, налог одной строкой в итогах
    const title = isInvoice ? ((!noVat && !isSalesTaxOrg(org) && (snapshot.vat_mode === 'vat' || org.vat_code)) ? tDoc('inv_title_vat_invoice', lang) : tDoc('inv_title_invoice', lang)) : tDoc('inv_title_delivery_note', lang);
    const numberPrefix = isInvoice ? 'INV-' : 'DN-';
    const sym = CURRENCY_SYMBOLS[org.currency_code] || org.currency_code || '€';
    const money = n => moneyWithSym(Number(n).toFixed(2), org.currency_code || 'EUR');
    const personalCodeLabel = tDoc(((countryCard(org.country) || {}).doc || {}).personalCodeKey || 'inv_personal_code', lang);   // v1028: Литва

    const sellerName = org.legal_name || org.name || '';
    const sellerIdLine = org.entity_type === 'individual'
        ? (org.personal_code ? `${personalCodeLabel}: ${org.personal_code}` : '')
        : (org.reg_number ? `${tDoc('inv_reg_number', lang)}: ${org.reg_number}` : '');
    const sellerLines = [
        sellerIdLine,
        org.vat_code ? `${vatCodeLabelDoc(org, lang)}: ${org.vat_code}` : '',
        org.address || '',
        [org.phone, org.email].filter(Boolean).join(' · '),
        org.bank_name ? `${org.bank_name}${org.bank_account ? ' — ' + org.bank_account : ''}` : '',
        org.bank_swift ? `SWIFT: ${org.bank_swift}` : '',
    ].filter(Boolean);

    const buyerName = cust ? cust.name : customerNameFallback;
    const buyerIdLine = cust && cust.entity_type === 'individual'
        ? (cust.personal_code ? `${tDoc('inv_personal_code', lang)}: ${cust.personal_code}` : '')
        : (cust && cust.reg_number ? `${tDoc('inv_reg_number', lang)}: ${cust.reg_number}` : '');
    const buyerLines = cust ? [
        buyerIdLine,
        cust.vat_code ? `${vatCodeLabelDoc(org, lang)}: ${cust.vat_code}` : '',
        cust.address || '',
        cust.contact || '',
    ].filter(Boolean) : [];

    const cons = snapshot.consolidated || null;
    const items = cons ? _consDocItems(cons, lang) : (order.items || []);
    const dt = documentTotals(snapshot);
    const { lines: docLines, afterDiscountAll, vatAll, grandAll, vatPctLabel } = dt;
    const multi = !noVat && !!dt.multi;   // v1033

    let totalQty = 0;
    const bodyRows = items.map((item, idx) => {
        const lineNetAfterDiscount = docLines[idx].net;
        const lineVat = docLines[idx].vat;
        const lineSubtotal = docLines[idx].gross;
        totalQty += Number(item.quantity);
        const base = [docItemName(item, lang) + docTaxMark(multi, noCols, docLines[idx]), String(item.quantity), unitAbbrevDoc(item.unit, lang), item.price == null ? '—' : money(item.price), money(lineNetAfterDiscount)];
        return noCols ? base : [...base, money(lineVat), item.vatPct || (multi ? docPctLabel(docLines[idx].rate) : vatPctLabel), money(lineSubtotal)];
    });

    const pdf = await createPdfDoc(org.country);   // v1039: бумага по стране документа
    const pageW = pdf.internal.pageSize.getWidth();
    const marginX = 14;

    // ---- Заголовок: тип документа слева (+логотип, если включён), номер/даты справа ----
    let titleX = marginX;
    let logoBottomY = 0;
    if (org.logo_on_documents && org.logo_data_url) {
        try {
            const logoSize = 26; // мм — увеличено вдвое по просьбе (было 13мм)
            const logoFormat = org.logo_data_url.startsWith('data:image/png') ? 'PNG' : 'JPEG';
            pdf.addImage(org.logo_data_url, logoFormat, marginX, 8, logoSize, logoSize);
            titleX = marginX + logoSize + 4;
            logoBottomY = 8 + logoSize;
        } catch (e) { console.error('Не удалось вставить логотип в документ:', e); }
    }
    pdf.setFontSize(18); pdf.setFont('Roboto', 'bold'); pdf.setTextColor(...PDF_COLORS.textDark);
    pdf.text(title, titleX, 20);
    pdf.setFontSize(10); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
    pdf.text(`${tDoc('inv_number', lang)}: ${numberPrefix}${number}`, pageW - marginX, 14, { align: 'right' });
    pdf.text(`${tDoc('history_col_date', lang)}: ${formatDateDMY(issueDate)}`, pageW - marginX, 19, { align: 'right' });
    if (isInvoice) pdf.text(`${tDoc('inv_due_date', lang)}: ${formatDateDMY(dueDate)}`, pageW - marginX, 24, { align: 'right' });

    // ---- Продавец / Покупатель — две колонки ----
    const colW = (pageW - marginX * 2 - 10) / 2;
    const col2X = marginX + colW + 10;
    let y = Math.max(34, logoBottomY + 6);

    function drawParty(label, name, lines, x) {
        pdf.setFontSize(9); pdf.setFont('Roboto', 'bold'); pdf.setTextColor(...PDF_COLORS.textGray);
        pdf.text(label, x, y);
        pdf.setFontSize(11); pdf.setFont('Roboto', 'bold'); pdf.setTextColor(...PDF_COLORS.textDark);
        pdf.text(name || '', x, y + 5, { maxWidth: colW });
        pdf.setFontSize(9.5); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
        let ly = y + 10;
        lines.forEach(line => {
            const split = pdf.splitTextToSize(line, colW);
            pdf.text(split, x, ly);
            ly += 4.5 * split.length;
        });
        return ly;
    }
    const yAfterSeller = drawParty(tDoc('inv_seller', lang), sellerName, sellerLines, marginX);
    const yAfterBuyer  = drawParty(tDoc('inv_buyer', lang), buyerName, buyerLines, col2X);
    pdf.setTextColor(...PDF_COLORS.textDark);

    // ---- Таблица позиций ----
    // v1034: числовые колонки не переносятся (раньше «11.76 €» ломалось на «11.76» и «€» при длинных названиях):
    // минимальная ширина каждой числовой колонки — по самому широкому значению в ней; переносится только название.
    pdf.setFont('Roboto', 'normal'); pdf.setFontSize(9);
    const _numColMin = {};
    bodyRows.forEach(row => row.forEach((cell, ci) => {
        if (ci === 0) return;
        const w = pdf.getTextWidth(String(cell == null ? '' : cell)) + 2 * 2.2 + 0.6;
        if (!_numColMin[ci] || w > _numColMin[ci]) _numColMin[ci] = w;
    }));
    const _colStyle = (ci, halign) => Object.assign({ halign }, _numColMin[ci] ? { minCellWidth: _numColMin[ci] } : {});
    pdf.autoTable({
        startY: Math.max(yAfterSeller, yAfterBuyer) + 6,
        margin: { left: marginX, right: marginX },
        head: [noCols
            ? [tDoc('inv_col_name', lang), tDoc('inv_col_qty', lang), tDoc('inv_col_unit', lang), tDoc('inv_col_price', lang), tDoc('inv_col_sum', lang)]
            : [tDoc('inv_col_name', lang), tDoc('inv_col_qty', lang), tDoc('inv_col_unit', lang), tDoc('inv_col_price_no_vat', lang), tDoc('inv_col_sum_no_vat', lang), tDoc('inv_col_vat', lang), tDoc('inv_col_vat_pct', lang), tDoc('inv_col_total', lang)]],
        body: bodyRows,
        headStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 },
        columnStyles: {
            1: _colStyle(1, 'center'), 2: _colStyle(2, 'center'), 3: _colStyle(3, 'right'), 4: _colStyle(4, 'right'),
            5: _colStyle(5, 'right'), 6: _colStyle(6, 'center'), 7: _colStyle(7, 'right'),
        },
        styles: { fontSize: 9, cellPadding: 2.2, font: 'Roboto' },
    });

    // ---- Итоги (справа) ----
    y = pdf.lastAutoTable.finalY + 8;
    pdf.setFontSize(10); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
    const totalsRight = pageW - marginX;
    pdf.text(`${tDoc('inv_total_qty', lang)}: ${totalQty}`, totalsRight, y, { align: 'right' }); y += 5;
    if (!noVat) {
        docTotalsRows(org, lang, dt, money).forEach(r => { pdf.text(`${r[0]}: ${r[1]}`, totalsRight, y, { align: 'right' }); y += 5; });
        if (multi && noCols) { pdf.setFontSize(8.5); pdf.text(tDoc('inv_taxable_legend', lang), totalsRight, y, { align: 'right' }); pdf.setFontSize(10); y += 5; }
        y += 2;
    } else { y += 2; }
    pdf.setFontSize(13); pdf.setFont('Roboto', 'bold'); pdf.setTextColor(...PDF_COLORS.textDark);
    pdf.text(`${tDoc('inv_total_due', lang)}: ${money(grandAll)}`, totalsRight, y, { align: 'right' });

    // ---- Сумма прописью ----
    y += 10;
    pdf.setFontSize(9); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
    const amountWords = amountInWords(grandAll, org.currency_code || 'EUR', lang);
    const amountWordsSplit = pdf.splitTextToSize(`${tDoc('inv_amount_in_words', lang)}: ${amountWords}`, pageW - marginX * 2);
    pdf.text(amountWordsSplit, marginX, y);
    y += 4.5 * amountWordsSplit.length;

    // ---- Счёт: назначение платежа (у сводного — ещё и список накладных) ----
    if (cons || docType === 'invoice') {
        pdf.setFontSize(9.5); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
        y += 3;
        if (cons && _consDnLine(cons, lang)) {
            const dnSplit = pdf.splitTextToSize(_consDnLine(cons, lang), pageW - marginX * 2);
            pdf.text(dnSplit, marginX, y);
            y += 4.5 * dnSplit.length;
        }
        pdf.text(tDoc('inv_payment_ref', lang).replace('{ref}', 'INV-' + number), marginX, y);
        y += 4.5;
    }

    // ---- Подписи ----
    y += 16;
    pdf.setFontSize(9.5); pdf.setFont('Roboto', 'normal'); pdf.setTextColor(...PDF_COLORS.textGray);
    pdf.text(`${tDoc('inv_issued_by', lang)}: ${issuedByLineText(org, sellerName, lang)}`, marginX, y);
    pdf.text(`${tDoc('inv_accepted', lang)}: _______________________`, pageW - marginX, y, { align: 'right' });
    if (((countryCard(org.country) || {}).doc || {}).signatureLine) {   // v1028: Беларусь
        y += 8;
        pdf.text(`${tDoc('inv_signature', lang)}: _______________________`, marginX, y);
    }

    return pdf;
}

// ==================== СВОДНЫЙ СЧЁТ ====================
// Один счёт на несколько заказов клиента (партнёры: накладная на каждую поставку,
// общий счёт раз в 7–10 дней). Хранится в таблице consolidated_invoices (snapshot —
// замороженный документ); у включённых заказов проставляется orders.consolidated_invoice_id.
// Номер — из ОБЩЕГО счётчика счетов (get_next_invoice_number), как у счетов по заказу.
// Суммы — сумма по заказам, каждый заказ считается обычной формулой в центах (calcTotals).

function _consDocItems(cons, lang) {
    // Новый формат: одна строка на продукт (название, цена). Старые снимки — одна общая строка.
    if (cons.rows.length && cons.rows[0].product !== undefined) {
        return cons.rows.map(r => ({ product: r.product, quantity: r.qty, unit: r.unit, price: r.price, vatPct: r.vatPct, rate: r.rate }));
    }
    const desc = tDoc('inv_cons_desc', lang)
        .replace('{from}', formatDateDMY(cons.periodFrom))
        .replace('{to}', formatDateDMY(cons.periodTo));
    return cons.rows.map(r => ({ product: desc, quantity: r.qty, unit: r.unit, price: null, vatPct: r.vatPct }));
}

// Строка «На основании накладных: DN-0085 от 02.10.2026, …»
function _consDnLine(cons, lang) {
    const docs = (cons.orders || []).filter(o => o.dn);
    if (docs.length) {
        const list = docs.map(o => o.dnDate ? tDoc('inv_cons_dn_item', lang).replace('{number}', o.dn).replace('{date}', formatDateDMY(o.dnDate)) : o.dn).join(', ');
        return tDoc('inv_cons_dn_list', lang).replace('{list}', list);
    }
    return (cons.dnNumbers && cons.dnNumbers.length) ? tDoc('inv_cons_dn_list', lang).replace('{list}', cons.dnNumbers.join(', ')) : '';
}

// opts: { preview:true } — только в памяти (номер-заглушка «…», в базу ничего не пишется);
// { issueDate, dueDate } — даты, выбранные в предпросмотре;
// { existing: { id, number, issueDate, dueDate } } — пересобрать уже выставленный счёт по текущим
// заказам (изменённые суммы, удалённые заказы выпадают): номер и даты прежние, строка в
// consolidated_invoices обновляется, новый номер не берётся. Вместе с preview — только в памяти.
// Возвращает { id, snapshot }.
// Один сводный счёт — одна ставка НДС.
// Обычные пекарни: у всех заказов одна ставка, 0% («без НДС») с ненулевой не смешивается.
// Защищённая (id1): две разные ненулевые ставки не объединяются; 0% и одна ставка — можно.
// docRate — ставка уже выставленного сводного счёта: по ней считаются заказы без записанной ставки.
function consOrderRate(order, docRate) {
    if (currentOrgProtected && order && order.vat_exempt) return 0;
    // Выставленный счёт: заказ без записанной ставки остаётся на ставке счёта, даже если настройки уже другие
    if (orderOwnVatRate(order) === null && docRate != null) return Number(docRate) || 0;
    return orderVatExempt(order) ? 0 : orderVatRate(order);
}
// Суммы заказа внутри сводного счёта (docRate — ставка выставленного счёта или null)
function consOrderCalc(order, docRate) {
    const rate = consOrderRate(order, docRate);
    // v1033: у заказа со ставками строк налог есть, если хоть одна строка со ставкой > 0 (основная может быть 0 %)
    const exempt = currentOrgProtected ? !!(order && order.vat_exempt) : (!(rate > 0) && !orderLinesTaxed(order));
    return { rate, exempt, tt: calcTotals(orderBillItems(order), order.discount, exempt, rate) };
}
function _consRateKey(r) { return Math.round((Number(r) || 0) * 10000); }
// Ставки выбранных заказов (доли, по возрастанию). Защищённая пекарня: 0% не считается отдельной ставкой.
function consRates(list, docRate) {
    let keys = [...new Set((list || []).map(o => _consRateKey(consOrderRate(o, docRate))))];
    if (currentOrgProtected) keys = keys.filter(k => k > 0);
    return keys.sort((a, b) => a - b).map(k => k / 10000);
}
// Можно ли отметить заказ по умолчанию вместе с уже выбранными
// v1033 (этап 2 налога): ограничение «один сводный — одна ставка» осталось только у защищённой пекарни (id1)
function consRateFits(list, order) { return !currentOrgProtected || consRates((list || []).concat(order)).length <= 1; }
// Сообщение, если ставки не сходятся (с учётом ставки выставленного счёта), иначе ''
function consRateProblem(list, docRate) {
    if (!currentOrgProtected) return '';   // v1033: остальные пекарни объединяют заказы с любыми ставками
    let rates = consRates(list, docRate);
    if (docRate != null && !(currentOrgProtected && _consRateKey(docRate) === 0) && !rates.some(r => _consRateKey(r) === _consRateKey(docRate)) && rates.length) {
        rates = rates.concat(Number(docRate) || 0).sort((a, b) => a - b);
    }
    return rates.length > 1 ? t('send_cons_rates').replace('{rates}', rates.map(vatPctText).join(', ')) : '';
}

async function freezeConsolidatedInvoice(orderIds, custId, opts) {
    const list = orderIds.map(id => orders.find(o => o.id === id)).filter(Boolean)
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id));
    if (!list.length) throw new Error('No orders selected');
    // Сводный счёт — только из заказов одного года (31.10.2026)
    if (new Set(list.map(o => docYearOfIso(o.date))).size > 1) { const e = new Error(t('doc_cons_one_year')); e.docYear = true; throw e; }
    // Уже выставленный счёт сохраняет свою ставку и вид (с НДС / без НДС)
    let prevSnap = null;
    if (opts && opts.existing) {
        const { data: pr, error: pe } = await db.from('consolidated_invoices').select('vat:snapshot->vat_rate, mode:snapshot->>vat_mode').eq('id', opts.existing.id).single();
        if (pe) throw pe;
        prevSnap = pr || null;
    }
    const docRate = prevSnap && prevSnap.vat != null ? Number(prevSnap.vat) : null;
    // У счёта «без НДС» записанная в снимке ставка ни на что не влияла — с заказами не сравниваем
    const lockedRate = (prevSnap && prevSnap.mode === 'none') ? 0 : docRate;
    const rateProblem = consRateProblem(list, lockedRate);
    if (rateProblem) throw new Error(rateProblem);
    const ids = list.map(o => o.id);
    // В сводном счёте указываются накладные: тем заказам, у которых накладной ещё нет, она
    // выставляется сейчас (датой поставки = дата заказа), по порядку дат — номера идут по возрастанию.
    if (!(opts && opts.preview)) {
        for (const o of list) {
            const { data: r, error: re } = await db.from('orders').select('dn:delivery_note_snapshot').eq('id', o.id).single();
            if (re) throw re;
            if (!(r && r.dn && r.dn.number)) await freezeDocumentSnapshot(o, 'delivery_note', null, { issueDate: o.date || undefined });
        }
    }
    const productIds = [...new Set(list.flatMap(o => (o.items || []).map(it => it.product_id).filter(Boolean)))];
    const [orgRes, custRes, prodRes, dnRes] = await Promise.all([
        db.from('organizations').select('*').eq('id', currentOrgId).single(),
        custId ? db.from('customers').select('*').eq('id', custId).single() : Promise.resolve({ data: null, error: null }),
        productIds.length ? db.from('products').select('id, unit').in('id', productIds) : Promise.resolve({ data: [], error: null }),
        db.from('orders').select('id, dn:delivery_note_snapshot->>number, dnDate:delivery_note_snapshot->>issueDate').in('id', ids),
    ]);
    if (orgRes.error) throw orgRes.error;
    if (custRes.error) throw custRes.error;
    if (prodRes.error) throw prodRes.error;
    if (dnRes.error) throw dnRes.error;
    const org = orgRes.data, cust = custRes.data;
    const unitById = {}; (prodRes.data || []).forEach(p => { unitById[p.id] = p.unit; });
    const dnById = {}, dnDateById = {}; (dnRes.data || []).forEach(r => { if (r.dn) { dnById[r.id] = r.dn; dnDateById[r.id] = r.dnDate || null; } });

    const taxedRates = consRates(list, lockedRate).filter(r => r > 0);
    const rate = docRate != null ? docRate : (taxedRates.length ? taxedRates[0] : 0);
    const groups = new Map();
    const orderInfos = [];
    list.forEach(o => {
        const { rate: orderRate, exempt: ex, tt } = consOrderCalc(o, lockedRate);
        const billItems = orderBillItems(o, opts && opts.lang);   // v1074: доставка названа на языке документа
        billItems.forEach((it, i) => {
            // v1033: ставка строки (у строки со своей ставкой — её, иначе — ставка заказа)
            const lineRate = ex ? 0 : (Number(tt.lines[i].rate) || 0);
            const pct = ex ? '0%' : docPctLabel(lineRate);
            const unit = it._mat ? (it.unit || null) : (it.product_id ? (unitById[it.product_id] || null) : null);
            const price = Number(it.price) || 0;
            const key = (it.product || '') + '|' + (unit || '') + '|' + price + '|' + pct;
            const g = groups.get(key) || { product: it.product || '', unit, price, vatPct: pct, rate: lineRate, qty: 0, netC: 0, vatC: 0, grossC: 0, isDel: !!it._delivery };
            g.qty += Number(it.quantity) || 0;
            g.netC += Math.round(tt.lines[i].net * 100);
            g.vatC += Math.round(tt.lines[i].vat * 100);
            g.grossC += Math.round(tt.lines[i].gross * 100);
            groups.set(key, g);
        });
        orderInfos.push({ id: o.id, number: o.order_number || null, date: o.date || null, dn: dnById[o.id] ? 'DN-' + dnById[o.id] : ((opts && opts.preview) ? 'DN-…' : null), dnDate: dnDateById[o.id] || o.date || null, grossC: Math.round(tt.grand * 100), sig: _docItemsSig(billItems, true) });
    });
    const rows = [...groups.values()]
        .sort((a, b) => (a.isDel ? 1 : 0) - (b.isDel ? 1 : 0) || a.product.localeCompare(b.product) || a.price - b.price)   // v1074: доставка — после изделий
        .map(g => ({ product: g.product, price: g.price, unit: g.unit, vatPct: g.vatPct, rate: g.rate, qty: Math.round(g.qty * 1000) / 1000, net: g.netC / 100, vat: g.vatC / 100, gross: g.grossC / 100 }));
    const sumC = f => [...groups.values()].reduce((s, g) => s + g[f], 0);
    // v1033: итоги по ставкам (для документа с несколькими ставками)
    const rateMap = new Map();
    [...groups.values()].forEach(g => {
        const k = Math.round((Number(g.rate) || 0) * 1000000);
        const a = rateMap.get(k) || { rate: Number(g.rate) || 0, netC: 0, vatC: 0 };
        a.netC += g.netC; a.vatC += g.vatC; rateMap.set(k, a);
    });
    const byRate = [...rateMap.entries()].sort((a, b) => a[0] - b[0]).map(([, a]) => ({ rate: a.rate, net: a.netC / 100, vat: a.vatC / 100 }));
    // id1 (защищённая) — без byRate: её сводные счета (0 % + одна ставка) печатаются как раньше
    const totals = Object.assign({ net: sumC('netC') / 100, vat: sumC('vatC') / 100, grand: sumC('grossC') / 100 }, currentOrgProtected ? {} : { byRate });
    const dates = list.map(o => o.date).filter(Boolean).sort();

    const existing = (opts && opts.existing) || null;
    let number;
    if (existing) {
        number = existing.number;
    } else if (opts && opts.preview) {
        number = '…';
    } else {
        const _docDate = (opts && opts.issueDate) || getLocalDateStr(0);
        const _docYear = Number(String(_docDate).slice(0, 4));
        if (!docYearAllowed(_docYear)) throw docYearError(_docYear);
        const { data, error } = await db.rpc('get_next_doc_number', { p_org_id: currentOrgId, p_doc_type: 'invoice', p_year: _docYear });
        if (error) throw (/Year not allowed/i.test(String(error.message || '')) ? docYearError(_docYear) : error);
        number = data;
    }
    const termDays = (cust && cust.payment_term_days != null) ? Number(cust.payment_term_days) : ((cust && cust.entity_type === 'individual') ? 0 : 7);
    const issueDate = (existing && existing.issueDate) || (opts && opts.issueDate) || getLocalDateStr(0);
    const dueDate = (existing && existing.dueDate) || (opts && opts.dueDate) || getLocalDateStr(termDays);

    const snapshot = {
        builtAt: new Date().toISOString(),   // v992
        number, issueDate, dueDate, calc: 2, vat_rate: rate,
        ...(opts && opts.lang ? { docLang: opts.lang } : {}),   // v1034: язык выставления
        ...(prevSnap && prevSnap.mode ? { vat_mode: prevSnap.mode }
            : (currentOrgProtected ? {} : { vat_mode: list.every(o => consOrderCalc(o, lockedRate).exempt) ? 'none' : 'vat' })),   // v1033: «без налога» — только если без налога все заказы
        customerNameFallback: (list[0] && list[0].customer) || '—',
        order: { items: [], discount: 0, vat_exempt: false },
        consolidated: {
            periodFrom: dates[0] || issueDate, periodTo: dates[dates.length - 1] || issueDate,
            orders: orderInfos, rows, totals,
            dnNumbers: orderInfos.map(o => o.dn).filter(Boolean),
        },
        org: {
            name: org.name, legal_name: org.legal_name, entity_type: org.entity_type,
            personal_code: org.personal_code, reg_number: org.reg_number, vat_code: org.vat_code,
            address: org.address, phone: org.phone, email: org.email,
            bank_name: org.bank_name, bank_account: org.bank_account, bank_swift: org.bank_swift,
            director_name: org.director_name, director_position: org.director_position, currency_code: org.currency_code,
            country: org.country,
            logo_data_url: org.logo_data_url || null, logo_on_documents: !!org.logo_on_documents,
        },
        cust: cust ? {
            name: cust.name, entity_type: cust.entity_type, personal_code: cust.personal_code,
            reg_number: cust.reg_number, vat_code: cust.vat_code, address: cust.address, contact: cust.contact,
        } : null,
    };
    if (opts && opts.preview) return { id: existing ? existing.id : null, snapshot };
    if (existing) {
        await updateChecked(db.from('consolidated_invoices').update({ snapshot }).eq('id', existing.id).eq('org_id', currentOrgId));
        if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
        return { id: existing.id, snapshot };
    }

    const createdBy = (typeof currentEmployee !== 'undefined' && currentEmployee) ? currentEmployee.id : null;
    const { data: ins, error: insErr } = await db.from('consolidated_invoices').insert({
        org_id: currentOrgId, customer_id: custId || null, number: String(number),
        issue_date: issueDate, due_date: dueDate, snapshot, created_by: createdBy,
    }).select('id').single();
    if (insErr) throw insErr;
    await updateChecked(db.from('orders').update({ consolidated_invoice_id: ins.id }).in('id', ids).eq('org_id', currentOrgId));
    list.forEach(o => { o.consolidated_invoice_id = ins.id; });
    if (dueDate) _consDue[ins.id] = dueDate;   // v994
    if (typeof saveAppSnapshot === 'function') saveAppSnapshot();
    return { id: ins.id, snapshot };
}

function docPdfFilename(docType, snapshot, lang) {
    const names = {
        en: { invoice: 'invoice', delivery_note: 'delivery_note' },
        ru: { invoice: 'schet', delivery_note: 'nakladnaya' },
    };
    const base = (names[lang] || names.en)[docType === 'invoice' ? 'invoice' : 'delivery_note'];
    return `${base}_${docType === 'invoice' ? 'INV-' : 'DN-'}${snapshot.number}.pdf`;
}

// v1102: счёт и накладная открываются сразу в общем экране «Просмотр» (pdf-preview.js).
// Старое окно с HTML-копией остаётся запасным: если PDF собрать или показать не удалось.
async function showDocPreview() {
    const p = _docPreview;
    if (!p) return;
    const draft = p.persisted === false || !!p.unsaved;   // без номера или ещё не сохранён — не печатаем
    const reg = p.fromRegistry ? _docsOpenEntry : null;
    const fromSheet = !p.fromRegistry && !p.fromOrderSummary;
    const cancelled = p.fromOrderSummary && typeof findCancelledOrder === 'function' && !!findCancelledOrder(p.orderId);

    let onSend = null;
    if (reg) {
        const sendId = reg.kind === 'cons' ? reg.liveMemberId : (reg.live ? reg.orderId : null);
        if (sendId && !reg.cancelled) onSend = registrySendDoc;
    } else if (p.fromOrderSummary) {
        const sendBtn = document.getElementById('detailSendDocBtn');
        if (!cancelled && sendBtn && !sendBtn.classList.contains('hidden')) onSend = () => {
            pvDiscard();
            _docPreview = null;
            openSendDocumentSheet(p.orderId, p.docType, p.consolidatedId ? { preferCons: true } : undefined);
        };
    } else {
        onSend = () => pvClose();   // пришли с нашего экрана отправки — возвращаемся на него
    }

    const note = (text, color, bg) => `<div style="font-size:12px;color:${color};background:${bg};border-radius:8px;padding:8px 10px;margin-bottom:10px;">${escapeHtml(text)}</div>`;
    let banner = '';
    const cDoc = (countryCard(p.snapshot.org.country) || {}).doc || {};
    const noteKeys = { orderDocumentRuNote: 'inv_ru_self_employed_note', orderDocumentUaNote: 'inv_ua_rro_note' };
    Object.keys(noteKeys).forEach(id => {
        if (cDoc.note === id || (cDoc.noteIndividual === id && p.snapshot.org.entity_type === 'individual')) banner += note(t(noteKeys[id]), '#a3493d', '#f3ded9');
    });
    if (draft) banner += note(t(p.persisted === false ? 'send_preview_banner' : 'pv_unsaved'), '#3f5a38', '#e4eadf');
    if (cancelled) banner += note(t('docs_order_cancelled_hint'), '#8b3a3a', '#f3ded9');

    const extra = reg ? registryDocExtras(reg) : null;
    const opts = {
        lang: () => p.lang,
        banner, noActions: draft, onSend,
        barExtra: extra && extra.openOrder ? `<button type="button" class="pv-link" onclick="registryOpenOrder(${reg.orderId})">${escapeHtml(t('docs_open_order'))} ›</button>` : '',
        below: extra ? extra.details : '',
        onClose: () => closeOrderDocumentModal(),
    };
    const open = async () => {
        const pdf = await buildDocumentPdf(p.docType, p.snapshot, p.lang);
        return _pvOpen([{ blob: pdf.output('blob'), name: docPdfFilename(p.docType, p.snapshot, p.lang), mime: 'application/pdf' }], opts);
    };
    // Язык выбирается в окне; с экрана отправки язык задаётся там, в странах с одним языком выбора нет
    if (!fromSheet && !docLangFixed()) {
        opts.setLang = async l => { await ensureLangLoaded(l); p.lang = l; };
        opts.rebuild = open;
    }
    showLoading(t('customers_pdf_generating'));
    let ok = false;
    try { ok = await open(); }
    catch (e) { console.error('Просмотр документа:', e); }
    hideLoading();
    if (!ok) {
        renderDocumentPreviewThumbnail();
        document.getElementById('orderDocumentModal').style.display = 'flex';
    }
}

// Шаг 2: превращаем предпросмотр в PDF (нативно, через jsPDF+autoTable — см.
// helpers.js) и пытаемся отправить через системное меню "Поделиться".
async function shareOrderDocumentPdf() {
    if (!_docPreview) return;
    const btn = document.getElementById('sendOrderDocumentBtn');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.6'; }

    const { docType, snapshot, lang } = _docPreview;
    const numberPrefix = docType === 'invoice' ? 'INV-' : 'DN-';
    const filename = docPdfFilename(docType, snapshot, lang);

    showLoading(t('customers_pdf_generating'));
    try {
        const pdf = await buildDocumentPdf(docType, snapshot, lang);
        const shared = await pdfSaveOrShare(pdf, filename);
        if (shared) {
            await recordDocumentSent(currentOrderId, docType, 'share');
            const docLabel = docType === 'invoice' ? t('orders_doc_invoice') : t('orders_doc_delivery_note');
            logActivity('order', `${docLabel} ${numberPrefix}${snapshot.number} ${t('log_doc_shared')}`, currentOrderId);
        }
    } catch (e) {
        console.error(e);
        showInfo(t('inv_doc_error_prefix') + (e && e.message ? e.message : t('inv_unknown_error')) + t('customers_pdf_error_suffix'));
    } finally {
        hideLoading();
        if (btn) { btn.disabled = false; btn.style.opacity = ''; }
    }
}
