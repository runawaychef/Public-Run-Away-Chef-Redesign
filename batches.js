// ==================== ПАРТИОННЫЙ УЧЁТ СКЛАДА (FIFO) ====================
// Общая логика для ингредиентов и полуфабрикатов.
// Партия (батч) — конкретная закупка/производство с своей ценой и остатком.
// Списание всегда идёт со старейшей ещё не исчерпанной партии; если партий
// не хватает на нужное количество — недостача считается по ТЕКУЩЕЙ цене
// (ingredients.package_price или semiFinishedUnitCost), без создания батча.
// Зависит от: db (supabaseClient.js), ingredients, ingredientUnitPrice (money.js),
// semiFinished, semiFinishedUnitCost (semifinished.js).
//
// ВАЖНО (21.07.2026): функции createStockBatch/consumeFIFO/restoreFIFO ниже
// БОЛЬШЕ НЕ ВЫЗЫВАЮТСЯ из остального кода — вся логика перенесена в атомарные
// SQL RPC-функции (rpc_receive_stock/rpc_write_off_stock/rpc_restore_stock),
// чтобы обновление партий и запись в inventory происходили одной транзакцией
// и не могли разойтись при сбое между двумя отдельными запросами. Оставлены
// здесь как справочная реализация той же логики — можно удалить позже,
// когда новая схема будет обкатана.

// Создаёт новую партию (используется при закупке ингредиента и производстве п/ф)
async function createStockBatch(itemType, itemId, unitPrice, qty, source, notes) {
    if (!(qty > 0)) return null;
    const row = {
        org_id: currentOrgId,
        item_type: itemType,
        ingredient_id: itemType === 'ingredient' ? itemId : null,
        semi_finished_id: itemType === 'semi_finished' ? itemId : null,
        unit_price: parseFloat(Number(unitPrice).toFixed(6)),
        qty_original: parseFloat(Number(qty).toFixed(4)),
        qty_remaining: parseFloat(Number(qty).toFixed(4)),
        source,
        notes: notes || null
    };
    const { data, error } = await db.from('stock_batches').insert(row).select().single();
    if (error) { console.error('Ошибка создания партии:', error); return null; }
    return data;
}

// Текущая цена "по умолчанию" — используется для недостачи, когда партий не хватает
function currentUnitPriceFor(itemType, itemId) {
    if (itemType === 'ingredient') {
        const ing = ingredients.find(i => i.id === itemId);
        return ing ? ingredientUnitPrice(ing) : 0;
    } else {
        const sf = (typeof semiFinished !== 'undefined') ? semiFinished.find(s => s.id === itemId) : null;
        return sf ? semiFinishedUnitCost(sf) : 0;
    }
}

// Списывает quantity единиц товара по FIFO. Возвращает:
// { totalCost, breakdown: [{batch_id, quantity, unit_price}] }
// breakdown содержит запись с batch_id=null для недостачи (списано по текущей цене).
async function consumeFIFO(itemType, itemId, quantity) {
    let remaining = parseFloat(Number(quantity).toFixed(4));
    const breakdown = [];
    let totalCost = 0;
    if (remaining <= 0) return { totalCost: 0, breakdown: [] };

    const col = itemType === 'ingredient' ? 'ingredient_id' : 'semi_finished_id';
    const { data: batches, error } = await db.from('stock_batches')
        .select('id, unit_price, qty_remaining')
        .eq('item_type', itemType)
        .eq(col, itemId)
        .gt('qty_remaining', 0)
        .order('created_at', { ascending: true });
    if (error) { console.error('Ошибка чтения партий:', error); }

    const updates = [];
    for (const b of (batches || [])) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, Number(b.qty_remaining));
        if (take <= 0) continue;
        const newRemainingQty = parseFloat((Number(b.qty_remaining) - take).toFixed(4));
        updates.push({ id: b.id, qty_remaining: newRemainingQty });
        breakdown.push({ batch_id: b.id, quantity: parseFloat(take.toFixed(4)), unit_price: Number(b.unit_price) });
        totalCost += take * Number(b.unit_price);
        remaining = parseFloat((remaining - take).toFixed(4));
    }

    // Недостача — считаем по текущей цене, партию не создаём
    if (remaining > 0.0001) {
        const price = currentUnitPriceFor(itemType, itemId);
        breakdown.push({ batch_id: null, quantity: parseFloat(remaining.toFixed(4)), unit_price: price });
        totalCost += remaining * price;
        remaining = 0;
    }

    // Применяем обновления остатков партий
    for (const u of updates) {
        const { error: updErr } = await db.from('stock_batches')
            .update({ qty_remaining: u.qty_remaining }).eq('id', u.id);
        if (updErr) console.error('Ошибка обновления остатка партии:', updErr);
    }

    return { totalCost: parseFloat(totalCost.toFixed(4)), breakdown };
}

// Возврат обратно в те же партии, откуда списывали (используется при сторно).
// breakdown — массив вида [{batch_id, quantity, unit_price}], как из consumeFIFO.
// Записи с batch_id=null (недостача) пропускаются — возвращать некуда.
async function restoreFIFO(breakdown) {
    if (!breakdown || !breakdown.length) return;
    let failed = false;
    for (const b of breakdown) {
        if (!b.batch_id) continue;
        try {
            const { data, error } = await db.from('stock_batches')
                .select('qty_remaining').eq('id', b.batch_id).single();
            if (error || !data) continue; // партия могла быть удалена — пропускаем
            const newQty = parseFloat((Number(data.qty_remaining) + Number(b.quantity)).toFixed(4));
            await dbMust(db.from('stock_batches').update({ qty_remaining: newQty }).eq('id', b.batch_id));
        } catch (e) { console.error('Ошибка восстановления партии:', e); failed = true; }
    }
    if (failed) showInfo(t('error_save_generic'));
}

// ==================== ОТОБРАЖЕНИЕ ПАРТИЙ В КАРТОЧКЕ ====================
// Разворачиваемый блок "Партии" — показывает активные (qty_remaining > 0)
// партии ингредиента/п/ф, от старой к новой, с ценой и остатком каждой.

function renderBatchesList(batches, unitLabel, itemType) {
    if (!batches || !batches.length) {
        return `<div class="table-text text-gray-400">${t('batch_no_active')}</div>`;
    }

    const withExp = expIsFull() && batches.some(x => x.expires_on);
    const colN = withExp ? 4 : 3;
    const renderRow = (b) => {
        const dateStr = new Date(b.created_at).toLocaleDateString(dateLocale());
        const isActive = Number(b.qty_remaining) > 0;
        const rowStyle = isActive ? 'font-weight:600;color:#3d3a33;' : 'color:#a29c8c;';
        return `<tr class="border-b cursor-pointer" style="${rowStyle}" ${dataAction('openEditBatchModal', [b.id, itemType, unitLabel])}>
            <td class="p-0.5">${escapeHtml(dateStr)}</td>
            <td class="p-0.5 text-right">${Number(b.qty_remaining).toFixed(2)} ${escapeHtml(unitLabel)}</td>
            <td class="p-0.5 text-right">${formatMoney(b.unit_price, 4)}</td>
            ${withExp ? expCellHtml(b, isActive) : ''}
        </tr>`;
    };

    // Активные (остаток > 0) — как пришли, по порядку FIFO (старая→новая),
    // сверху та, что спишется следующей. Исчерпанные (остаток = 0) — отдельно,
    // в привычном порядке "новая→старая", как везде в остальном приложении.
    const active = batches.filter(b => Number(b.qty_remaining) > 0);
    const exhausted = batches.filter(b => Number(b.qty_remaining) <= 0).reverse();

    let html = '<table class="w-full text-xs table-clean"><thead><tr style="background-color:#e3e8df;position:sticky;top:0;">' +
        `<th class="p-1 text-left">${t('history_col_date')}</th><th class="p-1 text-right">${t('inv_col_balance')}</th><th class="p-1 text-right">${t('orders_price_per_unit_short')}</th>${withExp ? `<th class="p-1 text-right">${t('exp_col')}</th>` : ''}</tr><tr class="tbl-gap"><th colspan="${colN}"></th></tr></thead><tbody>`;
    active.forEach(b => { html += renderRow(b); });
    if (active.length && exhausted.length) {
        html += `<tr><td colspan="${colN}" class="p-1 text-xs font-semibold text-gray-400" style="background:#f4f1ea;">${t('batch_exhausted_label')}</td></tr>`;
    }
    exhausted.forEach(b => { html += renderRow(b); });
    html += '</tbody></table>';
    return html;
}

// Открывает модалку редактирования партии — читает актуальные данные из базы
// (не из уже отрисованного списка), чтобы не редактировать устаревшие значения.
async function openEditBatchModal(batchId, itemType, unitLabel) {
    const { data, error } = await db.from('stock_batches')
        .select('id, item_type, unit_price, qty_remaining, created_at')
        .eq('id', batchId).single();
    if (error || !data) { showInfo(t('batch_load_error')); return; }
    document.getElementById('editBatchId').value = data.id;
    document.getElementById('editBatchItemType').value = data.item_type;
    document.getElementById('editBatchDate').textContent =
        `${t('batch_from_date_prefix')} ${new Date(data.created_at).toLocaleDateString(dateLocale())}`;
    document.getElementById('editBatchUnit').textContent = unitLabel;
    document.getElementById('editBatchQty').value = Number(data.qty_remaining).toFixed(2);
    document.getElementById('editBatchPrice').value = Number(data.unit_price).toFixed(4);
    document.getElementById('editBatchModal').style.display = 'flex';
}

// Сохраняет правку партии. Если остаток изменился — добавляет компенсирующую
// запись прихода/расхода в inventory, чтобы общий остаток на складе (который
// считается отдельно, по движениям) остался верным и не разъехался с партиями.
async function saveBatchEdit() {
    const batchId = Number(document.getElementById('editBatchId').value);
    const itemType = document.getElementById('editBatchItemType').value;
    const newQty = parseFloat(document.getElementById('editBatchQty').value);
    const newPrice = parseFloat(document.getElementById('editBatchPrice').value);
    if (isNaN(newQty) || newQty < 0 || isNaN(newPrice) || newPrice < 0) {
        showInfo(t('batch_enter_valid_values')); return;
    }
    showLoading();
    try {
        const { data: batch, error: readErr } = await db.from('stock_batches')
            .select('id, item_type, ingredient_id, semi_finished_id, qty_remaining, qty_original')
            .eq('id', batchId).single();
        if (readErr || !batch) throw readErr || new Error(t('batch_not_found'));

        const delta = parseFloat((newQty - Number(batch.qty_remaining)).toFixed(4));
        if (Math.abs(delta) > 0.0001) {
            await dbMust(db.from('inventory').insert({
                org_id: currentOrgId,
                ingredient_id: itemType === 'ingredient' ? batch.ingredient_id : null,
                semi_finished_id: itemType === 'semi_finished' ? batch.semi_finished_id : null,
                type: delta > 0 ? 'приход' : 'расход',
                quantity: Math.abs(delta),
                notes: t('batch_manual_edit_note')
            }));
        }

        const qtyOriginal = newQty > Number(batch.qty_original) ? newQty : Number(batch.qty_original);
        await dbMust(db.from('stock_batches').update({
            unit_price: parseFloat(newPrice.toFixed(6)),
            qty_remaining: parseFloat(newQty.toFixed(4)),
            qty_original: qtyOriginal
        }).eq('id', batchId));

        await loadInventory();
        closeModal();
        await refreshBatchesAndStockAfterEdit(itemType, batch.ingredient_id || batch.semi_finished_id);
        logActivity('inventory', t('log_batch_edited'));
    } catch (e) { console.error(e); showInfo(t('error_save_generic')); }
    finally { hideLoading(); }
}

// Удаляет партию. Если в ней ещё оставался неисчерпанный остаток — списывает
// его компенсирующей записью, чтобы общий остаток на складе не завысился.
async function deleteBatch() {
    const batchId = Number(document.getElementById('editBatchId').value);
    const itemType = document.getElementById('editBatchItemType').value;
    const ok = await showConfirm(t('batch_delete_confirm'));
    if (!ok) return;
    showLoading();
    try {
        const { data: batch, error: readErr } = await db.from('stock_batches')
            .select('id, item_type, ingredient_id, semi_finished_id, qty_remaining')
            .eq('id', batchId).single();
        if (readErr || !batch) throw readErr || new Error(t('batch_not_found'));

        if (Number(batch.qty_remaining) > 0.0001) {
            await dbMust(db.from('inventory').insert({
                org_id: currentOrgId,
                ingredient_id: itemType === 'ingredient' ? batch.ingredient_id : null,
                semi_finished_id: itemType === 'semi_finished' ? batch.semi_finished_id : null,
                type: 'расход',
                quantity: Number(batch.qty_remaining),
                notes: t('batch_manual_delete_note')
            }));
        }
        await dbMust(db.from('stock_batches').delete().eq('id', batchId));

        await loadInventory();
        closeModal();
        await refreshBatchesAndStockAfterEdit(itemType, batch.ingredient_id || batch.semi_finished_id);
        logActivity('inventory', t('log_batch_deleted'));
    } catch (e) { console.error(e); showInfo(t('error_delete_generic')); }
    finally { hideLoading(); }
}

// Обновляет и список партий (если он открыт), и общий блок остатка на карточке
// после правки/удаления партии.
async function refreshBatchesAndStockAfterEdit(itemType, itemId) {
    if (itemType === 'ingredient') {
        const ing = ingredients.find(i => i.id === itemId);
        if (ing) {
            await renderIngredientStockBlock(ing);
            displayIngredients();
            const list = document.getElementById('ingBatchesList');
            if (list && !list.classList.contains('hidden')) {
                document.getElementById('ingBatchesToggleLabel').textContent = t('ing_batches');
                list.classList.add('hidden');
                await toggleIngredientBatches();
            }
        }
    } else {
        const sf = (typeof semiFinished !== 'undefined') ? semiFinished.find(s => s.id === itemId) : null;
        if (sf) {
            await renderSfStockBlock(sf);
            const list = document.getElementById('sfBatchesList');
            if (list && !list.classList.contains('hidden')) {
                document.getElementById('sfBatchesToggleLabel').textContent = t('ing_batches');
                list.classList.add('hidden');
                await toggleSfBatches();
            }
        }
    }
}

async function toggleIngredientBatches() {
    const list = document.getElementById('ingBatchesList');
    const chevron = document.getElementById('ingBatchesChevron');
    if (!list) return;
    const willShow = list.classList.contains('hidden');
    list.classList.toggle('hidden');
    if (chevron) chevron.style.transform = willShow ? 'rotate(180deg)' : '';
    if (willShow) {
        const ing = ingredients.find(i => i.id === currentIngredientId);
        if (!ing) return;
        list.innerHTML = `<div class="table-text text-gray-400">${t('common_loading')}</div>`;
        const { data, error } = await db.from('stock_batches')
            .select('id, unit_price, qty_remaining, created_at, expires_on')
            .eq('item_type', 'ingredient').eq('ingredient_id', ing.id)
            .order('created_at', { ascending: true });
        const unitLabel = unitAbbrev(ing.unit);
        const label = document.getElementById('ingBatchesToggleLabel');
        if (label) label.textContent = `${t('ing_batches')}${!error && data ? ` (${data.length})` : ''}`;
        list.innerHTML = error ? `<div class="table-text text-gray-400">${t('batch_load_list_error')}</div>` : `<div style="max-height:210px;overflow-y:auto;touch-action:pan-y;overscroll-behavior:contain;">${renderBatchesList(data, unitLabel, 'ingredient')}</div>`;
    }
}

async function toggleSfBatches() {
    const list = document.getElementById('sfBatchesList');
    const chevron = document.getElementById('sfBatchesChevron');
    if (!list) return;
    const willShow = list.classList.contains('hidden');
    list.classList.toggle('hidden');
    if (chevron) chevron.style.transform = willShow ? 'rotate(180deg)' : '';
    if (willShow) {
        const sf = (typeof semiFinished !== 'undefined') ? semiFinished.find(s => s.id === currentSemiFinishedId) : null;
        if (!sf) return;
        list.innerHTML = `<div class="table-text text-gray-400">${t('common_loading')}</div>`;
        const { data, error } = await db.from('stock_batches')
            .select('id, unit_price, qty_remaining, created_at, expires_on')
            .eq('item_type', 'semi_finished').eq('semi_finished_id', sf.id)
            .order('created_at', { ascending: true });
        const unitLabel = unitAbbrev(sf.unit);
        const label = document.getElementById('sfBatchesToggleLabel');
        if (label) label.textContent = `${t('ing_batches')}${!error && data ? ` (${data.length})` : ''}`;
        list.innerHTML = error ? `<div class="table-text text-gray-400">${t('batch_load_list_error')}</div>` : `<div style="max-height:210px;overflow-y:auto;touch-action:pan-y;overscroll-behavior:contain;">${renderBatchesList(data, unitLabel, 'semi_finished')}</div>`;
    }
}

// ── Реальные суммы движений склада (21.10) ──────────────────────────────────
// rows — строки inventory одной позиции (id, type, quantity, created_at, order_item_id,
// order_id, batch_breakdown); batches — её партии (id, unit_price, qty_original, created_at).
// Возвращает Map id → { cost, exact }: exact=false — точных данных нет, сумма примерная
// (estimate(row) — прежний пересчёт по истории цен).
//   приход — цена партии той же позиции, с тем же количеством, созданной в пределах 5 с;
//   расход — сумма batch_breakdown (сколько из какой партии × её цена) = то, что ушло в себестоимость;
//   сторно — доля исходного расхода той же позиции заказа (сторно возвращает ровно его).
function realStockMovementCosts(rows, batches, estimate) {
    const out = new Map();
    const used = new Set();
    const bdCost = bd => Array.isArray(bd) ? bd.reduce((s, x) => s + Number(x.quantity || 0) * Number(x.unit_price || 0), 0) : null;
    (rows || []).forEach(r => {
        const qty = Number(r.quantity) || 0;
        if (r.type === 'приход') {
            const ms = Date.parse(r.created_at);
            let best = null, bestDt = Infinity;
            (batches || []).forEach(b => {
                if (used.has(b.id) || Math.abs(Number(b.qty_original) - qty) > 0.0001) return;
                const dt = Math.abs(Date.parse(b.created_at) - ms);
                if (dt < 5000 && dt < bestDt) { best = b; bestDt = dt; }
            });
            if (best) { used.add(best.id); out.set(r.id, { cost: qty * Number(best.unit_price), exact: true }); return; }
        } else if (r.type === 'расход') {
            const c = bdCost(r.batch_breakdown);
            if (c !== null) { out.set(r.id, { cost: c, exact: true }); return; }
        }
        if (r.type !== 'сторно') out.set(r.id, { cost: estimate(r), exact: false });
    });
    // Сторно — после расходов: ищем исходный расход той же позиции заказа (или заказа целиком)
    (rows || []).filter(r => r.type === 'сторно').forEach(r => {
        const qty = Number(r.quantity) || 0;
        const src = (rows || []).find(x => x.type === 'расход' && x.batch_breakdown &&
            ((r.order_item_id != null && x.order_item_id === r.order_item_id) ||
             (r.order_item_id == null && r.order_id != null && x.order_id === r.order_id)));
        if (src) {
            const srcQty = Number(src.quantity) || 0;
            const srcCost = out.get(src.id)?.cost || 0;
            out.set(r.id, { cost: srcQty > 0 ? srcCost * qty / srcQty : 0, exact: true });
        } else out.set(r.id, { cost: estimate(r), exact: false });
    });
    return out;
}

// Блок «Остаток по партиям» (21.10): только Full и право «Видеть себестоимость» (класс
// perm-view-costs в разметке). Не показываем, если партия одна и её остаток равен остатку
// на складе — тогда блок ничего не добавляет к цифре «На складе на сегодня».
async function updateBatchesBlockVisibility(itemType, itemId, blockId, nowQty) {
    const block = document.getElementById(blockId);
    if (!block) return;
    if (typeof hasPermission === 'function' && typeof hasPlanFeature === 'function'
        && !(hasPermission('can_view_costs') && hasPlanFeature('cost_analytics'))) return; // скрыт классом perm-view-costs
    try {
        const col = itemType === 'semi_finished' ? 'semi_finished_id' : 'ingredient_id';
        const { data, error } = await db.from('stock_batches').select('id, qty_remaining')
            .eq('item_type', itemType).eq(col, itemId);
        if (error) throw error;
        const list = data || [];
        const single = list.length === 1 && Math.abs(Number(list[0].qty_remaining) - Number(nowQty || 0)) < 0.0001;
        // Свой класс, а не 'hidden': 'hidden' у этого блока переключает applyCostVisibility (тариф/права)
        block.classList.toggle('batches-not-needed', list.length === 0 || single);
    } catch (e) { block.classList.remove('batches-not-needed'); }
}

// ==================== СРОК ГОДНОСТИ (только Full) ====================
// Срок хранится на партии (stock_batches.expires_on); списание остаётся FIFO по порядку прихода.

function expIsFull() {
    return (typeof hasPlanFeature !== 'function') || hasPlanFeature('cost_analytics');
}

// ISO-дата + n дней → ISO-дата (без часовых поясов, по календарю)
function expAddDays(iso, n) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + Number(n))).toISOString().slice(0, 10);
}

// Сколько дней от fromIso до toIso (целое)
function expDiffDays(fromIso, toIso) {
    const a = String(fromIso).split('-').map(Number);
    const c = String(toIso).split('-').map(Number);
    return Math.round((Date.UTC(c[0], c[1] - 1, c[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}

// Окно «Приход» ингредиента: показать поле срока (Full) или замок-намёк (Light), сбросить значение
function ingExpiryInit(ing) {
    const full = expIsFull();
    const block = document.getElementById('ingExpiryBlock');
    const lock = document.getElementById('ingExpiryLock');
    if (block) block.style.display = full ? 'block' : 'none';
    if (lock) lock.style.display = full ? 'none' : 'flex';
    calSetFieldValue('idExpiryDate', 'idExpiryDateBtnLabel', '');
    const days = Number(ing && ing.shelf_life_days) || 0;
    const chip = document.getElementById('ingExpiryChip');
    const hint = document.getElementById('ingExpiryChipHint');
    if (chip) { chip.style.display = days > 0 ? 'inline-flex' : 'none'; chip.textContent = t('exp_plus_days').replace('{n}', days); }
    if (hint) hint.style.display = days > 0 ? 'inline' : 'none';
    ingExpiryUpdateClear();
}

function ingExpiryUpdateClear() {
    const v = document.getElementById('idExpiryDate')?.value || '';
    const el = document.getElementById('ingExpiryClear');
    if (el) el.style.display = v ? 'inline' : 'none';
}

function ingExpiryPicked() { ingExpiryUpdateClear(); }

function ingExpiryClear() {
    calSetFieldValue('idExpiryDate', 'idExpiryDateBtnLabel', '');
    ingExpiryUpdateClear();
}

// Кнопка «+N дн.»: дата прихода + запомненный срок хранения
function ingExpiryApplyChip() {
    const ing = ingredients.find(i => i.id === currentIngredientId);
    const days = Number(ing && ing.shelf_life_days) || 0;
    if (!days) return;
    const base = document.getElementById('idNewPriceDate')?.value || getLocalDateStr(0);
    calSetFieldValue('idExpiryDate', 'idExpiryDateBtnLabel', expAddDays(base, days));
    ingExpiryUpdateClear();
}

// После прихода со сроком запоминаем интервал в днях — для кнопки «+N дн.» в следующий раз
async function ingExpiryRemember(ing, receiptIso, expiryIso) {
    try {
        const days = expDiffDays(receiptIso, expiryIso);
        if (!(days >= 1 && days <= 3650) || days === Number(ing.shelf_life_days)) return;
        const { error } = await db.from('ingredients').update({ shelf_life_days: days }).eq('id', ing.id);
        if (!error) ing.shelf_life_days = days;
    } catch (e) { console.error(e); } // не критично: приход уже записан
}

// ---- Показ срока годности (шаг 3b) ----
// Кэш: ближайшие сроки по партиям с остатком. { ing: {id: [{iso, qty}]}, sf: {...} }, отсортировано по дате.
let expState = { ing: {}, sf: {} };

async function expiryReload(rerender) {
    try {
        if (!expIsFull() || typeof currentOrgId === 'undefined' || !currentOrgId) {
            expState = { ing: {}, sf: {} };
        } else {
            const { data, error } = await db.from('stock_batches')
                .select('item_type, ingredient_id, semi_finished_id, expires_on, qty_remaining')
                .eq('org_id', currentOrgId).not('expires_on', 'is', null).gt('qty_remaining', 0).limit(5000);
            if (error) throw error;
            const s = { ing: {}, sf: {} };
            (data || []).forEach(x => {
                const k = x.item_type === 'semi_finished' ? 'sf' : 'ing';
                const id = k === 'sf' ? x.semi_finished_id : x.ingredient_id;
                (s[k][id] = s[k][id] || []).push({ iso: x.expires_on, qty: Number(x.qty_remaining) });
            });
            Object.keys(s).forEach(k => Object.keys(s[k]).forEach(id => s[k][id].sort((p, q) => p.iso < q.iso ? -1 : p.iso > q.iso ? 1 : 0)));
            expState = s;
        }
        if (rerender) {
            if (typeof displayIngredients === 'function') displayIngredients();
            if (typeof displaySemiFinished === 'function') displaySemiFinished();
            if (typeof renderDashboardIfVisible === 'function') renderDashboardIfVisible();
        }
    } catch (e) { console.error(e); }
}

function expFmtDM(iso) { const p = String(iso).split('-'); return p[2] + '.' + p[1]; }
function expFmtDMY(iso) { const p = String(iso).split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }

// cls: exp — просрочено, soon — осталось 0..3 дня, ok — дальше
function expStatus(iso) {
    const d = expDiffDays(getLocalDateStr(0), iso);
    return { days: d, cls: d < 0 ? 'exp' : d <= 3 ? 'soon' : 'ok' };
}

function expShortText(days, iso) {
    if (days < 0) return t('exp_expired');
    if (days === 0) return t('exp_today');
    if (days <= 7) return t('exp_in_days').replace('{n}', days);
    return t('exp_until').replace('{date}', expFmtDM(iso));
}

// Метка в правом нижнем углу плитки (Full): ближайший срок среди партий с остатком; нет срока — пусто
function expiryTileInfo(kind, id) {
    if (!expIsFull()) return null;
    const a = expState[kind] && expState[kind][id];
    if (!a || !a.length) return null;
    const s = expStatus(a[0].iso);
    return { cls: s.cls, text: expShortText(s.days, a[0].iso) };
}

// Ячейка «Годен до» в таблице партий
function expCellHtml(b, isActive) {
    if (!b.expires_on) return '<td class="p-0.5 text-right">—</td>';
    const s = expStatus(b.expires_on);
    const color = isActive && s.cls === 'exp' ? 'color:#a3493d;font-weight:700;' : isActive && s.cls === 'soon' ? 'color:#8a6a1f;' : '';
    return `<td class="p-0.5 text-right" style="${color}">${expFmtDMY(b.expires_on)}</td>`;
}

// Строка «Срок годности» + красная плашка на карточке ингредиента/полуфабриката
function expiryRenderBox(kind, item, elId) {
    const el = document.getElementById(elId);
    if (!el || !item) return;
    if (!expIsFull()) {
        el.innerHTML = kind === 'ing'
            ? `<div class="exp-lock"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg><span>${t('exp_locked')}</span></div>`
            : '';
        return;
    }
    const a = (expState[kind] && expState[kind][item.id]) || [];
    if (!a.length) { el.innerHTML = ''; return; }
    const unit = typeof unitAbbrev === 'function' ? unitAbbrev(item.unit) : '';
    const q = n => String(Math.round(Number(n) * 100) / 100);
    const chips = a.slice(0, 4).map(x => `<span class="exp-chip ${expStatus(x.iso).cls}">${expFmtDM(x.iso)} · ${q(x.qty)} ${escapeHtml(unit)}</span>`).join('')
        + (a.length > 4 ? `<span class="exp-chip">+${a.length - 4}</span>` : '');
    let html = `<div class="exp-row"><span class="exp-lbl">${t('exp_row_title')}</span><div class="exp-chips">${chips}</div></div>`;
    const expired = a.filter(x => expStatus(x.iso).days < 0);
    if (expired.length) {
        const total = expired.reduce((s, x) => s + x.qty, 0);
        const txt = t('exp_banner').replace('{date}', expFmtDM(expired[0].iso)).replace('{qty}', `${q(total)} ${escapeHtml(unit)}`);
        html += `<div class="exp-banner"><span>${txt}</span><button type="button" onclick="expWriteOffExpired('${kind}', ${total})">${t('ing_action_writeoff')}</button></div>`;
    }
    el.innerHTML = html;
}

// Кнопка «Списать» в плашке: открывает обычное окно списания с подставленным количеством.
// Само списание идёт как всегда (FIFO со старейшей партии), срок его не блокирует.
function expWriteOffExpired(kind, qty) {
    const v = String(Math.round(Number(qty) * 100) / 100);
    if (kind === 'ing') {
        openWriteOffModal();
        const qe = document.getElementById('writeOffQty'); if (qe) qe.value = v;
        const re = document.getElementById('writeOffReason'); if (re) re.value = 'Испортилось';
    } else {
        openSfWriteOffModal();
        const qe = document.getElementById('sfWriteOffQty'); if (qe) qe.value = v;
        const ne = document.getElementById('sfWriteOffNote'); if (ne) ne.value = t('ing_reason_spoiled');
    }
}

// Строка срока в списке-карточках Склада (вид «карточки», Full)
function expiryCardLineHtml(kind, id) {
    const i = expiryTileInfo(kind, id);
    return i ? `<div class="exp-row"><span class="exp-lbl">${t('exp_row_title')}</span><span class="exp-chip ${i.cls}">${i.text}</span></div>` : '';
}

// ---- Сводка по срокам для «Требует внимания» и главного экрана (шаг 3c) ----
// Позиция требует внимания, если её ближайшая партия просрочена или истекает в ближайшие 3 дня (Full)
function expiryAttn(kind, id) {
    if (!expIsFull()) return false;
    const a = expState[kind] && expState[kind][id];
    if (!a || !a.length) return false;
    return expStatus(a[0].iso).cls !== 'ok';
}

// Сколько позиций со сроком: скоро (0..3 дн.), просрочено, всего со сроком
function expiryCounts() {
    let soon = 0, exp = 0, any = 0;
    ['ing', 'sf'].forEach(k => Object.keys(expState[k]).forEach(id => {
        const a = expState[k][id];
        if (!a || !a.length) return;
        any++;
        const c = expStatus(a[0].iso).cls;
        if (c === 'exp') exp++; else if (c === 'soon') soon++;
    }));
    return { soon, exp, any };
}

// Окно подтверждения производства: предупреждение о просроченных ингредиентах рецепта (не запрещает)
function expiryProdWarn(sf) {
    const el = document.getElementById('sfConfirmExpWarn');
    if (!el) return;
    const names = [];
    if (expIsFull()) (sf.ingredients || []).forEach(ri => {
        if (!ri.ingredient_id) return;
        const a = expState.ing[ri.ingredient_id];
        if (a && a.length && expStatus(a[0].iso).days < 0) {
            const ing = ingredients.find(i => i.id === ri.ingredient_id);
            if (ing) names.push('«' + ing.name + '»');
        }
    });
    el.style.display = names.length ? 'flex' : 'none';
    el.innerHTML = names.length ? `<span>${t('exp_prod_warn').replace('{names}', escapeHtml(names.join(', ')))}</span>` : '';
}

// Срок годности под заказ (Full): партии, из которых списано под ЭТОТ заказ (batch_breakdown несторнированных
// списаний), со сроком раньше даты заказа. Только напоминание. Партии берутся по списанию, поэтому
// учитывается и партия, израсходованная этим заказом целиком. Недостача (без партии) срока не имеет.
async function orderExpiryList(order) {
    if (!expIsFull() || !order || !order.date || order.status === 'выполнен') return [];
    const { data: rows, error } = await db.from('inventory')
        .select('id, type, ingredient_id, semi_finished_id, order_item_id, batch_breakdown')
        .eq('order_id', order.id).in('type', ['расход', 'сторно']);
    if (error) throw error;
    const items = new Set((order.items || []).map(i => i.id));
    const mats = new Set((order.materials || []).map(m => m.ingredient_id));
    const open = openExpenseRows(dropKeptRows(rows, await orderKeptStockIds(order.id)))
        .filter(r => r.order_item_id ? items.has(r.order_item_id) : mats.has(r.ingredient_id));
    const used = []; // [{kind, id, batch}]
    open.forEach(r => (r.batch_breakdown || []).forEach(b => {
        if (b.batch_id && Number(b.quantity) > 0) used.push({ kind: r.semi_finished_id ? 'sf' : 'ing', id: r.semi_finished_id || r.ingredient_id, batch: b.batch_id });
    }));
    if (!used.length) return [];
    const { data: batches, error: bErr } = await db.from('stock_batches')
        .select('id, expires_on').in('id', Array.from(new Set(used.map(u => u.batch)))).not('expires_on', 'is', null);
    if (bErr) throw bErr;
    const exp = {};
    (batches || []).forEach(b => { exp[b.id] = b.expires_on; });
    const worst = {};
    used.forEach(u => {
        const iso = exp[u.batch];
        if (!iso || !(iso < order.date)) return;
        const key = u.kind + u.id;
        if (worst[key] && worst[key].iso <= iso) return;
        const item = (u.kind === 'sf' ? semiFinished : ingredients).find(x => x.id === u.id);
        if (item) worst[key] = { name: item.name || '', iso };
    });
    return Object.values(worst).sort((a, b) => a.name.localeCompare(b.name));
}
function orderExpiryLinesText(order, list) {
    return list.map(x => t('exp_ord_line').replace('{name}', () => x.name).replace('{exp}', expFmtDM(x.iso)).replace('{date}', expFmtDM(order.date)));
}
