// cups.js — чашки и ложки в рецептах (v1023, только США и Канада).
// Идея: склад, списание и себестоимость по-прежнему работают в единице сырья (quantity).
// Пекарь вводит «2 чашки» — программа пересчитывает в единицу сырья по полю ingredients.cup_amount
// («1 чашка = N единиц сырья») и хранит рядом то, что ввёл (entry_qty + entry_unit: cup / tbsp / tsp).
// Поменялось «1 чашка = N» позже — уже сохранённые строки рецептов НЕ пересчитываются (себестоимость не меняется
// без ведома пекаря); чтобы обновить, строку открывают и сохраняют заново.
// Зависит от: ingredients (ingredients.js), unitAbbrev (inventory.js), currentOrgCountry, t().

const CUP_FRACTION = { cup: 1, tbsp: 1 / 16, tsp: 1 / 48 };

function cupsEnabled() {
    try { return typeof currentOrgCountry !== 'undefined' && (currentOrgCountry === 'US' || currentOrgCountry === 'CA'); }
    catch (e) { return false; }
}
// Размер чашки в мл: США 236.588, Канада 250 (канадская метрическая чашка)
function cupMl() { return (typeof currentOrgCountry !== 'undefined' && currentOrgCountry === 'CA') ? 250 : 236.588; }

function ingCupAmount(ing) { const v = Number(ing && ing.cup_amount); return v > 0 ? v : null; }
function cupFmt(n) { return String(+Number(n).toFixed(4)); }
function entryUnitLabel(u) { return t('unit_' + u); }

// «2 чашки» → количество в единице сырья (или null, если у сырья не задано «1 чашка = …»)
function convertEntryToQty(ing, entryQty, entryUnit) {
    const c = ingCupAmount(ing);
    if (!c || !CUP_FRACTION[entryUnit]) return null;
    return Math.round(entryQty * c * CUP_FRACTION[entryUnit] * 10000) / 10000;
}

// Текст количества в строке рецепта: «2 cup (240 g)» или обычное «240 g»
function recipeQtyHtml(ri, ing) {
    const base = `${ri.quantity} ${ing ? unitAbbrev(ing.unit) : ''}`;
    if (ri.entry_unit && Number(ri.entry_qty) > 0) {
        return `${cupFmt(ri.entry_qty)} ${escapeHtml(entryUnitLabel(ri.entry_unit))} <span style="color:#9a9486;">(${escapeHtml(base.trim())})</span>`;
    }
    return escapeHtml(base);
}

// Выбор единицы в строке рецепта: «как у сырья / чашка / ст. ложка / ч. ложка»
function cupUnitOptionsHtml(selected) {
    const opt = (v, label) => `<option value="${v}"${v === (selected || '') ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    return opt('', t('unit_recipe_base')) + opt('cup', t('unit_cup_full')) + opt('tbsp', t('unit_tbsp_full')) + opt('tsp', t('unit_tsp_full'));
}
// Строка добавления (компактная): короткие подписи; первая показывает настоящую единицу сырья.
// kind: 'prod' (изделие) или 'sf' (полуфабрикат). Под полем — пересчёт «= 240 g» или подсказка.
function _cupAddIds(kind) {
    return kind === 'sf'
        ? { ing: 'newSfRecipeIngredient', qty: 'newSfRecipeQty', sel: 'newSfRecipeUnit', note: 'newSfRecipeCupNote', lbl: 'newSfRecipeUnitLbl' }
        : { ing: 'newRecipeIngredient', qty: 'newRecipeQty', sel: 'newRecipeUnit', note: 'newRecipeCupNote', lbl: 'newRecipeUnitLbl' };
}
function updateCupAddRow(kind) {
    const id = _cupAddIds(kind);
    const sel = document.getElementById(id.sel), note = document.getElementById(id.note);
    if (!sel) return;
    const on = cupsEnabled();
    const lbl = document.getElementById(id.lbl);
    sel.classList.toggle('hidden', !on);
    const name = (document.getElementById(id.ing)?.value || '');
    let ing = null, sfItem = null;
    if (kind === 'sf') ing = ingredientsOnly().find(i => i.name === name.trim()) || null;
    else {
        const r = (typeof resolveRecipeIngredientInput === 'function') ? resolveRecipeIngredientInput(name) : null;
        if (r && r.type === 'sf') sfItem = (typeof semiFinished !== 'undefined' ? semiFinished.find(x => x.id === r.id) : null) || { unit: null };
        else if (r) ing = ingredients.find(i => i.id === r.id) || null;
    }
    const isSf = !!sfItem;
    const unitCode = ing ? ing.unit : (sfItem ? sfItem.unit : null);
    // v1027: единица рядом с числом во всех странах (в США и Канаде её показывает первая строка выбора)
    if (lbl) { lbl.textContent = (!on && unitCode) ? unitAbbrev(unitCode) : ''; lbl.classList.toggle('hidden', on || !unitCode); }
    if (!on) { if (note) note.classList.add('hidden'); return; }
    const cur = isSf ? '' : (sel.value || '');
    const baseLabel = unitCode ? unitAbbrev(unitCode) : '—';
    const opt = (v, label) => `<option value="${v}"${v === cur ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    sel.innerHTML = opt('', baseLabel) + (isSf ? '' : opt('cup', t('unit_cup')) + opt('tbsp', t('unit_tbsp')) + opt('tsp', t('unit_tsp')));
    if (!note) return;
    const u = isSf ? '' : sel.value;
    const q = parseFloat(document.getElementById(id.qty)?.value);
    if (u && ing && q > 0) {
        const conv = convertEntryToQty(ing, q, u);
        note.textContent = conv === null ? t('cup_need_amount_short') : `= ${cupFmt(conv)} ${unitAbbrev(ing.unit)}`;
        note.style.color = conv === null ? '#a3493d' : '#6f6a5f';
        note.classList.remove('hidden');
    } else { note.classList.add('hidden'); note.textContent = ''; }
}
function initCupAddRows() {
    ['prod', 'sf'].forEach(kind => {
        const id = _cupAddIds(kind);
        ['input', 'change', 'blur'].forEach(ev => document.getElementById(id.ing)?.addEventListener(ev, () => setTimeout(() => updateCupAddRow(kind), 0)));
        document.getElementById(id.qty)?.addEventListener('input', () => updateCupAddRow(kind));
        document.getElementById(id.qty)?.addEventListener('focus', () => updateCupAddRow(kind));
        document.getElementById(id.sel)?.addEventListener('change', () => updateCupAddRow(kind));
    });
    document.getElementById('editRecipeIngredient')?.addEventListener('change', () => updateCupEditRow('prod'));
    document.getElementById('editSfRecipeIngredient')?.addEventListener('change', () => updateCupEditRow('sf'));
}
// Окно правки строки рецепта: подпись единицы справа от числа (все страны); в США и Канаде — выбор с реальной единицей сырья
function updateCupEditRow(kind) {
    const ids = kind === 'sf'
        ? { ing: 'editSfRecipeIngredient', sel: 'editSfRecipeUnit', wrap: 'editSfRecipeUnitWrap', lbl: 'editSfRecipeUnitLbl' }
        : { ing: 'editRecipeIngredient', sel: 'editRecipeUnit', wrap: 'editRecipeUnitWrap', lbl: 'editRecipeUnitLbl' };
    const on = cupsEnabled();
    const raw = document.getElementById(ids.ing)?.value || '';
    let unitCode = null, isSf = false;
    if (kind === 'sf') { const i = ingredients.find(x => x.id === Number(raw)); unitCode = i ? i.unit : null; }
    else if (raw.startsWith('sf-')) { isSf = true; const f = (typeof semiFinished !== 'undefined') ? semiFinished.find(x => x.id === Number(raw.slice(3))) : null; unitCode = f ? f.unit : null; }
    else if (raw.startsWith('ing-')) { const i = ingredients.find(x => x.id === Number(raw.slice(4))); unitCode = i ? i.unit : null; }
    const lbl = document.getElementById(ids.lbl), wrap = document.getElementById(ids.wrap), sel = document.getElementById(ids.sel);
    if (lbl) { lbl.textContent = (!on && unitCode) ? unitAbbrev(unitCode) : ''; lbl.classList.toggle('hidden', on || !unitCode); }
    if (wrap) wrap.classList.toggle('hidden', !on);
    if (on && sel) {
        const cur = isSf ? '' : (sel.value || '');
        const baseText = t('unit_recipe_base') + (unitCode ? ` (${unitAbbrev(unitCode)})` : '');
        const opt = (v, label) => `<option value="${v}"${v === cur ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        sel.innerHTML = opt('', baseText) + (isSf ? '' : opt('cup', t('unit_cup_full')) + opt('tbsp', t('unit_tbsp_full')) + opt('tsp', t('unit_tsp_full')));
    }
}
function refreshCupSelects() {
    const on = cupsEnabled();
    updateCupAddRow('prod'); updateCupAddRow('sf');
    updateCupEditRow('prod'); updateCupEditRow('sf');
    refreshIngCupBox();
}
// Значение выбранной единицы (только если селект виден)
function readCupUnit(selId) {
    const el = document.getElementById(selId);
    return (el && cupsEnabled()) ? (el.value || '') : '';
}

// ── Подсказки «1 чашка = …» (ориентировочно, по таблице King Arthur Baking; граммы на 1 US-чашку) ──
const CUP_HINTS = [
    { re: /пудр|powdered|confectioner|icing sugar/i, g: 113 },
    { re: /коричнев.*сахар|сахар.*коричнев|brown sugar/i, g: 213 },
    { re: /сахар|sugar/i, g: 198 },
    { re: /мук[аиу]|flour/i, g: 120 },
    { re: /какао|cocoa/i, g: 84 },
    { re: /масло.*сливочн|сливочн.*масло|butter/i, g: 227 },
    { re: /растительн.*масл|подсолнечн|оливков|\boil\b/i, g: 198 },
    { re: /мёд|мед\b|honey/i, g: 336 },
    { re: /молок|milk/i, g: 227 },
    { re: /вода|water/i, g: 227 },
    { re: /сливки|\bcream\b(?!.*(cheese|сыр))/i, g: 227 },
    { re: /овсян|oats/i, g: 85 },
    { re: /шоколад|chocolate/i, g: 170 }
];
// Подсказка в единице сырья: вес — по таблице; объём — размер чашки. null — нет подсказки.
function cupHintFor(ing) {
    if (!ing) return null;
    const ml = cupMl(), k = ml / 236.588;
    const u = ing.unit;
    if (u === 'ml') return { v: Math.round(ml * 10) / 10, approx: false };
    if (u === 'l') return { v: ml / 1000, approx: false };
    if (u === 'fl_oz') return { v: Math.round(ml / 29.5735 * 100) / 100, approx: false };
    if (u === 'gal') return { v: Math.round(ml / 3785.41 * 10000) / 10000, approx: false };
    const hit = CUP_HINTS.find(h => h.re.test(ing.name || ''));
    if (!hit) return null;
    const g = hit.g * k;
    const conv = { g: 1, kg: 0.001, oz: 1 / 28.3495, lb: 1 / 453.592 }[u];
    if (!conv) return null;
    const val = g * conv;
    return { v: u === 'g' ? Math.round(val) : Math.round(val * 10000) / 10000, approx: true };
}

// ── Карточка сырья: строка «1 чашка = … г» ──
function refreshIngCupBox() {
    const box = document.getElementById('idCupBox');
    if (!box) return;
    const ing = (typeof ingredients !== 'undefined') ? ingredients.find(i => i.id === currentIngredientId) : null;
    const show = cupsEnabled() && !!ing && !_isNewIngredient && ing.kind !== 'material' && ing.unit !== 'pcs';
    box.classList.toggle('hidden', !show);
    if (!show) return;
    document.getElementById('idCupUnit').textContent = unitAbbrev(ing.unit);
    document.getElementById('idCupAmount').value = ing.cup_amount != null ? cupFmt(ing.cup_amount) : '';
    const hint = cupHintFor(ing);
    const hintEl = document.getElementById('idCupHint');
    if (hint && Number(ing.cup_amount) !== hint.v) {
        hintEl.classList.remove('hidden');
        hintEl.innerHTML = `${escapeHtml(t(hint.approx ? 'ing_cup_hint_approx' : 'ing_cup_hint').replace('{n}', cupFmt(hint.v) + ' ' + unitAbbrev(ing.unit)))} ` +
            `<button type="button" class="pill-btn-secondary" style="font-size:11px;padding:2px 8px;" onclick="applyCupHint()">${escapeHtml(t('ing_cup_apply'))}</button>`;
    } else { hintEl.classList.add('hidden'); hintEl.innerHTML = ''; }
}
function applyCupHint() {
    const ing = ingredients.find(i => i.id === currentIngredientId);
    const hint = cupHintFor(ing);
    if (!hint) return;
    document.getElementById('idCupAmount').value = cupFmt(hint.v);
    saveIngredientCup();
}
async function saveIngredientCup() {
    if (typeof requireMenuEdit === 'function' && !requireMenuEdit()) { refreshIngCupBox(); return; }
    const ing = ingredients.find(i => i.id === currentIngredientId);
    if (!ing) return;
    const raw = document.getElementById('idCupAmount').value.trim().replace(',', '.');
    const val = raw === '' ? null : parseFloat(raw);
    if (val !== null && (isNaN(val) || val <= 0)) { showInfo(t('common_fill_correctly')); refreshIngCupBox(); return; }
    if ((val === null ? null : val) === (ing.cup_amount == null ? null : Number(ing.cup_amount))) return;
    try {
        suppressRealtimeFor3s();
        const { error } = await db.from('ingredients').update({ cup_amount: val }).eq('id', ing.id);
        if (error) throw error;
        ing.cup_amount = val;
        refreshIngCupBox();
        logActivity('ingredient', `${t('log_ingredient_updated')}: «${ing.name}»`);
    } catch (e) { console.error(e); showInfo(t('error_save_generic')); }
}

initCupAddRows();
