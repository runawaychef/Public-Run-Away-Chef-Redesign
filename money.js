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

// Главная функция. items: [{quantity, price}], discountPct: число (проценты),
// vatExempt: bool, vatRate: доля (0.21). Возвращает суммы в валюте (не в центах):
// { lines: [{net, vat, gross}], subtotal, discount, net, vat, grand }
function calcTotals(items, discountPct, vatExempt, vatRate) {
    const list = items || [];
    const lineC = list.map(it => _roundCents(Math.max(0, (Number(it.quantity) || 0) * (Number(it.price) || 0)) * 100));
    const subtotalC = lineC.reduce((s, v) => s + v, 0);
    const pct = Math.min(100, Math.max(0, Number(discountPct) || 0));
    const discountC = _roundCents(subtotalC * pct / 100);
    const netC = subtotalC - discountC;
    const discShares = _allocateCents(discountC, lineC);
    const lineNetC = lineC.map((v, i) => v - discShares[i]);
    const rate = Number(vatRate) || 0;
    const vatC = vatExempt ? 0 : _roundCents(netC * rate);
    const lineVatC = _allocateCents(vatC, lineNetC);
    return {
        lines: lineNetC.map((n, i) => ({ net: n / 100, vat: lineVatC[i] / 100, gross: (n + lineVatC[i]) / 100 })),
        subtotal: subtotalC / 100,
        discount: discountC / 100,
        net: netC / 100,
        vat: vatC / 100,
        grand: (netC + vatC) / 100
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
function orderVatExempt(order) {
    if (typeof currentOrgProtected !== 'undefined' && currentOrgProtected) return !!(order && order.vat_exempt);
    const own = orderOwnVatRate(order);
    if (own !== null) return !(own > 0);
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
        const rates = [...new Set((taxed.length ? taxed : list).map(o => Math.round(orderVatRate(o) * 10000)))];
        if (rates.length > 1) return word;
        if (rates.length === 1) rate = rates[0] / 10000;
    }
    if (rate <= 0) return word;
    const pct = Math.round(rate * 10000) / 100;
    return word + ' (' + String(pct) + '%)';
}

// Показывать ли строку НДС у этого заказа. id1 — по ставке заказа (и при галке «Без НДС» строка с нулём, как раньше).
function orderShowsVat(order) {
    if (!(orderVatRate(order) > 0)) return false;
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

function vatPctText(rate) {
    return String(Math.round((Number(rate) || 0) * 10000) / 100) + '%';
}

// Строки заказа для денег и документов: позиции + материалы, добавленные в заказ вручную С ЦЕНОЙ
// (выставляются в счёт отдельными строками после позиций; без цены материал только в себестоимости).
// Материалы из рецептов в счёт не попадают никогда. Порядок: сначала order.items — индексы строк
// расчёта (calcTotals().lines) для позиций не меняются.
function orderBillItems(order) {
    const base = (order && order.items) || [];
    const mats = ((order && order.materials) || []).filter(m => Number(m.price) > 0 && Number(m.quantity) > 0).map(m => {
        const ing = (typeof ingredients !== 'undefined') ? ingredients.find(i => i.id === m.ingredient_id) : null;
        return { id: null, product_id: null, product: ing ? ing.name : '', quantity: Number(m.quantity), price: Number(m.price), unit: ing ? ing.unit : null, _mat: true };
    });
    return mats.length ? base.concat(mats) : base;
}

function _orderTotals(order) {
    return calcTotals(orderBillItems(order), order.discount, orderVatExempt(order), orderVatRate(order));
}

// Сумма позиций без скидки и НДС
function orderTotal(order) {
    return _orderTotals(order).subtotal;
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
    return orderAfterDiscount(order) - orderCost(order);
}
