// ==================== УТИЛИТЫ: ДЕНЬГИ / РАСЧЁТЫ ПО ЗАКАЗУ ====================
// Чистые функции расчёта сумм, скидок и НДС. Зависят только от объекта order.
// Обычный скрипт (без модулей) — функции доступны глобально, как раньше.

// Ставка НДС теперь настраивается per-organization — см. currentOrgVatRate (employees.js),
// заполняется из company.js (карточка "Информация о компании"). Дефолт 0 (без НДС) — на случай
// организаций, где поле ещё не заполнено.

// Символы валют — единая таблица соответствий, используется и в formatMoney(),
// и в invoice.js (там валюта может браться не из текущей, а из снимка счёта).
const CURRENCY_SYMBOLS = {
    EUR: '€', USD: '$', RUB: '₽', BYN: 'Br', KZT: '₸', KGS: 'с', UZS: 'сум',
    TJS: 'SM', TMT: 'm', AZN: '₼', AMD: '֏', GEL: '₾', MDL: 'L', UAH: '₴', PLN: 'zł', CAD: '$'
};

// Валюты, у которых символ пишется ПЕРЕД суммой ($12.50), остальные — после (12.50 €).
const CURRENCY_SYMBOL_BEFORE = { USD: true, CAD: true };

// Единая сборка «число + символ валюты» по коду валюты. numStr — уже отформатированное число (может начинаться с «-»).
function moneyWithSym(numStr, code) {
    const sym = CURRENCY_SYMBOLS[code] || code || '€';
    const s = String(numStr);
    if (!CURRENCY_SYMBOL_BEFORE[code]) return s + ' ' + sym;
    return s.charAt(0) === '-' ? '-' + sym + s.slice(1) : sym + s;
}

// Единая точка форматирования сумм — везде в приложении, где раньше было
// `amount.toFixed(2) + ' €'`, теперь formatMoney(amount). Символ берётся из
// currentOrgCurrency (глобальная переменная, employees.js) — настройки
// валюты организации из карточки "Информация о компании".
function formatMoney(amount, decimals) {
    return moneyWithSym(Number(amount || 0).toFixed(decimals != null ? decimals : 2), typeof currentOrgCurrency !== 'undefined' ? currentOrgCurrency : 'EUR');
}

// ==================== РАСЧЁТ СУММ ЗАКАЗА (единственная формула) ====================
// ВСЕ суммы заказа и документов (экран, статистика, оплаты, счёт HTML и PDF) считаются
// ЗДЕСЬ, в целых центах, чтобы не накапливались дробные хвосты и сумма строк
// всегда в точности равнялась итогу:
//   1. сумма строки = округлённое до цента кол-во × цена;
//   2. скидка = процент от суммы всех строк, округлена до цента;
//   3. НДС считается ОДИН РАЗ от итога без НДС и округляется до цента (0,005 вверх);
//   4. скидка и НДС раскладываются по строкам "методом наибольшего остатка" —
//      сумма долей по строкам ровно равна общей скидке / общему НДС.

// Округление неотрицательного числа до целого (0,5 вверх) с поправкой на двоичную
// дробь (31.499999999999996 тоже должно давать 31.5 → 32).
function _roundCents(x) {
    return Math.round(x + 1e-7);
}

// Раскладывает целое число центов total пропорционально весам weights так, чтобы
// сумма долей была ровно total. Остаток раздаётся строкам с наибольшей дробной частью.
function _allocateCents(total, weights) {
    const n = weights.length;
    const sumW = weights.reduce((s, w) => s + w, 0);
    if (!n || sumW <= 0 || !total) return weights.map(() => 0);
    const exact = weights.map(w => total * w / sumW);
    const parts = exact.map(e => Math.floor(e + 1e-9));
    let left = total - parts.reduce((s, p) => s + p, 0);
    const order = exact.map((e, i) => ({ i, frac: e - Math.floor(e + 1e-9) }))
        .sort((x, y) => (y.frac - x.frac) || (x.i - y.i));
    for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k].i] += 1;
    return parts;
}

// v1031: ставка строки (доля) или null — строка без своей ставки (старая или страна с одной ставкой),
// считается по ставке заказа
function lineOwnVatRate(it) {
    const v = it ? it.vat_rate : null;
    return (v === null || v === undefined || v === '') ? null : (Number(v) || 0);
}

// v1074: строка «Доставка» (из orders.delivery_price). В заказе — флаг _delivery, в снимке документа — delivery.
function isDeliveryLine(it) { return !!(it && (it._delivery || it.delivery)); }

// Главная функция. items: [{quantity, price, vat_rate?}], discountPct: число (проценты),
// vatExempt: bool, vatRate: доля (0.21) — ставка заказа. Возвращает суммы в валюте (не в центах):
// { lines: [{net, vat, gross, rate}], subtotal, discount, net, vat, grand, byRate: [{rate, net, vat}] }
// v1031 (этап 2 налога): у строки может быть своя ставка (vat_rate). Если у всех строк одна ставка —
// расчёт прежний (НДС с суммы после скидки одним округлением). Если ставок несколько — НДС считается
// по каждой ставке отдельно (сумма строк этой ставки после скидки × ставка, одно округление на ставку).
// Скидка % делится между строками как раньше — то есть ко всем ставкам одинаково.
function calcTotals(items, discountPct, vatExempt, vatRate) {
    const list = items || [];
    const lineC = list.map(it => _roundCents(Math.max(0, (Number(it.quantity) || 0) * (Number(it.price) || 0)) * 100));
    // v1074: доставка (строка с флагом) в долю скидки не входит: скидка считается только от остальных строк.
    // subtotal — сумма ВСЕХ строк (как раньше: сумма строк − скидка = net), delivery — отдельно, для подписи «Доставка».
    const goodsC = lineC.map((v, i) => isDeliveryLine(list[i]) ? 0 : v);
    const subtotalC = lineC.reduce((s, v) => s + v, 0);
    const deliveryC = subtotalC - goodsC.reduce((s, v) => s + v, 0);
    const pct = Math.min(100, Math.max(0, Number(discountPct) || 0));
    const discountC = _roundCents((subtotalC - deliveryC) * pct / 100);
    const netC = subtotalC - discountC;
    const discShares = _allocateCents(discountC, goodsC);
    const lineNetC = lineC.map((v, i) => v - discShares[i]);
    const rate = Number(vatRate) || 0;
    const lineRate = list.map(it => { const r = lineOwnVatRate(it); return r === null ? rate : r; });
    const rKey = r => Math.round((Number(r) || 0) * 1000000);
    const keys = [...new Set(lineRate.map(rKey))];
    let vatC, lineVatC, byRate;
    if (vatExempt) {
        vatC = 0;
        lineVatC = lineNetC.map(() => 0);
        byRate = [{ rate: 0, net: netC / 100, vat: 0 }];
    } else if (keys.length <= 1) {
        // Одна ставка (как было до v1031)
        const r = list.length ? lineRate[0] : rate;
        vatC = _roundCents(netC * r);
        lineVatC = _allocateCents(vatC, lineNetC);
        byRate = [{ rate: r, net: netC / 100, vat: vatC / 100 }];
    } else {
        // Несколько ставок: по каждой ставке отдельно
        lineVatC = lineNetC.map(() => 0);
        vatC = 0;
        byRate = keys.sort((a, b) => a - b).map(k => {
            const idx = lineRate.map((r, i) => rKey(r) === k ? i : -1).filter(i => i >= 0);
            const r = lineRate[idx[0]];
            const gNet = idx.reduce((s, i) => s + lineNetC[i], 0);
            const gVat = _roundCents(gNet * r);
            const parts = _allocateCents(gVat, idx.map(i => lineNetC[i]));
            idx.forEach((i, j) => { lineVatC[i] = parts[j]; });
            vatC += gVat;
            return { rate: r, net: gNet / 100, vat: gVat / 100 };
        });
    }
    return {
        lines: lineNetC.map((n, i) => ({ net: n / 100, vat: lineVatC[i] / 100, gross: (n + lineVatC[i]) / 100, rate: vatExempt ? 0 : lineRate[i] })),
        subtotal: subtotalC / 100,
        delivery: deliveryC / 100,
        discount: discountC / 100,
        net: netC / 100,
        vat: vatC / 100,
        grand: (netC + vatC) / 100,
        byRate
    };
}

// Ставка в заказе (orders.vat_rate, доля). null — не записана (старый заказ или старый снимок кэша):
// такой заказ считается по текущим настройкам пекарни.
function orderOwnVatRate(order) {
    const v = order ? order.vat_rate : null;
    return (v === null || v === undefined || v === '') ? null : (Number(v) || 0);
}

// Ставка, по которой считается заказ: записанная, а если её нет — текущая из настроек
function orderVatRate(order) {
    const own = orderOwnVatRate(order);
    if (own !== null) return own;
    return Number(typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0) || 0;
}

// «Без НДС» у заказа. Защищённая пекарня (id1) — флаг заказа order.vat_exempt. Остальные: если ставка записана
// в заказе, решает только она (0% — без НДС); если не записана — по настройкам (плательщик и «с даты»).
// v1031: у заказа со ставками по строкам налог есть, если хоть одна строка с ненулевой ставкой
// (Великобритания: основная 0 %, но «Стандартная 20 %»).
function orderLinesTaxed(order) {
    return orderBillItems(order).some(it => (lineOwnVatRate(it) || 0) > 0);
}
// Все ставки заказа (по строкам; строка без своей ставки — ставка заказа). Без строк — ставка заказа.
function orderEffectiveRates(order) {
    const base = orderVatRate(order);
    const list = orderBillItems(order).map(it => { const r = lineOwnVatRate(it); return r === null ? base : r; });
    return list.length ? [...new Set(list.map(r => Math.round(r * 1000000) / 1000000))] : [base];
}
function orderVatExempt(order) {
    if (typeof currentOrgProtected !== 'undefined' && currentOrgProtected) return !!(order && order.vat_exempt);
    const own = orderOwnVatRate(order);
    if (own !== null) return !(own > 0) && !orderLinesTaxed(order);
    if (typeof currentOrgVatPayer === 'undefined' || !currentOrgVatPayer) return true;
    const from = typeof currentOrgVatPayerFrom !== 'undefined' ? currentOrgVatPayerFrom : null;
    const d = order && (order.date || order.order_date);
    if (from && d && String(d).slice(0, 10) < String(from).slice(0, 10)) return true;
    return false;
}

// Подпись «НДС (N%)». Без аргумента — ставка из настроек. С заказом или списком заказов — ставка этих заказов;
// если ставки разные (или ставка 0) — просто «НДС».
function vatWordLabel(target) {
    const word = t('customers_vat_word');
    let rate = Number(typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0) || 0;
    if (target) {
        const list = Array.isArray(target) ? target : [target];
        const taxed = list.filter(o => !orderVatExempt(o));
        const rates = [...new Set((taxed.length ? taxed : list).flatMap(o => orderEffectiveRates(o)).map(r => Math.round(r * 10000)))];   // v1031: ставки строк
        if (rates.length > 1) return word;
        if (rates.length === 1) rate = rates[0] / 10000;
    }
    if (rate <= 0) return word;
    const pct = Math.round(rate * 10000) / 100;
    return word + ' (' + String(pct) + '%)';
}

// Показывать ли строку НДС у этого заказа. id1 — по ставке заказа (и при галке «Без НДС» строка с нулём, как раньше).
function orderShowsVat(order) {
    if (!(orderVatRate(order) > 0) && !orderLinesTaxed(order)) return false;   // v1031: или строка со ставкой > 0
    if (typeof currentOrgProtected !== 'undefined' && currentOrgProtected) return true;
    return !orderVatExempt(order);
}

// Ставка, которую настройки пекарни дают для даты заказа (та же формула, что в триггере базы set_order_vat_rate).
// org — строка organizations: { vat_rate, vat_payer, vat_payer_from, is_protected }
function vatRateBySettings(order, org) {
    const rate = Number(org && org.vat_rate) || 0;
    if (org && org.is_protected) return rate;
    if (!org || !org.vat_payer) return 0;
    const from = org.vat_payer_from ? String(org.vat_payer_from).slice(0, 10) : '';
    const d = String((order && (order.date || order.order_date)) || '').slice(0, 10);
    if (from && d && d < from) return 0;
    return rate;
}

// ==================== СТАВКА СТРОКИ ЗАКАЗА (v1031, этап 2 налога) ====================
// Строка (изделие или упаковка с ценой) хранит вид ставки (vat_kind) и число (vat_rate). Число — по дате заказа:
// до «Плательщик с даты» и без галки — 0; иначе ставка вида из карточки страны (countries.js), «Основная» —
// ставка заказа (а если её нет — из настроек). Только в странах с выбором ставок и при галке налога.
function orderPayerOn(order) {
    if (typeof currentOrgVatPayer === 'undefined' || !currentOrgVatPayer) return false;
    const from = (typeof currentOrgVatPayerFrom !== 'undefined' && currentOrgVatPayerFrom) ? String(currentOrgVatPayerFrom).slice(0, 10) : '';
    const d = String((order && (order.date || order.order_date)) || '').slice(0, 10);
    return !(from && d && d < from);
}
function lineVatRateFor(order, kind) {
    if (!orderPayerOn(order)) return 0;
    const own = orderOwnVatRate(order);
    const main = own !== null ? own : (Number(typeof currentOrgVatRate !== 'undefined' ? currentOrgVatRate : 0) || 0);
    const d = String((order && (order.date || order.order_date)) || '').slice(0, 10);
    const r = rateForKind(orgCountryCode(), kind || 'main', main, d);
    return Math.round(r * 1000000) / 1000000;
}
// Поля для новой строки: { vat_kind, vat_rate } или null (страна с одной ставкой / налог выключен — как раньше)
function lineVatFields(order, kind) {
    if (typeof vatKindChoiceVisible !== 'function' || !vatKindChoiceVisible()) return null;
    const k = kind || 'main';
    return { vat_kind: k, vat_rate: lineVatRateFor(order, k) };
}

function vatPctText(rate) {
    return String(Math.round((Number(rate) || 0) * 10000) / 100) + '%';
}

// Строки заказа для денег и документов: позиции + материалы, добавленные в заказ вручную С ЦЕНОЙ
// (выставляются в счёт отдельными строками после позиций; без цены материал только в себестоимости).
// Материалы из рецептов в счёт не попадают никогда. Порядок: сначала order.items — индексы строк
// расчёта (calcTotals().lines) для позиций не меняются. v1074: последней строкой — доставка (orders.delivery_price).
// v1107: метка изделия в снимке документа — замену изделия с той же ценой и количеством тоже видно.
// По id, а не по названию: переименование изделия изменением заказа не считается.
function docItemPid(it) { return it && it.product_id ? { pid: 'p' + it.product_id } : (it && it.pid ? { pid: it.pid } : {}); }
function orderBillItems(order, lang) {
    const base = (order && order.items) || [];
    const mats = ((order && order.materials) || []).filter(m => Number(m.price) > 0 && Number(m.quantity) > 0).map(m => {
        const ing = (typeof ingredients !== 'undefined') ? ingredients.find(i => i.id === m.ingredient_id) : null;
        return { id: null, product_id: null, product: ing ? ing.name : '', quantity: Number(m.quantity), price: Number(m.price), unit: ing ? ing.unit : null, _mat: true, pid: 'm' + m.ingredient_id,
                 vat_kind: m.vat_kind || null, vat_rate: m.vat_rate != null ? Number(m.vat_rate) : null };   // v1031
    });
    // v1074: доставка клиенту (orders.delivery_price, сумма без НДС) — последней строкой; 0 — в счёт не идёт.
    // Ставка НДС — ставка заказа (своей ставки у строки нет). lang — язык документа (для названия строки).
    const dp = (order && order.delivery_in_invoice === false) ? 0 : (Number(order && order.delivery_price) || 0);   // v1075: галка «В счёт клиенту» выключена — строки нет
    const delivery = dp > 0 ? [{ id: null, product_id: null, product: deliveryLineName(lang), quantity: 1, price: dp, unit: null, _delivery: true }] : [];
    return (mats.length || delivery.length) ? base.concat(mats, delivery) : base;
}
function deliveryLineName(lang) {
    const L = lang || (typeof currentLang !== 'undefined' ? currentLang : 'en');
    return typeof tDoc === 'function' ? tDoc('order_delivery_line', L) : 'Delivery';
}

function _orderTotals(order) {
    return calcTotals(orderBillItems(order), order.discount, orderVatExempt(order), orderVatRate(order));
}

// Сумма позиций без скидки и НДС
function orderTotal(order) {
    return _orderTotals(order).subtotal;
}

// v1074: доставка клиенту, без НДС (0 — нет)
function orderDeliveryAmount(order) {
    return _orderTotals(order).delivery;
}

function orderDiscountAmount(order) {
    return _orderTotals(order).discount;
}

function orderAfterDiscount(order) {
    return _orderTotals(order).net;
}

function orderVatAmount(order) {
    return _orderTotals(order).vat;
}

function orderGrandTotal(order) {
    return _orderTotals(order).grand;
}

// ==================== СЕБЕСТОИМОСТЬ ИЗДЕЛИЙ ====================
// Зависит от: ingredients (ingredients.js), ingredientUnitPrice (ingredients.js).

// Статьи расходов без склада (электричество, этикетка и т. п.): [{k?, n?, a, p}],
// k — ключ готового названия (перевод через t('cost_item_'+k)), n — своё название,
// a — сумма, p — 'u' на единицу изделия или 'b' на партию. Хранится в products/semi_finished.cost_items.
function costItemsOf(x) { return (x && Array.isArray(x.cost_items)) ? x.cost_items : []; }
function costItemName(it) { return it.k ? t('cost_item_' + it.k) : (it.n || ''); }
// Сумма статей на всю партию: «на партию» как есть + «на единицу» × размер партии
function costItemsBatchTotal(x) {
    const bs = Number(x && x.batch_size) || 1;
    return costItemsOf(x).reduce((s, it) => s + (Number(it.a) || 0) * (it.p === 'u' ? bs : 1), 0);
}

// Себестоимость партии изделия: сумма (расход ингредиента × цена за единицу) + прочие расходы
function productBatchCost(prod) {
    const ingredientsCost = (prod.ingredients || []).reduce((sum, ri) => {
        if (ri.semi_finished_id) {
            const sf = (typeof semiFinished !== 'undefined') ? semiFinished.find(s => s.id === ri.semi_finished_id) : null;
            if (!sf) return sum;
            return sum + semiFinishedUnitCost(sf) * ri.quantity;
        }
        const ing = ingredients.find(i => i.id === ri.ingredient_id);
        if (!ing) return sum;
        return sum + ingredientUnitPrice(ing) * ri.quantity;
    }, 0);
    return ingredientsCost + costItemsBatchTotal(prod);
}

// Себестоимость одной единицы изделия = себестоимость партии / размер партии
function productUnitCost(prod) {
    const batchSize = prod.batch_size || 1;
    if (batchSize <= 0) return 0;
    return productBatchCost(prod) / batchSize;
}

// Прибыль с одной единицы изделия (продажная цена - себестоимость единицы)
function productProfit(prod) {
    return (prod.price || 0) - productUnitCost(prod);
}

// Рентабельность изделия в % (прибыль / продажная цена)
function productProfitPct(prod) {
    if (!prod.price) return 0;
    return productProfit(prod) / prod.price * 100;
}

// Себестоимость одной позиции заказа.
// Если item_cost зафиксирован при создании позиции — используем его.
// Иначе считаем по текущим ценам (для старых заказов без item_cost).
function orderItemCost(item) {
    if (item.item_cost != null) return Number(item.item_cost);
    const prod = products.find(p => p.id === item.product_id);
    if (!prod) return 0;
    return productUnitCost(prod) * item.quantity;
}

// Полная себестоимость заказа (сумма себестоимости всех позиций)
function orderCost(order) {
    const items = (order.items || []).reduce((sum, it) => sum + orderItemCost(it), 0);
    // Материалы, добавленные в заказ вручную (order_materials.cost — фактическое списание)
    const mats = (order.materials || []).reduce((sum, m) => sum + (Number(m.cost) || 0), 0);
    return items + mats;
}

// Прибыль по заказу (сумма после скидки и НДС минус себестоимость)
// Используем сумму "после скидки" (без НДС, т.к. НДС не доход), минус себестоимость
function orderProfit(order) {
    return orderAfterDiscount(order) - orderCost(order) - orderDeliveryCost(order);
}

// v1075: расход пекарни на доставку = введённая сумма «Доставка» (без НДС) — всегда, независимо от галки «В счёт клиенту».
// Галка включена: доставка есть в выручке и в расходе (прибыль 0); выключена: только в расходе.
function orderDeliveryCost(order) {
    const d = Number(order && order.delivery_price) || 0;
    return d > 0 ? d : 0;
}
// Полный расход заказа: себестоимость изделий и материалов + доставка (для показа «Себестоимость» рядом с прибылью)
function orderTotalCost(order) {
    return orderCost(order) + orderDeliveryCost(order);
}
