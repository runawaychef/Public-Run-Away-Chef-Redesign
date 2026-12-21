// ==================== НОВЫЙ РАЗДЕЛ «ДОКУМЕНТЫ» — шаг 1: главный экран (31.10.2026) ====================
// Раздел «Документы» (новый, 1.11.2026): доступен всем при включённом учёте документов. documents.js остаётся как источник данных (_docsLoad и др.), его страница из интерфейса отключена.
// Новый раздел ТОЛЬКО ЧИТАЕТ: данные грузит старая функция _docsLoad() (documents.js), статусы считает
// _docsInvStatus() оттуда же. Ничего не пишет в базу.
// Главный документ для пекаря — заказ: «К выставлению» считается по заказам (orderNeedsInvoice, orders.js),
// остальные плитки — по документам (счета, сводные, накладные).
// Откат: убрать кнопку #docs2Btn и страницу #docs2HomePage из index.html, блок CSS DOCS2, <script> documents2.js,
// строку в refreshDocsVisibility (payments.js), строки docs2 в helpers.js (_appPageShowTop).
// Следующие шаги: страницы плиток (Ждут оплаты / Просрочено / Оплачены / К выставлению / Накладные / Все документы).
// Зависит от: _docsLoad, _docsAll, _docsInvStatus, _docsDayDiff (documents.js), orders, orderNeedsInvoice,
//             orderGrandTotal, docsEnabled, _anyIssuedDocs (payments.js), formatMoney, getLocalDateStr,
//             openAppPage (helpers.js), showLoading/hideLoading/showInfo, escapeHtml, t.

// Кому показывать раздел «Документы»: всем, у кого включён учёт документов (режим «По счёту») или уже есть выставленные документы.
// С 1.11.2026 — для всех организаций; старый раздел из «Заказов» отключён (код documents.js остаётся как источник данных).
function docs2Allowed() {
    const on = (typeof docsEnabled === 'function' && docsEnabled()) || (typeof _anyIssuedDocs === 'function' && _anyIssuedDocs());
    return !!on;
}

function refreshDocs2Visibility() {
    const b = document.getElementById('docs2Btn');
    if (b) b.classList.toggle('hidden', !docs2Allowed());
}

async function openDocs2Home() {
    if (!docs2Allowed()) return;
    showLoading();
    const _t0 = performance.now(); // ВРЕМЕННО: диагностика скорости
    // 2.11: платежи грузим ПАРАЛЛЕЛЬНО со списком документов (раньше — после него, лишнее ожидание сети). _d2LoadPaid ошибки глотает сама.
    const _paidP = _d2LoadPaid();
    try {
        await _docsLoad();
    } catch (e) {
        console.error('Документы 2: ошибка загрузки', e);
        hideLoading();
        showInfo(t('error_save_check_connection'));
        return;
    }
    const _t1 = performance.now();
    await _paidP;
    const _t2 = performance.now();
    hideLoading();
    if (typeof rpInvalidateTile === 'function') rpInvalidateTile();   // при открытии раздела плитка «Отчёты» пересчитывается
    openAppPage('docs2HomePage');
    docs2RenderHome();
    window._d2Diag = { load: Math.round(_t1 - _t0), paid: Math.round(_t2 - _t1), render: Math.round(performance.now() - _t2), total: Math.round(performance.now() - _t0) };
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2HomePage = () => docs2RenderHome();

// Реальные поступления денег за текущий месяц — по дате платежа (order_payments.paid_at), а не по дате документа.
// null — не удалось загрузить (плитка покажет прочерк).
// Текущий и прошлый месяц (YYYY-MM) по локальной дате
function _d2Months() {
    const p = String(getLocalDateStr(0)).split('-').map(Number);
    const cur = p[0] + '-' + String(p[1]).padStart(2, '0');
    const pd = new Date(p[0], p[1] - 2, 1);
    const prev = pd.getFullYear() + '-' + String(pd.getMonth() + 1).padStart(2, '0');
    return { cur, prev };
}
let _d2Paid = null;
async function _d2LoadPaid() {
    _d2Paid = null;
    try {
        const mm = _d2Months();
        // v955: без потолка в 5000 строк — страницы по 1000 до конца
        const { data, error } = await fetchAllRows(() => db.from('order_payments').select('order_id, amount, paid_at, kind')
            .eq('org_id', currentOrgId).gte('paid_at', mm.prev + '-01').order('id'));
        if (error) throw error;
        let c = 0, n = 0, pc = 0;
        const curRows = [];   // v1078: платежи текущего месяца (заказ + сумма) — для строк клиентов на плитке «Оплачены»
        (data || []).forEach(p => {
            if (p.kind === 'to_credit' || p.kind === 'from_credit') return;   // v946: переносы аванса — не реальные деньги
            const m = String(p.paid_at || '').slice(0, 7), cc = Math.round(Number(p.amount || 0) * 100);
            if (m === mm.cur) { c += cc; n++; curRows.push({ oid: p.order_id, c: cc }); } else if (m === mm.prev) { pc += cc; }
        });
        _d2Paid = { c, n, pc, rows: curRows };
    } catch (e) {
        console.error('Документы 2: ошибка загрузки платежей', e);
    }
}

function docs2Soon() { showInfo(t('docs2_next_step')); }

// Число и валюта: «259.08 €» → 259.08 + маленькая «€» (как в плитках «Статистики»)
function _d2Money(c) {
    const s = formatMoney((c || 0) / 100);
    const i = s.lastIndexOf(' ');
    return i < 0 ? escapeHtml(s) : escapeHtml(s.slice(0, i)) + '<small>&nbsp;' + escapeHtml(s.slice(i + 1)) + '</small>';
}

const _D2_ICONS = {
    inbox: '<path d="M12 3v10M8 9l4 4 4-4"/><path d="M4 13v6a2 2 0 002 2h12a2 2 0 002-2v-6"/>',
    report: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    plus:  '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 15h6M13 12v6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12.3 2.8 2.8L16 9.5"/>',
    dn:    '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.7"/><circle cx="17" cy="17.5" r="1.7"/>',
    all:   '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    half:  '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    exp:   '<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 15v4h14v-4"/>'
};
function _d2Icon(key) {
    return `<svg class="dashboard-card__ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_D2_ICONS[key]}</svg>`;
}

// Плитка 8-шт. главного экрана: заголовок (+ число-значок справа), крупное значение по центру, подвал «слева — справа».
// footR выводится как простой текст (без разметки).
// Строки под числом: [подпись, значение, красная?, число в скобках]. Длинная подпись сокращается, число в скобках остаётся.
function _d2ExRows(lines) {
    return lines.map(l => `<div class="${l[2] ? 'red' : ''}"><span><u class="nm">${escapeHtml(l[0])}</u>${l[3] ? `<u class="ct">&nbsp;(${escapeHtml(String(l[3]))})</u>` : ''}</span><b>${escapeHtml(l[1])}</b></div>`).join('');
}
function _d2Tile(o) {
    const pill = (o.pill !== undefined && o.pill !== null && o.pill !== '') ? `<span class="d2pill">${escapeHtml(String(o.pill))}</span>` : '';
    const cap = o.cap ? `<span class="dc-cap">${escapeHtml(o.cap)}</span>` : '';
    const mid = o.mid ? `<span class="d2mid">${escapeHtml(o.mid)}</span>` : '';
    const ex = (o.lines && o.lines.length) ? `<div class="d2ex">${_d2ExRows(o.lines)}</div>` : '';
    const foot = (o.footL || o.footR) ? `<div class="dc-foot${o.footRed ? ' d2foot-red' : ''}"><span>${escapeHtml(o.footL || '')}</span><em>${escapeHtml(o.footR || '')}</em></div>` : '';
    return `<div class="dashboard-card dc2 d2t${o.cls ? ' ' + o.cls : ''}" role="button" tabindex="0" onclick="${o.click || 'docs2Soon()'}">
        <div class="dashboard-card__hd ${o.color}">${_d2Icon(o.icon)}<span class="dashboard-card__label">${escapeHtml(o.label)}</span>${pill}</div>
        <div class="dc-val${mid ? ' d2col' : ''}"><span class="dashboard-card__value">${o.value}</span>${cap}${mid}</div>
        ${ex}${foot}
    </div>`;
}

// ---- Неоплаченные заказы (главный документ — заказ). Считается так же, как «Ждут оплаты» в Дашборде:
// сохранённые заказы, не оплаченные полностью; сумма — остаток (заказ минус внесённые платежи). ----
function _d2Unpaid() {
    const today = getLocalDateStr(0);
    const docs = (typeof _docsAll !== 'undefined' && Array.isArray(_docsAll)) ? _docsAll : [];
    const out = [];
    (typeof orders !== 'undefined' ? orders : []).forEach(o => {
        if (!isOrderSaved(o)) return;
        const st = getOrderPaymentStatus(o);
        if (st.status === 'paid') return;
        const remC = Math.max(0, Math.round(st.grandAmt * 100) - Math.round(st.paidAmt * 100));
        const cons = docs.find(x => x.kind === 'cons' && !x.cancelled && (x.memberIds || []).indexOf(o.id) >= 0) || null;
        const inv = cons ? null : (docs.find(x => x.kind === 'inv' && x.orderId === o.id && !x.cancelled) || null);
        // Срок оплаты: у выставленного счёта — срок из документа (сводного или обычного), иначе срок, заданный в заказе
        const due = (cons && cons.due) || (inv && inv.due) || o.due_date || (typeof orderAutoDue === 'function' ? orderAutoDue(o) : null) || null;
        const over = !!due && due < today;
        out.push({ o, remC, paidC: Math.round(st.paidAmt * 100), partial: st.status === 'partial', over, due,
            overDays: over ? _docsDayDiff(due, today) : 0, cons, inv });
    });
    return out;
}


// v956: режим «по счёту» — единица учёта в «Ждут оплаты» (Документы) — неоплаченный счёт (обычный или сводный).
// Заказы без счёта сюда не входят (они в карточке «Без счёта»). Дашборд по-прежнему считает заказы.
function _d2ByInv() { return !window._d2FromDash && typeof docsEnabled === 'function' && docsEnabled(); }
function _d2UnpaidInvoices() {
    const today = getLocalDateStr(0);
    const map = new Map();
    const byCons = new Map();   // состав сводных счетов одним проходом (без перебора всех заказов для каждого счёта)
    (typeof orders !== 'undefined' ? orders : []).forEach(o => {
        if (o.consolidated_invoice_id && isOrderSaved(o)) { const a = byCons.get(o.consolidated_invoice_id); if (a) a.push(o); else byCons.set(o.consolidated_invoice_id, [o]); }
    });
    _d2Unpaid().forEach(u => {
        const d = u.cons || u.inv;
        if (!d) return;
        const key = u.cons ? 'c' + u.cons.consId : 'i' + u.inv.orderId;
        let g = map.get(key);
        if (!g) {
            const raw = u.cons ? (byCons.get(u.cons.consId) || [u.o]) : [u.o];
            const members = raw.map(o => {
                const st = getOrderPaymentStatus(o);
                const grandC = Math.round(st.grandAmt * 100);
                const paidC = Math.min(Math.round(st.paidAmt * 100), grandC);
                return { o, grandC, paidC, remC: Math.max(0, grandC - paidC) };
            }).sort((a, b) => String(a.o.date || '').localeCompare(String(b.o.date || ''))
                || String(a.o.order_number || '').localeCompare(String(b.o.order_number || '')) || (a.o.id - b.o.id));
            g = { key, d, cons: !!u.cons, members, due: null, sentAt: d.sentAt || null, date: d.date || '', number: d.number || '',
                  oid: u.cons ? (d.liveMemberId || u.o.id) : d.orderId, custKey: _d2GroupKey(u), custName: u.o.customer || t('orders_no_customer') };
            map.set(key, g);
        }
        if (u.due && (!g.due || u.due < g.due)) g.due = u.due;
    });
    const out = [];
    map.forEach(g => {
        g.totalC = g.members.reduce((s, m) => s + m.grandC, 0);
        g.remC = g.members.reduce((s, m) => s + m.remC, 0);
        g.paidC = g.totalC - g.remC;
        g.partial = g.paidC > 0 && g.remC > 0;
        g.over = !!g.due && g.due < today;
        g.overDays = g.over ? _docsDayDiff(g.due, today) : 0;
        if (g.remC > 0) out.push(g);
    });
    return out;
}

// ВРЕМЕННО: диагностика скорости — нажатие на нижнюю справочную панель показывает замеры последнего открытия раздела
function d2ShowDiag() {
    const a = window._d2Diag, b = window._docsDiag;
    if (!a || !b) { showInfo('Нет замеров'); return; }
    showInfo('Заказы+сводные: ' + a.load + ' мс (заказы ' + b.ord + ', сводные до ' + b.cons + ', удалённые до ' + b.del + ', разбор ' + b.proc + '); строк ' + b.rows + ', ' + b.kb + ' КБ. Платежи (доп. ожидание): ' + a.paid + ' мс. Отрисовка: ' + a.render + ' мс. Всего: ' + a.total + ' мс.');
}

function docs2RenderHome() {
    const box = document.getElementById('docs2Home');
    if (!box) return;
    if (window._tourDocsDemo && typeof tourRenderDocsDemo === 'function') { tourRenderDocsDemo(); return; } // тур: примерный экран без данных (demoData.js)
    const today = getLocalDateStr(0);
    const ym = _d2Months().cur;
    const docs = (typeof _docsAll !== 'undefined' && Array.isArray(_docsAll)) ? _docsAll : [];

    // ---- Неоплаченные заказы: «в срок» и «просрочено» (как в Дашборде) ----
    const over = { n: 0, c: 0, maxDays: 0 };
    const wait = { n: 0, c: 0 };
    const part = { n: 0, c: 0, paidC: 0 };
    const waitCl = new Map();   // v1070: клиенты плитки «Ждут оплаты» — число неоплаченных единиц (счетов) и остаток долга
    // v956: в режиме «по счёту» считаем неоплаченные счета (один сводный счёт = одна единица), иначе заказы
    ((typeof docsEnabled === 'function' && docsEnabled()) ? _d2UnpaidInvoices() : _d2Unpaid()).forEach(u => {
        if (u.over) { over.n++; over.c += u.remC; over.maxDays = Math.max(over.maxDays, u.overDays); }
        else { wait.n++; wait.c += u.remC; }
        if (u.partial) { part.n++; part.c += u.remC; part.paidC += u.paidC; }
        const ck = u.custKey || _d2GroupKey(u), e = waitCl.get(ck) || { name: u.custName || (u.o && u.o.customer) || t('orders_no_customer'), n: 0, c: 0 };
        e.n++; e.c += u.remC; waitCl.set(ck, e);
    });
    _d2X.waitCl = [...waitCl.values()].sort((a, b) => b.c - a.c);
    let dnMonth = 0, invMonth = 0, invSumC = 0;
    // Заказы, вошедшие в действующий сводный счёт: их отдельный счёт (старые заказы) в суммах не учитываем — иначе заказ считается дважды
    const inCons = new Set();
    docs.forEach(d => { if (d.kind === 'cons' && !d.cancelled) (d.memberIds || []).forEach(id => inCons.add(id)); });
    docs.forEach(d => {
        if (d.cancelled) return;
        // Плитка «Исходящие»: счета (со сводными) и накладные за этот месяц
        if (d.kind !== 'dn' && !(d.kind === 'inv' && inCons.has(d.orderId)) && String(d.date).slice(0, 7) === ym) { invMonth++; invSumC += Number(d.sumC) || 0; }
        if (d.kind === 'dn') {
            if (String(d.date).slice(0, 7) === ym) dnMonth++;
            return;
        }
        if (d.kind === 'inv' && inCons.has(d.orderId)) return;
        const st = _docsInvStatus(d, today);
        if (!st) return;
        if (st.paid) return;
    });

    // ---- Не отправлены: неоплаченные заказы, у которых счёт (свой или сводный) выставлен, но не отправлен клиенту ----
    const unsentL = _d2Unsent();
    const unsent = unsentL.length;

    // ---- Заказы без счёта (главный документ — заказ) ----
    const todo = (typeof orders !== 'undefined' ? orders : []).filter(o => typeof orderNeedsInvoice === 'function' && orderNeedsInvoice(o));
    let todoSumC = 0;
    todo.forEach(o => { todoSumC += Math.round(orderGrandTotal(o) * 100); });
    const plain = c => formatMoney((c || 0) / 100);
    const shortDate = iso => { return formatDateDM(iso || ''); };
    // Строки для крупных плиток (v1059)
    const topCl = new Map();
    todo.forEach(o => { const k = o.customer || t('orders_no_customer'); const e = topCl.get(k) || { n: 0, c: 0 }; e.n++; e.c += Math.round(orderGrandTotal(o) * 100); topCl.set(k, e); });
    _d2X.todoCl = [...topCl.entries()].sort((a, b) => b[1].c - a[1].c).map(([name, e]) => ({ name, n: e.n, c: e.c }));
    const todoLines = _d2TodoLines(4);
    // v1078: «Оплачены» — клиенты строками: имя (число платежей) и сумма платежей месяца; клиент — по заказу платежа (как на странице «Оплачены»)
    const paidCl = new Map();
    if (_d2Paid && _d2Paid.rows) {
        const ordById = new Map((typeof ordersWithCancelled === 'function' ? ordersWithCancelled() : []).map(o => [o.id, o]));
        _d2Paid.rows.forEach(r => {
            const o = ordById.get(r.oid) || null;
            const k = o ? String(o.customer_id || ('n:' + (o.customer || ''))) : 'x';
            const e = paidCl.get(k) || { name: o ? (o.customer || t('orders_no_customer')) : t('orders_no_customer'), n: 0, c: 0 };
            e.n++; e.c += r.c; paidCl.set(k, e);
        });
    }
    _d2X.paidCl = [...paidCl.values()].sort((a, b) => b.c - a.c);
    // v1070: «Ждут оплаты» — клиенты строками (как «Без счёта»), внизу «просрочено» красным (или «в срок»); «дольше всего» убрано
    const waitFootL = over.n ? t('docs2_over_short') : (wait.n ? t('docs2_x_inrun') : '');
    const waitFootR = over.n ? plain(over.c) : (wait.n ? plain(wait.c) : '');

    const _exT = (typeof expTileData === 'function') ? expTileData() : null;   // плитка «Расходы» (expenses-form.js, v1086)
    const _rpT = (typeof rpTileData === 'function') ? rpTileData() : null;   // плитка «Отчёты» (docreport.js, v1076): текущий месяц «идёт» + прошлый «закрыт»
    const _rpLines = [];
    if (_rpT) {
        _rpLines.push([t('docs2_rep_closed').replace('{m}', rpMonthName(_rpT.prev.from)), plain(_rpT.prev.c)]);
        if (_rpT.vatMode) _rpLines.push([t('rp_vat'), plain(_rpT.prev.vatC)]);
        if (_rpT.prev.todo) _rpLines.push([t('docs2_rep_todo'), String(_rpT.prev.todo), true]);
        if (_rpT.prev.noCode) _rpLines.push([t('docs2_rep_nocode'), String(_rpT.prev.noCode), true]);
    }
    const tiles = [
        _d2Tile({ color: 'dash-c-day', icon: 'plus', label: t('docs2_todo_t'), value: String(todo.length), click: "openDocs2Todo()", cap: todo.length ? nWord(todo.length, 'word_orders') : '', lines: todoLines,
                  footL: todo.length ? t('docs2_todo_sum') : t('docs2_todo_ok'), footR: todo.length ? plain(todoSumC) : '' }),
        _d2Tile({ color: 'dash-c-tom', icon: 'clock', label: t('docs_tile_wait'), value: _d2Money(wait.c + over.c), pill: wait.n + over.n, click: "openDocs2Wait('all')",
                  lines: _d2WaitLines(4), footL: waitFootL, footR: waitFootR, footRed: !!over.n }),
        _d2Tile({ color: 'dash-c-acc', icon: 'check', label: t('docs_tile_paid'), value: _d2Paid ? _d2Money(_d2Paid.c) : '&mdash;', pill: _d2Paid ? _d2Paid.n : '', click: "openDocs2Paid()", lines: _d2PaidLines(4),
                  footL: _d2Paid ? t('docs2_prev_month') : '', footR: _d2Paid ? plain(_d2Paid.pc) : '' }),
        _d2Tile({ color: 'dash-c-rev', icon: 'all', label: t('docs2_all'), value: String(invMonth + dnMonth), cap: t('docs2_this_month'), click: "openDocs2All()",
                  lines: [[t('docs2_x_invs'), String(invMonth)], [t('docs2_x_dns'), String(dnMonth)]] }),
        // «Входящие» и «Отчёты» — пока только рабочая пекарня и тестовая (id34); остальным — прежняя «Выгрузка»
        ...(_d2NewTiles() ? [
            // v1086: «Расходы» — текущий месяц: оплачено по документам и НДС к вычету (expenses-form.js, expTileData; только владелец)
            _d2Tile({ color: 'dash-c-stock', icon: 'inbox', label: t('docs2_in_t'), value: _exT ? _d2Money(_exT.paidC) : '&mdash;', pill: _exT ? _exT.n : '',
                      mid: _exT && typeof rpMonthName === 'function' ? rpMonthName(_exT.from) : '',
                      lines: (_exT && _exT.recover && typeof _expTx === 'function') ? [[_expTx('exp_tag_deduct'), plain(_exT.dedC)]] : [],
                      footL: _exT ? '' : t('docs2_in_sub'), click: "openExpHome()" }),
            _d2Tile({ color: 'dash-c-rev', icon: 'report', label: t('docs2_rep_t'), value: _rpT ? _d2Money(_rpT.cur.c) : '&mdash;', pill: _rpT ? _rpT.cur.n : '',
                      mid: _rpT ? t('docs2_rep_now').replace('{m}', rpMonthName(_rpT.cur.from)) : '',
                      lines: _rpLines,
                      footL: _rpT ? '' : t('docs2_rep_sub'), click: "openDocReport()" })
        ] : [
            _d2Tile({ color: 'dash-c-stock', icon: 'exp', label: t('docs2_export'), value: '&mdash;', footL: t('docs2_export_sub'), footR: t('docs2_soon'), cls: 'docs2-soon sth-wide' })
        ])
    ].join('');

    // Напоминание «Счета к отправке» — узкая строка, только когда есть что отправить
    const sendLine = unsent ? _d2Line('openDocs2Unsent()', t('docs2_send_line').replace('{n}', unsent)) : '';

    box.innerHTML = `${sendLine}<div id="docs2DiffLine"></div><div class="dashboard-grid stats-home-grid docs2-grid">${tiles}</div>`;
    _d2DrawDiffLine();
    _d2PinHint();
    _d2FitTodoTile();
    _d2RefreshDiffCount();
    if (typeof rpRefreshTile === 'function' && _d2NewTiles()) rpRefreshTile();
    if (typeof expRefreshTile === 'function' && _d2NewTiles()) expRefreshTile();
}

// Сетка плиток — точно как на Dashboard (v1061): верх на том же расстоянии от шапки (полоска 50 + отступ 16 + padding 4),
// низ там же, где у Dashboard (над нижним меню), расстояния 16 px. Высота плиток получается та же.
function _d2PinHint() {
    const grid = document.querySelector('#docs2Home .docs2-grid'), page = document.getElementById('docs2HomePage'), home = document.getElementById('docs2Home');
    if (!grid || !page || !grid.offsetParent) return;
    try { if (typeof dashMeasureGeo === 'function') dashMeasureGeo(); } catch (e) { }   // v1073: свежий замер Дашборда, а не старая запись
    const geo = window._dashGeo || { off: 70, c1: false, c2: false };   // как у Dashboard: компактный вид и отступ от верха
    home.classList.toggle('dash-compact', !!geo.c1); home.classList.toggle('dash-compact2', !!geo.c2);
    grid.style.marginTop = ''; grid.style.height = '';
    const pageTop = page.getBoundingClientRect().top + window.scrollY;
    const cur = grid.getBoundingClientRect().top + window.scrollY;
    const mt = Math.max(0, Math.round(pageTop + geo.off - cur));
    if (mt) grid.style.marginTop = mt + 'px';
    const bodyPad = parseFloat(getComputedStyle(document.body).paddingBottom) || 72;
    const h = Math.floor(window.innerHeight - bodyPad - 10 - (cur + mt));
    grid.style.height = Math.max(h, 3 * 98 + 32) + 'px';
}
window.addEventListener('resize', _d2PinHint);
// «Без счёта»: клиенты с числом заказов и суммой. Не больше m строк: лишние клиенты сворачиваются в «Остальные (k)»,
// чтобы сумма строк совпадала с итогом плитки (v1063).
function _d2TodoLines(m) { return _d2ClLines(_d2X.todoCl || [], m); }
function _d2PaidLines(m) { return _d2ClLines(_d2X.paidCl || [], m); }
function _d2WaitLines(m) { return _d2ClLines(_d2X.waitCl || [], m); }
function _d2ClLines(a, m) {
    const plain = c => formatMoney((c || 0) / 100);
    const row = x => [x.name, plain(x.c), false, x.n];
    if (a.length <= m) return a.map(row);
    const rest = a.slice(m - 1);
    return a.slice(0, m - 1).map(row).concat([[t('docs2_x_rest'), plain(rest.reduce((s, x) => s + x.c, 0)), false, rest.length]]);
}
// Если четыре строки не помещаются (узкий или низкий экран) — три
function _d2FitTodoTile() {
    [[0, _d2TodoLines], [1, _d2WaitLines], [2, _d2PaidLines]].forEach(([i, linesFn]) => {   // v1070: то же для «Ждут оплаты»
        const tile = document.querySelectorAll('#docs2Home .docs2-grid .d2t')[i], ex = tile && tile.querySelector('.d2ex'), val = tile && tile.querySelector('.dc-val');
        if (!ex || !val || !tile.offsetParent) return;
        const fits = () => ex.getBoundingClientRect().top >= val.getBoundingClientRect().bottom + 2 && tile.scrollHeight <= tile.clientHeight + 1;
        [3, 2].forEach(m => { if (!fits()) ex.innerHTML = _d2ExRows(linesFn(m)); });
    });
}
function _d2NewTiles() {
    return !!((typeof currentOrgProtected !== 'undefined' && currentOrgProtected) || Number(typeof currentOrgId !== 'undefined' ? currentOrgId : 0) === 34);
}
// Узкая строка «Расхождения: N» над плитками — видна только когда есть что исправлять
function _d2DrawDiffLine() {
    const el = document.getElementById('docs2DiffLine');
    if (!el) return;
    const n = _d2X.countOrg === currentOrgId ? _d2X.count : null;
    el.innerHTML = n ? _d2Line('openDocs2Diff()', t('docs2_diff_line').replace('{n}', n)) : '';
}
function _d2Line(click, text) {
    return `<button type="button" class="d2diffline" onclick="${click}">${_d2Icon('alert')}<span>${escapeHtml(text)}</span><i>&rsaquo;</i></button>`;
}
let _d2DiffBusy = false;
async function _d2RefreshDiffCount() {
    if (_d2DiffBusy) return;
    _d2DiffBusy = true;
    const org = currentOrgId;
    try {
        const rows = await _d2DiffRows('2m');
        if (org === currentOrgId) { _d2X.count = rows.length; _d2X.countOrg = org; _d2DrawDiffLine(); }
    } catch (e) { console.error('Расхождения: ошибка подсчёта', e); }
    finally { _d2DiffBusy = false; }
}


// ==================== Страница «Ждут оплаты / Просрочено» (1.11.2026) ====================
// Список неоплаченных заказов по клиентам. Клиент сворачивается/разворачивается; режим «свёрнуто/развёрнуто» запоминается.
// Нажатие на заказ — открывает карточку заказа (оплата принимается там).
const _D2_BAR_ICONS = {
    cust: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .7 3.5 2.4 3.5 5.5"/></svg>',
    per:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    exp:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8l5-5 5 5M7 16l5 5 5-5"/></svg>',
    half: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
    col:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l5 5 5-5M7 20l5-5 5 5"/></svg>'
};
let _d2W = { mode: 'all', part: false, cust: '', period: '', open: new Set(), invOpen: new Set() };
function _d2View() { try { return localStorage.getItem('docs2_wait_view') === 'expanded' ? 'expanded' : 'collapsed'; } catch (e) { return 'collapsed'; } }
function _d2SetView(v) { try { localStorage.setItem('docs2_wait_view', v); } catch (e) {} }

function _d2GroupKey(u) { return String(u.o.customer_id || ('n:' + (u.o.customer || ''))); }

// Применить сохранённый режим к набору раскрытых клиентов (развёрнуто — все; свёрнуто — никого, кроме единственного клиента)
function _d2ApplyView(groupKeys) {
    _d2W.open = new Set();
    if (_d2View() === 'expanded' || groupKeys.length === 1) groupKeys.forEach(k => _d2W.open.add(k));
}

async function openDocs2Wait(mode, part, fromDash) {
    if (!fromDash && !docs2Allowed()) return;   // из Дашборда («Ждут оплаты») окно доступно и в режиме «оплата по заказу»
    window._d2FromDash = !!fromDash;
    _d2W.mode = mode === 'over' ? 'over' : (mode === 'wait' ? 'wait' : 'all');
    _d2W.part = !!part;
    _d2W.cust = '';
    _d2W.period = '';
    _d2W.invOpen = new Set();
    openAppPage('docs2WaitPage');
    docs2RenderWait(true);
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2WaitPage = () => docs2RenderWait(false);

function docs2WaitSet(field, v) {
    _d2W[field] = v;
    docs2RenderWait(true);
}
function docs2WaitPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    docs2WaitSet(field === 'per' ? 'period' : 'cust', v);
}
function docs2WaitToggle(key) {
    if (_d2W.open.has(key)) _d2W.open.delete(key); else _d2W.open.add(key);
    docs2RenderWait(false);
}
function docs2WaitToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderWait(true);
}
// Возврат из заказа в ту страницу «Документов», откуда его открыли (по образцу возврата в просмотр документа / карточку позиции)
const _D2_SUB_PAGES = ['docs2WaitPage', 'docs2PaidPage', 'docs2TodoPage', 'docs2UnsentPage', 'docs2DnPage', 'docs2AllPage', 'docs2DiffPage'];
let _d2Return = null;
function docs2ReturnPending() { return !!_d2Return; }
function forgetDocs2Return() { _d2Return = null; }
function docs2OpenOrder(orderId) {
    // v984: отменённый заказ открываем поверх текущей страницы раздела
    if (typeof findCancelledOrder === 'function' && findCancelledOrder(orderId)) { openCancelledOrder(orderId); return; }
    let from = null;
    if (typeof isAppPageOpen === 'function') _D2_SUB_PAGES.forEach(id => { if (!from && isAppPageOpen(id)) from = id; });
    if (typeof closeAllAppPages === 'function') closeAllAppPages();
    if (typeof showTab === 'function') showTab('orders');
    _d2Return = from ? { page: from } : null; // после showTab — он сбрасывает память
    if (typeof openOrderDetail === 'function') openOrderDetail(orderId);
}
async function returnToDocs2() {
    const r = _d2Return;
    _d2Return = null;
    if (r && r.page === 'docs2WaitPage' && window._d2FromDash) {   // пришли из Дашборда — возвращаемся в то же окно без «Документов» под ним
        showLoading();
        try { if (docs2Allowed() && typeof _docsLoad === 'function') await _docsLoad(); }
        catch (e) { console.error('Дашборд: ошибка загрузки при возврате', e); hideLoading(); showInfo(t('error_save_check_connection')); return true; }
        hideLoading();
        if (typeof showTab === 'function') showTab('dashboard');
        openAppPage('docs2WaitPage');
        docs2RenderWait(false);
        return true;
    }
    if (!r || !docs2Allowed()) return false;
    showLoading();
    try {
        await Promise.all([_docsLoad(), _d2LoadPaid(), r.page === 'docs2PaidPage' ? _d2FetchPaidRows() : null]);
    } catch (e) {
        console.error('Документы 2: ошибка загрузки при возврате', e);
        hideLoading();
        showInfo(t('error_save_check_connection'));
        return true;
    }
    hideLoading();
    openAppPage('docs2HomePage');
    docs2RenderHome();
    openAppPage(r.page);
    const rr = { docs2WaitPage: docs2RenderWait, docs2PaidPage: docs2RenderPaid, docs2TodoPage: docs2RenderTodo,
        docs2UnsentPage: docs2RenderUnsent, docs2DnPage: docs2RenderDn, docs2AllPage: docs2RenderAll }[r.page];
    if (r.page === 'docs2DiffPage') { await docs2DiffReload(); return true; }
    if (rr) rr(false);
    return true;
}

function docs2RenderWait(reapplyView) {
    const box = document.getElementById('docs2Wait');
    if (!box) return;
    // v998: одна страница на двоих — из Дашборда «Не оплачено» (по заказам), из «Документов» «Ждут оплаты»
    const title = document.querySelector('#docs2WaitPage h2');
    if (title) {
        const key = window._d2FromDash ? 'dash_unpaid' : 'docs_tile_wait';
        title.setAttribute('data-i18n', key);
        title.textContent = t(key);
    }
    if (_d2ByInv()) { docs2RenderWaitInv(reapplyView); return; }   // v956: режим «по счёту» — список счетов
    const today = getLocalDateStr(0);
    const all = _d2Unpaid();
    // Фильтры клиент/период действуют на плитки-переключатели и на список; статус выбирается переключателем
    const ymOf = u => String(u.o.date || '').slice(0, 7);
    const base = all.filter(u => (!_d2W.cust || _d2GroupKey(u) === _d2W.cust) && (!_d2W.period || ymOf(u) === _d2W.period) && (!_d2W.part || u.partial));
    const wait = base.filter(u => !u.over), over = base.filter(u => u.over);
    const sum = a => a.reduce((s, u) => s + u.remC, 0);
    const list = _d2W.mode === 'over' ? over : (_d2W.mode === 'wait' ? wait : base);

    // Группы по клиентам, самый большой долг сверху
    const groups = new Map();
    list.forEach(u => {
        const k = _d2GroupKey(u);
        if (!groups.has(k)) groups.set(k, { key: k, name: u.o.customer || t('orders_no_customer'), items: [], sumC: 0 });
        const g = groups.get(k); g.items.push(u); g.sumC += u.remC;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) _d2ApplyView(gl.map(g => g.key));

    // Выпадающие списки (механизм «Заказов»): клиенты и месяцы по всем неоплаченным заказам, выбор один
    const custMap = new Map();
    all.forEach(u => custMap.set(_d2GroupKey(u), u.o.customer || t('orders_no_customer')));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2WaitPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2DdCust'), ddP = document.getElementById('docs2DdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2W.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2W.cust)).join('');
    const yms = [...new Set(all.map(ymOf).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2W.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2W.period)).join('');

    const chip = (mode, label, arr, red) => `<button type="button" class="d2chip${_d2W.mode === mode ? ' on' : ''}${red ? ' red' : ''}" onclick="docs2WaitSet('mode','${mode}')">
        <small>${escapeHtml(label)}</small><b>${arr.length}</b><span>${escapeHtml(formatMoney(sum(arr) / 100))}</span></button>`;
    const expanded = _d2View() === 'expanded';

    const row = u => {
        const o = u.o;
        const byOrder = !(typeof docsEnabled === 'function' && docsEnabled());   // режим «оплата по заказу»: про счета не пишем, пока их нет
        const doc = u.cons ? t('docs2_in_cons').replace('{n}', u.cons.number) : (u.inv ? u.inv.number : (byOrder ? '' : t('docs2_no_inv')));
        const d = u.cons || u.inv;
        const gold = x => `<span class="d2gold">${escapeHtml(x)}</span>`;
        let st = '';
        if (d) st = d.sentAt ? escapeHtml(t('docs_sent_on').replace('{d}', _docsShortDate(d.sentAt))) : gold(t('docs_not_sent_cap'));
        if (u.partial) st += (st ? ' · ' : '') + gold(t('docs_partial'));
        let due = '';
        if (u.over) due = `<div class="red">${escapeHtml(t('docs_overdue_days').replace('{n}', u.overDays))}</div>`;
        else if (u.due) due = `<div>${escapeHtml(t('docs_due_till').replace('{d}', _docsShortDate(u.due + 'T12:00:00')))}</div>`;
        return `<div class="d2o" onclick="docs2OpenOrder(${o.id})"><div class="l">
            <div class="a">${escapeHtml(t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
            <div class="b">${escapeHtml(formatDateDMY(o.date))}${doc ? ' · ' + escapeHtml(doc) : ''}</div>
            ${st ? `<div class="c">${st}</div>` : ''}</div>
            <div class="r"><b>${escapeHtml(formatMoney(u.remC / 100))}</b>${due}</div></div>`;
    };
    const order = (a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.o.date).localeCompare(String(b.o.date));
    const groupHtml = gl.map(g => {
        const open = _d2W.open.has(g.key);
        const body = open ? g.items.slice().sort(order).map(row).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2WaitToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${g.items.length} ${escapeHtml(nWord(g.items.length, 'word_orders'))}</small></div>
            <span class="sm${_d2W.mode === 'over' ? ' red' : ''}">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    box.innerHTML = `<div class="d2chips">${chip('all', t('docs2_chip_all'), base, false)}${chip('wait', t('docs2_in_term'), wait, false)}${chip('over', t('docs_tile_over'), over, true)}</div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2W.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2W.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button>
            <button type="button" class="view-toggle-btn${_d2W.part ? ' active' : ''}" onclick="docs2WaitSet('part', !_d2W.part)" title="${escapeHtml(t('docs2_partial_t'))}">${_D2_BAR_ICONS.half}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2WaitToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_wait_empty'))}</p>`}`;
}

// ---- v956: «Ждут оплаты» по счетам (режим «по счёту»). Группы по клиентам → счета → заказы счёта ----
function docs2WaitInvToggle(key) {
    if (_d2W.invOpen.has(key)) _d2W.invOpen.delete(key); else _d2W.invOpen.add(key);
    docs2RenderWait(false);
}
function docs2InvOpenDoc(orderId, cons) {
    if (typeof openSendDocumentSheet === 'function') openSendDocumentSheet(orderId, 'invoice', cons ? { preferCons: true } : undefined);
}
function docs2RenderWaitInv(reapplyView) {
    const box = document.getElementById('docs2Wait');
    if (!box) return;
    const all = _d2UnpaidInvoices();
    const ymOf = g => String(g.date || '').slice(0, 7);
    const base = all.filter(g => (!_d2W.cust || g.custKey === _d2W.cust) && (!_d2W.period || ymOf(g) === _d2W.period) && (!_d2W.part || g.partial));
    const wait = base.filter(g => !g.over), over = base.filter(g => g.over);
    const sum = a => a.reduce((s, g) => s + g.remC, 0);
    const list = _d2W.mode === 'over' ? over : (_d2W.mode === 'wait' ? wait : base);

    const groups = new Map();
    list.forEach(g => {
        if (!groups.has(g.custKey)) groups.set(g.custKey, { key: g.custKey, name: g.custName, items: [], sumC: 0 });
        const x = groups.get(g.custKey); x.items.push(g); x.sumC += g.remC;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) _d2ApplyView(gl.map(g => g.key));

    const custMap = new Map();
    all.forEach(g => custMap.set(g.custKey, g.custName));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2WaitPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2DdCust'), ddP = document.getElementById('docs2DdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2W.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2W.cust)).join('');
    const yms = [...new Set(all.map(ymOf).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2W.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2W.period)).join('');

    const chip = (mode, label, arr, red) => `<button type="button" class="d2chip${_d2W.mode === mode ? ' on' : ''}${red ? ' red' : ''}" onclick="docs2WaitSet('mode','${mode}')">
        <small>${escapeHtml(label)}</small><b>${arr.length}</b><span>${escapeHtml(formatMoney(sum(arr) / 100))}</span></button>`;
    const expanded = _d2View() === 'expanded';
    const gold = x => `<span class="d2gold">${escapeHtml(x)}</span>`;

    const memberRow = m => {
        const o = m.o;
        const right = m.remC <= 0
            ? `<div class="ok">${escapeHtml(t('docs2_inv_paid'))}</div>`
            : (m.paidC > 0 ? `<div class="red">${escapeHtml(t('docs2_inv_left').replace('{s}', formatMoney(m.remC / 100)))}</div>` : '');
        return `<div class="d2o d2sub" onclick="docs2OpenOrder(${o.id})"><div class="l">
            <div class="a">${escapeHtml(t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
            <div class="b">${escapeHtml(formatDateDMY(o.date))}</div></div>
            <div class="r"><b>${escapeHtml(formatMoney(m.grandC / 100))}</b>${right}</div></div>`;
    };
    const invRow = g => {
        const open = _d2W.invOpen.has(g.key);
        const n = g.members.length;
        const line2 = `${n} ${nWord(n, 'word_orders')} · ${formatDateDMY(g.date)}`;
        let st = g.sentAt ? escapeHtml(t('docs_sent_on').replace('{d}', _docsShortDate(g.sentAt))) : gold(t('docs_not_sent_cap'));
        if (g.partial) st += ' · ' + gold(t('docs2_inv_paid_of').replace('{a}', formatMoney(g.paidC / 100)).replace('{b}', formatMoney(g.totalC / 100)));
        let due = '';
        if (g.over) due = `<div class="red">${escapeHtml(t('docs_overdue_days').replace('{n}', g.overDays))}</div>`;
        else if (g.due) due = `<div>${escapeHtml(t('docs_due_till').replace('{d}', _docsShortDate(g.due + 'T12:00:00')))}</div>`;
        const head = `<div class="d2o" data-k="${escapeHtml(g.key)}" onclick="docs2WaitInvToggle(this.getAttribute('data-k'))"><span class="d2ch">${open ? '&#8964;' : '&rsaquo;'}</span><div class="l">
            <div class="a">${escapeHtml(g.number || '')}${g.cons ? ' · ' + escapeHtml(t('docs_cons_short')) : ''}</div>
            <div class="b">${escapeHtml(line2)}</div><div class="c">${st}</div></div>
            <div class="r"><b>${escapeHtml(formatMoney(g.remC / 100))}</b>${due}</div></div>`;
        if (!open) return head;
        return head + g.members.map(memberRow).join('')
            + `<div class="d2o d2sub" style="justify-content:center;"><button type="button" class="d2btn" onclick="docs2InvOpenDoc(${g.oid}, ${g.cons ? 'true' : 'false'})">${escapeHtml(t('docs2_inv_open'))}</button></div>`;
    };
    const order = (a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.date).localeCompare(String(b.date));
    const groupHtml = gl.map(g => {
        const open = _d2W.open.has(g.key);
        const body = open ? g.items.slice().sort(order).map(invRow).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2WaitToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${g.items.length} ${escapeHtml(nWord(g.items.length, 'word_invoices'))}</small></div>
            <span class="sm${_d2W.mode === 'over' ? ' red' : ''}">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    box.innerHTML = `<div class="d2chips">${chip('all', t('docs2_chip_all'), base, false)}${chip('wait', t('docs2_in_term'), wait, false)}${chip('over', t('docs_tile_over'), over, true)}</div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2W.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2W.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button>
            <button type="button" class="view-toggle-btn${_d2W.part ? ' active' : ''}" onclick="docs2WaitSet('part', !_d2W.part)" title="${escapeHtml(t('docs2_partial_t'))}">${_D2_BAR_ICONS.half}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2WaitToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_inv_empty'))}</p>`}`;
}

// ==================== Страница «Оплачены» (1.11.2026) ====================
// Реальные поступления (order_payments.paid_at) за выбранный месяц (по умолчанию текущий), по клиентам.
// Нажатие на платёж — открывает заказ.
let _d2PRows = [];
let _d2P = { cust: '', period: '', open: new Set() };

async function _d2FetchPaidRows() {
    const { data, error } = await fetchAllRows(() => db.from('order_payments').select('id, order_id, amount, paid_at, consolidated_invoice_id, kind')
        .eq('org_id', currentOrgId).order('paid_at', { ascending: false }).order('id'));   // v955: без потолка в 5000 строк
    if (error) throw error;
    _d2PRows = (data || []).filter(p => p.kind !== 'to_credit' && p.kind !== 'from_credit');   // v946: переносы аванса — не реальные деньги
}
async function openDocs2Paid() {
    if (!docs2Allowed()) return;
    showLoading();
    try {
        await _d2FetchPaidRows();
    } catch (e) {
        console.error('Документы 2: ошибка загрузки платежей', e);
        hideLoading();
        showInfo(t('error_save_check_connection'));
        return;
    }
    hideLoading();
    _d2P.cust = '';
    _d2P.period = _d2Months().cur;
    openAppPage('docs2PaidPage');
    docs2RenderPaid(true);
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2PaidPage = () => docs2RenderPaid(false);

function docs2PaidPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    _d2P[field === 'per' ? 'period' : 'cust'] = v;
    docs2RenderPaid(true);
}
function docs2PaidToggle(key) {
    if (_d2P.open.has(key)) _d2P.open.delete(key); else _d2P.open.add(key);
    docs2RenderPaid(false);
}
function docs2PaidToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderPaid(true);
}

function docs2RenderPaid(reapplyView) {
    const box = document.getElementById('docs2Paid');
    if (!box) return;
    const docs = (typeof _docsAll !== 'undefined' && Array.isArray(_docsAll)) ? _docsAll : [];
    const ordById = new Map(ordersWithCancelled().map(o => [o.id, o]));
    const rows = _d2PRows.map(p => {
        const o = ordById.get(p.order_id) || null;
        const key = o ? String(o.customer_id || ('n:' + (o.customer || ''))) : 'x';
        const name = o ? (o.customer || t('orders_no_customer')) : t('orders_no_customer');
        return { p, o, key, name, c: Math.round(Number(p.amount || 0) * 100), ym: String(p.paid_at || '').slice(0, 7) };
    });
    const base = rows.filter(r => (!_d2P.cust || r.key === _d2P.cust) && (!_d2P.period || r.ym === _d2P.period));
    const sumC = base.reduce((s, r) => s + r.c, 0);

    const groups = new Map();
    base.forEach(r => {
        if (!groups.has(r.key)) groups.set(r.key, { key: r.key, name: r.name, items: [], sumC: 0 });
        const g = groups.get(r.key); g.items.push(r); g.sumC += r.c;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) {
        _d2P.open = new Set();
        if (_d2View() === 'expanded' || gl.length === 1) gl.forEach(g => _d2P.open.add(g.key));
    }

    // Выпадающие списки: клиенты и месяцы по всем платежам; текущий месяц есть всегда
    const custMap = new Map();
    rows.forEach(r => custMap.set(r.key, r.name));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2PaidPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2PdCust'), ddP = document.getElementById('docs2PdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2P.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2P.cust)).join('');
    const yms = [...new Set(rows.map(r => r.ym).concat([_d2Months().cur]).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2P.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2P.period)).join('');

    const expanded = _d2View() === 'expanded';
    const row = r => {
        const o = r.o;
        const cons = o ? docs.find(x => x.kind === 'cons' && !x.cancelled && (x.memberIds || []).indexOf(o.id) >= 0) : null;
        const inv = (o && !cons) ? docs.find(x => x.kind === 'inv' && x.orderId === o.id && !x.cancelled) : null;
        const doc = cons ? t('docs2_in_cons').replace('{n}', cons.number) : (inv ? inv.number : '');
        const oname = o ? t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)) : '—';
        const click = o ? ` onclick="docs2OpenOrder(${o.id})"` : '';
        return `<div class="d2o"${click}><div class="l">
            <div class="a">${escapeHtml(oname)}</div>
            <div class="b">${escapeHtml(formatDateDMY(String(r.p.paid_at || '').slice(0, 10)))}${doc ? ' · ' + escapeHtml(doc) : ''}</div>${o && o.cancelled_at ? `<div class="c">${escapeHtml(t('docs_order_cancelled'))}</div>` : ''}</div>
            <div class="r"><b>${escapeHtml(formatMoney(r.c / 100))}</b></div></div>`;
    };
    const groupHtml = gl.map(g => {
        const open = _d2P.open.has(g.key);
        const body = open ? g.items.slice().sort((a, b) => String(b.p.paid_at).localeCompare(String(a.p.paid_at))).map(row).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2PaidToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(t('docs2_pays_line').replace('{n}', g.items.length))}</small></div>
            <span class="sm">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    box.innerHTML = `<div class="d2chips">
            <div class="d2chip on"><small>${escapeHtml(t('docs2_received') + ' \u00b7 ' + t('docs2_pays_line').replace('{n}', base.length))}</small><b>${escapeHtml(formatMoney(sumC / 100))}</b></div></div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2P.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2PdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2P.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2PdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2PaidToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_paid_empty'))}</p>`}`;
}

// ==================== Страница «К выставлению» (1.11.2026) ====================
// Заказы без счёта по клиентам (та же логика, что во вкладке старого раздела). Выставление — через окно отправки документа.
let _d2T = { cust: '', period: '', open: new Set() };

function openDocs2Todo() {
    if (!docs2Allowed()) return;
    _d2T.cust = '';
    _d2T.period = '';
    openAppPage('docs2TodoPage');
    docs2RenderTodo(true);
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2TodoPage = () => docs2RenderTodo(false);

function docs2TodoPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    _d2T[field === 'per' ? 'period' : 'cust'] = v;
    docs2RenderTodo(true);
}
function docs2TodoToggle(key) {
    if (_d2T.open.has(key)) _d2T.open.delete(key); else _d2T.open.add(key);
    docs2RenderTodo(false);
}
function docs2TodoToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderTodo(true);
}
function docs2TodoIssue(orderId, cons) {
    if (typeof openSendDocumentSheet === 'function') openSendDocumentSheet(orderId, 'invoice', cons ? { preferCons: true } : undefined);
}

function docs2RenderTodo(reapplyView) {
    const box = document.getElementById('docs2Todo');
    if (!box) return;
    const all = (typeof orders !== 'undefined' ? orders : []).filter(o => typeof orderNeedsInvoice === 'function' && orderNeedsInvoice(o));
    const ymOf = o => String(o.date || '').slice(0, 7);
    const keyOf = o => String(o.customer_id || ('n:' + (o.customer || '')));
    const base = all.filter(o => (!_d2T.cust || keyOf(o) === _d2T.cust) && (!_d2T.period || ymOf(o) === _d2T.period));
    const totC = o => Math.round(orderGrandTotal(o) * 100);
    const sumC = base.reduce((s, o) => s + totC(o), 0);

    // Группы клиент + год (сводный счёт — только из заказов одного года)
    const byG = new Map();
    base.forEach(o => {
        const name = o.customer || t('orders_no_customer');
        const yr = String(o.date || '').slice(0, 4);
        const k = keyOf(o) + '|' + yr;
        if (!byG.has(k)) byG.set(k, { key: k, name, yr, items: [], sumC: 0 });
        const g = byG.get(k); g.items.push(o); g.sumC += totC(o);
    });
    const gl = [...byG.values()].sort((a, b) => b.sumC - a.sumC);
    const yrsByName = {};
    gl.forEach(g => { (yrsByName[g.name] = yrsByName[g.name] || new Set()).add(g.yr); });
    gl.forEach(g => { g.title = yrsByName[g.name].size > 1 && g.yr ? g.name + ' · ' + g.yr : g.name; });
    if (reapplyView) {
        _d2T.open = new Set();
        if (_d2View() === 'expanded' || gl.length === 1) gl.forEach(g => _d2T.open.add(g.key));
    }

    const custMap = new Map();
    all.forEach(o => custMap.set(keyOf(o), o.customer || t('orders_no_customer')));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2TodoPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2TdCust'), ddP = document.getElementById('docs2TdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2T.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2T.cust)).join('');
    const yms = [...new Set(all.map(ymOf).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2T.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2T.period)).join('');

    const expanded = _d2View() === 'expanded';
    const row = o => `<div class="d2o"><div class="l" onclick="docs2OpenOrder(${o.id})">
            <div class="a">${escapeHtml(t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
            <div class="b">${escapeHtml(formatDateDMY(o.date))}</div></div>
            <div class="r"><b>${escapeHtml(formatMoney(totC(o) / 100))}</b></div>
            <button type="button" class="d2btn on" onclick="docs2TodoIssue(${o.id}, false)">${escapeHtml(t('docs_todo_issue_short'))}</button></div>`;
    const byDate = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id);
    const groupHtml = gl.map(g => {
        const open = _d2T.open.has(g.key);
        const body = open ? g.items.slice().sort(byDate).map(row).join('') : '';
        // Кнопка в каждой строке: один заказ — обычный счёт, два и больше — сводный (v1058)
        const many = g.items.length > 1;
        const consRow = (open && many) ? `<div class="d2o d2cons"><button type="button" class="d2btn on" onclick="docs2TodoIssue(${g.items.slice().sort(byDate)[0].id}, true)">${escapeHtml(t('docs_todo_cons'))}</button></div>` : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2TodoToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.title)}</b><small>${g.items.length} ${escapeHtml(nWord(g.items.length, 'word_orders'))} · ${escapeHtml(formatMoney(g.sumC / 100))}</small></div></div>${body}${consRow}</div>`;
    }).join('');

    box.innerHTML = `<div class="d2chips">
            <div class="d2chip on"><small>${escapeHtml(t('docs_tab_todo') + ' · ' + base.length + ' ' + nWord(base.length, 'word_orders'))}</small><b>${escapeHtml(formatMoney(sumC / 100))}</b></div></div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2T.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2TdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2T.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2TdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2TodoToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml + `<div class="d2hint">${escapeHtml(t('docs_todo_hint'))}</div>` : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs_todo_empty'))}</p>`}`;
}


// ==================== Страница «Не отправлены» (1.11.2026) ====================
// Заказы (по заказам, как и остальное): счёт выставлен, но клиенту не отправлен; заказ ещё не оплачен полностью.
// Оплаченные без отметки отправки сюда не попадают. Накладные не учитываются (не обязательный документ).
function _d2Unsent() {
    return _d2Unpaid().filter(u => { const d = u.cons || u.inv; return !!d && !d.sentAt; });
}
let _d2U = { cust: '', period: '', open: new Set() };

function openDocs2Unsent() {
    if (!docs2Allowed()) return;
    _d2U.cust = '';
    _d2U.period = '';
    openAppPage('docs2UnsentPage');
    docs2RenderUnsent(true);
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2UnsentPage = () => docs2RenderUnsent(false);

function docs2UnsentPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    _d2U[field === 'per' ? 'period' : 'cust'] = v;
    docs2RenderUnsent(true);
}
function docs2UnsentToggle(key) {
    if (_d2U.open.has(key)) _d2U.open.delete(key); else _d2U.open.add(key);
    docs2RenderUnsent(false);
}
function docs2UnsentToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderUnsent(true);
}
function docs2UnsentSend(orderId, cons) {
    if (typeof openSendDocumentSheet === 'function') openSendDocumentSheet(orderId, 'invoice', cons ? { preferCons: true } : undefined);
}

function docs2RenderUnsent(reapplyView) {
    const box = document.getElementById('docs2Unsent');
    if (!box) return;
    const all = _d2Unsent();
    const ymOf = u => String(u.o.date || '').slice(0, 7);
    const base = all.filter(u => (!_d2U.cust || _d2GroupKey(u) === _d2U.cust) && (!_d2U.period || ymOf(u) === _d2U.period));
    const sumC = base.reduce((s, u) => s + u.remC, 0);

    const groups = new Map();
    base.forEach(u => {
        const k = _d2GroupKey(u);
        if (!groups.has(k)) groups.set(k, { key: k, name: u.o.customer || t('orders_no_customer'), items: [], sumC: 0 });
        const g = groups.get(k); g.items.push(u); g.sumC += u.remC;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) {
        _d2U.open = new Set();
        if (_d2View() === 'expanded' || gl.length === 1) gl.forEach(g => _d2U.open.add(g.key));
    }

    const custMap = new Map();
    all.forEach(u => custMap.set(_d2GroupKey(u), u.o.customer || t('orders_no_customer')));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2UnsentPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2UdCust'), ddP = document.getElementById('docs2UdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2U.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2U.cust)).join('');
    const yms = [...new Set(all.map(ymOf).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2U.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2U.period)).join('');

    const expanded = _d2View() === 'expanded';
    const row = u => {
        const o = u.o;
        const doc = u.cons ? t('docs2_in_cons').replace('{n}', u.cons.number) : u.inv.number;
        return `<div class="d2o"><div class="l" onclick="docs2OpenOrder(${o.id})">
            <div class="a">${escapeHtml(t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
            <div class="b">${escapeHtml(formatDateDMY(o.date))} \u00b7 ${escapeHtml(doc)}</div></div>
            <div class="r"><b>${escapeHtml(formatMoney(u.remC / 100))}</b></div>
            <button type="button" class="d2btn" onclick="docs2UnsentSend(${o.id}, ${u.cons ? 'true' : 'false'})">${escapeHtml(t('docs_send'))}</button></div>`;
    };
    const byDate = (a, b) => String(a.o.date || '').localeCompare(String(b.o.date || '')) || (a.o.id - b.o.id);
    const groupHtml = gl.map(g => {
        const open = _d2U.open.has(g.key);
        const body = open ? g.items.slice().sort(byDate).map(row).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2UnsentToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${g.items.length} ${escapeHtml(nWord(g.items.length, 'word_orders'))}</small></div>
            <span class="sm">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    box.innerHTML = `<div class="d2chips">
            <div class="d2chip on"><small>${escapeHtml(t('docs2_tosend_t') + ' \u00b7 ' + base.length + ' ' + nWord(base.length, 'word_orders'))}</small><b>${escapeHtml(formatMoney(sumC / 100))}</b></div></div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2U.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2UdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2U.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2UdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2UnsentToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_unsent_empty'))}</p>`}`;
}


// ==================== Страница «Накладные» (1.11.2026) ====================
// Выставленные накладные (по клиентам; период по умолчанию — текущий месяц). Кнопка «Не отправлены» оставляет неотправленные.
// Кнопка «Без накладной» переключает список на заказы без накладной — оттуда накладную можно выставить.
const _D2_DN_ICONS = {
    unsent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.2"/></svg>',
    nodn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/></svg>'
};
let _d2D = { cust: '', period: '', unsent: false, nodn: false, open: new Set() };

function openDocs2Dn() {
    if (!docs2Allowed()) return;
    _d2D.cust = '';
    _d2D.period = _d2Months().cur;
    _d2D.unsent = false;
    _d2D.nodn = false;
    openAppPage('docs2DnPage');
    docs2RenderDn(true);
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2DnPage = () => docs2RenderDn(false);

function docs2DnPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    _d2D[field === 'per' ? 'period' : 'cust'] = v;
    docs2RenderDn(true);
}
function docs2DnFlag(field) {
    // «Не отправлены» и «Без накладной» не сочетаются: включая одну, выключаем другую
    const on = !_d2D[field];
    _d2D.unsent = false; _d2D.nodn = false;
    _d2D[field] = on;
    docs2RenderDn(true);
}
function docs2DnToggle(key) {
    if (_d2D.open.has(key)) _d2D.open.delete(key); else _d2D.open.add(key);
    docs2RenderDn(false);
}
function docs2DnToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderDn(true);
}
// Заказы без накладной (с кнопкой выставить) — открываются из фильтра списка «Исходящие»; «Назад» возвращает в список
function openDocs2NoDn() {
    openDocs2Dn();
    _d2D.nodn = true;
    docs2RenderDn(true);
}
function docs2DnIssue(orderId) {
    if (typeof openSendDocumentSheet === 'function') openSendDocumentSheet(orderId, 'delivery_note');
}

function docs2RenderDn(reapplyView) {
    const box = document.getElementById('docs2Dn');
    if (!box) return;
    const docs = (typeof _docsAll !== 'undefined' && Array.isArray(_docsAll)) ? _docsAll : [];
    // Единый вид элемента: { key (клиент), name, ym, o (заказ), id, c (сумма), number, date, sent }
    let items;
    if (_d2D.nodn) {
        items = (typeof orders !== 'undefined' ? orders : []).filter(o => isOrderSaved(o) && !o.dn_no).map(o => ({
            key: String(o.customer_id || ('n:' + (o.customer || ''))), name: o.customer || t('orders_no_customer'),
            ym: String(o.date || '').slice(0, 7), oid: o.id, onum: o.order_number, c: Math.round(orderGrandTotal(o) * 100), date: o.date, number: '', sent: true }));
    } else {
        items = docs.filter(d => d.kind === 'dn' && !d.cancelled && !d.deleted && !d.orderCancelled).map(d => ({
            key: String(d.custId || ('n:' + (d.custName || ''))), name: d.custName || t('orders_no_customer'),
            ym: String(d.date || '').slice(0, 7), oid: d.orderId, onum: d.orderNumber, c: d.sumC || 0, date: d.date, number: d.number, sent: !!d.sentAt }));
        if (_d2D.unsent) items = items.filter(x => !x.sent);
    }
    const all = items;
    const base = all.filter(x => (!_d2D.cust || x.key === _d2D.cust) && (!_d2D.period || x.ym === _d2D.period));
    const sumC = base.reduce((s, x) => s + x.c, 0);

    const groups = new Map();
    base.forEach(x => {
        if (!groups.has(x.key)) groups.set(x.key, { key: x.key, name: x.name, items: [], sumC: 0 });
        const g = groups.get(x.key); g.items.push(x); g.sumC += x.c;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) {
        _d2D.open = new Set();
        if (_d2View() === 'expanded' || gl.length === 1) gl.forEach(g => _d2D.open.add(g.key));
    }

    const custMap = new Map();
    all.forEach(x => custMap.set(x.key, x.name));
    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2DnPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const ddC = document.getElementById('docs2DnCust'), ddP = document.getElementById('docs2DnPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2D.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2D.cust)).join('');
    const yms = [...new Set(all.map(x => x.ym).concat([_d2Months().cur]).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '', t('docs_period_all'), !_d2D.period)
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2D.period)).join('');

    const expanded = _d2View() === 'expanded';
    const gold = x => `<span class="d2gold">${escapeHtml(x)}</span>`;
    const row = x => {
        const oname = t('docs2_order').replace('{n}', x.onum || ('#' + x.oid));
        if (_d2D.nodn) {
            return `<div class="d2o"><div class="l" onclick="docs2OpenOrder(${x.oid})">
                <div class="a">${escapeHtml(oname)}</div><div class="b">${escapeHtml(formatDateDMY(x.date))}</div></div>
                <div class="r"><b>${escapeHtml(formatMoney(x.c / 100))}</b></div>
                <button type="button" class="d2btn" onclick="docs2DnIssue(${x.oid})">${escapeHtml(t('docs2_dn_btn'))}</button></div>`;
        }
        return `<div class="d2o" onclick="docs2OpenOrder(${x.oid})"><div class="l">
            <div class="a">${escapeHtml(x.number || '')}</div>
            <div class="b">${escapeHtml(formatDateDMY(x.date))} \u00b7 ${escapeHtml(oname)}</div>
            ${x.sent ? '' : `<div class="c">${gold(t('docs2_dn_not_sent'))}</div>`}</div>
            <div class="r"><b>${escapeHtml(formatMoney(x.c / 100))}</b></div></div>`;
    };
    const byDate = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.oid - a.oid);
    const groupHtml = gl.map(g => {
        const open = _d2D.open.has(g.key);
        const body = open ? g.items.slice().sort(byDate).map(row).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2DnToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(_d2D.nodn ? (g.items.length + ' ' + nWord(g.items.length, 'word_orders')) : (t('docs2_dn_word') + ': ' + g.items.length))}</small></div>
            <span class="sm">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    const titleEl = document.getElementById('docs2DnTitle');
    if (titleEl) { const k = _d2D.nodn ? 'docs2_dn_none_t' : 'docs_type_dn'; titleEl.setAttribute('data-i18n', k); titleEl.textContent = t(k); }
    const lbl = _d2D.nodn ? t('docs2_dn_none_t') : (_d2D.unsent ? t('docs2_dn_unsent_t') : t('docs_type_dn'));
    const cntTxt = _d2D.nodn ? (base.length + ' ' + nWord(base.length, 'word_orders')) : (t('docs2_dn_word') + ': ' + base.length);
    box.innerHTML = `<div class="d2chips">
            <div class="d2chip on"><small>${escapeHtml(lbl + ' \u00b7 ' + cntTxt)}</small><b>${escapeHtml(formatMoney(sumC / 100))}</b></div></div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2D.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DnCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2D.period ? ' active' : ''}" onclick="toggleFilterDropdown('docs2DnPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button>
            <button type="button" class="view-toggle-btn${_d2D.unsent ? ' active' : ''}" onclick="docs2DnFlag('unsent')" title="${escapeHtml(t('docs2_dn_unsent_t'))}">${_D2_DN_ICONS.unsent}</button>
            <button type="button" class="view-toggle-btn${_d2D.nodn ? ' active' : ''}" onclick="docs2DnFlag('nodn')" title="${escapeHtml(t('docs2_dn_none_t'))}">${_D2_DN_ICONS.nodn}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2DnToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t(_d2D.nodn ? 'docs2_dn_none_empty' : 'docs2_dn_empty'))}</p>`}`;
}


// ==================== Страница «Все документы» (1.11.2026) ====================
// Реестр выставленных документов: счета, сводные счета, накладные. Счета, вошедшие в сводный, отдельно не показываются.
// Поиск по номеру и клиенту (при поиске период не ограничивает), фильтры: клиент, период (по умолчанию текущий месяц), тип, статус.
const _D2_ALL_ICONS = {
    type: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    st: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>'
};
let _d2A = { q: '', cust: '', period: '', type: '', st: '', open: new Set(), cons: new Set() };

function openDocs2All() {
    if (!docs2Allowed()) return;
    _d2A = { q: '', cust: '', period: _d2Months().cur, type: '', st: '', open: new Set(), cons: new Set() };
    openAppPage('docs2AllPage');
    docs2RenderAll(true);
}
// Заголовок страницы и верхней плашки — по фильтру вида документа
function _d2AllTitle() { return t(_d2A.type === 'inv' ? 'docs2_inv_t' : (_d2A.type === 'dn' ? 'docs_type_dn' : 'docs2_all')); }
(window._appPageOnShow = window._appPageOnShow || {}).docs2AllPage = () => docs2RenderAll(false);

function docs2AllPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    if (field === 'type' && v === 'nodn') { openDocs2NoDn(); return; }
    _d2A[field === 'per' ? 'period' : field] = v;
    docs2RenderAll(true);
}
function docs2AllToggle(key) {
    if (_d2A.open.has(key)) _d2A.open.delete(key); else _d2A.open.add(key);
    docs2RenderAll(false);
}
function docs2AllToggleAll() {
    _d2SetView(_d2View() === 'expanded' ? 'collapsed' : 'expanded');
    docs2RenderAll(true);
}
function docs2AllSearch(v) {
    _d2A.q = v;
    docs2RenderAll(true, true);
}
function docs2AllOpen(oid) { if (oid) docs2OpenOrder(oid); }
function docs2AllCons(key) {
    if (_d2A.cons.has(key)) _d2A.cons.delete(key); else _d2A.cons.add(key);
    docs2RenderAll(false);
}

function docs2RenderAll(reapplyView, keepFocus) {
    const box = document.getElementById('docs2All');
    if (!box) return;
    const docs = (typeof _docsAll !== 'undefined' && Array.isArray(_docsAll)) ? _docsAll : [];
    const inCons = new Set();
    docs.forEach(d => { if (d.kind === 'cons' && !d.cancelled) (d.memberIds || []).forEach(id => inCons.add(id)); });
    const norm = typeof _docsNorm === 'function' ? _docsNorm : (x => String(x || '').toLowerCase());
    // v981: документы удалённых заказов видны с пометкой, но в суммы не входят
    const all = docs.filter(d => !d.cancelled && !(d.kind === 'inv' && inCons.has(d.orderId))).map(d => ({
        d, key: String(d.custId || ('n:' + (d.custName || ''))), name: d.custName || t('orders_no_customer'),
        ym: String(d.date || '').slice(0, 7), c: d.sumC || 0,
        oid: d.kind === 'cons' ? d.liveMemberId : d.orderId }));
    const q = norm(_d2A.q);
    const stOk = x => {
        const d = x.d;
        if (!_d2A.st) return true;
        if (d.deleted || d.orderCancelled) return false;
        if (_d2A.st === 'unsent') return !d.sentAt;
        if (d.kind === 'dn') return false;
        if (_d2A.st === 'paid') return d.pay === 'paid';
        return d.pay === 'unpaid' || d.pay === 'partial';
    };
    const base = all.filter(x => (!q || norm(x.d.number).includes(q) || norm(x.name).includes(q))
        && (!_d2A.cust || x.key === _d2A.cust)
        && (q || !_d2A.period || x.ym === _d2A.period)
        && (!_d2A.type || (_d2A.type === 'dn' ? x.d.kind === 'dn' : x.d.kind !== 'dn'))
        && stOk(x));
    const sumC = base.reduce((s, x) => s + (x.d.deleted || x.d.orderCancelled ? 0 : x.c), 0);

    const groups = new Map();
    base.forEach(x => {
        if (!groups.has(x.key)) groups.set(x.key, { key: x.key, name: x.name, items: [], sumC: 0 });
        const g = groups.get(x.key); g.items.push(x); if (!x.d.deleted && !x.d.orderCancelled) g.sumC += x.c;
    });
    const gl = [...groups.values()].sort((a, b) => b.sumC - a.sumC);
    if (reapplyView) {
        _d2A.open = new Set();
        if (_d2View() === 'expanded' || gl.length === 1 || q) gl.forEach(g => _d2A.open.add(g.key));
    }

    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2AllPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const custMap = new Map();
    all.forEach(x => custMap.set(x.key, x.name));
    const set = (id, html) => { const e = document.getElementById(id); if (e) e.innerHTML = html; };
    set('docs2AdCust', opt('cust', '', t('docs_customer_all'), !_d2A.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2A.cust)).join(''));
    const yms = [...new Set(all.map(x => x.ym).concat([_d2Months().cur]).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    set('docs2AdPer', opt('per', '', t('docs_period_all'), !_d2A.period) + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2A.period)).join(''));
    set('docs2AdType', opt('type', '', t('docs_type_all'), !_d2A.type) + opt('type', 'inv', t('docs_type_inv'), _d2A.type === 'inv') + opt('type', 'dn', t('docs_type_dn'), _d2A.type === 'dn')
        + opt('type', 'nodn', t('docs2_dn_none_t') + ' \u203a', false));
    set('docs2AdSt', opt('st', '', t('docs_type_all'), !_d2A.st) + opt('st', 'paid', t('docs_tile_paid'), _d2A.st === 'paid')
        + opt('st', 'unpaid', t('docs2_unpaid_t'), _d2A.st === 'unpaid') + opt('st', 'unsent', t('docs2_unsent_t'), _d2A.st === 'unsent'));

    const expanded = _d2View() === 'expanded';
    const gold = x => `<span class="d2gold">${escapeHtml(x)}</span>`;
    const row = x => {
        const d = x.d;
        const what = d.kind === 'cons' ? t('docs2_cons_n').replace('{n}', d.memberCount || (d.memberIds || []).length)
            : t('docs2_order').replace('{n}', d.orderNumber || ('#' + d.orderId));
        let st = [];
        if (d.kind !== 'dn') {
            if (d.pay === 'paid') st.push(escapeHtml(t('docs2_st_paid')));
            else if (d.pay === 'partial') st.push(gold(t('docs_partial')));
            else if (d.pay === 'unpaid') st.push(escapeHtml(t('docs2_st_unpaid')));
        }
        if (d.deleted) st = [escapeHtml(t('docs2_order_deleted'))];
        else if (d.orderCancelled) st = [`<b style="color:#8b3a3a;">${escapeHtml(t('docs_order_cancelled'))}</b>`];
        else if (!d.sentAt) st.push(gold(t('docs_not_sent_cap')));
        const isCons = d.kind === 'cons';
        const cOpen = isCons && _d2A.cons.has(d.key);
        // Документ удалённого заказа открывается сам (заказа в списке нет)
        const click = isCons ? "docs2AllCons(\'" + escapeHtml(d.key) + "\')" : (d.deleted || d.orderCancelled ? "docs2OpenDoc(\'" + escapeHtml(d.key) + "\')" : 'docs2AllOpen(' + (x.oid || 0) + ')');
        const main = `<div class="d2o"${d.deleted || d.orderCancelled ? ' style="opacity:.6;"' : ''} onclick="${click}"><div class="l">
            <div class="a">${escapeHtml(d.number || '')}</div>
            <div class="b">${escapeHtml(formatDateDMY(d.date))} \u00b7 ${escapeHtml(what)}</div>
            ${st.length ? `<div class="c">${st.join(' \u00b7 ')}</div>` : ''}</div>
            <div class="r"><b>${escapeHtml(formatMoney(x.c / 100))}</b></div>${isCons ? `<span class="d2ch">${cOpen ? '&#8964;' : '&rsaquo;'}</span>` : ''}</div>`;
        if (!cOpen) return main;
        // Заказы сводного счёта со служебной информацией: оплата, отправка счёта, накладная и её отправка
        const gold2 = z => `<span class="d2gold">${escapeHtml(z)}</span>`;
        const subs = (typeof orders !== 'undefined' ? orders : []).filter(o => (d.memberIds || []).indexOf(o.id) >= 0)
            .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id)).map(o => {
            const ps = getOrderPaymentStatus(o);
            const pay = ps.status === 'paid' ? escapeHtml(t('docs2_st_paid')) : (ps.status === 'partial' ? gold2(t('docs_partial')) : escapeHtml(t('docs2_st_unpaid')));
            const inv = o.invoice_sent_at ? escapeHtml(t('docs2_svc_inv_sent')) : gold2(t('docs2_svc_inv_not'));
            const dn = o.dn_no ? escapeHtml(t('docs2_svc_dn').replace('{n}', _formatDocNumber('delivery_note', o.dn_no)) + ' \u00b7 ')
                + (o.delivery_note_sent_at ? escapeHtml(t('docs2_svc_sent')) : gold2(t('docs2_svc_not_sent'))) : escapeHtml(t('docs2_svc_nodn'));
            return `<div class="d2o d2sub" onclick="docs2AllOpen(${o.id})"><div class="l">
                <div class="a">${escapeHtml(t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
                <div class="b">${escapeHtml(formatDateDMY(o.date))} \u00b7 ${pay}</div>
                <div class="c">${inv} \u00b7 ${dn}</div></div>
                <div class="r"><b>${escapeHtml(formatMoney(orderGrandTotal(o)))}</b></div></div>`;
        }).join('');
        const openDoc = `<div class="d2o d2sub" onclick="docs2OpenDoc('${escapeHtml(d.key)}')"><div class="l"><div class="a" style="color:#4f6349;">${escapeHtml(t('docs2_open_cons'))} \u203a</div></div></div>`;
        return main + openDoc + subs;
    };
    const byDate = (a, b) => String(b.d.date || '').localeCompare(String(a.d.date || '')) || String(b.d.rawNumber).localeCompare(String(a.d.rawNumber));
    const groupHtml = gl.map(g => {
        const open = _d2A.open.has(g.key);
        const body = open ? g.items.slice().sort(byDate).map(row).join('') : '';
        return `<div class="d2g"><div class="d2gh" onclick="docs2AllToggle(this.getAttribute('data-k'))" data-k="${escapeHtml(g.key)}">
            <span class="ch">${open ? '&#8964;' : '&rsaquo;'}</span>
            <div class="nm"><b>${escapeHtml(g.name)}</b><small>${escapeHtml(t('docs2_docs_line').replace('{n}', g.items.length))}</small></div>
            <span class="sm">${escapeHtml(formatMoney(g.sumC / 100))}</span></div>${body}</div>`;
    }).join('');

    // Активные фильтры словами — чтобы было видно, за какой период и по чему показан список
    const fl = [];
    fl.push(q ? t('docs2_search_all') : (_d2A.period ? _docsMonthLabel(_d2A.period) : t('docs2_period_none')));
    if (_d2A.cust) fl.push(custMap.get(_d2A.cust) || '');
    if (_d2A.st) fl.push(_d2A.st === 'paid' ? t('docs_tile_paid') : (_d2A.st === 'unpaid' ? t('docs2_unpaid_t') : t('docs2_unsent_t')));
    const titleEl = document.getElementById('docs2AllTitle');
    if (titleEl) { titleEl.setAttribute('data-i18n', _d2A.type === 'inv' ? 'docs2_inv_t' : (_d2A.type === 'dn' ? 'docs_type_dn' : 'docs2_all')); titleEl.textContent = _d2AllTitle(); }
    const hadFocus = keepFocus && document.activeElement && document.activeElement.id === 'docs2AllQ';
    box.innerHTML = `<div class="d2chips">
            <div class="d2chip on"><small>${escapeHtml(_d2AllTitle() + ' \u00b7 ' + t('docs2_docs_line').replace('{n}', base.length))}</small><b>${(_d2A.type === 'inv' || _d2A.type === 'dn') ? escapeHtml(formatMoney(sumC / 100)) : base.length}</b><em class="d2flt">${escapeHtml(fl.join(' \u00b7 '))}</em></div></div>
        <input id="docs2AllQ" type="search" class="d2search" placeholder="${escapeHtml(t('docs_search_placeholder'))}" value="${escapeHtml(_d2A.q)}" oninput="docs2AllSearch(this.value)">
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2A.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2AdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2A.period && !q ? ' active' : ''}" onclick="toggleFilterDropdown('docs2AdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button>
            <button type="button" class="view-toggle-btn${_d2A.type ? ' active' : ''}" onclick="toggleFilterDropdown('docs2AdType')">${_D2_ALL_ICONS.type}</button>
            <button type="button" class="view-toggle-btn${_d2A.st ? ' active' : ''}" onclick="toggleFilterDropdown('docs2AdSt')">${_D2_ALL_ICONS.st}</button></div>
            <div class="view-toggle-pill"><button type="button" class="view-toggle-btn${expanded ? ' active' : ''}" onclick="docs2AllToggleAll()" title="${escapeHtml(t(expanded ? 'docs2_collapse' : 'docs2_expand'))}">${expanded ? _D2_BAR_ICONS.col : _D2_BAR_ICONS.exp}</button></div></div>
        ${gl.length ? groupHtml : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_all_empty'))}</p>`}`;
    if (hadFocus) { const i = document.getElementById('docs2AllQ'); if (i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (e) {} } }
}


// Документы одного клиента (из карточки клиента и из окна отправки): сразу «Все документы» с фильтром по клиенту, за всё время.
async function openDocs2Customer(custId) {
    if (!docs2Allowed() || !custId) return;
    showLoading();
    try {
        await _docsLoad();
    } catch (e) {
        console.error('Документы 2: ошибка загрузки', e);
        hideLoading();
        showInfo(t('error_save_check_connection'));
        return;
    }
    hideLoading();
    _d2A = { q: '', cust: String(custId), period: '', type: '', st: '', open: new Set(), cons: new Set() };
    openAppPage('docs2AllPage');
    docs2RenderAll(true);
}


// ==================== Страница «Расхождения» (v955, 23.11.2026) ====================
// Сверка по каждому заказу: деньги (оплаты + зачёт аванса) ↔ заказ «сейчас» ↔ отправленные документы.
// Типы: short «не хватает» (заказ вырос после оплаты), over «переплата», inv «изменён после отправки»,
// pay «изменён после оплаты», noinv «оплата без счёта». «Счёт выставлен, оплаты нет» — не расхождение (это «Ждут оплаты»).
// Страница только читает. Строка исчезает сама, когда цифры сошлись.
let _d2X = { type: 'all', cust: '', period: '2m', rows: [], count: null, open: new Set() };

function _d2DiffScope(period) {
    const m = _d2Months();
    return (typeof orders !== 'undefined' ? orders : []).filter(o => {
        if (!isOrderSaved(o)) return false;
        const ym = String(o.date || '').slice(0, 7);
        return period === 'all' ? true : (period === '2m' ? (ym === m.cur || ym === m.prev) : ym === period);
    });
}
function _d2DiffCalc(o, pays) {
    const curC = Math.round(orderGrandTotal(o) * 100);
    const paidC = pays.reduce((s, p) => s + Math.round(Number(p.amount || 0) * 100), 0);   // как в заказе: все записи (деньги + зачёт аванса)
    const hasPay = pays.some(p => !p.kind || p.kind === 'payment' || p.kind === 'from_credit');
    const ref = _payRefSnapshot(pays);
    const chgPay = hasPay && !!ref && _payChangedVs(o, curC / 100, ref);
    const chgList = _docChangedList(o) || [];
    const m = c => formatMoney(c / 100);
    const types = [], lines = [];
    let delta = 0;
    if (hasPay && paidC < curC && chgPay) { types.push('short'); delta = curC - paidC; lines.push(t('docs2_diff_l_short').replace('{p}', m(paidC)).replace('{c}', m(curC)).replace('{d}', m(curC - paidC))); }
    if (paidC > curC) { types.push('over'); delta = paidC - curC; lines.push(t('docs2_diff_l_over').replace('{p}', m(paidC)).replace('{c}', m(curC)).replace('{d}', m(paidC - curC))); }
    if (chgList.length) { types.push('inv'); lines.push(t('docs2_diff_l_inv').replace('{docs}', _docChangedText(chgList))); }
    if (chgPay) { types.push('pay'); lines.push(t('docs2_diff_l_pay').replace('{old}', formatMoney(Number(ref.total))).replace('{cur}', m(curC))); }
    if (hasPay && typeof docsEnabled === 'function' && docsEnabled() && typeof orderNeedsInvoice === 'function' && orderNeedsInvoice(o)) { types.push('noinv'); lines.push(t('docs2_diff_l_noinv')); }
    return types.length ? { o, types, lines, delta, cons: !!o.consolidated_invoice_id } : null;
}
async function _d2DiffRows(period) {
    const scope = _d2DiffScope(period);
    const byOrder = {};
    const ids = scope.map(o => o.id);
    for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100);
        const { data, error } = await fetchAllRows(() => db.from('order_payments').select('id, order_id, amount, kind, paid_at, created_at, order_snapshot').in('order_id', part).order('id'));
        if (error) throw error;
        (data || []).forEach(p => { (byOrder[p.order_id] = byOrder[p.order_id] || []).push(p); });
    }
    await _loadDocSumSnapsBulk(scope);
    return scope.map(o => _d2DiffCalc(o, byOrder[o.id] || [])).filter(Boolean);
}
async function _d2DiffLoad() {
    const period = _d2X.period;
    _d2X.rows = await _d2DiffRows(period);
    if (period === '2m') { _d2X.count = _d2X.rows.length; _d2X.countOrg = currentOrgId; }
}
async function docs2DiffReload() {
    showLoading();
    try { await _d2DiffLoad(); }
    catch (e) { console.error('Расхождения: ошибка загрузки', e); hideLoading(); showInfo(t('error_save_check_connection')); return; }
    hideLoading();
    docs2RenderDiff();
}
async function openDocs2Diff() {
    if (!docs2Allowed()) return;
    _d2X.type = 'all'; _d2X.cust = ''; _d2X.period = '2m';
    showLoading();
    try { await _d2DiffLoad(); }
    catch (e) { console.error('Расхождения: ошибка загрузки', e); hideLoading(); showInfo(t('error_save_check_connection')); return; }
    hideLoading();
    openAppPage('docs2DiffPage');
    docs2RenderDiff();
}
(window._appPageOnShow = window._appPageOnShow || {}).docs2DiffPage = () => docs2RenderDiff();

function docs2DiffType(v) { _d2X.type = v; docs2RenderDiff(); }
async function docs2DiffPick(field, v) {
    if (typeof closeAllFilterDropdowns === 'function') closeAllFilterDropdowns();
    if (field === 'cust') { _d2X.cust = v; docs2RenderDiff(); return; }
    _d2X.period = v || '2m'; _d2X.cust = '';
    showLoading();
    try { await _d2DiffLoad(); }
    catch (e) { console.error('Расхождения: ошибка загрузки', e); hideLoading(); showInfo(t('error_save_check_connection')); return; }
    hideLoading();
    docs2RenderDiff();
}

function docs2RenderDiff() {
    const box = document.getElementById('docs2Diff');
    if (!box) return;
    const custKey = r => String(r.o.customer_id || ('n:' + (r.o.customer || '')));
    const inCust = _d2X.rows.filter(r => !_d2X.cust || custKey(r) === _d2X.cust);
    const cnt = ty => inCust.filter(r => ty === 'all' || r.types.indexOf(ty) >= 0).length;
    const list = inCust.filter(r => _d2X.type === 'all' || r.types.indexOf(_d2X.type) >= 0)
        .sort((a, b) => String(b.o.date || '').localeCompare(String(a.o.date || '')) || (b.o.id - a.o.id));

    const CHK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
    const opt = (field, v, label, sel) => `<div class="status-option${sel ? ' selected' : ''}" data-v="${escapeHtml(v)}" onclick="docs2DiffPick('${field}', this.getAttribute('data-v'))"><span>${escapeHtml(label)}</span>${CHK}</div>`;
    const custMap = new Map();
    _d2X.rows.forEach(r => custMap.set(custKey(r), r.o.customer || t('orders_no_customer')));
    const ddC = document.getElementById('docs2XdCust'), ddP = document.getElementById('docs2XdPer');
    if (ddC) ddC.innerHTML = opt('cust', '', t('docs_customer_all'), !_d2X.cust)
        + [...custMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => opt('cust', k, n, k === _d2X.cust)).join('');
    const yms = [...new Set((typeof orders !== 'undefined' ? orders : []).filter(isOrderSaved).map(o => String(o.date || '').slice(0, 7)).filter(y => /^\d{4}-\d{2}$/.test(y)))].sort().reverse();
    if (ddP) ddP.innerHTML = opt('per', '2m', t('docs2_diff_2m'), _d2X.period === '2m')
        + yms.map(ym => opt('per', ym, _docsMonthLabel(ym), ym === _d2X.period)).join('')
        + opt('per', 'all', t('docs_period_all'), _d2X.period === 'all');

    const chip = (ty, label) => `<button type="button" class="d2chip${_d2X.type === ty ? ' on' : ''}${ty !== 'all' && ty !== 'noinv' && cnt(ty) ? ' red' : ''}" onclick="docs2DiffType('${ty}')"><small>${escapeHtml(label)}</small><b>${cnt(ty)}</b></button>`;
    const row = r => {
        const o = r.o;
        const action = r.types.indexOf('noinv') >= 0
            ? `<button type="button" class="d2btn" onclick="docs2TodoIssue(${o.id}, ${r.cons ? 'true' : 'false'})">${escapeHtml(t('docs2_diff_issue'))}</button>`
            : (r.types.indexOf('inv') >= 0 ? `<button type="button" class="d2btn" onclick="openOrderDocAction(${o.id})">${escapeHtml(t('docs2_diff_resend'))}</button>` : '');
        return `<div class="d2o"><div class="l" onclick="docs2OpenOrder(${o.id})">
            <div class="a">${escapeHtml((o.customer || t('orders_no_customer')) + ' · ' + t('docs2_order').replace('{n}', o.order_number || ('#' + o.id)))}</div>
            <div class="b">${escapeHtml(formatDateDMY(o.date))}</div>
            ${r.lines.map(x => `<div class="c">${escapeHtml(x)}</div>`).join('')}</div>
            ${r.delta ? `<div class="r"><b>${escapeHtml(formatMoney(r.delta / 100))}</b></div>` : ''}${action}</div>`;
    };
    box.innerHTML = `<div class="d2chips wrap">${chip('all', t('docs2_diff_all'))}${chip('short', t('docs2_diff_short'))}${chip('over', t('docs2_diff_over'))}${chip('inv', t('docs2_diff_inv'))}${chip('pay', t('docs2_diff_pay'))}${chip('noinv', t('docs2_diff_noinv'))}</div>
        <div id="docs2WaitBar"><div class="view-toggle-pill">
            <button type="button" class="view-toggle-btn${_d2X.cust ? ' active' : ''}" onclick="toggleFilterDropdown('docs2XdCust')" title="${escapeHtml(t('stats_all_customers_short'))}">${_D2_BAR_ICONS.cust}</button>
            <button type="button" class="view-toggle-btn${_d2X.period !== '2m' ? ' active' : ''}" onclick="toggleFilterDropdown('docs2XdPer')" title="${escapeHtml(t('orders_period'))}">${_D2_BAR_ICONS.per}</button></div></div>
        ${list.length ? `<div class="d2g">${list.map(row).join('')}</div>` : `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${escapeHtml(t('docs2_diff_empty'))}</p>`}`;
}
