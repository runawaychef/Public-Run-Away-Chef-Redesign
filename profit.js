// ==================== ПРИБЫЛЬ ПЕКАРНИ (Программа-35, v1108, этап 6 «Расходов») ====================
// С даты «Учёт расходов с даты» (organizations.expenses_from) прибыль = выручка без налога + удержанные задатки − все расходы
// (без вычитаемого налога; расход относится к месяцу по дате документа). Месяцы до даты и пекарни без даты — по-старому (orderProfit).
// Пока только id1 и id34 (_d2NewTiles); цифры и настройку видит только владелец.
// Зависит от: db, orders, cancelledOrders, money.js, expenses.js (expLoadCategories), expenses-form.js (expTotalsCalc, expTaxWord),
// dashboard.js, stats.js, calendar.js, helpers.js.

let _bp = null;          // { org, owner, at, from, items, err }
let _bpBusy = false;
let _bpPer = { mode: 'month', ym: null };   // период на странице «Выручка»
let _bpFromSet = '';     // значение в настройках пекарни

function bpEligible() { return typeof _d2NewTiles === 'function' && _d2NewTiles(); }
function bpIsOwner() {
    return typeof currentOrgRole !== 'undefined' && currentOrgRole === 'owner'
        && typeof currentEmployee !== 'undefined' && !!(currentEmployee && currentEmployee.is_owner);
}
function bpReset() { _bp = null; }

async function _bpAll(build) {   // Supabase отдаёт не больше 1000 строк за раз
    const res = [];
    for (let i = 0; ; i += 1000) {
        const { data, error } = await build().range(i, i + 999);
        if (error) throw error;
        res.push(...(data || []));
        if (!data || data.length < 1000) return res;
    }
}

async function bpEnsure() {
    if (_bpBusy || !bpEligible()) return;
    const org = currentOrgId, owner = bpIsOwner();
    if (_bp && _bp.org === org && _bp.owner === owner && Date.now() - _bp.at < 60000) return;
    _bpBusy = true;
    let next = { org, owner, at: Date.now(), from: '', items: [], err: false };
    try {
        const { data, error } = await db.from('organizations').select('expenses_from').eq('id', org).single();
        if (error) throw error;
        next.from = data && data.expenses_from ? String(data.expenses_from).slice(0, 10) : '';
        if (next.from && owner) {
            if (!(await expLoadCategories(false))) throw new Error('categories');
            const items = (await _bpAll(() => db.from('expenses').select('*').eq('org_id', org).gte('doc_date', next.from).is('archived_at', null).order('id')))
                .map(x => ({ ...x, lines: [] }));
            if (items.length) {
                const byId = new Map(items.map(x => [x.id, x]));
                (await _bpAll(() => db.from('expense_lines').select('*').eq('org_id', org).order('id')))
                    .forEach(l => { const it = byId.get(l.expense_id); if (it) it.lines.push(l); });
            }
            next.items = items;
        }
    } catch (e) {
        console.error('Прибыль пекарни: ошибка загрузки', e);
        next.err = true;
    } finally { _bpBusy = false; }
    if (org !== currentOrgId) return;
    _bp = next;
    _bpRedraw();
}

function _bpRedraw() {
    try { if (typeof renderDashboard === 'function') renderDashboard(); } catch (e) { console.error(e); }
    if (typeof appPageTop !== 'function') return;
    const top = appPageTop();
    if (top === 'dashRevPage') dashRevRender();
    else if (top === 'statsRevPage') srvRender();
    const sh = document.getElementById('statsHome');
    if (!top && sh && sh.offsetParent && typeof statsRenderHome === 'function') statsRenderHome();
}

function _bpNextMonth(ym) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); }
function _bpShift(ym, d) { const k = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + d; return Math.floor(k / 12) + '-' + String(k % 12 + 1).padStart(2, '0'); }

// Какую прибыль показывать за период, который кончается перед toExcl:
// old — по-старому; bakery — прибыль пекарни; hidden — не владелец; wait — грузится; err — не загрузилось
function bpState(toExcl) {
    if (!bpEligible()) return 'old';
    bpEnsure();
    if (!_bp || _bp.org !== currentOrgId || _bp.owner !== bpIsOwner()) return 'wait';
    if (_bp.err) return 'err';
    if (!_bp.from || toExcl <= _bp.from) return 'old';
    return bpIsOwner() ? 'bakery' : 'hidden';
}
function bpMonthState(ym) { return bpState(_bpNextMonth(ym) + '-01'); }

function _bpDayOf(ts) {
    const tz = typeof currentOrgTimezone !== 'undefined' && currentOrgTimezone ? currentOrgTimezone : undefined;
    try { return new Date(ts).toLocaleDateString('en-CA', { timeZone: tz }); } catch (e) { return String(ts).slice(0, 10); }
}

// Расчёт за [from, toExcl). Только для состояния bakery. Деньги в центах.
function bpCalc(from, toExcl) {
    const start = from < _bp.from ? _bp.from : from;
    const inR = d => d >= start && d < toExcl;
    const c = v => Math.round(v * 100 + (v < 0 ? -1e-7 : 1e-7));
    const list = (typeof orders !== 'undefined' ? orders : []).filter(o => isOrderSaved(o) && o.date && inR(String(o.date).slice(0, 10)));
    let grossC = 0, vatC = 0, netC = 0, retC = 0;
    list.forEach(o => { grossC += c(orderGrandTotal(o)); vatC += c(orderVatAmount(o)); netC += c(orderAfterDiscount(o)); });
    (typeof cancelledOrders !== 'undefined' ? cancelledOrders : []).forEach(o => {
        if (Number(o.cancel_retained) > 0 && o.cancelled_at && inR(_bpDayOf(o.cancelled_at))) retC += c(Number(o.cancel_retained));
    });
    const e = expTotalsCalc(_bp.items.filter(x => inR(String(x.doc_date).slice(0, 10))));
    const baseC = netC + retC, profitC = baseC - e.expC;
    return { start, list, grossC, vatC, netC, retC, expC: e.expC, cats: e.cats, baseC, profitC, profit: profitC / 100, base: baseC / 100 };
}
function bpCalcMonth(ym) { return bpCalc(ym + '-01', _bpNextMonth(ym) + '-01'); }

// ---------- Страница «Выручка»: расчёт и периоды ----------
function _bpCurYm() { return String(getLocalDateStr(0)).slice(0, 7); }
function bpPageReset() { _bpPer = { mode: 'month', ym: null }; }
function _bpBounds() {
    const ym = _bpPer.ym || _bpCurYm(), y = ym.slice(0, 4);
    if (_bpPer.mode === 'year') return { from: y + '-01-01', to: (+y + 1) + '-01-01', step: 12 };
    if (_bpPer.mode === 'quarter') {
        const f = y + '-' + String(Math.floor((+ym.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0');
        return { from: f + '-01', to: _bpShift(f, 3) + '-01', step: 3 };
    }
    return { from: ym + '-01', to: _bpNextMonth(ym) + '-01', step: 1 };
}
function bpSetMode(mode) { _bpPer = { mode, ym: null }; dashRevRender(); }
function bpMove(d) { _bpPer.ym = _bpShift(_bpPer.ym || _bpCurYm(), d * _bpBounds().step); dashRevRender(); }
function bpPageIsCurrentMonth() { return _bpPer.mode === 'month' && (!_bpPer.ym || _bpPer.ym === _bpCurYm()); }

function _bpTitle() {
    const b = _bpBounds(), y = b.from.slice(0, 4);
    if (_bpPer.mode === 'year') return y;
    if (_bpPer.mode === 'quarter') return t('rp_quarter').replace('{q}', String(Math.floor((+b.from.slice(5, 7) - 1) / 3) + 1)).replace('{y}', y);
    let n;
    try { n = new Date(Date.UTC(+y, +b.from.slice(5, 7) - 1, 1)).toLocaleDateString(currentLang, { month: 'long', timeZone: 'UTC' }); } catch (e) { n = b.from.slice(5, 7); }
    return n.charAt(0).toUpperCase() + n.slice(1) + ' ' + y;
}
function bpPageTitle() { return _bpTitle(); }

function bpChipsHtml() {
    const b = _bpBounds();
    const chips = [['month', 'stcl_month'], ['quarter', 'stcl_quarter'], ['year', 'stcl_year']].map(([k, key]) =>
        `<button class="stcl-chip${_bpPer.mode === k ? ' on' : ''}" onclick="bpSetMode('${k}')">${escapeHtml(t(key))}</button>`).join('');
    const prevOff = !_bp || b.from <= _bp.from, nextOff = b.to > getLocalDateStr(0);
    const arrow = (d, sign, off) => `<button type="button" class="stcl-chip" style="flex:0 0 56px;${off ? 'opacity:.3' : ''}" ${off ? 'disabled' : ''} onclick="bpMove(${d})">${sign}</button>`;
    return `<div class="stcl-chips">${chips}</div><div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">`
        + arrow(-1, '&lsaquo;', prevOff) + `<b style="font-size:14px; color:#322f28;">${escapeHtml(_bpTitle())}</b>` + arrow(1, '&rsaquo;', nextOff) + '</div>';
}

function _bpTax(key) { return t(key).split('{tax}').join(expTaxWord()); }
function _bpRow(label, value, style) { return `<div class="drev-row"><span>${escapeHtml(label)}</span><b${style ? ` style="${style}"` : ''}>${escapeHtml(value)}</b></div>`; }
function _bpMoney(c) { return (c < 0 ? '\u2212' : '') + _dashMoney(Math.abs(c) / 100); }

function bpProfitRowHtml(k) {
    const pct = k.baseC > 0 ? ` · ${Math.round(k.profitC / k.baseC * 100)}%` : '';
    return _bpRow(t('bp_profit_bakery') + pct, _bpMoney(k.profitC), 'color:#8a6410');
}
function bpCalcCardHtml(k) {
    const hasTax = k.vatC !== 0;
    let h = `<div class="stcl-card"><div class="drev-cap">${escapeHtml(t('bp_calc'))}</div>`;
    if (hasTax) h += _bpRow(_bpTax('bp_rev_gross'), _bpMoney(k.grossC)) + _bpRow(_bpTax('bp_sales_tax'), _bpMoney(-k.vatC)) + _bpRow(_bpTax('bp_rev_net'), _bpMoney(k.netC));
    else h += _bpRow(t('bp_rev'), _bpMoney(k.netC));
    if (k.retC) h += _bpRow(t('bp_retained'), _bpMoney(k.retC));
    h += k.cats.map(x => _bpRow(x.name, _bpMoney(-x.c))).join('');
    h += _bpRow(t('bp_exp_total'), _bpMoney(-k.expC));
    h += `<div class="drev-row"><span style="color:#322f28; font-weight:700;">${escapeHtml(t('bp_profit_bakery'))}</span><b style="font-size:17px; color:${k.profitC < 0 ? '#a3493d' : '#8a6410'};">${escapeHtml(_bpMoney(k.profitC))}</b></div>`;
    const taxNote = typeof expTaxMode === 'function' && expTaxMode() === 'recover';
    h += `<div class="stcl-lbl" style="margin-top:8px;">${escapeHtml(_bpTax(taxNote ? 'bp_note' : 'bp_note_novat').replace('{date}', formatDateDMY(_bp.from)))}</div></div>`;
    return h;
}

// ---------- Настройки пекарни: «Учёт расходов с даты» ----------
async function bpCompanyRender() {
    const card = document.getElementById('cmpExpFromCard');
    if (!card) return;
    card.classList.add('hidden');
    if (!bpEligible() || !bpIsOwner()) return;
    const org = currentOrgId;
    try {
        const { data, error } = await db.from('organizations').select('expenses_from').eq('id', org).single();
        if (error) throw error;
        if (org !== currentOrgId) return;
        _bpFromSet = data && data.expenses_from ? String(data.expenses_from).slice(0, 10) : '';
        calSetFieldValue('cmpExpFrom', 'cmpExpFromLabel', _bpFromSet);
        card.classList.remove('hidden');
    } catch (e) { console.error('Дата учёта расходов: ошибка загрузки', e); }
}

async function bpSaveFrom(iso) {
    const v = iso ? String(iso).slice(0, 8) + '01' : '';   // всегда первое число месяца
    const revert = () => calSetFieldValue('cmpExpFrom', 'cmpExpFromLabel', _bpFromSet);
    if (v === _bpFromSet) { revert(); return; }
    const org = currentOrgId;
    try {
        if (v) {
            const { count, error } = await db.from('expenses').select('id', { count: 'exact', head: true }).eq('org_id', org).is('archived_at', null).lt('doc_date', v);
            if (error) throw error;
            if (count > 0 && !(await showConfirm(t('bp_from_warn').replace('{n}', String(count))))) { revert(); return; }
        }
        await updateChecked(db.from('organizations').update({ expenses_from: v || null }).eq('id', org));
        _bpFromSet = v;
        calSetFieldValue('cmpExpFrom', 'cmpExpFromLabel', v);
        bpReset();
        bpEnsure();
        showAutosaveToast();
    } catch (e) {
        revert();
        if (String(e && e.message).includes('EXPENSES_FROM_HAS_EXPENSES')) showInfo(t('bp_from_has'));
        else showDbError(e, t('error_save_check_connection'));
    }
}
