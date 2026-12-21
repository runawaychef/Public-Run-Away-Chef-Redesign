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
function expPeriodBounds() {
    const ym = _expMonth || _expCurMonth();
    const y = ym.slice(0, 4);
    if (_expPeriod === 'year') return { from: y + '-01-01', to: (+y + 1) + '-01-01' };
    if (_expPeriod === 'quarter') {
        const qs = Math.floor((+ym.slice(5, 7) - 1) / 3) * 3 + 1;
        const f = y + '-' + String(qs).padStart(2, '0');
        return { from: f + '-01', to: _expMonthFirst(_expMonthShiftYm(f, 3)) };
    }
    if (_expPeriod === 'range') {
        let a = _expV('expPFrom') || _expMonthFirst(ym), b = _expV('expPTo') || getLocalDateStr(0);
        if (a > b) { const x = a; a = b; b = x; }
        return { from: a, to: _expNextDay(b) };
    }
    return { from: _expMonthFirst(ym), to: _expMonthFirst(_expMonthNext(ym)) };
}
function _expPeriodLabel() {
    const ym = _expMonth || _expCurMonth();
    if (_expPeriod === 'year') return ym.slice(0, 4);
    if (_expPeriod === 'quarter') return t('exp_p_quarter_lbl').replace('{q}', String(Math.floor((+ym.slice(5, 7) - 1) / 3) + 1)).replace('{y}', ym.slice(0, 4));
    return _expMonthLabel(ym);
}
async function _expReload() { _expListLoaded = false; expRenderList(); await expLoadMonth(); expRenderList(); }
async function expSetPeriod(mode) {
    if (mode === _expPeriod) return;
    _expPeriod = mode;
    if (mode === 'range') {
        const ym = _expMonth || _expCurMonth();
        calSetFieldValue('expPFrom', 'expPFromLabel', _expMonthFirst(ym));
        calSetFieldValue('expPTo', 'expPToLabel', getLocalDateStr(0));
    }
    await _expReload();
}
async function expRangePicked() { await _expReload(); }
async function expFilterChanged() {
    _expFilterCat = Number(_expV('expPFCat')) || null;
    _expFilterSup = Number(_expV('expPFSup')) || null;
    await _expReload();
}
function _expFillFilters() {
    const c = document.getElementById('expPFCat'), u = document.getElementById('expPFSup');
    if (c) {
        c.innerHTML = `<option value="">${_expEsc(t('exp_p_all_cats'))}</option>` + _expCatSorted(false).concat(_expCatSorted(true)).map(x => `<option value="${Number(x.id)}">${_expEsc(x.name)}</option>`).join('');
        c.value = _expFilterCat ? String(_expFilterCat) : '';
    }
    if (u) {
        u.innerHTML = `<option value="">${_expEsc(t('exp_p_all_sups'))}</option>` + _expSuppliers.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).map(x => `<option value="${Number(x.id)}">${_expEsc(x.name)}</option>`).join('');
        u.value = _expFilterSup ? String(_expFilterSup) : '';
    }
}

// ---------- Загрузка списка ----------
async function expLoadMonth() {
    const seq = ++_expLoadSeq;
    try {
        const b = expPeriodBounds();
        let q0 = db.from('expenses').select('*').eq('org_id', currentOrgId).gte('doc_date', b.from).lt('doc_date', b.to);
        if (_expFilterCat) q0 = q0.eq('category_id', _expFilterCat);
        if (_expFilterSup) q0 = q0.eq('supplier_id', _expFilterSup);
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
        if (seq !== _expLoadSeq) return false;
        _expItems = items;
        _expListLoaded = true;
        _expListErr = false;
        return true;
    } catch (e) {
        console.error('Расходы: ошибка загрузки списка', e);
        if (seq === _expLoadSeq) { _expListErr = true; _expListLoaded = true; _expItems = []; }
        return false;
    }
}

async function openExpList() {
    if (!expAllowed()) return;
    if (!_expMonth) _expMonth = _expCurMonth();
    _expShowArch = false;
    _expListLoaded = false;
    _expItems = [];
    openAppPage('docs2ExpListPage');
    expRenderList();
    await Promise.all([(_expSupLoaded && !_expSupLoadErr) ? true : expLoadSuppliers(true), (_expCatLoaded && !_expCatLoadErr) ? true : expLoadCategories(true), expLoadMonth()]);
    _expFillFilters();
    expRenderList();
}

async function expMonthShift(d) {
    const step = _expPeriod === 'year' ? 12 : _expPeriod === 'quarter' ? 3 : 1;
    _expMonth = _expMonthShiftYm(_expMonth || _expCurMonth(), d * step);
    await _expReload();
}

async function expListToggleArchive() {
    _expShowArch = !_expShowArch;
    await _expReload();
}

function _expSupName(id) { const s = _expSuppliers.find(x => x.id === id); return s ? s.name : ''; }
function _expCatName(id) { const c = _expCats.find(x => x.id === id); return c ? c.name : ''; }
function _expTypeLabel(type) {
    if (type === 'receipt') return t('exp_type_receipt');
    return t(expTaxMode() === 'recover' ? 'exp_type_invoice_vat' : 'exp_type_invoice');
}

function expRenderList() {
    const box = document.getElementById('docs2ExpListBody');
    const lbl = document.getElementById('docs2ExpMonthLabel');
    const btn = document.getElementById('docs2ExpListArchBtn');
    if (lbl) lbl.textContent = _expPeriodLabel();
    [['month', 'expPerMonth'], ['quarter', 'expPerQuarter'], ['year', 'expPerYear'], ['range', 'expPerRange']].forEach(([m, id]) => document.getElementById(id)?.classList.toggle('active', _expPeriod === m));
    document.getElementById('docs2ExpNav')?.classList.toggle('hidden', _expPeriod === 'range');
    document.getElementById('docs2ExpRange')?.classList.toggle('hidden', _expPeriod !== 'range');
    const tot = document.getElementById('docs2ExpTotals');
    if (btn) btn.textContent = _expShowArch ? t('exp_sup_archive_hide') : t('exp_list_arch_show');
    if (!box) return;
    if (!_expListLoaded) { box.innerHTML = ''; if (tot) tot.innerHTML = ''; return; }
    if (tot) tot.innerHTML = '';
    if (_expListErr) { box.innerHTML = `<p style="font-size:13px; color:#a3493d; margin:24px 0; text-align:center;">${_expEsc(t('exp_list_load_error'))}</p>`; return; }
    if (!_expItems.length) {
        box.innerHTML = `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${_expEsc(t(_expShowArch ? 'exp_list_empty_arch' : 'exp_list_empty'))}</p>`;
        return;
    }
    if (tot && !_expShowArch) {
        let all = 0, ded = 0;
        _expItems.forEach(it => {
            all += expItemCents(it);
            if (it.vat_deduct) (it.lines || []).forEach(l => { ded += _expC(l.vat_amount); });
        });
        tot.innerHTML = `<div style="display:flex; justify-content:space-between; font-size:14px; padding:2px 4px;"><span>${_expEsc(t('exp_sum_total'))}</span><b>${_expEsc(formatMoney(all / 100))}</b></div>` +
            (expTaxMode() === 'recover' ? `<div style="display:flex; justify-content:space-between; font-size:13px; color:#6b675d; padding:2px 4px;"><span>${_expEsc(_expTx('exp_tag_deduct'))}</span><span>${_expEsc(formatMoney(ded / 100))}</span></div>` : '');
    }
    box.innerHTML = _expItems.map(it => {
        const sup = _expSupName(it.supplier_id);
        const cat = _expCatName(it.category_id);
        const title = sup || cat || '\u2014';
        const sub = [formatDateDM(it.doc_date, false), sup ? cat : ''].filter(x => x).join(' \u00b7 ');
        const vatSum = (it.lines || []).reduce((s, l) => s + _expC(l.vat_amount), 0);
        const tags = [`<span class="oc-tag">${_expEsc(_expTypeLabel(it.doc_type))}</span>`];
        if (it.reverse_charge) tags.push(`<span class="oc-tag">${_expEsc(t('exp_tag_reverse'))}</span>`);
        else if (it.vat_deduct && vatSum > 0) tags.push(`<span class="oc-tag">${_expEsc(_expTx('exp_tag_deduct'))}</span>`);
        return `<div class="order-card" style="cursor:pointer;" onclick="openExpForm(${Number(it.id)})">
            <div class="order-card-body">
                <div style="display:flex; justify-content:space-between; gap:8px; align-items:baseline;">
                    <div class="oc-name">${_expEsc(title)}</div>
                    <div style="font-weight:600; white-space:nowrap;">${_expEsc(formatMoney(expItemCents(it) / 100))}</div>
                </div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(sub)}</div>
                <div class="oc-tags">${tags.join('')}</div>
            </div>
        </div>`;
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
}
function _expFillCategorySelect(selected) {
    const sel = document.getElementById('expFCategory');
    if (!sel) return;
    const cur = selected != null ? _expCats.find(c => c.id === selected) : null;
    let html = `<option value="">${_expEsc(t('exp_f_pick'))}</option>` + _expCatSorted(false).map(c => `<option value="${Number(c.id)}">${_expEsc(c.name)}</option>`).join('');
    if (cur && cur.archived_at) html += `<option value="${Number(cur.id)}">${_expEsc(t('exp_sup_cat_arch').replace('{name}', cur.name))}</option>`;
    sel.innerHTML = html;
    sel.value = (selected != null && _expCats.some(c => c.id === selected)) ? String(selected) : '';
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
    const catId = Number(_expV('expFCategory')) || null;
    if (_expCatMode(catId) !== 'deduct') return false;
    return _expPayerOnDate(_expV('expFDocDate'));
}

function _expUsesLines() {
    if (_expForceLines) return true;
    if (expTaxMode() !== 'recover') return false;
    return _expFormType === 'invoice' || _expRcptLines;
}

function openExpForm(id) {
    if (!expAllowed()) return;
    const it = (id == null) ? null : _expItems.find(x => x.id === id);
    if (id != null && !it) { showInfo(t('exp_f_load_error')); return; }
    if (!it && !_expCats.some(c => !c.archived_at)) { showInfo(t('exp_need_cats')); return; }
    _expFormId = it ? it.id : null;
    _expFormNumber = it ? it.internal_number : null;
    _expFormType = it ? it.doc_type : 'invoice';
    _expCatTouched = !!it;
    _expDeductTouched = !!it;
    _expLastNewSup = null;
    _expForceLines = false;
    _expRcptLines = false;
    _expLoadedLineIds = it ? (it.lines || []).map(l => l.id) : [];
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
    openAppPage('docs2ExpFormPage');
}

function _expNewLine() { return { rate: _expDefaultRate(), net: '', vat: '', vatTouched: false }; }

// ---------- Форма: отрисовка ----------
function _expSel(id) { return Number(_expV(id)) || null; }
function _expSupplierIsForeign() {
    const s = _expSuppliers.find(x => x.id === _expSel('expFSupplier'));
    return !!(s && s.is_foreign);
}
function _expIsReverse() { return expTaxMode() === 'recover' && _expFormType === 'invoice' && _expSupplierIsForeign(); }

function expFormRender() {
    const mode = expTaxMode();
    const usesLines = _expUsesLines();
    const inv = _expFormType === 'invoice';
    document.getElementById('expFTypeInvoiceBtn')?.classList.toggle('active', inv);
    document.getElementById('expFTypeReceiptBtn')?.classList.toggle('active', !inv);
    const invBtn = document.getElementById('expFTypeInvoiceBtn');
    if (invBtn) invBtn.textContent = _expTypeLabel('invoice');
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
    document.getElementById('expFDeductWrap')?.classList.toggle('hidden', !(mode === 'recover'));
    const rcptBtn = document.getElementById('expFRcptVatBtn');
    if (rcptBtn) rcptBtn.textContent = _expTx('exp_f_rcpt_vat');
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

function expFSetType(type) {
    _expFormType = type === 'receipt' ? 'receipt' : 'invoice';
    _expFormDirty = true;
    if (!_expDeductTouched) _expDeduct = _expDefaultDeduct();
    expFormRender();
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
(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpListPage = () => expRenderList();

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
        const raw = _expV('expFDocTotal');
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
        vat_deduct: mode === 'recover' ? !!_expDeduct : false,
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
        _expFormDirty = false;
        showAutosaveToast();
        // месяц списка — месяц даты документа, чтобы сохранённый расход был виден
        _expMonth = res.row.doc_date.slice(0, 7);
        _expPeriod = 'month'; _expFilterCat = null; _expFilterSup = null; _expFillFilters();
        await closeAppPage(true);
        _expListLoaded = false;
        expRenderList();
        await expLoadMonth();
        expRenderList();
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
        _expListLoaded = false;
        expRenderList();
        await expLoadMonth();
        expRenderList();
    } catch (e) { showDbError(e, t('exp_sup_archive_error')); }
    finally { hideLoading(); }
}
function expFormArchive() { return _expFormSetArchived(true); }
function expFormRestore() { return _expFormSetArchived(false); }

const _expFormLeave = async () => {
    if (!_expFormDirty) return true;
    return !!(await showConfirm(t('exp_sup_discard')));
};
_expFormLeave.needed = () => _expFormDirty;
(window._appPageCanLeave = window._appPageCanLeave || {}).docs2ExpFormPage = _expFormLeave;
