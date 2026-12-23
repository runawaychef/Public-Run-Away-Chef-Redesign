// ==================== DASHBOARD — стартовый экран (26.10.2026, v2) ====================
// Только СВОДКА по данным, уже загруженным в память (orders, ingredients, semiFinished, memoDates,
// кэш склада и платежей). Своих запросов к серверу и своего хранилища нет; логику разделов не меняет.
// Сверху полоска: ближайшая памятная дата клиента ИЛИ приветствие. Шесть плашек (2×3):
//   Принятые заказы | Заказы на сегодня | Склад | Заказы на завтра | Ждут оплаты | Выручка за месяц.
// Нажатие на плашку открывает нужный раздел (выручка не нажимается).
// Зависит от: orders.js (ordersStatusFilter, _dashSavedOnly, _dashUnpaidOnly, calcGroupTotals,
// getOrderPaymentStatus), payments.js (orderHasInvoice), money.js (orderGrandTotal, orderProfit),
// inventory.js (stockState, stockStateContext), customers.js (memoUpcoming, ...), helpers.js, showTab() в index.html.

// Фильтры списка заказов, выставленные ИЗ Dashboard, живут только до следующего обычного
// захода на «Заказы» (через нижнее меню и т.п.) — иначе пользователь удивился бы «пустому» списку.
let _dashEnteringOrders = false; // true только в момент перехода с Dashboard
let _dashDayFilter = false;      // фильтр «один день» поставлен Dashboard (а не пользователем)
let _dashEnteringStock = false;  // true только в момент перехода на «Склад» с Dashboard
let _dashMemoList = [];          // ближайшие памятные даты, показанные в полоске
let _dashBankEv = [];            // v958: события банка в полоске (по важности), см. bankDashEvents() в bank.js

function _dashEl(id) { return document.getElementById(id); }

// Сбрасывает ВСЕ фильтры списка заказов, чтобы число на плашке совпало со списком.
function _dashResetOrderFilters() {
    try {
        selectedOrderCustomers = [];
        if (typeof updateOrderCustomerFilter === 'function') updateOrderCustomerFilter();
        const set = (id, v) => { const el = _dashEl(id); if (el) el.value = v; };
        set('orderEmployeeFilter', '');
        set('orderPaymentFilter', '');
        set('orderDateRangeFilter', 'all');
        set('orderDateFrom', '');
        set('orderDateTo', '');
        if (typeof toggleOrderDateRange === 'function') toggleOrderDateRange();
    } catch (e) { console.error('dashboard: reset filters', e); }
    ordersStatusFilter = '';
    _dashSavedOnly = false;
    _dashUnpaidOnly = false;
    _dashDayFilter = false;
}

// Вызывается из showTab('orders'): обычный заход на «Заказы» снимает фильтры Dashboard.
function dashOnEnterOrders() {
    if (_dashEnteringOrders) return;
    if (ordersStatusFilter || _dashSavedOnly || _dashUnpaidOnly || _dashDayFilter) {
        if (_dashDayFilter) {
            const set = (id, v) => { const el = _dashEl(id); if (el) el.value = v; };
            set('orderDateRangeFilter', 'all'); set('orderDateFrom', ''); set('orderDateTo', '');
            if (typeof toggleOrderDateRange === 'function') toggleOrderDateRange();
        }
        ordersStatusFilter = '';
        _dashSavedOnly = false;
        _dashUnpaidOnly = false;
        _dashDayFilter = false;
        if (typeof updateOrderFilterButtonsState === 'function') updateOrderFilterButtonsState();
    }
}

// Вызывается из showTab('ingredients' | 'semiFinished'): обычный заход на «Склад» снимает фильтр Dashboard.
function dashOnEnterStock(kind) {
    if (_dashEnteringStock) return;
    if (kind === 'ing') stockLowOnlyIng = false;
    if (kind === 'sf') stockLowOnlySf = false;
}

function _dashGoOrders() {
    _dashEnteringOrders = true;
    try { showTab('orders'); } finally { _dashEnteringOrders = false; }
    if (typeof resetOrdersRenderLimits === 'function') resetOrdersRenderLimits();
    if (typeof updateOrderFilterButtonsState === 'function') updateOrderFilterButtonsState();
    if (typeof displayOrders === 'function') displayOrders();
}

function _dashOpenDay(dateStr) {
    _dashResetOrderFilters();
    const set = (id, v) => { const el = _dashEl(id); if (el) el.value = v; };
    set('orderDateRangeFilter', 'custom'); set('orderDateFrom', dateStr); set('orderDateTo', dateStr);
    if (typeof toggleOrderDateRange === 'function') toggleOrderDateRange();
    _dashDayFilter = true;
    _dashSavedOnly = true;
    _dashGoOrders();
}

// Плашка «Принятые заказы» → список заказов со статусом «принят»
function dashOpenAccepted() {
    _dashResetOrderFilters();
    ordersStatusFilter = 'принят';
    _dashSavedOnly = true;
    _dashGoOrders();
}
// «Заказы на сегодня» / «на завтра» → список за этот день (дата заказа, часовой пояс пекарни)
function dashOpenToday() { _dashOpenDay(getLocalDateStr(0)); }
function dashOpenTomorrow() { _dashOpenDay(getLocalDateStr(1)); }
// «Ждут оплаты» → то же окно, что в «Документах» (documents2.js, openDocs2Wait): итог по группам клиентов (12.11.2026).
// Работает и в режиме «оплата по заказу»: документов там нет, окно показывает заказы без слов про счета.
async function dashOpenUnpaid() {
    if (typeof openDocs2Wait !== 'function') return;
    const haveDocs = typeof docs2Allowed === 'function' && docs2Allowed();
    if (haveDocs && typeof _docsLoad === 'function') {
        showLoading();
        try { await _docsLoad(); }
        catch (e) { console.error('Дашборд: ошибка загрузки документов', e); hideLoading(); showInfo(t('error_save_check_connection')); return; }
        hideLoading();
    }
    window._d2FromDash = true;
    openDocs2Wait('all', false, true);
}

// Строки плашки «Склад»: на Full (аналитика) — только позиции с критичным остатком; на Light/Free — список целиком
function _dashStockFull() {
    try { return hasPlanFeature('cost_analytics'); } catch (e) { return false; }
}
// Плитка «Склад: контроль» на Free и Light (13.11.2026): нажатие — окно «доступно на Full» вместо перехода на «Склад»
async function dashStockCardTap() {
    if (_dashStockFull()) return;
    const ok = await showConfirm(t('dash_stock_locked_text'), { ok: t('lock_btn_plans'), cancel: t('lock_btn_close') });
    if (ok && typeof openPlanModal === 'function') openPlanModal();
}
function dashOpenIngredients() {
    stockLowOnlyIng = _dashStockFull();
    if (typeof stockMode !== 'undefined') stockMode = 'ing';
    _dashEnteringStock = true;
    try { showTab('ingredients'); } finally { _dashEnteringStock = false; }
}
function dashOpenPackaging() {
    stockLowOnlyIng = _dashStockFull();
    if (typeof stockMode !== 'undefined') stockMode = 'mat';
    _dashEnteringStock = true;
    try { showTab('ingredients'); } finally { _dashEnteringStock = false; }
    if (typeof displayIngredients === 'function') displayIngredients();
}
function dashOpenSemiFinished() {
    stockLowOnlySf = _dashStockFull();
    _dashEnteringStock = true;
    try { showTab('semiFinished'); } finally { _dashEnteringStock = false; }
}

// Кнопка «+ Новый заказ» — та же функция, что у плавающей «+» на вкладке «Заказы»
function dashNewOrder() {
    _dashResetOrderFilters();
    _dashEnteringOrders = true;
    try { showTab('orders'); } finally { _dashEnteringOrders = false; }
    createDraftOrderAndOpen();
}

// ---------- расчёт чисел ----------
// v1050: суммы с копейками, разделитель — точка (как в остальных суммах приложения), тысячи — пробел (en — запятая)
function _dashNum(sum) {
    const abs = Math.abs(Number(sum) || 0).toFixed(2), [int, cents] = abs.split('.');
    const sep = typeof currentLang !== 'undefined' && currentLang === 'en' ? ',' : '\u00a0';
    const sign = Number(sum) < 0 && abs !== '0.00' ? '-' : '';
    return sign + int.replace(/\B(?=(\d{3})+(?!\d))/g, sep) + '.' + cents;
}
function _dashMoney(sum) {
    return moneyWithSym(_dashNum(sum), typeof currentOrgCurrency !== 'undefined' ? currentOrgCurrency : 'EUR');
}
// Крупная «Выручка»: копейки и знак валюты мелким шрифтом; у $ знак стоит перед числом
function _dashMoneyBig(sum) {
    const code = typeof currentOrgCurrency !== 'undefined' ? currentOrgCurrency : 'EUR';
    const sym = CURRENCY_SYMBOLS[code] || code || '€';
    const [int, cents] = _dashNum(sum).split('.');
    if (!CURRENCY_SYMBOL_BEFORE[code]) return `${int}<small>.${cents}&nbsp;${sym}</small>`;
    const neg = int.charAt(0) === '-';
    return `${neg ? '-' : ''}<small>${sym}</small>${neg ? int.slice(1) : int}<small>.${cents}</small>`;
}

function _dashSavedOrders() {
    return (typeof orders !== 'undefined' ? orders : []).filter(isOrderSaved);
}

// «N шт. · сумма» под числом заказов; при нуле заказов — пусто
function _dashGroup(saved, pred) {
    const g = calcGroupTotals(saved, pred);
    const sub = g.count ? `${g.qty} ${t('unit_pcs')} · ${_dashMoney(g.sum)}` : '';
    return { count: g.count, sub };
}

// Все неоплаченные (полностью) заказы. Режим «По счёту»: отдельно считаем заказы, по которым счёт ещё не выставлен.
function _dashUnpaid(saved) {
    const byInvoice = typeof currentOrgPaymentMode !== 'undefined' && currentOrgPaymentMode === 'invoice';
    let n = 0, remC = 0, overdue = 0, noInvoice = 0;
    saved.forEach(o => {
        const st = getOrderPaymentStatus(o);
        if (st.status === 'paid') return;
        n++;
        remC += Math.max(0, Math.round(st.grandAmt * 100) - Math.round(st.paidAmt * 100));
        if (st.overdue) overdue++;
        if (byInvoice && !orderHasInvoice(o)) noInvoice++;
    });
    return { n, rem: remC / 100, overdue, noInvoice, byInvoice };
}

// «Критично» — остаток после списаний ≤ 0 (та же проверка, что подсвечивает позиции в списке «Склад»)
function _dashStock() {
    const ctx = stockStateContext(30);
    let ing = 0, sf = 0;
    (typeof ingredients !== 'undefined' ? ingredients : []).forEach(i => {
        if (i.kind === 'material' || i.archived_at) return; // упаковка считается отдельно: не хватит под заказы
        const a = stockState('ing', i.id, ctx).after;
        if ((!isRareStock(i) && a !== null && a <= 0) || (typeof expiryAttn === 'function' && expiryAttn('ing', i.id))) ing++;
    });
    (typeof semiFinished !== 'undefined' ? semiFinished : []).forEach(s => {
        if (s.archived_at) return;
        const a = stockState('sf', s.id, ctx).after;
        if ((!isRareStock(s) && a !== null && a <= 0) || (typeof expiryAttn === 'function' && expiryAttn('sf', s.id))) sf++;
    });
    const mat = typeof packagingShortCount === 'function' ? packagingShortCount(ctx) : 0;
    return { ing, sf, mat };
}

function _dashSet(id, html, cls) {
    const el = _dashEl(id);
    if (!el) return;
    el.innerHTML = html;
    el.classList.toggle('dashboard-bad', cls === 'bad');
    el.classList.toggle('dashboard-muted', cls === 'muted');
}

// ---------- полоска: напоминание или приветствие ----------
function _dashLineIcon(path) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
const _DASH_ICON_SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>';
const _DASH_ICON_SUNSET = '<path d="M7 17a5 5 0 0 1 10 0"/><path d="M12 5v3M4.5 10.5l1.8 1.8M19.5 10.5l-1.8 1.8M3 17h18M6 20.5h12"/>';
const _DASH_ICON_MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
function _dashGreeting() {
    let h = 12;
    try { h = orgNowDate().getHours(); } catch (e) { h = new Date().getHours(); }
    let key, icon;
    if (h >= 5 && h < 12)       { key = 'dash_greet_morning'; icon = _DASH_ICON_SUN; }
    else if (h >= 12 && h < 18) { key = 'dash_greet_day';     icon = _DASH_ICON_SUN; }
    else if (h >= 18 && h < 23) { key = 'dash_greet_evening'; icon = _DASH_ICON_SUNSET; }
    else                        { key = 'dash_greet_night';   icon = _DASH_ICON_MOON; }
    const name = (typeof currentEmployee !== 'undefined' && currentEmployee && currentEmployee.name ? String(currentEmployee.name) : '').trim();
    return { icon: _dashLineIcon(icon), text: t(key) + (name ? ', ' + name : '') + '!' };
}

function _dashRenderStrip() {
    const el = _dashEl('dashStrip');
    if (!el) return;
    let list = [];
    try {
        if (typeof memoBannerEnabled === 'function' && memoBannerEnabled() && typeof memoDates !== 'undefined' && memoDates.length) list = memoUpcoming(null);
    } catch (e) { console.error('dashboard: memo', e); list = []; }
    _dashMemoList = list;
    // v958: важные события банка — выше памятных дат и приветствия; «+N» — сколько ещё событий за ними
    try { _dashBankEv = typeof bankDashEvents === 'function' ? bankDashEvents() : []; } catch (e) { console.error('dashboard: bank', e); _dashBankEv = []; }
    if (_dashBankEv.length) {
        const x = _dashBankEv[0];
        const rest = _dashBankEv.length - 1 + list.length;
        el.className = 'dashboard-strip';
        el.innerHTML = `<span class="dashboard-strip__ic"><span class="dash-evic dash-evic--${x.sev}">${escapeHtml(x.ch)}</span></span>`
            + `<span class="dashboard-strip__t">${escapeHtml(x.text)}</span>${rest > 0 ? `<span class="dashboard-strip__more">+${rest}</span>` : ''}`;
    } else if (list.length) {
        const x = list[0];
        const c = (typeof customers !== 'undefined' ? customers : []).find(cc => cc.id === x.m.customer_id);
        const gold = typeof MEMO_GOLD !== 'undefined' ? MEMO_GOLD : '#c9973a';
        const more = list.length > 1 ? `<span class="dashboard-strip__more">+${list.length - 1}</span>` : '';
        el.className = 'dashboard-strip';
        el.innerHTML = `<span class="dashboard-strip__ic">${_memoHeartSvg(gold, 22)}</span>`
            + `<span class="dashboard-strip__t">${escapeHtml(memoShortWhen(x))} · ${escapeHtml(x.m.title)}${c && c.name ? ' — ' + escapeHtml(c.name) : ''}</span>${more}`;
    } else {
        const g = _dashGreeting();
        el.className = 'dashboard-strip dashboard-strip--hi';
        el.innerHTML = `<span class="dashboard-strip__ic">${g.icon}</span><span class="dashboard-strip__t">${escapeHtml(g.text)}</span>`;
    }
}

// Нажатие на полоску: одно событие — сразу действие; несколько — список (события банка, затем памятные даты)
function dashStripTap() {
    const total = _dashBankEv.length + _dashMemoList.length;
    if (!total) return;
    if (total === 1) {
        if (_dashBankEv.length) _dashBankEv[0].run();
        else memoBannerOpenCustomer(_dashMemoList[0].m.customer_id);
        return;
    }
    const body = _dashEl('dashMemoBody');
    if (!body) return;
    const title = _dashEl('dashMemoTitle');
    if (title) title.textContent = t(_dashBankEv.length ? 'dash_events_title' : 'memo_banner_title');
    const bankRows = _dashBankEv.map((e, i) => `<div class="memo-item" onclick="dashEvPick(${i})">
        <div class="memo-item-ic" style="background:#f4f1ea;"><span class="dash-evic dash-evic--${e.sev}">${escapeHtml(e.ch)}</span></div>
        <div style="min-width:0;"><div class="memo-item-t" style="white-space:normal;">${escapeHtml(e.text)}</div></div></div>`).join('');
    const memoRows = _dashMemoList.map(x => {
        const c = customers.find(cc => cc.id === x.m.customer_id);
        return _memoItemHtml(x.m, { onTap: `dashMemoPick(${x.m.customer_id})`, soon: true, whenHtml: escapeHtml(_memoWhenText(x.n)) })
            .replace('</div>\n        <div class="memo-item-when', () => `${c && c.name ? `<div class="memo-item-s">${escapeHtml(c.name)}</div>` : ''}</div>\n        <div class="memo-item-when`);
    }).join('');
    body.innerHTML = bankRows + memoRows;
    _dashEl('dashMemoModal').style.display = 'flex';
}
function dashEvPick(i) { dashMemoClose(); if (_dashBankEv[i]) _dashBankEv[i].run(); }
function dashMemoClose() { const m = _dashEl('dashMemoModal'); if (m) m.style.display = 'none'; }
function dashMemoPick(custId) { dashMemoClose(); memoBannerOpenCustomer(custId); }

// ---------- высота: плашки занимают всё место до нижнего меню ----------
function dashFit() {
    const root = _dashEl('dashboardRoot'), tab = _dashEl('dashboard');
    if (!root || !tab || tab.classList.contains('hidden')) return;
    // v1073: если Дашборд сейчас не на экране (поверх открыта страница, например «Документы»), его высота равна 0 —
    // замер тогда ломал компактный вид и запоминаемую геометрию, которую берёт раздел «Документы». Не мерить вслепую.
    if (!root.offsetParent && !root.getClientRects().length) return;
    root.style.minHeight = '0';
    root.classList.remove('dash-compact', 'dash-compact2');
    const top = root.getBoundingClientRect().top + window.scrollY;
    const bodyPad = parseFloat(getComputedStyle(document.body).paddingBottom) || 80;
    const avail = Math.floor(window.innerHeight - top - bodyPad - 6);
    // Прокрутки на Dashboard быть не должно: не помещается — сначала компактнее, потом ещё компактнее
    if (root.offsetHeight > avail) root.classList.add('dash-compact');
    if (root.offsetHeight > avail) root.classList.add('dash-compact2');
    root.style.minHeight = Math.max(0, avail) + 'px';
    dashFitRing();
    // v1062: раздел «Документы» повторяет сетку Dashboard — запоминаем отступ сетки от верха и компактность
    const g = root.querySelector('.dashboard-grid');
    if (g) window._dashGeo = { off: g.getBoundingClientRect().top - root.getBoundingClientRect().top, c1: root.classList.contains('dash-compact'), c2: root.classList.contains('dash-compact2') };
}

// v1073: свежий замер Дашборда для раздела «Документы». Дашборд скрыт, пока открыта страница «Документы»,
// поэтому на миг (в том же кадре, без перерисовки) показываем его, меряем и возвращаем как было.
function dashMeasureGeo() {
    const tab = _dashEl('dashboard'), root = _dashEl('dashboardRoot'), b = document.body;
    if (!tab || !root) return;
    const hadPage = b.classList.contains('app-page-open'), hadHidden = tab.classList.contains('hidden');
    try {
        if (hadPage) b.classList.remove('app-page-open');
        if (hadHidden) tab.classList.remove('hidden');
        dashFit();
    } catch (e) { console.error('dashboard: measure', e); }
    finally {
        if (hadHidden) tab.classList.add('hidden');
        if (hadPage) b.classList.add('app-page-open');
    }
}

// v1049: кольцо «Сегодня» — на треть крупнее, растёт влево и вниз (верх и правый край на месте), толщина линии прежняя.
// Где места мало (узкий телефон, длинные подписи) — берётся самый большой диаметр, при котором кольцо не задевает текст.
// Базовый размер, отступ сверху и справа — из CSS (.dc-today .dc-ring) для текущего вида плашек.
function dashFitRing() {
    const box = _dashEl('dashTodayRing'), card = box && box.closest('.dashboard-card');
    const svg = box && box.querySelector('svg');
    if (!card || !svg) return;
    box.style.width = box.style.height = box.style.top = box.style.right = '';
    const base = box.offsetWidth;
    if (!base) return;
    const css = getComputedStyle(box), cssTop = parseFloat(css.top), cssRight = parseFloat(css.right);
    const stroke = base * 4.4 / 42;                                  // толщина в пикселях — как при прежнем размере
    const top = cssTop + base / 14, right = cssRight + base / 14;    // видимые верх и правый край кольца
    // текст плашки — прямоугольники относительно внутреннего угла карточки (offset не зависит от нажатия-масштаба)
    const cr = card.getBoundingClientRect(), k = cr.width / card.offsetWidth || 1;
    const rects = [];
    card.querySelectorAll('.dc-leg div, .dc-foot, .dc-val span, .dc-date, .dashboard-card__label').forEach(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        Array.from(range.getClientRects()).forEach(b => {
            if (b.width) rects.push({ l: (b.left - cr.left) / k - card.clientLeft, r: (b.right - cr.left) / k - card.clientLeft,
                                      t: (b.top - cr.top) / k - card.clientTop, b: (b.bottom - cr.top) / k - card.clientTop });
        });
    });
    const free = d => {
        const rad = d / 2, cx = card.clientWidth - right - rad, cy = top + rad;
        return cx - rad >= 0 && cy + rad <= card.clientHeight && rects.every(q =>
            Math.hypot(Math.max(q.l - cx, 0, cx - q.r), Math.max(q.t - cy, 0, cy - q.b)) >= rad + 5);
    };
    let d = base * 36 / 42 * 4 / 3;                                  // внешний диаметр: +33 %
    while (d > 34 && !free(d)) d -= 1;
    const size = d * 42 / 36, sw = stroke * 42 / size, r = 18 - sw / 2;
    box.style.width = box.style.height = size + 'px';
    box.style.top = (top - size / 14) + 'px';
    box.style.right = (right - size / 14) + 'px';
    const C = 2 * Math.PI * r;
    svg.querySelectorAll('circle').forEach(c => {
        const oldC = 2 * Math.PI * parseFloat(c.getAttribute('r'));
        c.setAttribute('r', r.toFixed(3));
        c.setAttribute('stroke-width', sw.toFixed(3));
        const dash = c.getAttribute('stroke-dasharray');
        if (!dash) return;
        const len = parseFloat(dash) * C / oldC, off = parseFloat(c.getAttribute('stroke-dashoffset')) * C / oldC;
        c.setAttribute('stroke-dasharray', len.toFixed(2) + ' ' + (C - len).toFixed(2));
        c.setAttribute('stroke-dashoffset', off.toFixed(2));
    });
    const text = svg.querySelector('text');
    if (text) {
        // цифры в центре — того же размера, что раньше; если внутрь не входят (маленькое кольцо) — меньше
        const chars = text.textContent.length;
        const px = Math.min((chars > 4 ? 8 : 9.5) * base / 42, (d - 2 * stroke) * 0.85 / (0.6 * chars));
        const fs = px * 42 / size;
        text.setAttribute('font-size', fs.toFixed(2));
        text.setAttribute('y', (21 + fs * 0.37).toFixed(2));
    }
}
window.addEventListener('resize', dashFit);
window.addEventListener('orientationchange', () => setTimeout(dashFit, 200));

// ---------- отрисовка ----------
// Слово «заказ» по числу (ru/uk/lt/en) — ключи dash_ord_1 / dash_ord_2 / dash_ord_5
function _dashOrdWord(n) {
    const lang = typeof currentLang !== 'undefined' ? currentLang : 'ru';
    const a = Math.abs(n), m10 = a % 10, m100 = a % 100;
    let k;
    if (lang === 'en') k = a === 1 ? 'dash_ord_1' : 'dash_ord_5';
    else if (lang === 'lt') k = (m10 === 1 && m100 !== 11) ? 'dash_ord_1' : (m10 === 0 || (m100 >= 11 && m100 <= 19)) ? 'dash_ord_5' : 'dash_ord_2';
    else k = (m10 === 1 && m100 !== 11) ? 'dash_ord_1' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? 'dash_ord_2' : 'dash_ord_5';
    return t(k);
}
// Нижняя строка плашки: «6 заказов · 312 €» (сумма — только если заказы есть)
// «Завтра»: клиенты и суммы их заказов (суммируем по клиенту, по убыванию). До 3 строк; больше — две строки и «ещё N»
function _dashTomorrowRows(saved, day) {
    const map = {};
    saved.forEach(o => {
        if (o.date !== day) return;
        const key = o.customer_id != null ? 'id' + o.customer_id : 'n' + (o.customer || '');
        if (!map[key]) map[key] = { name: o.customer || '—', sum: 0 };
        map[key].sum += orderGrandTotal(o);
    });
    const list = Object.values(map).sort((a, b) => b.sum - a.sum);
    const row = c => `<div class="dc-row dc-row--plain dc-trow"><span>${escapeHtml(c.name)}</span><span class="dashboard-card__value">${_dashMoney(c.sum)}</span></div>`;
    if (list.length <= 3) return list.map(row).join('');
    return list.slice(0, 2).map(row).join('')
        + `<div class="dc-row dc-row--plain dc-trow dc-trow--more"><span>${escapeHtml(t('dash_more').replace('{n}', list.length - 2))}</span></div>`;
}
function _dashFoot(g) {
    return `${g.count} ${escapeHtml(_dashOrdWord(g.count))}` + (g.count ? `<span> · ${_dashMoney(g.sum)}</span>` : '');
}
function _dashWeekday(dateStr) {
    try {
        const w = new Date(dateStr + 'T12:00:00').toLocaleDateString(typeof currentLang !== 'undefined' ? currentLang : undefined, { weekday: 'short' }).replace('.', '');
        return w.charAt(0).toUpperCase() + w.slice(1);
    } catch (e) { return ''; }
}
// Дата в углу карточек «Сегодня» / «Завтра»: «Пт · 06.11» (день недели и порядок числа/месяца — по языку интерфейса).
// День недели в отдельном span, чтобы на узких экранах его можно было скрыть через CSS (.dc-date-wd).
function _dashDateTag(dateStr) {
    const num = formatDateDM(dateStr);
    const wd = _dashWeekday(dateStr);
    return (wd ? `<span class="dc-date-wd">${escapeHtml(wd)} · </span>` : '') + escapeHtml(num);
}
// Столбики «Принятые» на 7 дней вперёд (сегодня + 6) + восьмой столбик «Позже» (всё дальше шестого дня):
// число принятых заказов на каждый день. Пик (тёмный) выбирается только среди 7 дней.
function _dashBars(saved) {
    const days = [], cnt = [];
    for (let i = 0; i < 7; i++) {
        const d = getLocalDateStr(i);
        days.push(d);
        cnt.push(saved.filter(o => o.status === 'принят' && o.date === d).length);
    }
    const lastDay = days[6];
    const later = saved.filter(o => o.status === 'принят' && o.date > lastDay).length;
    const max7 = Math.max(...cnt);
    const peak = max7 > 0 ? cnt.indexOf(max7) : -1;
    const max = Math.max(max7, later);
    const h = c => c ? Math.max(14, Math.round(c / max * 100)) : 8;
    let bars = cnt.map((c, i) => `<i class="${i === peak ? 't' : (c ? '' : 'z')}" style="height:${h(c)}%" title="${escapeHtml(_dashWeekday(days[i]))}: ${c}"></i>`).join('');
    bars += `<i class="later${later ? '' : ' z'}" style="height:${h(later)}%" title="${escapeHtml(t('dash_later'))}: ${later}"></i>`;
    const lbl = days.map(d => `<span>${escapeHtml(_dashWeekday(d))}</span>`).join('')
        + `<span class="later${later ? '' : ' z'}">${escapeHtml(t('dash_later'))}</span>`;
    return { bars, lbl };
}
// Должники (v1035): все клиенты с неоплаченным остатком, от большего долга к меньшему.
// key — как _d2GroupKey в documents2.js (customer_id или 'n:' + имя), чтобы открыть окно «Не оплачено» с фильтром по клиенту.
function _dashDebtors(saved) {
    const map = {};
    saved.forEach(o => {
        const st = getOrderPaymentStatus(o);
        if (st.status === 'paid') return;
        const rem = Math.max(0, Math.round(st.grandAmt * 100) - Math.round(st.paidAmt * 100));
        if (!rem) return;
        const key = String(o.customer_id || ('n:' + (o.customer || '')));
        if (!map[key]) map[key] = { key, name: o.customer || '—', remC: 0, overC: 0 };
        map[key].remC += rem;
        if (st.overdue) map[key].overC += rem;   // v1051: сколько из долга клиента просрочено
    });
    return Object.values(map).sort((a, b) => b.remC - a.remC);
}
// Строки плитки «Не оплачено»: до 3 должников + «Остальные (N)». Обычный вид — 3 строки, компактный — 2, самый компактный — 1
// (строки «Остальные» для каждого вида свои, лишние прячет CSS: .dbt-n2/.dbt-n3, .dbt-o1/.dbt-o2/.dbt-o3).
// Если после K строк остаётся один должник — он показывается по имени, а не «Остальные (1)».
let _dashDebtKeys = [];
function _dashDebtRows(list) {
    _dashDebtKeys = list.slice(0, 4).map(d => d.key);
    // v1051: цвет суммы — красный: просрочен весь долг; оранжевый: часть; тёмный: срок не подошёл
    const due = d => !d.overC ? 'dc-due-none' : (d.overC >= d.remC ? 'dashboard-bad' : 'dc-due-part');
    const row = (d, i, cls) => `<div class="dc-row dc-debt ${cls}" role="button" tabindex="0" onclick="event.stopPropagation();dashOpenDebtor(${i})"><span>${escapeHtml(d.name)}</span><span class="${due(d)}">${_dashMoney(d.remC / 100)}</span></div>`;
    let html = '';
    list.slice(0, 3).forEach((d, i) => { html += row(d, i, i ? 'dbt-n' + (i + 1) : ''); });
    [1, 2, 3].forEach(k => {
        const rest = list.slice(k);
        if (!rest.length) return;
        if (rest.length === 1) {
            // Ровно один после K строк: в виде на K строк — по имени; в обычном виде (K=3) это 4-й должник
            html += row(rest[0], k, 'dbt-o' + k);
            return;
        }
        const sumC = rest.reduce((s, d) => s + d.remC, 0);
        html += `<div class="dc-row dc-debt dc-debt--rest dbt-o${k}"><span>${escapeHtml(t('dash_others').replace('{n}', rest.length))}</span><span>${_dashMoney(sumC / 100)}</span></div>`;
    });
    return html;
}
// Нажатие на должника: окно «Не оплачено» сразу с фильтром по этому клиенту
async function dashOpenDebtor(i) {
    const key = _dashDebtKeys[i];
    await dashOpenUnpaid();
    if (key && typeof docs2WaitSet === 'function' && typeof isAppPageOpen === 'function' && isAppPageOpen('docs2WaitPage')) docs2WaitSet('cust', key);
}
// Выручка: этот месяц (по сегодня), тот же период прошлого месяца, прибыль, число заказов
// и накопительные суммы по дням (для графика: прошлый месяц целиком + этот до сегодня)
function _dashRevenue(saved) {
    const today = getLocalDateStr(0);
    const y = +today.slice(0, 4), m = +today.slice(5, 7), dayN = +today.slice(8, 10);
    const cur = today.slice(0, 7);
    const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
    const prev = `${py}-${String(pm).padStart(2, '0')}`;
    const dimPrev = new Date(py, pm, 0).getDate(), dimCur = new Date(y, m, 0).getDate();
    let revenue = 0, profit = 0, count = 0, prevRev = 0, revToDate = 0;
    const dayCur = new Array(dayN).fill(0), dayPrev = new Array(dimPrev).fill(0);
    saved.forEach(o => {
        if (!o.date) return;
        const p = o.date.slice(0, 7), d = +o.date.slice(8, 10);
        if (p === cur) {
            const g = orderGrandTotal(o);
            revenue += g; profit += orderProfit(o); count++;
            if (d >= 1 && d <= dayN) dayCur[d - 1] += g;
            if (d <= dayN) revToDate += g;
        } else if (p === prev) {
            const g = orderGrandTotal(o);
            if (d >= 1 && d <= dimPrev) dayPrev[d - 1] += g;
            if (d <= dayN) prevRev += g;
        }
    });
    const cum = arr => { let s = 0; return arr.map(v => (s += v)); };
    return { revenue, profit, count, prevRev, revToDate, cumCur: cum(dayCur), cumPrev: cum(dayPrev), dimMax: Math.max(dimPrev, dimCur), curMonth: m, prevMonth: pm, y, py, dayN };
}
// Короткое название месяца по языку интерфейса («Дек»)
function _dashMonthShort(year, month) {
    try {
        const w = new Date(year, month - 1, 15).toLocaleDateString(typeof currentLang !== 'undefined' ? currentLang : undefined, { month: 'short' }).replace('.', '');
        return w.charAt(0).toUpperCase() + w.slice(1);
    } catch (e) { return ''; }
}
// График «Выручка» (v1036, вариант «Е»): две линии нарастающей суммы — этот месяц (яркая, точка «сегодня») и прошлый (бледная, весь месяц).
// Место между ними закрашено: зелёное — впереди прошлого месяца, красноватое — отстаём (в точке пересечения отрезок делится).
function _dashSpark(r) {
    const cc = r.cumCur, cp = r.cumPrev || [];
    if (!cc || cc.length < 1) return '';
    const total = cc[cc.length - 1], prevTotal = cp.length ? cp[cp.length - 1] : 0;
    const maxV = Math.max(total, prevTotal, 1), W = 100, H = 50, pad = 3, n = Math.max(r.dimMax, 2);
    const X = i => (1 + (W - 6) * i / (n - 1));
    const Y = v => (H - pad - (H - 2 * pad) * v / maxV);
    const f = v => v.toFixed(2);
    const pts = (arr) => arr.map((v, i) => `${f(X(i))},${f(Y(v))}`).join(' ');
    let svg = `<line x1="1" x2="${W - 5}" y1="${H - pad}" y2="${H - pad}" stroke="#e6e1d3" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    if (prevTotal > 0) {
        // Заливка между линиями по отрезкам дня i → i+1
        const pv = i => (i < cp.length ? cp[i] : prevTotal);
        const poly = (x1, c1, p1, x2, c2, p2, up) => `<polygon fill="${up ? '#a9bd9f' : '#e8b4aa'}" opacity=".75" points="${f(x1)},${f(Y(c1))} ${f(x2)},${f(Y(c2))} ${f(x2)},${f(Y(p2))} ${f(x1)},${f(Y(p1))}"/>`;
        for (let i = 0; i < cc.length - 1; i++) {
            const c1 = cc[i], c2 = cc[i + 1], p1 = pv(i), p2 = pv(i + 1);
            const d1 = c1 - p1, d2 = c2 - p2;
            if ((d1 >= 0 && d2 >= 0) || (d1 <= 0 && d2 <= 0)) {
                if (d1 || d2) svg += poly(X(i), c1, p1, X(i + 1), c2, p2, (d1 + d2) >= 0);
            } else {
                const tt = d1 / (d1 - d2), xm = X(i) + (X(i + 1) - X(i)) * tt, vm = c1 + (c2 - c1) * tt;
                svg += poly(X(i), c1, p1, xm, vm, vm, d1 > 0) + poly(xm, vm, vm, X(i + 1), c2, p2, d2 > 0);
            }
        }
        svg += `<polyline fill="none" stroke="#d3cdbb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${pts(cp)}"/>`;
    }
    if (cc.length > 1) svg += `<polyline fill="none" stroke="#7c9473" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${pts(cc)}"/>`;
    const lastI = cc.length - 1;
    const dx = X(lastI) / W * 100, dy = Y(total) / H * 100;
    const legend = `<div class="dc-lg"><u style="color:#7c9473">${escapeHtml(_dashMonthShort(r.y, r.curMonth))}</u>` + (prevTotal > 0 ? `<u style="color:#d3cdbb">${escapeHtml(_dashMonthShort(r.py, r.prevMonth))}</u>` : '') + '</div>';
    return `<div class="dc-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg><i class="dc-dot" style="left:${dx.toFixed(1)}%;top:${dy.toFixed(1)}%"></i></div>${legend}`;
}

// ---- v1041: нажатие на плитку «Выручка» — окно «этот месяц» ----
// Права: без «Просмотр отчётов и статистики» плитка не нажимается. Full — сравнение, прибыль, график по неделям,
// топ-3 клиентов и изделий, «Вся статистика»; Free и Light — выручка, заказы, оплачено и ждёт оплаты.
function dashRevenueTap() {
    if (!hasPermission('can_view_reports')) return;
    bpPageReset();   // v1108: каждый вход — текущий месяц
    openAppPage('dashRevPage');
    dashRevRender();
}
(window._appPageOnShow = window._appPageOnShow || {}).dashRevPage = () => dashRevRender();

// Недели месяца с понедельника по воскресенье. Прошлый месяц — по тем же числам (в последнем отрезке — все оставшиеся дни).
function _dashRevWeeks(saved, r) {
    const dim = new Date(r.y, r.curMonth, 0).getDate();
    const firstWd = (new Date(r.y, r.curMonth - 1, 1).getDay() + 6) % 7;
    const weeks = [];
    for (let a = 1, b = 7 - firstWd; a <= dim; a = b + 1, b += 7) weeks.push({ a, b: Math.min(b, dim), done: 0, ahead: 0, prev: 0 });
    const cur = `${r.y}-${String(r.curMonth).padStart(2, '0')}`, prev = `${r.py}-${String(r.prevMonth).padStart(2, '0')}`;
    saved.forEach(o => {
        if (!o.date) return;
        const p = o.date.slice(0, 7), d = +o.date.slice(8, 10);
        if (p !== cur && p !== prev) return;
        const w = weeks.find(x => d >= x.a && d <= x.b) || weeks[weeks.length - 1];
        if (p === prev) w.prev += orderGrandTotal(o);
        else if (d <= r.dayN) w.done += orderGrandTotal(o);
        else w.ahead += orderGrandTotal(o);
    });
    return weeks;
}
function _dashRevChart(weeks, r) {
    const max = Math.max(...weeks.map(w => Math.max(w.done + w.ahead, w.prev)), 1);
    const W = 326, base = 126, slot = W / weeks.length, k = 108 / max;
    const hasPrev = weeks.some(w => w.prev > 0);
    const rect = (x, v, width, color) => v > 0 ? `<rect x="${x.toFixed(1)}" y="${(base - v * k).toFixed(1)}" width="${width.toFixed(1)}" height="${(v * k).toFixed(1)}" rx="2" fill="${color}"/>` : '';
    let svg = `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#e6e1d3"/>`;
    weeks.forEach((w, i) => {
        const mid = i * slot + slot / 2, sum = w.done + w.ahead, bw = Math.min(slot * 0.34, 22);
        const x = hasPrev ? mid + 1 : mid - bw / 2;
        if (hasPrev) svg += rect(mid - bw - 1, w.prev, bw, '#d3cdbb');
        svg += rect(x, sum, bw, '#bfd0b8') + rect(x, w.done, bw, '#7c9473');
        if (sum > 0) svg += `<text x="${(x + bw / 2).toFixed(1)}" y="${(base - sum * k - 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#322f28">${escapeHtml(Math.round(sum).toLocaleString(typeof currentLang !== 'undefined' ? currentLang : undefined))}</text>`;
        svg += `<text x="${mid.toFixed(1)}" y="143" text-anchor="middle" font-size="11" font-weight="600" fill="#8a8473">${w.a === w.b ? w.a : w.a + '–' + w.b}</text>`;
    });
    const leg = (color, text) => `<span><i style="background:${color}"></i>${escapeHtml(text)}</span>`;
    return `<svg viewBox="0 0 ${W} 150" width="100%">${svg}</svg><div class="srv-leg" style="flex-wrap:wrap">${leg('#7c9473', t('dash_rev_to_today'))}${leg('#bfd0b8', t('dash_rev_ahead'))}${hasPrev ? leg('#d3cdbb', _dashMonthShort(r.py, r.prevMonth)) : ''}</div>`;
}
function _dashRevTop(capKey, totals) {
    const list = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (!list.length) return '';
    return `<div class="stcl-card"><div class="drev-cap">${escapeHtml(t(capKey))}</div>`
        + list.map(([n, v]) => `<div class="drev-row"><span>${escapeHtml(n || t('stats_noname'))}</span><b>${_dashMoney(v)}</b></div>`).join('') + '</div>';
}
// v1108: квартал, год или другой месяц — выручка, расчёт прибыли и топы за период
function _dashRevPeriodHtml() {
    const b = _bpBounds(), k = bpCalc(b.from, b.to);
    const cust = {}, prod = {};
    k.list.forEach(o => {
        const c = o.customer || '';
        cust[c] = (cust[c] || 0) + orderGrandTotal(o);
        _stItemSums(o, (it, sum) => { const p = it.product || ''; prod[p] = (prod[p] || 0) + sum; });
    });
    return bpChipsHtml()
        + `<div class="stcl-card"><div class="stcl-sum" style="margin-bottom:8px"><div><div class="stcl-big">${_dashMoney(k.grossC / 100)}</div><div class="stcl-lbl">${escapeHtml(t('srv_rev'))}</div></div></div>`
        + bpProfitRowHtml(k) + `<div class="drev-row"><span>${escapeHtml(t('dash_rev_orders'))}</span><b>${k.list.length}</b></div></div>`
        + bpCalcCardHtml(k) + _dashRevTop('dash_rev_top_cust', cust) + _dashRevTop('dash_rev_top_prod', prod);
}
function dashRevRender() {
    const body = _dashEl('dashRevBody');
    if (!body) return;
    const saved = _dashSavedOrders(), r = _dashRevenue(saved);
    const month = `${r.y}-${String(r.curMonth).padStart(2, '0')}`;
    const list = saved.filter(o => o.date && o.date.slice(0, 7) === month);
    let title = '';
    try { title = new Date(r.y, r.curMonth - 1, 15).toLocaleDateString(typeof currentLang !== 'undefined' ? currentLang : undefined, { month: 'long' }); } catch (e) { title = _dashMonthShort(r.y, r.curMonth); }
    const titleEl = _dashEl('dashRevPageTitle');
    if (titleEl) titleEl.textContent = title.charAt(0).toUpperCase() + title.slice(1);

    const full = _dashStockFull();
    // v1108: прибыль пекарни — переключатель «Месяц / Квартал / Год»
    const bs = full ? bpMonthState(month) : 'old';   // страницу открывают только с «Видеть отчёты»
    if (bs === 'bakery' && titleEl) titleEl.textContent = t('srv_rev');
    if (bs === 'bakery' && !bpPageIsCurrentMonth()) { body.innerHTML = _dashRevPeriodHtml(); return; }
    const row = (key, value, color) => `<div class="drev-row"><span>${escapeHtml(t(key))}</span><b${color ? ` style="color:${color}"` : ''}>${value}</b></div>`;
    let delta = '';
    if (full && r.prevRev > 0) {
        const pct = Math.round((r.revToDate / r.prevRev - 1) * 100);
        delta = `<div class="stcl-delta ${pct < 0 ? 'dn' : 'up'}">${pct < 0 ? '▼' : '▲'} ${pct > 0 ? '+' : ''}${pct}%<span>${escapeHtml(t('dash_vs_prev'))}</span></div>`;
    }
    let rows = '';
    if (bs === 'bakery') {
        rows += bpProfitRowHtml(bpCalcMonth(month));
    } else if (bs === 'wait' || bs === 'err') {
        rows += row('dash_profit_s', bs === 'wait' ? '…' : escapeHtml(t('bp_err')), '#8a6410');
    } else if (bs === 'old' && full && hasPermission('can_view_costs')) {
        const base = list.reduce((s, o) => s + orderAfterDiscount(o), 0);
        rows += row('dash_profit_s', _dashMoney(r.profit) + (base > 0 ? ` · ${Math.round(r.profit / base * 100)}%` : ''), '#8a6410');
    }
    rows += row('dash_rev_orders', r.count);
    if (!full) {
        let paidC = 0, waitC = 0;
        list.forEach(o => {
            const st = getOrderPaymentStatus(o);
            const grand = Math.round(st.grandAmt * 100);
            const paid = st.status === 'paid' ? grand : Math.min(Math.round(st.paidAmt * 100), grand);
            paidC += paid; waitC += Math.max(0, grand - paid);
        });
        rows += row('dash_rev_paid', _dashMoney(paidC / 100), '#4f6349') + row('dash_rev_wait', _dashMoney(waitC / 100), waitC > 0 ? '#a3493d' : '');
    }
    let html = bs === 'bakery' ? bpChipsHtml() : '';
    html += `<div class="stcl-card"><div class="stcl-sum" style="margin-bottom:8px"><div><div class="stcl-big">${_dashMoney(r.revenue)}</div><div class="stcl-lbl">${escapeHtml(t('dash_rev_month'))}</div></div>${delta}</div>${rows}</div>`;
    if (bs === 'bakery') html += bpCalcCardHtml(bpCalcMonth(month));

    if (!full) {
        html += `<div class="stcl-lbl" style="margin:0 4px 12px">${escapeHtml(t('dash_rev_locked'))}</div>`
            + `<button type="button" class="drev-btn" onclick="openPlanModal()">${escapeHtml(t('lock_btn_plans'))}</button>`;
    } else {
        const weeks = _dashRevWeeks(saved, r);
        if (weeks.some(w => w.done + w.ahead + w.prev > 0))
            html += `<div class="stcl-card"><div class="drev-cap">${escapeHtml(t('dash_rev_weeks'))}</div>${_dashRevChart(weeks, r)}</div>`;
        const cust = {}, prod = {};
        list.forEach(o => {
            const k = o.customer || '';
            cust[k] = (cust[k] || 0) + orderGrandTotal(o);
            _stItemSums(o, (it, sum) => { const p = it.product || ''; prod[p] = (prod[p] || 0) + sum; });
        });
        html += _dashRevTop('dash_rev_top_cust', cust) + _dashRevTop('dash_rev_top_prod', prod);
        if (hasPlanFeature('stats')) html += `<button type="button" class="drev-btn" onclick="statsOpenRevenue()">${escapeHtml(t('dash_rev_all'))}</button>`;
    }
    body.innerHTML = html;
}

// Безопасна при любом состоянии данных: при ошибке в блоке — «—», страница не ломается.
function renderDashboard() {
    if (!_dashEl('dashboard')) return;
    try { _dashRenderStrip(); } catch (e) { console.error('dashboard: strip', e); }
    // Плашка «Здесь примеры», пока в организации есть демо-записи (demoData.js, 11.11.2026)
    try { if (typeof refreshDemoBanner === 'function') refreshDemoBanner(); } catch (e) { console.error('dashboard: demo banner', e); }
    try {
        const saved = _dashSavedOrders();
        const today = getLocalDateStr(0), tomorrow = getLocalDateStr(1);
        // Даты в углу карточек «Сегодня» и «Завтра» (по часовому поясу пекарни)
        _dashSet('dashTodayDate', _dashDateTag(today));
        _dashSet('dashTomorrowDate', _dashDateTag(tomorrow));
        // Принятые: число + столбики на 7 дней + «N заказов · сумма»
        const acc = calcGroupTotals(saved, o => o.status === 'принят');
        _dashSet('dashAccepted', String(acc.count));
        _dashSet('dashAcceptedSub', _dashFoot(acc));
        const br = _dashBars(saved);
        _dashSet('dashBars', br.bars); _dashSet('dashBarsLbl', br.lbl);
        // Сегодня: «выполнено из всех» + полоска + «N заказов · сумма»
        const td = calcGroupTotals(saved, o => o.date === today);
        const done = saved.filter(o => o.date === today && o.status === 'выполнен').length;
        _dashSet('dashToday', String(td.count));
        { const v = _dashEl('dashToday'); if (v) v.classList.toggle('dc-zero', !td.count); }
        { // кольцо по статусам заказов дня (принят / в работе / выполнен); в центре «выполнено/всего»; под цифрой — легенда из трёх строк (12.11.2026)
            const dayOrders = saved.filter(o => o.date === today);
            const nAcc = dayOrders.filter(o => o.status === 'принят').length, nWork = dayOrders.filter(o => o.status === 'в работе').length;
            const total = td.count;
            const leg = _dashEl('dashTodayLeg');
            if (leg) {
                const row = (col, key, n) => '<div' + (n ? '' : ' class="z"') + '><i style="background:' + col + '"></i>' + escapeHtml(t(key)) + ' <b>' + n + '</b></div>';
                leg.innerHTML = total ? row('#c0685c', 'dash_leg_accepted', nAcc) + row('#d9a441', 'dash_leg_progress', nWork) + row('#7c9473', 'dash_leg_done', done) : '';
            }
            const rg = _dashEl('dashTodayRing');
            if (rg) {
                const R = 15.8, SW = 4.4, C = 2 * Math.PI * R;   // тонкое кольцо (на ~27% тоньше прежнего), внешний диаметр прежний
                const lbl = total ? done + '/' + total : '';
                let off = 0, arcs = '';
                [[nAcc, '#c0685c'], [nWork, '#d9a441'], [done, '#7c9473']].forEach(([n, col]) => {
                    if (!n || !total) return;
                    const l = C * n / total;
                    arcs += '<circle cx="21" cy="21" r="' + R + '" fill="none" stroke="' + col + '" stroke-width="' + SW + '" stroke-dasharray="' + l.toFixed(2) + ' ' + (C - l).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 21 21)"/>';
                    off += l;
                });
                rg.innerHTML = '<svg viewBox="0 0 42 42" role="img" aria-label="' + lbl + '"><circle class="rt" cx="21" cy="21" r="' + R + '" fill="none" stroke-width="' + SW + '"/>' + arcs
                    + (lbl ? '<text x="21" y="24.5" text-anchor="middle" font-size="' + (lbl.length > 4 ? 8 : 9.5) + '">' + lbl + '</text>' : '') + '</svg>';
                const tc = rg.closest('.dashboard-card'); if (tc) tc.classList.toggle('dc-alldone', total > 0 && done === total);
            }
        }
        _dashSet('dashTodaySub', _dashFoot(td));
        // Завтра
        const tm = calcGroupTotals(saved, o => o.date === tomorrow);
        _dashSet('dashTomorrow', String(tm.count));
        _dashSet('dashTomorrowSub', _dashFoot(tm));
        _dashSet('dashTomorrowList', _dashTomorrowRows(saved, tomorrow));
        // Выручка
        const r = _dashRevenue(saved);
        { // длинная сумма (6+ цифр) уменьшается, чтобы не вылезать из плашки
            const digits = String(Math.round(Math.abs(r.revenue))).length;
            const rv = _dashEl('dashRevenue');
            if (rv) rv.style.fontSize = digits >= 7 ? '19px' : digits >= 6 ? '23px' : '';
        }
        const seeRev = hasPermission('can_view_reports');   // v1109: без «Видеть отчёты» — только число заказов
        _dashSet('dashRevenue', seeRev ? _dashMoneyBig(r.revenue) : '—');
        // Сравнение с прошлым месяцем и график — аналитика: только Full (31.10); на Light/Free плашка — число и «заказов за месяц»
        const revAnalytics = _dashStockFull();
        let delta = '';
        if (seeRev && revAnalytics && r.prevRev > 0) {
            // v1005: оба месяца — с 1-го по сегодня (предзаказы на будущие даты в процент не входят)
            const pct = Math.round((r.revToDate / r.prevRev - 1) * 100);
            delta = `<b class="${pct < 0 ? 'neg' : ''}">${pct < 0 ? '▼' : '▲'} ${pct > 0 ? '+' : ''}${pct}%</b> ${escapeHtml(t('dash_vs_prev'))}`;
        }
        { const c = _dashEl('dashCardRevenue'); if (c) c.classList.toggle('dashboard-card--static', !hasPermission('can_view_reports')); }
        _dashSet('dashRevDelta', delta || '&nbsp;');
        _dashSet('dashRevSpark', seeRev && revAnalytics ? _dashSpark(r) : '');
        // v1108: с даты учёта расходов — прибыль пекарни (profit.js). v1109: она по праву «Видеть отчёты», маржа — по «Видеть себестоимость»
        const curYm = `${r.y}-${String(r.curMonth).padStart(2, '0')}`;
        const bs = hasPlanFeature('cost_analytics') ? bpMonthState(curYm) : 'old';
        const showProfit = seeRev && hasPlanFeature('cost_analytics') && (bs !== 'old' || hasPermission('can_view_costs'));
        const profitText = bs === 'old' ? _dashMoney(r.profit) : bs === 'bakery' ? _bpMoney(bpCalcMonth(curYm).profitC) : bs === 'wait' ? '…' : '—';
        _dashSet('dashRevenueSub', showProfit && bs !== 'hidden'
            ? `${escapeHtml(t('dash_profit_s'))}<span> · ${profitText}</span>`
            : `${escapeHtml(t('dash_orders_month'))}<span> · ${r.count}</span>`);
        // Ждут оплаты
        const u = _dashUnpaid(saved);
        _dashSet('dashUnpaid', String(u.n));
        _dashSet('dashUnpaidSub', u.n ? `${escapeHtml(t('dash_to_pay_s'))}<span> · ${_dashMoney(u.rem)}</span>` : '&nbsp;');
        let overSum = 0;
        saved.forEach(o => { const st = getOrderPaymentStatus(o); if (st.overdue) overSum += Math.max(0, st.grandAmt - st.paidAmt); });
        _dashSet('dashOverLine', u.overdue ? `${escapeHtml(t('docs_tile_over'))} · ${_dashMoney(overSum)} · ${u.overdue}` : '');
        _dashSet('dashDebtList', u.n ? _dashDebtRows(_dashDebtors(saved)) : '');
    } catch (e) {
        console.error('dashboard: orders', e);
        ['dashAccepted', 'dashToday', 'dashTomorrow', 'dashRevenue', 'dashUnpaid'].forEach(id => _dashSet(id, '—'));
    }
    try {
        const full = _dashStockFull();
        // Full: большая цифра «не хватает» + два счётчика; Light/Free: «—» и строка «Доступно на тарифе Full»
        ['dashRowIng', 'dashRowSemi', 'dashRowMat'].forEach(id => { const el = _dashEl(id); if (el) el.style.display = full ? '' : 'none'; });
        const lock = _dashEl('dashStockLock'); if (lock) lock.style.display = full ? 'none' : '';
        const stockCard = _dashEl('dashStockCard'); if (stockCard) stockCard.classList.toggle('dash-stock-locked', !full);
        if (full) {
            const s = _dashStock();
            const tot = s.ing + s.sf + s.mat;
            _dashSet('dashStockTotal', String(tot), tot > 0 ? 'bad' : '');
            _dashSet('dashIngredients', String(s.ing), s.ing > 0 ? 'bad' : '');
            _dashSet('dashSemi', String(s.sf), s.sf > 0 ? 'bad' : '');
            _dashSet('dashMat', String(s.mat), s.mat > 0 ? 'bad' : '');
        } else {
            // Light/Free: счётчиков нет
            _dashSet('dashStockTotal', '—', 'muted');
        }
        // Нижняя строка плашки: срок годности (Full — счётчики, Light/Free — замок-намёк)
        const ef = _dashEl('dashExpiryFoot');
        if (ef) {
            if (full && typeof expiryCounts === 'function') {
                const c = expiryCounts(), parts = [];
                if (c.soon) parts.push(t('exp_dash_soon').replace('{n}', c.soon));
                if (c.exp) parts.push(`<span class="dashboard-bad">${t('exp_dash_exp').replace('{n}', c.exp)}</span>`);
                ef.innerHTML = parts.length ? `${t('exp_dash_label')}: ${parts.join(' · ')}` : (c.any ? t('exp_dash_ok') : `${t('exp_dash_label')}: —`);
                ef.classList.toggle('dc-foot--stub', !parts.length);
            } else {
                ef.innerHTML = '&nbsp;'; // Light/Free: подсказка «на Full» уже есть в плашке выше, не дублируем
                ef.classList.add('dc-foot--stub');
            }
        }
    } catch (e) {
        console.error('dashboard: stock', e);
        ['dashStockTotal', 'dashIngredients', 'dashSemi', 'dashMat'].forEach(id => _dashSet(id, '—'));
    }
    dashFit();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(dashFit);
    // v1035: перемерить после загрузки шрифтов и дорисовки (раньше замер в момент старта включал самый компактный вид без нужды)
    try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(dashFit); } catch (e) { }
    setTimeout(dashFit, 400); setTimeout(dashFit, 1500);
}

// Обновить, только если Dashboard сейчас на экране (вызывается при изменении данных)
function renderDashboardIfVisible() {
    if (typeof currentTabId !== 'undefined' && currentTabId === 'dashboard') renderDashboard();
}
