// ==================== ОТЧЁТ «ВЫСТАВЛЕННЫЕ СЧЕТА ЗА ПЕРИОД» (Программа-30, v1064; строки — вариант 2, v1069; PDF — v1071; выбор языка — v1072) ====================
// Открывается плиткой «Отчёты» в разделе «Документы». Выборка — по ДАТЕ СЧЁТА (issueDate в снимке).
// Суммы берутся из ЗАМОРОЖЕННОГО снимка счёта (orders.invoice_snapshot, consolidated_invoices.snapshot),
// а не из текущего заказа: выставленный счёт после отправки не меняется.
// В отчёт НЕ входят (но считаются и показываются пометкой «Не вошло»):
//   — счета по отменённым и удалённым заказам, отменённые сводные счета;
//   — «Без НДС» (заказ с галкой «Без НДС» или документ с vat_mode 'none'), если пекарня работает с НДС (id1).
// Пекарня без НДС: НДС в отчёте не упоминается совсем (одна сумма «Итого»).
// Пекарня на НДС: итоги по ставкам и разбивка по ставкам в каждой строке счёта; код НДС клиента из снимка;
// пометка про юрлиц без кода НДС (не блокирует отчёт).
// Сводный счёт — одной строкой; заказы внутри него отдельно не считаются (у них нет своего счёта).
// Предупреждение «заказы периода без счёта» — по дате заказа, как «К выставлению» (orderNeedsInvoice).
// Зависит от: db, currentOrgId, fetchAllRows (index.html), documentTotals (invoice.js), _formatDocNumber (send-document.js),
//             createPdfDoc, pdfSaveOrShare, PDF_COLORS (helpers.js), tLang (send-document.js), AVAILABLE_LANGS, ensureLangLoaded (i18n-core.js),
//             orders, orderNeedsInvoice, orderGrandTotal, formatMoney, formatDateDM, formatDateDMY, getLocalDateStr,
//             openAppPage, showLoading/hideLoading/showInfo, nWord, escapeHtml, t, docs2Allowed, openDocs2Todo.

const _RP = { mode: 'month', y: 0, m: 0, from: '', to: '', docs: null, open: { skip: false, code: false }, seq: 0 };

function _rpPad(n) { return String(n).padStart(2, '0'); }
function _rpLastDay(y, m) { return new Date(y, m, 0).getDate(); }
function _rpC(x) { return Math.round((Number(x) || 0) * 100); }
function _rpM(c) { return formatMoney((c || 0) / 100); }
function _rpEsc(s) { return escapeHtml(String(s == null ? '' : s)); }

// Пекарня работает с НДС (налогом): плательщик или защищённая (id1)
function _rpVatMode() {
    return !!((typeof currentOrgProtected !== 'undefined' && currentOrgProtected) || (typeof currentOrgVatPayer !== 'undefined' && currentOrgVatPayer));
}
function _rpSalesTax() {
    return typeof isSalesTaxCountry === 'function' && typeof currentOrgCountry !== 'undefined' && !!currentOrgCountry && isSalesTaxCountry(currentOrgCountry);
}

// ---- Период ----
function _rpInit() {
    const today = getLocalDateStr(0);
    let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1; // по умолчанию — прошлый месяц
    if (m < 1) { m = 12; y -= 1; }
    _RP.mode = 'month'; _RP.y = y; _RP.m = m;
    const r = _rpRange(); _RP.from = r.from; _RP.to = r.to;
}
function _rpRangeOf(mode, y, m) {
    if (mode === 'month') return { from: `${y}-${_rpPad(m)}-01`, to: `${y}-${_rpPad(m)}-${_rpPad(_rpLastDay(y, m))}` };
    if (mode === 'quarter') {
        const s = Math.floor((m - 1) / 3) * 3 + 1, e = s + 2;
        return { from: `${y}-${_rpPad(s)}-01`, to: `${y}-${_rpPad(e)}-${_rpPad(_rpLastDay(y, e))}` };
    }
    return { from: `${y}-01-01`, to: `${y}-12-31` };
}
function _rpRange() {
    return _RP.mode === 'range' ? { from: _RP.from, to: _RP.to } : _rpRangeOf(_RP.mode, _RP.y, _RP.m);
}
function _rpShifted(d) {
    let y = _RP.y, m = _RP.m;
    if (_RP.mode === 'month') m += d;
    else if (_RP.mode === 'quarter') m += 3 * d;
    else y += d;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    return { y, m };
}
function _rpCanNext() {
    if (_RP.mode === 'range') return false;
    const s = _rpShifted(1);
    return _rpRangeOf(_RP.mode, s.y, s.m).from <= getLocalDateStr(0);
}
function _rpTitle() {
    const r = _rpRange();
    if (_RP.mode === 'month') {
        const nm = new Date(_RP.y, _RP.m - 1, 1).toLocaleDateString(typeof currentLang !== 'undefined' ? currentLang : 'en', { month: 'long' });
        return nm.charAt(0).toUpperCase() + nm.slice(1) + ' ' + _RP.y;
    }
    if (_RP.mode === 'quarter') return t('rp_quarter').replace('{q}', String(Math.floor((_RP.m - 1) / 3) + 1)).replace('{y}', String(_RP.y));
    if (_RP.mode === 'year') return String(_RP.y);
    return formatDateDMY(r.from) + ' — ' + formatDateDMY(r.to);
}

function docRepSetMode(mode) {
    if (mode === _RP.mode) return;
    if (mode === 'range') { const r = _rpRange(); _RP.from = r.from; _RP.to = r.to; }
    _RP.mode = mode;
    docRepReload();
}
function docRepShift(d) {
    if (_RP.mode === 'range') return;
    if (d > 0 && !_rpCanNext()) return;
    const s = _rpShifted(d); _RP.y = s.y; _RP.m = s.m;
    docRepReload();
}
function docRepSetRange(field, v) {
    if (!v) { renderDocReport(); return; }
    if (field === 'from') { _RP.from = v; if (_RP.to < v) _RP.to = v; }
    else { _RP.to = v; if (_RP.from > v) _RP.from = v; }
    docRepReload();
}
function docRepToggle(key) {
    _RP.open[key] = !_RP.open[key];
    renderDocReport();
}

// ---- Загрузка ----
// Итоги по ставкам из снимка: [{ rate, netC, vatC }]
function _rpRatesFrom(arr) {
    return (arr || []).map(g => ({ rate: Number(g.rate) || 0, netC: _rpC(g.net), vatC: _rpC(g.vat) }))
        .filter(g => g.netC !== 0 || g.vatC !== 0);
}
function _rpCust(sCust, fallback) {
    const c = sCust && typeof sCust === 'object' ? sCust : null;
    return {
        name: (c && c.name) || fallback || t('orders_no_customer'),
        buyerLegal: !!(c && c.entity_type === 'company'),
        buyerVat: String((c && c.vat_code) || '').trim(),
    };
}

async function _rpFetch(from, to) {
    const org = currentOrgId;
    const orFilter = `and(inv_issue_date.gte.${from},inv_issue_date.lte.${to}),and(inv_issue_date.is.null,order_date.gte.${from},order_date.lte.${to})`;
    const [ordRes, consRes] = await Promise.all([
        fetchAllRows(() => db.from('orders')
            .select('id, order_number, order_date, deleted_at, cancelled_at, consolidated_invoice_id, inv:inv_no, invDate:inv_issue_date, '
                + 'sOrder:invoice_snapshot->order, sCalc:invoice_snapshot->calc, sVat:invoice_snapshot->vat_rate, sMode:invoice_snapshot->>vat_mode, '
                + 'sCust:invoice_snapshot->cust, sName:invoice_snapshot->>customerNameFallback')
            .eq('org_id', org).not('invoice_snapshot', 'is', null).or(orFilter).order('id')),
        fetchAllRows(() => db.from('consolidated_invoices')
            .select('id, number, issue_date, cancelled_at, rows:snapshot->consolidated->rows, totals:snapshot->consolidated->totals, '
                + 'sVat:snapshot->vat_rate, sMode:snapshot->>vat_mode, sCust:snapshot->cust, sName:snapshot->>customerNameFallback')
            .eq('org_id', org).gte('issue_date', from).lte('issue_date', to).order('id')),
    ]);
    if (ordRes.error) throw ordRes.error;
    if (consRes.error) throw consRes.error;

    const docs = [];
    (ordRes.data || []).forEach(r => {
        if (r.consolidated_invoice_id) return;   // заказ внутри сводного счёта — считается сводным счётом
        const order = r.sOrder || { items: [], discount: 0, vat_exempt: false };
        const dt = documentTotals({ order, calc: r.sCalc, vat_rate: r.sVat });
        const netC = _rpC(dt.afterDiscountAll), vatC = _rpC(dt.vatAll);
        let byRate = _rpRatesFrom(dt.byRate);
        if (!byRate.length) byRate = [{ rate: Number(r.sVat) || 0, netC, vatC }];
        byRate.sort((a, b) => b.rate - a.rate);
        const cu = _rpCust(r.sCust, r.sName);
        docs.push({
            key: 'inv-' + r.id, kind: 'inv', rawNumber: r.inv, number: _formatDocNumber('invoice', r.inv),
            date: r.invDate || r.order_date || '', custName: cu.name, buyerLegal: cu.buyerLegal, buyerVat: cu.buyerVat,
            deleted: !!r.deleted_at, cancelled: !!r.cancelled_at,
            exempt: r.sMode === 'none' || !!(order && order.vat_exempt),
            netC, vatC, grandC: netC + vatC, byRate,
        });
    });
    (consRes.data || []).forEach(c => {
        const tt = c.totals || {};
        const netC = _rpC(tt.net), vatC = _rpC(tt.vat);
        let byRate = Array.isArray(tt.byRate) ? _rpRatesFrom(tt.byRate) : [];
        if (!byRate.length && Array.isArray(c.rows)) {   // id1 и счета до v1033: в итогах нет byRate — собираем по строкам
            const snapRate = Number(c.sVat) || 0;
            // ставка строки: rate (с v1033); у старых счетов — из подписи vatPct («21%»); иначе ставка документа, если в строке есть налог
            const rowRate = rw => {
                if (rw.rate != null && rw.rate !== '') return Number(rw.rate) || 0;
                if (rw.vatPct != null && rw.vatPct !== '') return (parseFloat(String(rw.vatPct).replace(',', '.')) || 0) / 100;
                return _rpC(rw.vat) !== 0 ? snapRate : 0;
            };
            const mp = new Map();
            c.rows.forEach(rw => {
                const r = rowRate(rw);
                const k = Math.round(r * 1e6);
                const a = mp.get(k) || { rate: r, netC: 0, vatC: 0 };
                a.netC += _rpC(rw.net); a.vatC += _rpC(rw.vat); mp.set(k, a);
            });
            byRate = [...mp.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]).filter(g => g.netC !== 0 || g.vatC !== 0);
            // страховка: строки должны давать ровно итог счёта; иначе — одной группой по ставке документа
            if (byRate.reduce((x, g) => x + g.netC, 0) !== netC || byRate.reduce((x, g) => x + g.vatC, 0) !== vatC) byRate = [];
        }
        if (!byRate.length) byRate = [{ rate: vatC !== 0 ? (Number(c.sVat) || 0) : 0, netC, vatC }];
        byRate.sort((a, b) => b.rate - a.rate);
        const cu = _rpCust(c.sCust, c.sName);
        docs.push({
            key: 'cons-' + c.id, kind: 'cons', rawNumber: c.number, number: _formatDocNumber('invoice', c.number),
            date: c.issue_date || '', custName: cu.name, buyerLegal: cu.buyerLegal, buyerVat: cu.buyerVat,
            deleted: false, cancelled: !!c.cancelled_at, exempt: c.sMode === 'none',
            netC, vatC, grandC: netC + vatC, byRate,
        });
    });
    return docs;
}

async function docRepReload() {
    const seq = ++_RP.seq;
    const r = _rpRange();
    renderDocReport();
    showLoading();
    let docs;
    try {
        docs = await _rpFetch(r.from, r.to);
    } catch (e) {
        console.error('Отчёт по счетам: ошибка загрузки', e);
        hideLoading();
        if (seq === _RP.seq) { _RP.docs = null; renderDocReport(); showInfo(t('error_save_check_connection')); }
        return;
    }
    hideLoading();
    if (seq !== _RP.seq) return;
    _RP.docs = docs;
    renderDocReport();
}

// ---- Сборка выборки и итогов ----
function _rpBuild(docsArg, rArg) {
    const vatMode = _rpVatMode();
    const inc = [], skipNoVat = [], skipCancel = [];
    (docsArg || _RP.docs || []).forEach(d => {
        if (d.deleted || d.cancelled) skipCancel.push(d);
        else if (vatMode && d.exempt) skipNoVat.push(d);
        else inc.push(d);
    });
    const cmp = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.rawNumber).localeCompare(String(b.rawNumber), undefined, { numeric: true });
    inc.sort(cmp); skipNoVat.sort(cmp); skipCancel.sort(cmp);
    const tot = { netC: 0, vatC: 0, grandC: 0 };
    const rates = new Map();
    inc.forEach(d => {
        tot.netC += d.netC; tot.vatC += d.vatC; tot.grandC += d.grandC;
        d.byRate.forEach(g => {
            const k = Math.round(g.rate * 1e6);
            const a = rates.get(k) || { rate: g.rate, netC: 0, vatC: 0 };
            a.netC += g.netC; a.vatC += g.vatC; rates.set(k, a);
        });
    });
    const byRate = [...rates.entries()].sort((a, b) => b[0] - a[0]).map(e => e[1]);
    const noCode = (vatMode && !_rpSalesTax()) ? inc.filter(d => d.buyerLegal && !d.buyerVat) : [];
    const r = rArg || _rpRange();
    const todo = (typeof orders !== 'undefined' ? orders : []).filter(o => typeof orderNeedsInvoice === 'function' && orderNeedsInvoice(o)
        && String(o.date || o.order_date || '') >= r.from && String(o.date || o.order_date || '') <= r.to);
    const todoC = todo.reduce((s, o) => s + Math.round(orderGrandTotal(o) * 100), 0);
    return { vatMode, inc, skipNoVat, skipCancel, tot, byRate, noCode, todoN: todo.length, todoC };
}

// ---- Экран ----
function _rpPct(rate) { return (+((Number(rate) || 0) * 100).toFixed(2)) + '%'; }

// Колонки отчёта (вариант 2, v1069): реквизиты слева, затем «%», «Без НДС», «НДС», «Всего» — числа без символа валюты.
const _RP_COLS = 'minmax(0,1fr) 28px 54px 48px 58px';
const _RP_ROW = 'display:grid; grid-template-columns:' + _RP_COLS + '; gap:0 4px; align-items:start; font-size:12px; font-variant-numeric:tabular-nums;';

function _rpN(c) { return ((c || 0) / 100).toFixed(2); }   // число без валюты: валюта — в плашках сверху

// Строка из колонок: c1 — слева (HTML), далее %, без НДС, НДС, всего (тексты); boldTotal — «Всего» жирным
function _rpGridRow(c1, pct, net, vat, tot, extra, boldAll, plain) {
    const n = 'text-align:right;' + (boldAll ? ' font-weight:700;' : '');
    return `<div style="${_RP_ROW} ${extra || ''}"><div style="min-width:0;">${c1}</div><span style="${n}">${_rpEsc(pct)}</span><span style="${n}">${_rpEsc(net)}</span><span style="${n}">${_rpEsc(vat)}</span><span style="text-align:right;${plain ? '' : ' font-weight:700;'}">${_rpEsc(tot)}</span></div>`;
}

function _rpRowHtml(d, vatMode, withYear) {
    const sub = formatDateDM(d.date, withYear) + ' \u00b7 ' + (d.number || '') + (d.kind === 'cons' ? ' \u00b7 ' + t('rp_cons') : '');
    if (!vatMode) {
        return `<div class="d2o" style="cursor:default; align-items:flex-start;">
        <div class="l"><div class="a">${_rpEsc(d.custName)}</div><div class="b">${_rpEsc(sub)}</div></div>
        <div class="r"><b>${_rpEsc(_rpM(d.grandC))}</b></div>
    </div>`;
    }
    const code = d.buyerVat ? `<div class="c">${_rpEsc(t('rp_buyer_vat'))}: ${_rpEsc(d.buyerVat)}</div>` : '';
    const left = `<div class="a">${_rpEsc(d.custName)}</div><div class="b">${_rpEsc(sub)}</div>${code}`;
    if (d.byRate.length <= 1) {
        const g = d.byRate[0] || { rate: 0, netC: d.netC, vatC: d.vatC };
        return `<div class="d2o" style="cursor:default; display:block; padding:8px 10px;">${_rpGridRow(left, _rpPct(g.rate), _rpN(d.netC), _rpN(d.vatC), _rpN(d.grandC))}</div>`;
    }
    const rows = d.byRate.map(g => _rpGridRow('', _rpPct(g.rate), _rpN(g.netC), _rpN(g.vatC), _rpN(g.netC + g.vatC), 'color:#3c3a34; margin-top:3px;')).join('');
    const sum = _rpGridRow(`<span style="font-weight:700;">${_rpEsc(t('rp_sum'))}</span>`, '', _rpN(d.netC), _rpN(d.vatC), _rpN(d.grandC), 'border-top:1px solid #f0ebde; padding-top:3px; margin-top:4px;', true);
    return `<div class="d2o" style="cursor:default; display:block; padding:8px 10px;"><div>${left}</div>${rows}${sum}</div>`;
}

function renderDocReport() {
    const box = document.getElementById('docRepBody');
    if (!box) return;
    const modes = [['month', 'rp_m_month'], ['quarter', 'rp_m_quarter'], ['year', 'rp_m_year'], ['range', 'rp_m_range']];
    const seg = `<div class="cd-seg" style="margin:4px 0 10px;">${modes.map(([k, key]) =>
        `<button type="button" class="${_RP.mode === k ? 'active' : ''}" onclick="docRepSetMode('${k}')">${_rpEsc(t(key))}</button>`).join('')}</div>`;
    const r = _rpRange();
    let nav;
    if (_RP.mode === 'range') {
        nav = `<div style="display:flex; gap:8px; align-items:center; margin:0 0 10px;">
            <label style="flex:1; font-size:12px; color:#6b675d;">${_rpEsc(t('rp_from'))}<input type="date" class="d2search" style="height:38px; margin-top:2px;" value="${_rpEsc(r.from)}" onchange="docRepSetRange('from', this.value)"></label>
            <label style="flex:1; font-size:12px; color:#6b675d;">${_rpEsc(t('rp_to'))}<input type="date" class="d2search" style="height:38px; margin-top:2px;" value="${_rpEsc(r.to)}" onchange="docRepSetRange('to', this.value)"></label>
        </div>`;
    } else {
        const next = _rpCanNext();
        nav = `<div style="display:flex; align-items:center; justify-content:space-between; margin:0 0 10px;">
            <button type="button" class="d2btn" style="width:40px; padding:0; font-size:18px;" onclick="docRepShift(-1)" aria-label="‹">&lsaquo;</button>
            <div style="text-align:center;"><div style="font-size:16px; font-weight:700; color:#322f28;">${_rpEsc(_rpTitle())}</div>
                <div style="font-size:12px; color:#8d887b;">${_rpEsc(formatDateDMY(r.from))} — ${_rpEsc(formatDateDMY(r.to))}</div></div>
            <button type="button" class="d2btn" style="width:40px; padding:0; font-size:18px; ${next ? '' : 'opacity:.35;'}" onclick="docRepShift(1)" aria-label="›">&rsaquo;</button>
        </div>`;
    }
    if (!_RP.docs) { box.innerHTML = seg + nav + `<div class="d2hint" style="text-align:center; padding:18px 0;">${_rpEsc(t('rp_loading'))}</div>`; return; }

    const b = _rpBuild();
    const withYear = r.from.slice(0, 4) !== r.to.slice(0, 4);
    const chip = (label, val) => `<div class="d2chip" style="cursor:default; padding:8px 8px;"><small>${_rpEsc(label)}</small><b style="font-size:${b.vatMode ? 14 : 20}px;">${_rpEsc(val)}</b></div>`;

    let html = seg + nav;
    if (b.todoN) {
        html += `<div class="d2warn" style="cursor:pointer; display:flex; align-items:center; gap:8px;" onclick="openDocs2Todo()">
            <span style="flex:1;">${_rpEsc(t('rp_todo').replace('{n}', String(b.todoN)).replace('{sum}', _rpM(b.todoC)))}</span><b>${_rpEsc(t('rp_show'))} &rsaquo;</b></div>`;
    }
    if (b.vatMode) {
        html += `<div class="d2chips">${chip(t('rp_net'), _rpM(b.tot.netC))}${chip(t('rp_vat'), _rpM(b.tot.vatC))}${chip(t('rp_total'), _rpM(b.tot.grandC))}</div>`;
    } else {
        html += `<div class="d2chips">${chip(t('rp_sum'), _rpM(b.tot.grandC))}</div>`;
    }
    if (b.inc.length) {   // v1071/v1072: кнопка языка (как в настройках) и кнопка «PDF»; справа остаётся место для других форматов
        html += `<div style="display:flex; align-items:center; gap:8px; margin:0 0 8px;">
            <button type="button" class="lang-pick-btn" style="min-height:30px; padding:0 12px;" onclick="docRepOpenLangPicker()" title="${_rpEsc(t('rp_pdf_lang'))}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path stroke-linecap="round" d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg>
                <span>${_rpEsc(_rpPdfLang().toUpperCase())}</span></button>
            <button type="button" class="d2btn" onclick="docRepPdf()">${_rpEsc(t('rp_pdf_btn'))}</button></div>`;
    }
    html += `<div class="d2hint" style="display:flex; justify-content:space-between;"><span>${b.inc.length} ${_rpEsc(nWord(b.inc.length, 'rp_inv'))}${(b.vatMode && b.byRate.length === 1) ? ' \u00b7 ' + _rpEsc(t('rp_rate')) + ': ' + _rpEsc(_rpPct(b.byRate[0].rate)) : ''}</span><span>${_rpEsc(t('rp_by_date'))}</span></div>`;

    if (b.vatMode && b.byRate.length > 1) {
        html += `<div class="d2g" style="padding:10px 14px;"><div style="font-size:13px; font-weight:700; color:#322f28; margin-bottom:6px;">${_rpEsc(t('rp_by_rate'))}</div>
            <table style="width:100%; table-layout:fixed; border-collapse:collapse; font-size:12px; color:#3c3a34;">
            <tr style="color:#8d887b;"><td style="width:15%; padding:3px 0;">${_rpEsc(t('rp_rate'))}</td><td style="width:29%; text-align:right;">${_rpEsc(t('rp_net'))}</td><td style="width:26%; text-align:right;">${_rpEsc(t('rp_vat'))}</td><td style="width:30%; text-align:right;">${_rpEsc(t('rp_total'))}</td></tr>
            ${b.byRate.map(g => `<tr style="border-top:1px solid #f0ebde;"><td style="padding:5px 0;">${_rpEsc(_rpPct(g.rate))}</td><td style="text-align:right;">${_rpEsc(_rpM(g.netC))}</td><td style="text-align:right;">${_rpEsc(_rpM(g.vatC))}</td><td style="text-align:right;">${_rpEsc(_rpM(g.netC + g.vatC))}</td></tr>`).join('')}
            <tr style="border-top:1px solid #cfc8b4; font-weight:700;"><td style="padding:5px 0;">${_rpEsc(t('rp_sum'))}</td><td style="text-align:right;">${_rpEsc(_rpM(b.tot.netC))}</td><td style="text-align:right;">${_rpEsc(_rpM(b.tot.vatC))}</td><td style="text-align:right;">${_rpEsc(_rpM(b.tot.grandC))}</td></tr>
            </table></div>`;
    }

    if (b.inc.length) {
        const hdr = b.vatMode ? `<div style="padding:8px 10px 6px; background:#faf7ee; border-bottom:1px solid #f0ebde;">${_rpGridRow('', '%', t('rp_net'), t('rp_vat'), t('rp_total'), 'color:#8d887b; font-size:11px;', false, true)}</div>` : '';
        html += `<div class="d2g">${hdr}${b.inc.map(d => _rpRowHtml(d, b.vatMode, withYear)).join('')}</div>`;
    } else {
        html += `<div class="d2hint" style="text-align:center; padding:14px 0;">${_rpEsc(t('rp_empty'))}</div>`;
    }

    // «Не вошло»: счета без НДС (только у пекарни на НДС) и по отменённым / удалённым заказам
    const skipParts = [];
    if (b.skipNoVat.length) skipParts.push(t('rp_skip_novat').replace('{n}', String(b.skipNoVat.length)));
    if (b.skipCancel.length) skipParts.push(t('rp_skip_cancel').replace('{n}', String(b.skipCancel.length)));
    if (skipParts.length) {
        const list = [...b.skipNoVat.map(d => [d, t('rp_why_novat')]), ...b.skipCancel.map(d => [d, t('rp_why_cancel')])];
        html += `<div style="font-size:12px; color:#6b675d; display:flex; justify-content:space-between; gap:8px; margin:6px 2px; cursor:pointer;" onclick="docRepToggle('skip')">
            <span>${_rpEsc(t('rp_skip').replace('{list}', skipParts.join(', ')))}</span><span>${_RP.open.skip ? '&#9662;' : '&rsaquo;'}</span></div>`;
        if (_RP.open.skip) {
            html += `<div class="d2g">${list.map(([d, why]) => `<div class="d2o" style="cursor:default;"><div class="l"><div class="a">${_rpEsc(d.custName)}</div><div class="b">${_rpEsc(formatDateDM(d.date, withYear) + ' · ' + (d.number || ''))}</div></div><div class="r"><b>${_rpEsc(_rpM(d.grandC))}</b><div>${_rpEsc(why)}</div></div></div>`).join('')}</div>`;
        }
    }
    // Юрлица без кода НДС: подсказка до подачи отчёта (отчёт не блокируется)
    if (b.noCode.length) {
        html += `<div class="d2warn" style="cursor:pointer; display:flex; justify-content:space-between; gap:8px; margin-top:8px;" onclick="docRepToggle('code')">
            <span>${_rpEsc(t('rp_nocode').replace('{n}', String(b.noCode.length)))}</span><span>${_RP.open.code ? '&#9662;' : '&rsaquo;'}</span></div>`;
        if (_RP.open.code) {
            html += `<div class="d2g">${b.noCode.map(d => `<div class="d2o" style="cursor:default;"><div class="l"><div class="a">${_rpEsc(d.custName)}</div><div class="b">${_rpEsc(formatDateDM(d.date, withYear) + ' · ' + (d.number || ''))}</div></div><div class="r"><b>${_rpEsc(_rpM(d.grandC))}</b></div></div>`).join('')}</div>`;
        }
    }
    box.innerHTML = html;
}

// ---- PDF отчёта (v1071): А4 (или Letter) альбомный; язык выбирается отдельно от языка приложения ----
const _RP_PDF_LANG_KEY = 'rp_pdf_lang';
function _rpPdfLang() {
    let l = null;
    try { l = localStorage.getItem(_RP_PDF_LANG_KEY); } catch (e) { /* не критично */ }
    if (l && AVAILABLE_LANGS.includes(l)) return l;
    const f = (typeof docLangFixed === 'function') ? docLangFixed() : null;   // США, Канада — английский
    const c = f || (typeof currentLang !== 'undefined' ? currentLang : 'en');
    return AVAILABLE_LANGS.includes(c) ? c : 'en';
}
// Выбор языка отчёта — тот же список, что в настройках (окно langPickerModal), но выбор относится только к файлу отчёта
function docRepOpenLangPicker() {
    const list = document.getElementById('langPickerList'), modal = document.getElementById('langPickerModal');
    if (!list || !modal) return;
    const cur = _rpPdfLang();
    list.innerHTML = AVAILABLE_LANGS.map(code => {
        const meta = LANG_META[code], selected = code === cur;
        const draftBadge = meta.draft ? `<span class="lang-draft-badge">${t('lang_draft_badge')}</span>` : '';
        return `<div class="lang-list-item${selected ? ' selected' : ''}" onclick="docRepSetPdfLang('${code}')">
            <span>${meta.native} <span class="lang-native-hint">${meta.english}</span>${draftBadge}</span>
            ${selected ? '<svg class="lang-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5"/></svg>' : ''}
        </div>`;
    }).join('');
    modal.style.display = 'flex';
}
function docRepSetPdfLang(l) {
    const m = document.getElementById('langPickerModal'); if (m) m.style.display = 'none';
    if (!AVAILABLE_LANGS.includes(l)) return;
    try { localStorage.setItem(_RP_PDF_LANG_KEY, l); } catch (e) { /* не критично */ }
    renderDocReport();
}
// Имя файла: «Название пекарни - Счета за ноябрь 2026.pdf» (на языке отчёта; без символов, запрещённых в именах файлов)
function _rpFileName(lang) {
    const r = _rpRange();
    let p;
    if (_RP.mode === 'month') p = new Date(_RP.y, _RP.m - 1, 1).toLocaleDateString(lang, { month: 'long' }) + ' ' + _RP.y;
    else if (_RP.mode === 'quarter') p = tLang('rp_quarter', lang).replace('{q}', String(Math.floor((_RP.m - 1) / 3) + 1)).replace('{y}', String(_RP.y));
    else if (_RP.mode === 'year') p = String(_RP.y);
    else p = formatDateDMY(r.from) + ' - ' + formatDateDMY(r.to);
    let base = tLang('rp_file', lang).replace('{p}', p);
    const nm = String(typeof currentOrgName !== 'undefined' ? currentOrgName : '').trim();
    if (nm) base = nm + ' - ' + base;
    base = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    return base + '.pdf';
}
async function docRepPdf() {
    if (!_RP.docs) return;
    const lang = _rpPdfLang();
    let loading = true;
    showLoading();
    try {
        if (typeof currentLang !== 'undefined' && lang !== currentLang && typeof ensureLangLoaded === 'function') await ensureLangLoaded(lang);
        const L = k => tLang(k, lang);
        const b = _rpBuild(), r = _rpRange(), vatMode = b.vatMode;
        const pdf = await createPdfDoc(typeof orgCountryCode === 'function' ? orgCountryCode() : undefined, 'l');
        const pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight(), mx = 12;
        const cur = (typeof CURRENCY_SYMBOLS !== 'undefined' && CURRENCY_SYMBOLS[currentOrgCurrency]) || currentOrgCurrency || '';

        // Шапка: пекарня, название отчёта, период; справа — дата формирования, число счетов, валюта
        pdf.setFont('Roboto', 'bold'); pdf.setFontSize(16); pdf.setTextColor(...PDF_COLORS.textDark);
        pdf.text(String(typeof currentOrgName !== 'undefined' ? currentOrgName : ''), mx, 15);
        pdf.setFontSize(13);
        pdf.text(L('rp_title'), mx, 23);
        pdf.setFont('Roboto', 'normal'); pdf.setFontSize(9.5); pdf.setTextColor(...PDF_COLORS.textGray);
        pdf.text(`${L('rp_pdf_period')}: ${formatDateDMY(r.from)} — ${formatDateDMY(r.to)}  ·  ${L('rp_by_date')}`, mx, 29);
        pdf.text(`${L('rp_pdf_created')}: ${formatDateDMY(getLocalDateStr(0))}`, pageW - mx, 15, { align: 'right' });
        pdf.text(L('rp_pdf_count').replace('{n}', String(b.inc.length)), pageW - mx, 21, { align: 'right' });
        pdf.text(`${L('rp_pdf_cur')}: ${cur}`, pageW - mx, 27, { align: 'right' });

        const sumFill = [244, 241, 232];
        const sumCell = txt => ({ content: txt, styles: { fontStyle: 'bold', fillColor: sumFill } });
        const body = [];
        b.inc.forEach(d => {
            const num = (d.number || '') + (d.kind === 'cons' ? ' (' + L('rp_cons') + ')' : '');
            if (!vatMode) { body.push([formatDateDMY(d.date), num, d.custName, _rpN(d.grandC)]); return; }
            const rs = d.byRate.length ? d.byRate : [{ rate: 0, netC: d.netC, vatC: d.vatC }];
            rs.forEach((g, i) => body.push([i ? '' : formatDateDMY(d.date), i ? '' : num, i ? '' : d.custName, i ? '' : (d.buyerVat || ''),
                _rpPct(g.rate), _rpN(g.netC), _rpN(g.vatC), _rpN(g.netC + g.vatC)]));
            if (rs.length > 1) body.push([sumCell(''), sumCell(''), sumCell(L('rp_sum')), sumCell(''), sumCell(''), sumCell(_rpN(d.netC)), sumCell(_rpN(d.vatC)), sumCell(_rpN(d.grandC))]);
        });
        const head = vatMode
            ? [[L('rp_pdf_date'), L('rp_pdf_number'), L('rp_pdf_client'), L('rp_buyer_vat'), '%', L('rp_net'), L('rp_vat'), L('rp_total')]]
            : [[L('rp_pdf_date'), L('rp_pdf_number'), L('rp_pdf_client'), L('rp_sum')]];
        const foot = vatMode
            ? [['', '', L('rp_sum'), '', '', _rpN(b.tot.netC), _rpN(b.tot.vatC), _rpN(b.tot.grandC)]]
            : [['', '', L('rp_sum'), _rpN(b.tot.grandC)]];
        const colStyles = vatMode
            ? { 0: { cellWidth: 22 }, 1: { cellWidth: 36 }, 3: { cellWidth: 36 }, 4: { cellWidth: 14, halign: 'right' }, 5: { cellWidth: 26, halign: 'right' }, 6: { cellWidth: 24, halign: 'right' }, 7: { cellWidth: 28, halign: 'right' } }
            : { 0: { cellWidth: 26 }, 1: { cellWidth: 42 }, 3: { cellWidth: 36, halign: 'right' } };
        pdf.autoTable({
            startY: 34, margin: { top: 14, bottom: 14, left: mx, right: mx },
            head, body, foot, showHead: 'everyPage', showFoot: 'lastPage', rowPageBreak: 'avoid',
            headStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 8.5 },
            footStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 },
            columnStyles: colStyles,
            styles: { fontSize: 8.5, cellPadding: 1.8, font: 'Roboto', textColor: PDF_COLORS.textDark, lineColor: [225, 220, 205], lineWidth: 0.1 },
        });

        // Итоги по ставкам — только при двух и более ставках
        if (vatMode && b.byRate.length > 1) {
            let y = pdf.lastAutoTable.finalY + 9;
            if (y > pageH - 50) { pdf.addPage(); y = 18; }
            pdf.setFont('Roboto', 'bold'); pdf.setFontSize(11); pdf.setTextColor(...PDF_COLORS.textDark);
            pdf.text(L('rp_by_rate'), mx, y);
            pdf.autoTable({
                startY: y + 3, margin: { left: mx, right: mx }, tableWidth: 120,
                head: [['%', L('rp_net'), L('rp_vat'), L('rp_total')]],
                body: b.byRate.map(g => [_rpPct(g.rate), _rpN(g.netC), _rpN(g.vatC), _rpN(g.netC + g.vatC)]),
                foot: [[L('rp_sum'), _rpN(b.tot.netC), _rpN(b.tot.vatC), _rpN(b.tot.grandC)]], showFoot: 'lastPage',
                headStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 8.5 }, footStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 },
                columnStyles: { 0: { cellWidth: 24 }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
                styles: { fontSize: 8.5, cellPadding: 1.8, font: 'Roboto', textColor: PDF_COLORS.textDark, lineColor: [225, 220, 205], lineWidth: 0.1 },
            });
        }

        // Номера страниц
        const n = pdf.internal.getNumberOfPages();
        for (let i = 1; i <= n; i++) {
            pdf.setPage(i); pdf.setFont('Roboto', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...PDF_COLORS.textGray);
            pdf.text(L('rp_pdf_page').replace('{n}', String(i)).replace('{m}', String(n)), pageW / 2, pageH - 6, { align: 'center' });
        }
        hideLoading(); loading = false;
        await pdfSaveOrShare(pdf, _rpFileName(lang));
    } catch (e) {
        console.error('Отчёт по счетам: ошибка PDF', e);
        if (loading) { hideLoading(); loading = false; }
        showInfo(String((e && e.message) || t('error_save_check_connection')));
    } finally { if (loading) hideLoading(); }
}

async function openDocReport() {
    if (!docs2Allowed()) return;
    _rpInit();
    _RP.open = { skip: false, code: false };
    _RP.docs = null;
    openAppPage('docRepPage');
    await docRepReload();
}
(window._appPageOnShow = window._appPageOnShow || {}).docRepPage = () => renderDocReport();

// ---- Плитка «Отчёты» в разделе «Документы» (вариант Б, v1076): текущий месяц «идёт» + прошлый месяц «закрыт» с НДС и замечаниями ----
// Оба месяца считаются тем же расчётом, что и сам отчёт (_rpFetch + _rpBuild), поэтому числа на плитке совпадают с отчётом.
// Грузится фоном после показа раздела; пока нет данных — прочерк. Замечания — только по закрытому месяцу: заказы без счёта и юрлица без кода НДС
// (в текущем месяце заказ без счёта — это обычная работа, он ещё не выставлен).
let _rpTile = null;   // { org, cur:{from,c,n}, prev:{from,c,vatC,n,todo,noCode}, vatMode, at }
let _rpTileBusy = false;
function rpTileData() { return (_rpTile && _rpTile.org === currentOrgId) ? _rpTile : null; }
function rpInvalidateTile() { if (_rpTile) _rpTile.at = 0; }
function rpMonthName(from) {
    const nm = new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, 1).toLocaleDateString(typeof currentLang !== 'undefined' ? currentLang : 'en', { month: 'long' });
    return nm.charAt(0).toUpperCase() + nm.slice(1);
}
async function rpRefreshTile() {
    if (_rpTileBusy) return;
    if (_rpTile && _rpTile.org === currentOrgId && Date.now() - _rpTile.at < 60000) return;
    _rpTileBusy = true;
    try {
        const org = currentOrgId;
        const today = getLocalDateStr(0);
        const y = Number(today.slice(0, 4)), mc = Number(today.slice(5, 7));
        let py = y, pm = mc - 1;
        if (pm < 1) { pm = 12; py -= 1; }
        const rCur = _rpRangeOf('month', y, mc), rPrev = _rpRangeOf('month', py, pm);
        const [docsCur, docsPrev] = await Promise.all([_rpFetch(rCur.from, rCur.to), _rpFetch(rPrev.from, rPrev.to)]);
        const bCur = _rpBuild(docsCur, rCur), bPrev = _rpBuild(docsPrev, rPrev);
        if (org === currentOrgId) {
            _rpTile = {
                org, vatMode: bPrev.vatMode, at: Date.now(),
                cur: { from: rCur.from, c: bCur.tot.grandC, n: bCur.inc.length },
                prev: { from: rPrev.from, c: bPrev.tot.grandC, vatC: bPrev.tot.vatC, n: bPrev.inc.length, todo: bPrev.todoN, noCode: bPrev.noCode.length },
            };
            if (typeof appPageTop === 'function' && appPageTop() === 'docs2HomePage' && typeof docs2RenderHome === 'function') docs2RenderHome();
        }
    } catch (e) {
        console.error('Плитка «Отчёты»: ошибка загрузки', e);
    } finally { _rpTileBusy = false; }
}
