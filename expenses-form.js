// ==================== «РАСХОДЫ» — этап 3: список и форма расхода (Программа-33, v1082) ====================
// Главный экран «Расходы» → «Расходы»: список за месяц (стрелки месяцев, архив), новый расход, правка, архив.
// Два режима формы (решено 21.12.2026, см. claude/raskhody-karkas-decisions-2026-12-20.md):
//   'recover' — пекарня берёт налог (protected или «Плательщик НДС») И в стране он возвращается (tax: 'vat' или 'gst'):
//               счёт-фактура с налогом по ставкам, «налог к вычету», обратное начисление у иностранного контрагента;
//   'none'    — иначе (без налога; США — налог с продаж не возвращается): одна сумма «всего», без ставок и вычета.
// Чек — одна дата и сумма «всего»; налог с чека можно указать кнопкой. Расход = вся сумма, если налог не к вычету.
// База: таблицы expenses, expense_lines (rate null = без налога), номер через get_next_doc_number(…, 'expense') (SQL-файл 04).
// Внутренний номер в базе «2027-0001», на экране EXP-2027-0001; год = год дня внесения (по поясу пекарни), дата документа не влияет.
// Номер резервируется при первом нажатии «Сохранить» и сохраняется на время формы (повтор после ошибки не берёт новый номер).
// Удалять расходы нельзя — только архив. Файлы документов — этап 5 (здесь не показываются).
// Зависит от: expenses.js (expAllowed, _expSuppliers, _expCats, _expCatSorted, _expEsc, _expV, _expSet, expLoad*), money.js (formatMoney),
//             dates.js/helpers.js (getLocalDateStr, formatDateDM), calendar.js (toggleCustomCalendar, calSetFieldValue), countries.js,
//             employees.js (currentOrgVatPayer, currentOrgProtected, currentOrgVatRate), helpers.js (openAppPage/closeAppPage).
// Откат этапа: убрать страницы docs2ExpListPage/docs2ExpFormPage и script expenses-form.js из index.html, строку из sw.js, карточку «Расходы» из expRenderHome (таблицы не трогать).

let _expItems = [];
let _expMonth = null;            // 'ГГГГ-ММ'
let _expShowArch = false;
let _expPeriod = 'month';       // 'month' | 'quarter' | 'year' | 'range'
let _expFilterCat = null;
let _expFilterSup = null;
let _expAll = [];               // всё загруженное (год «якоря» или шире, если выбран свой период)
let _expLoadedBounds = null;
let _expLoadedArch = false;
let _expSort = 'sum';           // 'sum' | 'name' | 'date'
let _expOpen = new Set();       // раскрытые группы контрагентов
let _expListOrg = null;
let _expListLoaded = false;
let _expListErr = false;
let _expLoadSeq = 0;

let _expFormId = null;           // null — новый
let _expFormNumber = null;       // внутренний номер без префикса (резерв на время формы)
let _expFormType = 'invoice';    // 'invoice' | 'receipt'
let _expFormLines = [];          // [{ rate:'21', net:'100.00', vat:'21.00', vatTouched:false }]
let _expFormDirty = false;
let _expFormSaving = false;
let _expCatTouched = false;
let _expDeductTouched = false;
let _expDeduct = true;
let _expRcptLines = false;       // чек: налог указан по строкам
let _expForceLines = false;      // расход с налогом открыт в режиме без налога: строки не схлопываем
let _expLoadedLineIds = [];
let _expLastNewSup = null;       // id контрагента, созданного из формы
let _expFormFiles = [];           // сохранённые файлы документа: { id, path, name, mime, size }
let _expFormPend = [];            // выбранные, но ещё не загруженные: { blob, name, mime, size, url }
let _expPlainInv = false;         // счёт-фактура БЕЗ налога: простая форма (одна сумма), для пекарен с налогом
let _expCheckOpen = false;        // открыто поле «Итого по документу» (сверка)
let _expFormFilesDel = [];        // сохранённые, помеченные на удаление (id), применится при «Сохранить»
let _expFilesSeq = 0;
let _expFormArchived = false;

// ---------- Режим и слова ----------
function expTaxMode() {
    try {
        const on = (typeof currentOrgProtected !== 'undefined' && currentOrgProtected) || (typeof currentOrgVatPayer !== 'undefined' && currentOrgVatPayer);
        if (!on) return 'none';
        const kind = countryTaxKind(orgCountryCode());
        return (kind === 'vat' || kind === 'gst') ? 'recover' : 'none';
    } catch (e) { return 'none'; }
}
function expTaxWord() {
    try { if (countryTaxKind(orgCountryCode()) === 'gst') return 'GST/HST'; } catch (e) { }
    return t('exp_vat_word');
}
function _expTx(key) { return t(key).split('{tax}').join(expTaxWord()); }

// ---------- Числа (центы) ----------
function expNum(s) {
    const v = String(s == null ? '' : s).replace(/\s/g, '').replace(',', '.');
    if (v === '') return NaN;
    return /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
}
function _expC(n) { return Math.round(Number(n) * 100 + 1e-7); }
function _expFix2(cents) { return (cents / 100).toFixed(2); }
function _expDefaultRate() {
    const r = Number(typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0) || 0;
    return r > 0 ? String(Math.round(r * 10000) / 100) : '';
}

// Сумма расхода (в центах): по строкам; у обратного начисления налог не входит в оплату
function expItemCents(it) {
    const ls = it.lines || [];
    let c = 0;
    ls.forEach(l => { c += _expC(l.net_amount); if (!it.reverse_charge) c += _expC(l.vat_amount); });
    return c;
}

// ---------- Месяцы ----------
function _expCurMonth() { return String(getLocalDateStr(0)).slice(0, 7); }
function _expMonthFirst(ym) { return ym + '-01'; }
function _expMonthNext(ym) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); }
function _expMonthShiftYm(ym, d) {
    let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + d;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    return y + '-' + String(m).padStart(2, '0');
}
function _expMonthLabel(ym) {
    const loc = ({ ru: 'ru-RU', uk: 'uk-UA', lt: 'lt-LT', en: 'en-GB' })[typeof currentLang !== 'undefined' ? currentLang : 'ru'] || 'en-GB';
    let nm;
    try { nm = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleDateString(loc, { month: 'long', timeZone: 'UTC' }); }
    catch (e) { nm = ym.slice(5, 7); }
    return nm.charAt(0).toUpperCase() + nm.slice(1) + ' ' + ym.slice(0, 4);
}

// ---------- Период (по дате документа) ----------
function _expNextDay(iso) { const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + 1)); return d.toISOString().slice(0, 10); }
function expBoundsFor(mode) {
    const ym = _expMonth || _expCurMonth();
    const y = ym.slice(0, 4);
    if (mode === 'year') return { from: y + '-01-01', to: (+y + 1) + '-01-01' };
    if (mode === 'quarter') {
        const qs = Math.floor((+ym.slice(5, 7) - 1) / 3) * 3 + 1;
        const f = y + '-' + String(qs).padStart(2, '0');
        return { from: f + '-01', to: _expMonthFirst(_expMonthShiftYm(f, 3)) };
    }
    if (mode === 'range') {
        let a = _expV('expPFrom') || _expMonthFirst(ym), b = _expV('expPTo') || getLocalDateStr(0);
        if (a > b) { const x = a; a = b; b = x; }
        return { from: a, to: _expNextDay(b) };
    }
    return { from: _expMonthFirst(ym), to: _expMonthFirst(_expMonthNext(ym)) };
}
function expPeriodBounds() { return expBoundsFor(_expPeriod); }
// Что нужно загрузить: весь год «якоря» (плитки месяц/квартал/год считаются из него) + свой период, если он шире
function _expFetchBounds() {
    const y = (_expMonth || _expCurMonth()).slice(0, 4);
    let from = y + '-01-01', to = (+y + 1) + '-01-01';
    if (_expPeriod === 'range') { const r = expBoundsFor('range'); if (r.from < from) from = r.from; if (r.to > to) to = r.to; }
    return { from, to };
}
function _expMonthShort(ym) {
    const loc = ({ ru: 'ru-RU', uk: 'uk-UA', lt: 'lt-LT', en: 'en-GB' })[typeof currentLang !== 'undefined' ? currentLang : 'ru'] || 'en-GB';
    let nm;
    try { nm = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleDateString(loc, { month: 'short', timeZone: 'UTC' }).replace(/\./g, ''); }
    catch (e) { nm = ym.slice(5, 7); }
    return nm.charAt(0).toUpperCase() + nm.slice(1) + ' ' + ym.slice(0, 4);
}
function _expPeriodLabel() {
    const ym = _expMonth || _expCurMonth();
    if (_expPeriod === 'range') {
        const r = expBoundsFor('range'), a = r.from, b = _expPrevDay(r.to);
        const f = d => (typeof formatDateDMY === 'function' ? formatDateDMY(d) : d);
        return f(a) + ' \u2013 ' + f(b);
    }
    if (_expPeriod === 'year') return ym.slice(0, 4);
    if (_expPeriod === 'quarter') return t('exp_p_quarter_lbl').replace('{q}', String(Math.floor((+ym.slice(5, 7) - 1) / 3) + 1)).replace('{y}', ym.slice(0, 4));
    return _expMonthLabel(ym);
}

// Фильтры и представление считаются на клиенте из загруженного года; сеть — только когда не хватает данных
function _expPass(it) { return (!_expFilterCat || it.category_id === _expFilterCat) && (!_expFilterSup || it.supplier_id === _expFilterSup); }
function _expIn(it, b) { return it.doc_date >= b.from && it.doc_date < b.to; }
function _expApplyView() {
    const b = expPeriodBounds();
    _expItems = _expAll.filter(it => _expPass(it) && _expIn(it, b))
        .sort((a, c) => (a.doc_date < c.doc_date ? 1 : a.doc_date > c.doc_date ? -1 : c.id - a.id));
}
function _expGroupKey(supId) { return supId == null ? 'n' : String(supId); }
function _expGroups() {
    const m = new Map();
    _expItems.forEach(it => {
        const k = _expGroupKey(it.supplier_id);
        if (!m.has(k)) m.set(k, { key: k, name: it.supplier_id == null ? t('exp_no_sup') : (_expSupName(it.supplier_id) || '\u2014'), none: it.supplier_id == null, items: [], sumC: 0, last: '' });
        const g = m.get(k);
        g.items.push(it); g.sumC += expItemCents(it);
        if (it.doc_date > g.last) g.last = it.doc_date;
    });
    const l = [...m.values()];
    l.sort((a, b) => {
        if (a.none !== b.none) return a.none ? 1 : -1;
        if (_expSort === 'name') return String(a.name).localeCompare(String(b.name));
        if (_expSort === 'date') return a.last < b.last ? 1 : a.last > b.last ? -1 : 0;
        return b.sumC - a.sumC;
    });
    return l;
}

async function _expSync() {
    const need = _expFetchBounds();
    const lb = _expLoadedBounds;
    if (!lb || _expLoadedArch !== _expShowArch || need.from < lb.from || need.to > lb.to) {
        await expLoadMonth();
    } else {
        _expApplyView();
    }
    expRenderList();
}
async function expSetPeriod(mode) {
    if (mode === _expPeriod) return;
    _expPeriod = mode;
    if (mode === 'range') {
        const ym = _expMonth || _expCurMonth();
        calSetFieldValue('expPFrom', 'expPFromLabel', _expMonthFirst(ym));
        calSetFieldValue('expPTo', 'expPToLabel', getLocalDateStr(0));
    }
    await _expSync();
}
function expToggleRange() { return expSetPeriod(_expPeriod === 'range' ? 'month' : 'range'); }
async function expRangePicked() { await _expSync(); }
async function expFilterPick(field, v) {
    const n = Number(v) || null;
    if (field === 'cat') _expFilterCat = n; else _expFilterSup = n;
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    await _expSync();
}
function expSortPick(v) {
    _expSort = (v === 'name' || v === 'date') ? v : 'sum';
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    expRenderList();
}
function expMenuPick(v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    if (v === 'cats') openExpCategories(); else openExpSuppliers();
}
function expGroupToggle(key) {
    if (_expOpen.has(key)) _expOpen.delete(key); else _expOpen.add(key);
    expRenderList();
}
function expToggleAll() {
    const keys = _expGroups().map(g => g.key);
    if (keys.every(k => _expOpen.has(k))) _expOpen.clear(); else keys.forEach(k => _expOpen.add(k));
    expRenderList();
}

function _expFillFilters() {
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (fn, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${_expEsc(v)}" onclick="${fn}(this.getAttribute('data-v'))"><span>${_expEsc(label)}</span>${CHK}</div>`;
    const c = document.getElementById('docs2ExpDdCat'), u = document.getElementById('docs2ExpDdSup');
    const s = document.getElementById('docs2ExpDdSort');
    // в конце каждого списка — переход к управлению этим справочником (контрагенты и категории)
    const manage = (v, key) => `<div class="status-option" style="color:#4f6349; border-top:1px solid #f0ebde;" onclick="expMenuPick('${v}')"><span>${_expEsc(t(key))} &rsaquo;</span></div>`;
    if (c) c.innerHTML = opt("expFilterPickCat", '', t('exp_p_all_cats'), !_expFilterCat)
        + _expCatSorted(false).concat(_expCatSorted(true)).map(x => opt('expFilterPickCat', String(x.id), x.name, x.id === _expFilterCat)).join('')
        + manage('cats', 'exp_manage_cats');
    if (u) u.innerHTML = opt('expFilterPickSup', '', t('exp_p_all_sups'), !_expFilterSup)
        + _expSuppliers.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).map(x => opt('expFilterPickSup', String(x.id), x.name, x.id === _expFilterSup)).join('')
        + manage('sups', 'exp_manage_sups');
    if (s) s.innerHTML = [['sum', 'exp_sort_sum'], ['name', 'exp_sort_name'], ['date', 'exp_sort_date']].map(([v, k]) => opt('expSortPick', v, t(k), _expSort === v)).join('');
}
function expFilterPickCat(v) { return expFilterPick('cat', v); }
function expFilterPickSup(v) { return expFilterPick('sup', v); }

// ---------- Загрузка списка ----------
async function expLoadMonth() {
    const seq = ++_expLoadSeq;
    try {
        const b = _expFetchBounds();
        const q0 = db.from('expenses').select('*').eq('org_id', currentOrgId).gte('doc_date', b.from).lt('doc_date', b.to);
        const q1 = _expShowArch ? q0.not('archived_at', 'is', null) : q0.is('archived_at', null);
        const { data, error } = await q1.order('doc_date', { ascending: false }).order('id', { ascending: false });
        if (error) throw error;
        const items = (data || []).map(x => ({ ...x, lines: [] }));
        if (items.length) {
            const { data: ls, error: e2 } = await db.from('expense_lines').select('*').eq('org_id', currentOrgId)
                .in('expense_id', items.map(x => x.id)).order('sort_order');
            if (e2) throw e2;
            (ls || []).forEach(l => { const it = items.find(x => x.id === l.expense_id); if (it) it.lines.push(l); });
        }
        if (items.length) {
            // число файлов для значка скрепки; сбой не мешает показать список
            try {
                const { data: fs, error: e3 } = await db.from('expense_files').select('expense_id').eq('org_id', currentOrgId)
                    .in('expense_id', items.map(x => x.id));
                if (e3) throw e3;
                (fs || []).forEach(f => { const it = items.find(x => x.id === f.expense_id); if (it) it.fileCount = (it.fileCount || 0) + 1; });
            } catch (e) { console.error('Расходы: не удалось получить число файлов', e); }
        }
        if (seq !== _expLoadSeq) return false;
        _expAll = items;
        _expLoadedBounds = b;
        _expLoadedArch = _expShowArch;
        _expApplyView();
        _expListLoaded = true;
        _expListErr = false;
        return true;
    } catch (e) {
        console.error('Расходы: ошибка загрузки списка', e);
        if (seq === _expLoadSeq) { _expListErr = true; _expListLoaded = true; _expAll = []; _expItems = []; _expLoadedBounds = null; }
        return false;
    }
}

async function openExpList() {
    if (!expAllowed()) return;
    if (_expListOrg !== currentOrgId) {   // другая пекарня: фильтры и раскрытые группы не переносим
        _expListOrg = currentOrgId; _expFilterCat = null; _expFilterSup = null; _expPeriod = 'month'; _expMonth = null; _expOpen = new Set();
    }
    if (!_expMonth) _expMonth = _expCurMonth();
    // справочники другой пекарни не переиспользуем (раньше это делал openExpHome)
    if (_expSupOrg !== currentOrgId) { _expSuppliers = []; _expSupLoaded = false; }
    if (_expCatOrg !== currentOrgId) { _expCats = []; _expCatLoaded = false; }
    _expShowArch = false;
    _expListLoaded = false;
    _expAll = []; _expItems = []; _expLoadedBounds = null;
    openAppPage('docs2ExpListPage');
    _expFillFilters();
    expRenderList();
    await Promise.all([(_expSupLoaded && !_expSupLoadErr) ? true : expLoadSuppliers(true), (_expCatLoaded && !_expCatLoadErr) ? true : expLoadCategories(true), expLoadMonth()]);
    _expFillFilters();
    expRenderList();
}

async function expMonthShift(d) {
    const step = _expPeriod === 'year' ? 12 : _expPeriod === 'quarter' ? 3 : 1;
    _expMonth = _expMonthShiftYm(_expMonth || _expCurMonth(), d * step);
    await _expSync();
}

async function expListToggleArchive() {
    _expShowArch = !_expShowArch;
    await _expSync();
}

function _expSupName(id) { const s = _expSuppliers.find(x => x.id === id); return s ? s.name : ''; }
function _expCatName(id) { const c = _expCats.find(x => x.id === id); return c ? c.name : ''; }
// Подпись типа в строке списка: у пекарни с налогом счёт без налога (одна строка без ставки) — «Счёт-фактура без НДС»
function _expRowTypeLabel(it) {
    if (it.doc_type === 'receipt') return t('exp_type_receipt');
    if (expTaxMode() !== 'recover') return t('exp_type_invoice');
    const ls = it.lines || [];
    const plain = !it.reverse_charge && ls.length > 0 && ls.every(l => l.rate == null && _expC(l.vat_amount) === 0);
    return plain ? _expTx('exp_kind_novat') : t('exp_type_invoice_vat');
}
function _expTypeLabel(type) {
    if (type === 'receipt') return t('exp_type_receipt');
    return t(expTaxMode() === 'recover' ? 'exp_type_invoice_vat' : 'exp_type_invoice');
}

const _EXP_ICONS = {
    clip: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.5l-8.5 8.5a5.5 5.5 0 01-7.8-7.8l9-9a3.7 3.7 0 015.2 5.2l-9 9a1.8 1.8 0 01-2.6-2.6l8.3-8.3"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7a1 1 0 0 1 .7.3l7.6 7.6a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0L3.8 12.9a1 1 0 0 1-.3-.7z"/><circle cx="8.2" cy="8.2" r="1.3"/></svg>',
    cust: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .7 3.5 2.4 3.5 5.5"/></svg>',
    arch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="4.5" rx="1.2"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4"/></svg>',
    sort: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h11M4 12h8M4 17h5M18 6v12M15 15l3 3 3-3"/></svg>',
    exp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8l5-5 5 5M7 16l5 5 5-5"/></svg>',
    col: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l5 5 5-5M7 20l5-5 5 5"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18.5" cy="12" r="1.8"/></svg>'
};

function expRenderList() {
    const box = document.getElementById('docs2ExpListBody');
    document.getElementById('docs2ExpRange')?.classList.toggle('hidden', _expPeriod !== 'range');
    const tiles = document.getElementById('docs2ExpTiles');
    const bar = document.getElementById('docs2ExpBar');
    const tot = document.getElementById('docs2ExpTotals');
    const allOpen = _expGroups().length > 0 && _expGroups().every(g => _expOpen.has(g.key));
    if (bar) {
        const btn = (cls, on, click, title, icon) => `<button type="button" class="view-toggle-btn${on ? ' active' : ''}" ${click ? `onclick="${click}"` : ''} title="${_expEsc(title)}">${icon}</button>`;
        bar.innerHTML = `<div class="view-toggle-pill">
            ${btn('', _expPeriod === 'range', 'expToggleRange()', t('exp_p_range'), _EXP_ICONS.cal)}
            ${btn('', !!_expFilterCat, "toggleFilterDropdown('docs2ExpDdCat')", t('exp_f_category'), _EXP_ICONS.tag)}
            ${btn('', !!_expFilterSup, "toggleFilterDropdown('docs2ExpDdSup')", t('exp_f_supplier'), _EXP_ICONS.cust)}
            ${btn('', _expShowArch, 'expListToggleArchive()', t(_expShowArch ? 'exp_sup_archive_hide' : 'exp_list_arch_show'), _EXP_ICONS.arch)}</div>
            <div class="view-toggle-pill">
            ${btn('', allOpen, 'expToggleAll()', t(allOpen ? 'docs2_collapse' : 'docs2_expand'), allOpen ? _EXP_ICONS.col : _EXP_ICONS.exp)}
            ${btn('', _expSort !== 'sum', "toggleFilterDropdown('docs2ExpDdSort')", t('exp_sort_title'), _EXP_ICONS.sort)}</div>`;
    }
    document.getElementById('expFab')?.classList.toggle('hidden', _expShowArch || _expListErr);
    if (!_expListLoaded) { if (box) box.innerHTML = ''; if (tiles) tiles.innerHTML = ''; if (tot) tot.innerHTML = ''; return; }
    if (tiles) {
        const ym = _expMonth || _expCurMonth();
        const tile = (mode) => {
            const b = expBoundsFor(mode);
            let n = 0, sm = 0;
            _expAll.forEach(it => { if (_expPass(it) && _expIn(it, b)) { n++; sm += expItemCents(it); } });
            const sTxt = formatMoney(sm / 100);
            const on = _expPeriod === mode;
            // подпись плитки — сам период; у активной по бокам стрелки (листают на месяц, квартал или год)
            const lab = mode === 'month' ? _expMonthShort(ym) : mode === 'year' ? ym.slice(0, 4)
                : t('exp_p_quarter_lbl').replace('{q}', String(Math.floor((+ym.slice(5, 7) - 1) / 3) + 1)).replace('{y}', ym.slice(0, 4));
            const ar = (d, ch) => `<span class="expar" role="button" aria-label="${ch}" onclick="event.stopPropagation(); expMonthShift(${d})">${ch}</span>`;
            const head = on ? `<small style="display:flex; align-items:center; justify-content:space-between; white-space:nowrap;">${ar(-1, '&lsaquo;')}<span style="overflow:hidden; text-overflow:ellipsis;">${_expEsc(lab)}</span>${ar(1, '&rsaquo;')}</small>`
                : `<small style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${_expEsc(lab)}</small>`;
            return `<div id="expPer${mode}" role="button" tabindex="0" class="d2chip${on ? ' on' : ''}" onclick="expSetPeriod('${mode}')">${head}<div class="exl"><i>${n}</i><strong>${_expEsc(sTxt)}</strong></div></div>`;
        };
        tiles.innerHTML = tile('month') + tile('quarter') + tile('year');
        _expFitTiles();
    }
    if (tot) {
        let ded = 0;
        _expItems.forEach(it => { if (it.vat_deduct) (it.lines || []).forEach(l => { ded += _expC(l.vat_amount); }); });
        const dedTxt = (expTaxMode() === 'recover' && _expItems.length) ? `<span style="font-size:12.5px; color:#6b675d;">${_expEsc(_expTx('exp_tag_deduct'))}: <b>${_expEsc(formatMoney(ded / 100))}</b></span>` : '<span></span>';
        tot.innerHTML = (_expShowArch || _expListErr) ? '' : `<div style="display:flex; justify-content:space-between; align-items:center; margin:-4px 2px 8px;"><button type="button" class="pill-btn-secondary" style="padding:5px 12px; font-size:12.5px;" onclick="openExpTotals()">${_expEsc(t('exp_t_btn'))} &rsaquo;</button>${dedTxt}</div>`;
        if (tot.innerHTML && _expItems.length) {
            const lg = (typeof _rpPdfLang === 'function') ? _rpPdfLang().toUpperCase() : '';
            tot.innerHTML += `<div style="display:flex; align-items:center; gap:8px; margin:0 0 10px;">
                <button type="button" class="d2btn" style="flex:1;" onclick="expRepPdf()">${_expEsc(t('exp_rep_btn'))}</button>
                ${lg ? `<button type="button" class="lang-pick-btn" style="min-height:30px; padding:0 12px;" onclick="expRepOpenLangPicker()" title="${_expEsc(t('rp_pdf_lang'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path stroke-linecap="round" d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg><span>${_expEsc(lg)}</span></button>` : ''}</div>`;
        }
    }
    if (!box) return;
    if (_expListErr) { box.innerHTML = `<p style="font-size:13px; color:#a3493d; margin:24px 0; text-align:center;">${_expEsc(t('exp_list_load_error'))}</p>`; return; }
    if (!_expItems.length) {
        box.innerHTML = `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${_expEsc(t(_expShowArch ? 'exp_list_empty_arch' : 'exp_list_empty'))}</p>`;
        return;
    }
    const row = it => {
        const cat = _expCatName(it.category_id) || '\u2014';
        const vatSum = (it.lines || []).reduce((s, l) => s + _expC(l.vat_amount), 0);
        const tags = ['EXP-' + it.internal_number, _expRowTypeLabel(it)];
        if (it.reverse_charge) tags.push(t('exp_tag_reverse'));
        else if (it.vat_deduct && vatSum > 0) tags.push(_expTx('exp_tag_deduct'));
        const dn = [formatDateDM(it.doc_date, false), it.supplier_doc_number].filter(x => x).join(' \u00b7 ');
        return `<div class="d2o" onclick="openExpForm(${Number(it.id)})"><div class="l">
            <div class="a">${_expEsc(cat)}</div><div class="b">${_expEsc(dn)}</div><div class="c">${_expEsc(tags.join(' \u00b7 '))}</div></div>
            <div class="r">${it.fileCount ? `<span class="expclip" title="${_expEsc(t('exp_file_title'))}">${_EXP_ICONS.clip}${it.fileCount}</span>` : ''}<b>${_expEsc(formatMoney(expItemCents(it) / 100))}</b></div></div>`;
    };
    box.innerHTML = _expGroups().map(g => {
        const open = _expOpen.has(g.key);
        return `<div class="d2g"><div class="d2gh" data-k="${_expEsc(g.key)}" onclick="expGroupToggle(this.getAttribute('data-k'))">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${_expEsc(g.name)}</b><small>${g.items.length} ${_expEsc(nWord(g.items.length, 'word_expenses'))}</small></div>
            <span class="sm">${_expEsc(formatMoney(g.sumC / 100))}</span></div>${open ? g.items.map(row).join('') : ''}</div>`;
    }).join('');
}

// ---------- Форма: открытие ----------
function _expFillSupplierSelect(selected) {
    const sel = document.getElementById('expFSupplier');
    if (!sel) return;
    const emptyKey = _expFormType === 'receipt' ? 'exp_f_none' : 'exp_f_pick';
    const act = _expSuppliers.filter(s => !s.archived_at).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    let html = `<option value="">${_expEsc(t(emptyKey))}</option>` + act.map(s => `<option value="${Number(s.id)}">${_expEsc(s.name)}</option>`).join('');
    const cur = selected != null ? _expSuppliers.find(s => s.id === selected) : null;
    if (cur && cur.archived_at) html += `<option value="${Number(cur.id)}">${_expEsc(t('exp_sup_cat_arch').replace('{name}', cur.name))}</option>`;
    sel.innerHTML = html;
    sel.value = (selected != null && _expSuppliers.some(s => s.id === selected)) ? String(selected) : '';
    if (sel.id === 'expFSupplier') _expSyncPick('expFSupplier');
}
function _expFillCategorySelect(selected) {
    const sel = document.getElementById('expFCategory');
    if (!sel) return;
    const cur = selected != null ? _expCats.find(c => c.id === selected) : null;
    let html = `<option value="">${_expEsc(t('exp_f_pick'))}</option>` + _expCatSorted(false).map(c => `<option value="${Number(c.id)}">${_expEsc(c.name)}</option>`).join('');
    if (cur && cur.archived_at) html += `<option value="${Number(cur.id)}">${_expEsc(t('exp_sup_cat_arch').replace('{name}', cur.name))}</option>`;
    sel.innerHTML = html;
    sel.value = (selected != null && _expCats.some(c => c.id === selected)) ? String(selected) : '';
    _expSyncPick('expFCategory');
}
function _expFillRateList() {
    const dl = document.getElementById('expRateList');
    if (!dl) return;
    const vals = [];
    const d = _expDefaultRate();
    if (d) vals.push(d);
    vals.push('0');
    dl.innerHTML = vals.filter((v, i) => vals.indexOf(v) === i).map(v => `<option value="${_expEsc(v)}"></option>`).join('');
}

function _expCatMode(catId) {
    const c = _expCats.find(x => x.id === catId);
    return c ? _expCatModeOf(c) : 'deduct';
}

function _expPayerOnDate(iso) {
    try {
        if (typeof currentOrgProtected !== 'undefined' && currentOrgProtected) return true;
        const from = (typeof currentOrgVatPayerFrom !== 'undefined' && currentOrgVatPayerFrom) ? String(currentOrgVatPayerFrom).slice(0, 10) : '';
        return !(from && iso && iso < from);
    } catch (e) { return true; }
}

function _expDefaultDeduct() {
    if (expTaxMode() !== 'recover') return false;
    if (_expFormType === 'receipt' && !_expRcptLines) return false;
    if (_expFormType === 'invoice' && _expPlainInv) return false;
    const catId = Number(_expV('expFCategory')) || null;
    if (_expCatMode(catId) !== 'deduct') return false;
    return _expPayerOnDate(_expV('expFDocDate'));
}

function _expUsesLines() {
    if (_expForceLines) return true;
    if (expTaxMode() !== 'recover') return false;
    if (_expFormType === 'invoice') return !_expPlainInv;
    return _expRcptLines;
}

function openExpForm(id, kind) {
    if (!expAllowed()) return;
    const it = (id == null) ? null : _expItems.find(x => x.id === id);
    if (id != null && !it) { showInfo(t('exp_f_load_error')); return; }
    if (!it && !_expCats.some(c => !c.archived_at)) { showInfo(t('exp_need_cats')); return; }
    _expFormId = it ? it.id : null;
    _expFormNumber = it ? it.internal_number : null;
    _expFormType = it ? it.doc_type : (kind === 'receipt' ? 'receipt' : 'invoice');
    if (it) {
        const ls0 = it.lines || [];
        _expPlainInv = it.doc_type === 'invoice' && !it.reverse_charge && ls0.length > 0 && ls0.every(l => l.rate == null && _expC(l.vat_amount) === 0);
    } else _expPlainInv = (kind || (expTaxMode() === 'recover' ? 'vat' : 'plain')) === 'plain';
    _expCatTouched = !!it;
    _expDeductTouched = !!it;
    _expLastNewSup = null;
    _expForceLines = false;
    _expRcptLines = false;
    _expLoadedLineIds = it ? (it.lines || []).map(l => l.id) : [];
    _expFormArchived = !!(it && it.archived_at);
    _expCheckOpen = !!(it && it.doc_type === 'invoice' && it.doc_total != null);
    _expFilesReset();
    _expFillRateList();
    _expFillSupplierSelect(it ? it.supplier_id : null);
    _expFillCategorySelect(it ? it.category_id : null);
    const today = getLocalDateStr(0);
    calSetFieldValue('expFDocDate', 'expFDocDateLabel', it ? it.doc_date : today);
    calSetFieldValue('expFPurchDate', 'expFPurchDateLabel', it ? (it.purchase_date || '') : '');
    _expSet('expFDocNum', it && it.supplier_doc_number);
    _expSet('expFNote', it && it.note);
    _expSet('expFDocTotal', it && it.doc_total != null ? Number(it.doc_total).toFixed(2) : '');
    const mode = expTaxMode();
    if (it) {
        const lines = it.lines || [];
        const taxed = lines.some(l => Number(l.vat_amount) > 0 || l.rate != null);
        if (mode !== 'recover' && taxed) _expForceLines = true;
        if (it.doc_type === 'receipt' && taxed) _expRcptLines = true;
        const sumC = lines.reduce((s, l) => s + _expC(l.net_amount) + _expC(l.vat_amount), 0);
        _expSet('expFAmount', _expFix2(it.reverse_charge ? lines.reduce((s, l) => s + _expC(l.net_amount), 0) : sumC));
        _expFormLines = lines.length ? lines.map(l => ({
            rate: l.rate == null ? '' : String(Number(l.rate)), net: Number(l.net_amount).toFixed(2), vat: Number(l.vat_amount).toFixed(2),
            // налог, введённый вручную (не равен «сумма × ставка»), при правке суммы не пересчитывается
            vatTouched: _expC(l.vat_amount) !== _expC(Number(l.net_amount) * Number(l.rate == null ? 0 : l.rate) / 100)
        })) : [_expNewLine()];
        _expDeduct = !!it.vat_deduct;
    } else {
        _expSet('expFAmount', '');
        _expFormLines = [_expNewLine()];
        _expDeduct = _expDefaultDeduct();
    }
    _expFormDirty = false;
    _expFormSaving = false;
    const title = document.getElementById('expFTitle');
    if (title) title.textContent = it ? 'EXP-' + it.internal_number : t('exp_f_title_new');
    document.getElementById('expFArchiveBtn')?.classList.toggle('hidden', !it || !!it.archived_at);
    document.getElementById('expFRestoreBtn')?.classList.toggle('hidden', !it || !it.archived_at);
    expFormRender();
    expFilesRender();
    if (it) _expFilesLoad(it.id);
    openAppPage('docs2ExpFormPage');
}

function _expNewLine() { return { rate: _expDefaultRate(), net: '', vat: '', vatTouched: false }; }

// ---------- Выбор контрагента и категории списком в стиле фильтров (v1092) ----------
// Значение по-прежнему живёт в скрытом <select>: вся логика формы читает его, здесь только вид.
const _EXP_PICK = { expFSupplier: 'expFSupDd', expFCategory: 'expFCatDd' };
function _expSyncPick(selId) {
    const sel = document.getElementById(selId), lbl = document.getElementById(selId + 'Label');
    if (!sel || !lbl || !sel.options) return;
    const o = sel.options[sel.selectedIndex];
    lbl.textContent = o ? o.textContent : '';
}
function expPickOpen(selId) {
    const sel = document.getElementById(selId), dd = document.getElementById(_EXP_PICK[selId]);
    if (!sel || !dd) return;
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    let html = Array.from(sel.options).map(o => `<div class="status-option${o.value === sel.value ? ' selected' : ''}" data-v="${_expEsc(o.value)}" onclick="expPickSet('${selId}', this.getAttribute('data-v'))"><span>${_expEsc(o.textContent)}</span>${CHK}</div>`).join('');
    if (selId === 'expFSupplier') html += `<div class="status-option" style="color:#4f6349;" onclick="closeAllFilterDropdowns(); expFNewSupplier()"><span>${_expEsc(t('exp_f_supplier_new'))}</span></div>`;
    dd.innerHTML = html;
    toggleFilterDropdown(_EXP_PICK[selId], document.getElementById(selId + 'Btn'));
}
function expPickSet(selId, v) {
    const sel = document.getElementById(selId);
    closeAllFilterDropdowns();
    if (!sel || sel.value === v) return;
    sel.value = v;
    _expSyncPick(selId);
    if (selId === 'expFSupplier') expFSupplierChanged(); else expFCategoryChanged();
}
// Список висит поверх страницы: при прокрутке и изменении высоты экрана (ушла клавиатура) идёт за своей кнопкой
function _expPickFollow() {
    Object.keys(_EXP_PICK).forEach(selId => {
        const dd = document.getElementById(_EXP_PICK[selId]), btn = document.getElementById(selId + 'Btn');
        if (dd && btn && !dd.classList.contains('hidden')) positionPortalDropdown(dd, btn);
    });
}
if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('scroll', e => { if (!(e.target && e.target.classList && e.target.classList.contains('filter-dropdown'))) _expPickFollow(); }, { capture: true, passive: true });
    window.addEventListener('resize', _expPickFollow);
}

// ---------- Плитки периода: число слева, сумма справа; крупная сумма уменьшается, пока не поместится (v1092) ----------
function _expFitTiles() {
    const box = document.getElementById('docs2ExpTiles');
    if (!box || !box.querySelectorAll) return;
    box.querySelectorAll('.exl').forEach(line => {
        const n = line.querySelector('i'), s = line.querySelector('strong');
        if (!n || !s || !line.clientWidth) return;
        n.style.fontSize = ''; s.style.fontSize = '';
        for (let f = 18; f > 11 && line.scrollWidth > line.clientWidth; ) {
            f -= 0.5;
            s.style.fontSize = f + 'px';
            if (f < 15) n.style.fontSize = '16px';
        }
    });
}

// ---------- Форма: отрисовка ----------
function _expSel(id) { return Number(_expV(id)) || null; }
function _expSupplierIsForeign() {
    const s = _expSuppliers.find(x => x.id === _expSel('expFSupplier'));
    return !!(s && s.is_foreign);
}
function _expIsReverse() { return expTaxMode() === 'recover' && _expFormType === 'invoice' && !_expPlainInv && _expSupplierIsForeign(); }

function expFormRender() {
    const mode = expTaxMode();
    const usesLines = _expUsesLines();
    const inv = _expFormType === 'invoice';
    const kindEl = document.getElementById('expFKind');
    if (kindEl) kindEl.textContent = _expKindName(_expCurKind());
    const fh = document.getElementById('expFForeignHint');
    if (fh) {
        const show = mode === 'recover' && inv && _expPlainInv && _expSupplierIsForeign();
        fh.classList.toggle('hidden', !show);
        fh.textContent = show ? _expTx('exp_f_foreign_hint') : '';
    }
    const supLbl = document.getElementById('expFSupLabel');
    if (supLbl) supLbl.textContent = t(inv ? 'exp_f_supplier' : 'exp_f_supplier_opt');
    const dd = document.getElementById('expFDocDateLbl');
    if (dd) dd.textContent = t(inv ? 'exp_f_docdate' : 'exp_f_docdate_receipt');
    const dn = document.getElementById('expFDocNumLbl');
    if (dn) dn.textContent = t(inv ? 'exp_f_docnum' : 'exp_f_docnum_receipt');
    document.getElementById('expFPurchWrap')?.classList.toggle('hidden', !inv);
    document.getElementById('expFLinesWrap')?.classList.toggle('hidden', !usesLines);
    document.getElementById('expFAmountWrap')?.classList.toggle('hidden', usesLines);
    document.getElementById('expFRcptVatBtn')?.classList.toggle('hidden', !(mode === 'recover' && !inv && !_expRcptLines));
    document.getElementById('expFTotalsWrap')?.classList.toggle('hidden', !(usesLines && inv));
    document.getElementById('expFDeductWrap')?.classList.toggle('hidden', !(mode === 'recover') || (inv && _expPlainInv));
    const rcptBtn = document.getElementById('expFRcptVatBtn');
    if (rcptBtn) rcptBtn.textContent = _expTx('exp_f_rcpt_vat');
    const sl = document.getElementById('expFSumLbl');
    if (sl) sl.textContent = _expTx(_expIsReverse() ? 'exp_f_total_rev' : 'exp_f_total_all');
    document.getElementById('expFCheckWrap')?.classList.toggle('hidden', !_expCheckOpen);
    document.getElementById('expFCheckBtn')?.classList.toggle('hidden', _expCheckOpen);
    const cb2 = document.getElementById('expFCheckBtn'); if (cb2) cb2.textContent = t('exp_f_check_btn');
    const lt = document.getElementById('expFLinesLbl');
    if (lt) lt.textContent = _expTx('exp_f_lines');
    const hn = document.getElementById('expFHdrNet'); if (hn) hn.textContent = _expTx('exp_f_net');
    const hv = document.getElementById('expFHdrVat'); if (hv) hv.textContent = expTaxWord();
    const dl = document.getElementById('expFDeductLbl'); if (dl) dl.textContent = _expTx('exp_tag_deduct');
    const dh = document.getElementById('expFDeductHint'); if (dh) dh.textContent = _expTx('exp_f_deduct_hint');
    const cb = document.getElementById('expFDeduct'); if (cb) cb.checked = !!_expDeduct;
    const rev = document.getElementById('expFReverseInfo');
    if (rev) { rev.classList.toggle('hidden', !_expIsReverse()); rev.textContent = _expTx('exp_f_reverse_info'); }
    const nh = document.getElementById('expFNumberHint');
    if (nh) { nh.classList.toggle('hidden', !!_expFormId); nh.textContent = t('exp_f_number_hint'); }
    _expFillSupplierSelectKeep();
    expRenderLines();
    expUpdateTotals();
}

function _expFillSupplierSelectKeep() {
    const sel = document.getElementById('expFSupplier');
    if (!sel || !sel.options || !sel.options.length) return;
    // меняется только подпись «пустого» пункта (чек: «Не указан», счёт: «Выберите»)
    const first = sel.options[0];
    if (first && first.value === '') first.textContent = t(_expFormType === 'receipt' ? 'exp_f_none' : 'exp_f_pick');
    _expSyncPick('expFSupplier');
}

function expRenderLines() {
    const box = document.getElementById('expFLines');
    if (!box) return;
    const many = _expFormLines.length > 1;
    box.innerHTML = _expFormLines.map((l, i) => `<div style="display:grid; grid-template-columns:54px minmax(0,1fr) minmax(0,1fr) ${many ? '26px' : ''}; gap:4px; margin-bottom:4px; align-items:center;">
        <input id="expLRate${i}" type="text" inputmode="decimal" list="expRateList" autocomplete="off" placeholder="\u2014" value="${_expEsc(l.rate)}" oninput="expLineEdit(${i},'rate',this.value)" class="border p-0.5 rounded-xl table-text" style="width:100%;">
        <input id="expLNet${i}" type="text" inputmode="decimal" autocomplete="off" value="${_expEsc(l.net)}" oninput="expLineEdit(${i},'net',this.value)" class="border p-0.5 rounded-xl table-text" style="width:100%;">
        <input id="expLVat${i}" type="text" inputmode="decimal" autocomplete="off" value="${_expEsc(l.vat)}" oninput="expLineEdit(${i},'vat',this.value)" class="border p-0.5 rounded-xl table-text" style="width:100%;">
        ${many ? `<button type="button" onclick="expLineRemove(${i})" aria-label="\u00d7" style="font-size:18px; color:#a3493d; line-height:1;">\u00d7</button>` : ''}
    </div>`).join('');
}

function expLineEdit(i, field, v) {
    const l = _expFormLines[i];
    if (!l) return;
    l[field] = String(v);
    if (field === 'vat') l.vatTouched = true;
    if (field !== 'vat' && !l.vatTouched) {
        const n = expNum(l.net), r = expNum(l.rate);
        l.vat = isNaN(n) ? '' : _expFix2(isNaN(r) ? 0 : _expC(n * r / 100));
        const el = document.getElementById('expLVat' + i);
        if (el) el.value = l.vat;
    }
    _expFormDirty = true;
    expUpdateTotals();
}
function expLineAdd() { _expFormLines.push(_expNewLine()); _expFormDirty = true; expRenderLines(); expUpdateTotals(); }
function expLineRemove(i) { if (_expFormLines.length > 1) { _expFormLines.splice(i, 1); _expFormDirty = true; expRenderLines(); expUpdateTotals(); } }

// Суммы по строкам (в центах): { net, vat, expected } — expected сравнивается с «Итого по документу»
function expLinesSums() {
    let net = 0, vat = 0;
    _expFormLines.forEach(l => {
        const n = expNum(l.net), v = expNum(l.vat);
        if (!isNaN(n)) net += _expC(n);
        if (!isNaN(v)) vat += _expC(v);
    });
    return { net, vat, expected: net + (_expIsReverse() ? 0 : vat) };
}

function expUpdateTotals() {
    const s = expLinesSums();
    const sumEl = document.getElementById('expFSumLines');
    if (sumEl) sumEl.textContent = formatMoney(s.expected / 100);
    const m = document.getElementById('expFMatch');
    if (!m) return;
    const docRaw = _expV('expFDocTotal');
    const doc = expNum(docRaw);
    if (docRaw === '' || isNaN(doc)) { m.classList.add('hidden'); m.textContent = ''; return; }
    const diff = _expC(doc) - s.expected;
    m.classList.remove('hidden');
    if (diff === 0) { m.textContent = t('exp_f_match_ok'); m.style.color = '#4f6349'; }
    else { m.textContent = t('exp_f_match_diff').replace('{d}', formatMoney(diff / 100)); m.style.color = '#a3493d'; }
}

// ---------- Форма: события ----------
function expFDirty() { _expFormDirty = true; }
function expFCheckOpen() {
    _expCheckOpen = true;
    expFormRender();
    document.getElementById('expFDocTotal')?.focus();
}

function expFSupplierChanged() {
    _expFormDirty = true;
    const s = _expSuppliers.find(x => x.id === _expSel('expFSupplier'));
    if (s && s.default_category_id && !_expCatTouched) {
        const c = _expCats.find(x => x.id === s.default_category_id);
        if (c && !c.archived_at) _expFillCategorySelect(c.id);
    }
    if (!_expDeductTouched) _expDeduct = _expDefaultDeduct();
    expFormRender();
}
function expFCategoryChanged() {
    _expFormDirty = true;
    _expCatTouched = true;
    if (!_expDeductTouched) _expDeduct = _expDefaultDeduct();
    expFormRender();
}
function expFDeductChanged(on) { _expFormDirty = true; _expDeductTouched = true; _expDeduct = !!on; }
function expFDateChanged() { _expFormDirty = true; if (!_expDeductTouched) { _expDeduct = _expDefaultDeduct(); expFormRender(); } }
function expFRcptVat() {
    _expRcptLines = true;
    _expFormDirty = true;
    const a = expNum(_expV('expFAmount'));
    if (_expFormLines.length === 1 && !_expFormLines[0].net && !isNaN(a)) _expFormLines[0].net = a.toFixed(2);
    _expFormLines.forEach(l => { l.vatTouched = false; });
    if (_expFormLines[0] && !_expFormLines[0].vat) { const n = expNum(_expFormLines[0].net), r = expNum(_expFormLines[0].rate); if (!isNaN(n)) _expFormLines[0].vat = _expFix2(isNaN(r) ? 0 : _expC(n * r / 100)); }
    if (!_expDeductTouched) _expDeduct = _expDefaultDeduct();
    expFormRender();
}
function expFNewSupplier() { _expLastNewSup = null; openExpSupplier(null); }

// После возврата из карточки нового контрагента: выбираем его
(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpFormPage = () => {
    if (_expLastNewSup != null) {
        const id = _expLastNewSup;
        _expLastNewSup = null;
        _expFillSupplierSelect(id);
        expFSupplierChanged();
    }
};
(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpListPage = () => { if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns(); _expFillFilters(); expRenderList(); };

// ---------- Форма: сбор и проверка ----------
// Возвращает { error } или { row, lines, diff } (diff — разница с «Итого по документу» в центах, null если итог не введён)
function expFormCollect() {
    const mode = expTaxMode();
    const inv = _expFormType === 'invoice';
    const catId = _expSel('expFCategory');
    const supId = _expSel('expFSupplier');
    const docDate = _expV('expFDocDate');
    if (!catId) return { error: t('exp_err_category') };
    if (inv && !supId) return { error: t('exp_err_supplier') };
    if (!docDate) return { error: t('exp_err_date') };
    const usesLines = _expUsesLines();
    const reverse = _expIsReverse();
    let lines = [];
    let diff = null;
    if (usesLines) {
        for (const l of _expFormLines) {
            const n = expNum(l.net);
            if (isNaN(n) || _expC(n) <= 0) return { error: t('exp_err_amount') };
            const rateBlank = String(l.rate).trim() === '';
            let r = null;
            if (!rateBlank) { r = expNum(l.rate); if (isNaN(r) || r > 100) return { error: t('exp_err_rate') }; }
            let v = expNum(l.vat);
            if (String(l.vat).trim() === '' && rateBlank) v = 0;
            if (isNaN(v)) return { error: t('exp_err_vat') };
            lines.push({ rate: r, net_amount: _expC(n) / 100, vat_amount: _expC(v) / 100 });
        }
    } else {
        const a = expNum(_expV('expFAmount'));
        if (isNaN(a) || _expC(a) <= 0) return { error: t('exp_err_amount') };
        lines = [{ rate: null, net_amount: _expC(a) / 100, vat_amount: 0 }];
    }
    let netC = 0, vatC = 0;
    lines.forEach(l => { netC += _expC(l.net_amount); vatC += _expC(l.vat_amount); });
    const expected = netC + (reverse ? 0 : vatC);
    let docTotal;
    if (usesLines && inv) {
        const raw = _expCheckOpen ? _expV('expFDocTotal') : '';
        if (raw === '') docTotal = null;
        else {
            const d = expNum(raw);
            if (isNaN(d)) return { error: t('exp_err_amount') };
            docTotal = _expC(d) / 100;
            diff = _expC(d) - expected;
        }
    } else docTotal = expected / 100;
    const row = {
        doc_type: _expFormType,
        supplier_id: supId,
        category_id: catId,
        supplier_doc_number: _expV('expFDocNum') || null,
        doc_date: docDate,
        purchase_date: inv ? (_expV('expFPurchDate') || null) : null,
        doc_total: docTotal,
        vat_deduct: (mode === 'recover' && !(inv && _expPlainInv)) ? !!_expDeduct : false,
        reverse_charge: reverse,
        note: _expV('expFNote') || null
    };
    return { row, lines, diff };
}

// ---------- Форма: сохранение ----------
async function expFormSave() {
    if (_expFormSaving) return;
    const res = expFormCollect();
    if (res.error) { showInfo(res.error); return; }
    if (res.diff !== null && res.diff !== 0) {
        if (!(await showConfirm(t('exp_confirm_diff').replace('{d}', formatMoney(Math.abs(res.diff) / 100))))) return;
    }
    _expFormSaving = true;
    showLoading();
    try {
        if (_expFormId == null) {
            if (!_expFormNumber) {
                const { data: num, error: nErr } = await db.rpc('get_next_doc_number', { p_org_id: currentOrgId, p_doc_type: 'expense' });
                if (nErr) throw nErr;
                _expFormNumber = String(num);
            }
            const { data: ins, error: iErr } = await db.from('expenses').insert({ org_id: currentOrgId, internal_number: _expFormNumber, ...res.row }).select().single();
            if (iErr) throw iErr;
            _expFormId = ins.id;      // дальше — как правка: повтор после сбоя строк не создаст второй расход
            _expLoadedLineIds = [];
            const title = document.getElementById('expFTitle');
            if (title) title.textContent = 'EXP-' + _expFormNumber;
            document.getElementById('expFNumberHint')?.classList.add('hidden');
        } else {
            await updateChecked(db.from('expenses').update(res.row).eq('id', _expFormId).eq('org_id', currentOrgId));
        }
        const linesPayload = res.lines.map((l, i) => ({ org_id: currentOrgId, expense_id: _expFormId, rate: l.rate, net_amount: l.net_amount, vat_amount: l.vat_amount, sort_order: i }));
        const { data: newLines, error: lErr } = await db.from('expense_lines').insert(linesPayload).select();
        if (lErr) throw lErr;
        if (_expLoadedLineIds.length) {
            const { error: dErr } = await db.from('expense_lines').delete().in('id', _expLoadedLineIds).eq('org_id', currentOrgId);
            if (dErr) throw dErr;
        }
        _expLoadedLineIds = (newLines || []).map(l => l.id);
        const fr = await _expFilesApply();
        _expFormDirty = fr.failed > 0;
        showAutosaveToast();
        // месяц списка — месяц даты документа, чтобы сохранённый расход был виден
        _expMonth = res.row.doc_date.slice(0, 7);
        _expPeriod = 'month'; _expFilterCat = null; _expFilterSup = null; _expOpen.add(_expGroupKey(res.row.supplier_id)); _expLoadedBounds = null; _expTile = null; _expFillFilters();
        if (fr.failed > 0) { expFilesRender(); showInfo(t('exp_file_upload_failed')); return; }   // расход сохранён, остаёмся в форме: файл можно отправить заново
        await closeAppPage(true);
        _expLoadedBounds = null; _expTile = null;
        await _expSync();
    } catch (e) { showDbError(e, t('error_save_check_connection')); }
    finally { hideLoading(); _expFormSaving = false; }
}

async function _expFormSetArchived(archived) {
    if (_expFormId == null) return;
    if (archived && !(await showConfirm(t('exp_archive_ask').replace('{num}', 'EXP-' + _expFormNumber)))) return;
    const stamp = archived ? new Date().toISOString() : null;
    showLoading();
    try {
        await updateChecked(db.from('expenses').update({ archived_at: stamp }).eq('id', _expFormId).eq('org_id', currentOrgId));
        _expFormDirty = false;
        await closeAppPage(true);
        _expLoadedBounds = null; _expTile = null;
        await _expSync();
    } catch (e) { showDbError(e, t('exp_sup_archive_error')); }
    finally { hideLoading(); }
}
function expFormArchive() { return _expFormSetArchived(true); }
function expFormRestore() { return _expFormSetArchived(false); }

const _expFormLeave = async () => {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    if (!_expFormDirty) return true;
    return !!(await showConfirm(t('exp_sup_discard')));
};
_expFormLeave.needed = () => _expFormDirty;
(window._appPageCanLeave = window._appPageCanLeave || {}).docs2ExpFormPage = _expFormLeave;

// ==================== Файлы документа (этап 5, v1087) ====================
// Фото или PDF — необязательная опция для удобства; хранение бумажных оригиналов остаётся на пользователе.
// До 3 файлов на расход (триггер в базе), закрытый бакет expense-docs: путь <org_id>/<expense_id>/<время-№>.<jpg|pdf>.
// Фото сжимается в браузере до ~300 КБ (JPEG), PDF грузится как есть, не больше 2 МБ (лимит бакета).
// Выбор не пишет в базу: файлы грузятся при «Сохранить» после самого расхода; удаление тоже применяется при «Сохранить».
const EXP_FILE_MAX = 3;
const EXP_FILE_PDF_LIMIT = 2 * 1024 * 1024;
const EXP_IMG_TARGET = 300 * 1024;
const EXP_IMG_SIDE = 1800;

function _expFilesReset() {
    _expFormPend.forEach(f => { try { URL.revokeObjectURL(f.url); } catch (e) { /* не важно */ } });
    _expFormFiles = []; _expFormPend = []; _expFormFilesDel = [];
    _expFilesSeq++;
}
function _expFilesShown() { return _expFormFiles.filter(f => !_expFormFilesDel.includes(f.id)); }
function _expFilesCount() { return _expFilesShown().length + _expFormPend.length; }
function _expKb(n) { return Math.max(1, Math.round((Number(n) || 0) / 1024)) + ' ' + t('exp_file_kb'); }
function _expFileExt(mime) { return mime === 'application/pdf' ? 'pdf' : 'jpg'; }

async function _expFilesLoad(expenseId) {
    const seq = ++_expFilesSeq;
    try {
        const { data, error } = await db.from('expense_files').select('*').eq('expense_id', expenseId).eq('org_id', currentOrgId).order('id');
        if (error) throw error;
        if (seq !== _expFilesSeq) return;
        _expFormFiles = (data || []).map(f => ({ id: f.id, path: f.storage_path, name: f.file_name || '', mime: f.mime_type || '', size: f.size_bytes || 0 }));
        expFilesRender();
    } catch (e) {
        console.error('Расходы: не удалось загрузить файлы', e);
        if (seq === _expFilesSeq) showInfo(t('exp_file_load_error'));
    }
}

function expFilesRender() {
    const box = document.getElementById('expFFiles');
    const add = document.getElementById('expFFileAdd');
    if (add) add.classList.toggle('hidden', _expFormArchived || _expFilesCount() >= EXP_FILE_MAX);
    if (!box) return;
    const rm = (kind, i) => _expFormArchived ? '' : `<button type="button" onclick="expFileRemove('${kind}', ${i})" aria-label="x" style="font-size:20px; line-height:1; color:#a3493d; padding:2px 8px;">&times;</button>`;
    const act = (kind, i, fn, key) => `<button type="button" onclick="${fn}('${kind}', ${i})" style="font-size:13px; color:#4f6349; padding:2px 0;">${_expEsc(t(key))}</button>`;
    const row = (kind, i, f) => {
        const pdf = f.mime === 'application/pdf';
        const thumb = (!pdf && f.url) ? `<img src="${f.url}" alt="" style="width:38px; height:38px; object-fit:cover; border-radius:8px;">`
            : `<span style="width:38px; height:38px; border-radius:8px; background:#eceae2; color:#6b675d; font-size:11px; font-weight:700; display:flex; align-items:center; justify-content:center;">${pdf ? 'PDF' : 'JPG'}</span>`;
        return `<div class="expfile" style="display:flex; align-items:center; gap:8px; margin:4px 0;">${thumb}
            <div style="min-width:0; flex:1;"><div style="font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${_expEsc(f.name || '—')}</div>
            <div style="font-size:12px; color:#9a9488;">${_expEsc(_expKb(f.size))}</div>
            <div style="display:flex; flex-wrap:wrap; gap:2px 14px; margin-top:2px;">${act(kind, i, 'expFileOpen', 'exp_file_open')}${act(kind, i, 'expFileDownload', 'exp_file_download')}${act(kind, i, 'expFileShare', 'exp_file_share')}</div></div>${rm(kind, i)}</div>`;
    };
    let html = '';
    _expFormFiles.forEach((f, i) => { if (!_expFormFilesDel.includes(f.id)) html += row('s', i, f); });
    _expFormPend.forEach((f, i) => { html += row('p', i, f); });
    box.innerHTML = html;
}

function expFilePick() {
    if (_expFormArchived) return;
    if (_expFilesCount() >= EXP_FILE_MAX) { showInfo(t('exp_file_limit')); return; }
    const m = document.getElementById('expFileModal');
    if (!m) { document.getElementById('expFFileInput')?.click(); return; }
    m.style.display = 'flex';
}
// Своё окно перед системным (v1092): «Сделать фото» открывает камеру, «Выбрать файл» — фото или PDF из телефона
function expFilePickClose() { const m = document.getElementById('expFileModal'); if (m) m.style.display = 'none'; }
function expFilePickFrom(src) {
    expFilePickClose();
    if (_expFormArchived) return;
    if (src === 'cam') { document.getElementById('expFCamInput')?.click(); return; }
    // v1093: где можно (Chrome на Android 132+), открываем сразу проводник, без системного окна «Фото / Файлы»
    if (typeof window.showOpenFilePicker === 'function') { _expOpenFiles(); return; }
    document.getElementById('expFFileInput')?.click();
}
async function _expOpenFiles() {
    const form = _expFilesSeq;
    let files;
    try {
        const handles = await window.showOpenFilePicker({
            multiple: true, excludeAcceptAllOption: true,
            types: [{ accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'], 'application/pdf': ['.pdf'] } }]
        });
        files = await Promise.all(handles.map(h => h.getFile()));
    } catch (e) {
        if (e && e.name === 'AbortError') return;   // закрыл проводник, ничего не выбрав
        console.error('Расходы: проводник не открылся, обычный выбор файла', e);
        document.getElementById('expFFileInput')?.click();
        return;
    }
    if (form !== _expFilesSeq) return;   // пока выбирал, открыли другой расход
    await expFileChosen({ files, value: '' });
}

// Фото -> JPEG не крупнее EXP_IMG_SIDE по длинной стороне, качество снижается, пока не уложимся в ~300 КБ
async function _expCompressImage(file) {
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('decode')); im.src = url; });
        let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (!w || !h) throw new Error('size');
        let k = Math.min(1, EXP_IMG_SIDE / Math.max(w, h));
        let blob = null;
        for (let round = 0; round < 4; round++) {
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
            const cx = cv.getContext('2d');
            cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height);   // прозрачный PNG не должен стать чёрным
            cx.drawImage(img, 0, 0, cv.width, cv.height);
            for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
                blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
                if (!blob) throw new Error('blob');
                if (blob.size <= EXP_IMG_TARGET) return blob;
            }
            k *= 0.8;
        }
        return blob;   // самое сжатое, что получилось (для очень «шумных» снимков может чуть превысить цель)
    } finally { URL.revokeObjectURL(url); }
}

async function expFileChosen(inp) {
    const files = Array.from((inp && inp.files) || []);
    if (inp) inp.value = '';
    if (!files.length || _expFormArchived) return;
    showLoading();
    try {
        for (const f of files) {
            if (_expFilesCount() >= EXP_FILE_MAX) { showInfo(t('exp_file_limit')); break; }
            const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
            const isImg = /^image\//.test(f.type || '');
            if (!isPdf && !isImg) { showInfo(t('exp_file_bad_type')); continue; }
            let blob, mime;
            if (isPdf) {
                if (f.size > EXP_FILE_PDF_LIMIT) { showInfo(t('exp_file_too_big')); continue; }
                blob = f; mime = 'application/pdf';
            } else {
                try { blob = await _expCompressImage(f); mime = 'image/jpeg'; }
                catch (e) { console.error('Расходы: не удалось обработать фото', e); showInfo(t('exp_file_read_error')); continue; }
                if (blob.size > EXP_FILE_PDF_LIMIT) { showInfo(t('exp_file_read_error')); continue; }
            }
            const base = String(f.name || 'file').replace(/\.[^.]+$/, '').slice(0, 80) || 'file';
            _expFormPend.push({ blob, name: base + '.' + _expFileExt(mime), mime, size: blob.size, url: URL.createObjectURL(blob) });
            _expFormDirty = true;
        }
    } finally { hideLoading(); }
    expFilesRender();
}

async function expFileOpen(kind, i) {
    // окно открываем сразу по нажатию (после await браузер заблокировал бы всплывающее окно)
    const w = window.open('', '_blank');
    try {
        let url;
        if (kind === 'p') url = (_expFormPend[i] || {}).url;
        else {
            const f = _expFormFiles[i];
            if (!f) throw new Error('no file');
            const { data, error } = await db.storage.from('expense-docs').createSignedUrl(f.path, 300);
            if (error) throw error;
            url = data.signedUrl;
        }
        if (!url) throw new Error('no url');
        if (w) w.location.href = url; else window.location.href = url;
    } catch (e) {
        console.error('Расходы: не удалось открыть файл', e);
        try { if (w) w.close(); } catch (e2) { /* не важно */ }
        showInfo(t('exp_file_open_error'));
    }
}

// Сам файл (не ссылка): несохранённый берём из памяти, сохранённый скачиваем из закрытого бакета правами владельца
async function _expFileData(kind, i) {
    const f = kind === 'p' ? _expFormPend[i] : _expFormFiles[i];
    if (!f) throw new Error('no file');
    let blob = f.blob;
    if (!blob) {
        const { data, error } = await db.storage.from('expense-docs').download(f.path);
        if (error) throw error;
        blob = data;
    }
    return { blob, name: f.name || ('file.' + _expFileExt(f.mime)), mime: f.mime || blob.type || 'application/octet-stream' };
}
function _expSaveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* не важно */ } }, 30000);
}
async function expFileDownload(kind, i) {
    showLoading();
    try { const d = await _expFileData(kind, i); _expSaveBlob(d.blob, d.name); }
    catch (e) { console.error('Расходы: не удалось скачать файл', e); showInfo(t('exp_file_dl_error')); }
    finally { hideLoading(); }
}
// «Поделиться»: системное меню телефона с самим файлом; если оно недоступно — файл скачивается
async function expFileShare(kind, i) {
    showLoading();
    let d;
    try { d = await _expFileData(kind, i); }
    catch (e) { hideLoading(); console.error('Расходы: не удалось получить файл', e); showInfo(t('exp_file_share_error')); return; }
    hideLoading();
    try {
        const file = new File([d.blob], d.name, { type: d.mime });
        if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: d.name });
        } else _expSaveBlob(d.blob, d.name);
    } catch (e) {
        if (e && e.name === 'AbortError') return;    // человек закрыл меню — не ошибка
        console.error('Расходы: не удалось поделиться файлом', e);
        showInfo(t('exp_file_share_error'));
    }
}

async function expFileRemove(kind, i) {
    if (_expFormArchived) return;
    const f = kind === 'p' ? _expFormPend[i] : _expFormFiles[i];
    if (!f) return;
    if (!(await showConfirm(t('exp_file_remove_ask').replace('{name}', f.name || '')))) return;
    if (kind === 'p') { try { URL.revokeObjectURL(f.url); } catch (e) { /* не важно */ } _expFormPend.splice(i, 1); }
    else _expFormFilesDel.push(f.id);
    _expFormDirty = true;
    expFilesRender();
}

// Применить изменения файлов к уже сохранённому расходу: удалить помеченные, загрузить новые. Возвращает { failed }.
async function _expFilesApply() {
    let failed = 0;
    if (_expFormFilesDel.length) {
        const gone = _expFormFiles.filter(f => _expFormFilesDel.includes(f.id));
        try {
            const { error } = await db.from('expense_files').delete().in('id', _expFormFilesDel).eq('org_id', currentOrgId);
            if (error) throw error;
            _expFormFiles = _expFormFiles.filter(f => !_expFormFilesDel.includes(f.id));
            _expFormFilesDel = [];
            try { await db.storage.from('expense-docs').remove(gone.map(f => f.path)); } catch (e) { console.error('Расходы: файл остался в хранилище', e); }
        } catch (e) { console.error('Расходы: не удалось удалить файл', e); failed++; }
    }
    const rest = [];
    for (let n = 0; n < _expFormPend.length; n++) {
        const f = _expFormPend[n];
        const path = `${currentOrgId}/${_expFormId}/${Date.now()}-${n}.${_expFileExt(f.mime)}`;
        try {
            const up = await db.storage.from('expense-docs').upload(path, f.blob, { contentType: f.mime, upsert: false });
            if (up.error) throw up.error;
            const { data, error } = await db.from('expense_files').insert({ org_id: currentOrgId, expense_id: _expFormId, storage_path: path, file_name: f.name, mime_type: f.mime, size_bytes: f.size }).select().single();
            if (error) {
                try { await db.storage.from('expense-docs').remove([path]); } catch (e2) { /* не важно */ }
                throw error;
            }
            _expFormFiles.push({ id: data.id, path, name: f.name, mime: f.mime, size: f.size });
            try { URL.revokeObjectURL(f.url); } catch (e3) { /* не важно */ }
        } catch (e) { console.error('Расходы: не удалось загрузить файл', e); failed++; rest.push(f); }
    }
    _expFormPend = rest;
    return { failed };
}

// ==================== Выбор типа нового расхода (v1090) ====================
// Тип выбирается при создании (плавающий «+» в списке) и после сохранения не меняется: исправить можно только через архив и новый ввод.
// Пекарня с налогом: «Чек», «Счёт-фактура с НДС» (ставки, вычет), «Счёт-фактура без НДС» (простая форма, одна сумма).
// Пекарня без налога: «Чек» и «Счёт» (обе простые). В базе по-прежнему doc_type = invoice | receipt; «без налога» определяется строками (ставка пустая, налог 0).
const EXP_LAST_KIND_KEY = 'expLastKindV1';
function _expKinds() { return expTaxMode() === 'recover' ? ['receipt', 'vat', 'plain'] : ['receipt', 'plain']; }
function _expCurKind() { return _expFormType === 'receipt' ? 'receipt' : (_expPlainInv ? 'plain' : 'vat'); }
function _expKindName(k) {
    if (k === 'receipt') return t('exp_type_receipt');
    if (expTaxMode() !== 'recover') return t('exp_type_invoice');
    return _expTx(k === 'vat' ? 'exp_kind_vat' : 'exp_kind_novat');
}
function _expKindHint(k) {
    if (k === 'receipt') return t('exp_new_receipt_d');
    if (expTaxMode() !== 'recover') return t('exp_new_invoice_d');
    return _expTx(k === 'vat' ? 'exp_new_vat_d' : 'exp_new_novat_d');
}
function _expLastKind() {
    try { const v = localStorage.getItem(EXP_LAST_KIND_KEY); return _expKinds().includes(v) ? v : null; } catch (e) { return null; }
}
function openExpNew() {
    if (!expAllowed()) return;
    if (!_expCats.some(c => !c.archived_at)) { showInfo(t('exp_need_cats')); return; }
    const last = _expLastKind();
    const list = document.getElementById('expNewList'), modal = document.getElementById('expNewModal');
    if (!list || !modal) { openExpForm(null); return; }
    list.innerHTML = _expKinds().map(k => `<div class="exp-kind${k === last ? ' on' : ''}" role="button" tabindex="0" onclick="expNewPick('${k}')">
        ${k === last ? `<em>${_expEsc(t('exp_new_last'))}</em>` : ''}<b>${_expEsc(_expKindName(k))}</b><small>${_expEsc(_expKindHint(k))}</small></div>`).join('');
    modal.style.display = 'flex';
}
function expNewClose() { const m = document.getElementById('expNewModal'); if (m) m.style.display = 'none'; }
function expNewPick(kind) {
    expNewClose();
    if (!_expKinds().includes(kind)) return;
    try { localStorage.setItem(EXP_LAST_KIND_KEY, kind); } catch (e) { /* не критично */ }
    openExpForm(null, kind);
}
// Поле «Итого по документу» открыто случайно и осталось пустым — через долю секунды сворачивается обратно в ссылку
// (с задержкой, чтобы не сдвинуть то, во что человек как раз тапнул)
function expFCheckBlur() {
    setTimeout(() => {
        const active = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement.id : '';
        if (_expCheckOpen && active !== 'expFDocTotal' && _expV('expFDocTotal') === '') { _expCheckOpen = false; expFormRender(); }
    }, 300);
}

// ==================== Итоги за период и плитка «Расходы» (этап 4, v1086) ====================
// Итоги считаются на клиенте из уже загруженных расходов периода (те же фильтры, что в списке) — новых запросов нет.
// Три числа, чтобы не путаться: «Оплачено» (сколько ушло по документам: без налога + налог; у обратного начисления только без налога),
// «НДС к вычету» (налог из оплаченной суммы, принятый к вычету) и «Всего расходов» = оплачено минус этот налог (в прибыль с 2027, этап 6).
// Блок «Для декларации по НДС» — только в режиме recover: по ставкам (только расходы «к вычету»), обратное начисление отдельной строкой.
// Плитка на экране «Документы»: текущий месяц, кэш 60 с (как у «Отчётов»), только владелец (expAllowed).
function expTotalsCalc(items) {
    const r = { n: items.length, paidC: 0, dedC: 0, dedPaidC: 0, noDedC: 0, expC: 0, invC: 0, rcptC: 0, cats: [], rates: [], rev: { n: 0, netC: 0, vatC: 0 } };
    const cm = new Map(), rm = new Map();
    items.forEach(it => {
        let net = 0, vat = 0;
        (it.lines || []).forEach(l => { net += _expC(l.net_amount); vat += _expC(l.vat_amount); });
        const rc = !!it.reverse_charge, ded = !!it.vat_deduct;
        const paid = rc ? net : net + vat;
        const exp = rc ? net : net + (ded ? 0 : vat);
        r.paidC += paid; r.expC += exp;
        if (ded) r.dedC += vat;
        if (ded && !rc) r.dedPaidC += vat;
        if (!ded && !rc) r.noDedC += vat;
        if (it.doc_type === 'receipt') r.rcptC += exp; else r.invC += exp;
        cm.set(it.category_id, (cm.get(it.category_id) || 0) + exp);
        if (rc) { r.rev.n++; r.rev.netC += net; r.rev.vatC += vat; }
        else if (ded) (it.lines || []).forEach(l => {
            if (l.rate == null && _expC(l.vat_amount) === 0) return;
            const k = l.rate == null ? -1 : Number(l.rate);
            const e = rm.get(k) || { rate: l.rate == null ? null : Number(l.rate), netC: 0, vatC: 0 };
            e.netC += _expC(l.net_amount); e.vatC += _expC(l.vat_amount); rm.set(k, e);
        });
    });
    r.cats = [...cm.entries()].map(([id, c]) => ({ id, name: _expCatName(id) || '\u2014', c })).sort((a, b) => b.c - a.c);
    r.rates = [...rm.values()].sort((a, b) => (b.rate || 0) - (a.rate || 0));
    return r;
}

function _expPrevDay(iso) { const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) - 1)); return d.toISOString().slice(0, 10); }

function openExpTotals() {
    if (!expAllowed() || !_expListLoaded || _expListErr || _expShowArch) return;
    expRenderTotals();
    openAppPage('docs2ExpTotalsPage');
}

function expRenderTotals() {
    const box = document.getElementById('docs2ExpTotalsBody');
    if (!box) return;
    const m = formatMoney;
    const c = expTotalsCalc(_expItems);
    const recover = expTaxMode() === 'recover';
    const row = (label, val, cls) => `<div class="expt-r${cls ? ' ' + cls : ''}"><span>${_expEsc(label)}</span><span>${_expEsc(val)}</span></div>`;
    let html = `<div class="expt-per">${_expEsc(_expPeriodLabel())}${(_expFilterCat || _expFilterSup) ? ` <small>\u00b7 ${_expEsc(t('exp_t_filtered'))}</small>` : ''}</div>`;
    if (!c.n) { box.innerHTML = html + `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${_expEsc(t('exp_t_empty'))}</p>`; return; }
    html += `<div class="expt-card"><div class="expt-h">${_expEsc(t('exp_t_income'))}</div>`
        + row(t('exp_t_paid'), m(c.paidC / 100))
        + (recover && c.dedPaidC ? row(_expTx('exp_t_minus_ded'), '\u2212' + m(c.dedPaidC / 100), 'sub') : '')
        + row(t('exp_t_total'), m(c.expC / 100), 'tot')
        + row(t(recover ? 'exp_t_by_inv_vat' : 'exp_t_by_inv'), m(c.invC / 100), 'sub')
        + row(t('exp_t_by_rcpt'), m(c.rcptC / 100), 'sub') + `</div>`;
    const mx = Math.max.apply(null, c.cats.map(x => x.c).concat([1]));
    html += `<div class="expt-card"><div class="expt-h">${_expEsc(t('exp_t_cats'))}</div>`
        + c.cats.map(x => `<div class="expt-cat"><div class="expt-r"><span>${_expEsc(x.name)}</span><span>${_expEsc(m(x.c / 100))}</span></div><div class="expt-bar" style="width:${Math.max(2, Math.round(Math.max(x.c, 0) * 100 / mx))}%"></div></div>`).join('') + `</div>`;
    if (recover) {
        html += `<div class="expt-card"><div class="expt-h">${_expEsc(_expTx('exp_t_vat_block'))}</div>`
            + c.rates.map(x => row(_expTx('exp_t_rate_row').replace('{r}', x.rate == null ? '\u2014' : String(x.rate)).replace('{n}', m(x.netC / 100)), m(x.vatC / 100), 'sub')).join('')
            + (c.rev.n ? row(_expTx('exp_t_reverse_row').replace('{n}', m(c.rev.netC / 100)), m(c.rev.vatC / 100), 'sub') : '')
            + row(_expTx('exp_tag_deduct'), m(c.dedC / 100), 'tot')
            + (c.noDedC ? row(_expTx('exp_t_nodeduct'), m(c.noDedC / 100), 'sub') : '') + `</div>`;
    }
    box.innerHTML = html;
}

// ---------- Плитка «Расходы» на экране «Документы» ----------
let _expTile = null;
let _expTileBusy = false;
function expTileData() { return (_expTile && _expTile.org === currentOrgId) ? _expTile : null; }
async function expRefreshTile() {
    if (_expTileBusy || !expAllowed()) return;
    if (_expTile && _expTile.org === currentOrgId && Date.now() - _expTile.at < 60000) return;
    _expTileBusy = true;
    try {
        const org = currentOrgId;
        const ym = _expCurMonth();
        const from = _expMonthFirst(ym), to = _expMonthFirst(_expMonthNext(ym));
        const { data, error } = await db.from('expenses').select('*').eq('org_id', org).gte('doc_date', from).lt('doc_date', to).is('archived_at', null);
        if (error) throw error;
        const items = (data || []).map(x => ({ ...x, lines: [] }));
        if (items.length) {
            const { data: ls, error: e2 } = await db.from('expense_lines').select('*').eq('org_id', org).in('expense_id', items.map(x => x.id));
            if (e2) throw e2;
            (ls || []).forEach(l => { const it = items.find(x => x.id === l.expense_id); if (it) it.lines.push(l); });
        }
        const c = expTotalsCalc(items);
        if (org === currentOrgId) {
            _expTile = { org, at: Date.now(), from, n: c.n, paidC: c.paidC, dedC: c.dedC, recover: expTaxMode() === 'recover' };
            if (typeof appPageTop === 'function' && appPageTop() === 'docs2HomePage' && typeof docs2RenderHome === 'function') docs2RenderHome();
        }
    } catch (e) {
        console.error('Плитка «Расходы»: ошибка загрузки', e);
    } finally { _expTileBusy = false; }
}
