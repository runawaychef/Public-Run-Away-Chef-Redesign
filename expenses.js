// ==================== «РАСХОДЫ» — этапы 1–2: контрагенты (бывшие «поставщики») и категории (Программа-33, v1079–v1081) ====================
// Плитка «Расходы» (бывшая «Входящие») в разделе «Документы». Пока только id1 и id34, только владелец пекарни.
// Этап 1: главный экран «Расходы» → «Поставщики» (список, поиск, архив, карточка).
// v1082: карточка «Расходы» на главном экране; список и форма расхода — в expenses-form.js.
// v1081: слово «Поставщики» заменено на «Контрагенты» (только подписи; таблица и колонки в базе по-прежнему suppliers/supplier_id); в карточке контрагента поле «Категория по умолчанию» (suppliers.default_category_id); в стандартном наборе 11 категорий («Ингредиенты» вместо «Продукты» и «Сырьё»).
// Этап 2 (v1080): «Категории» (список, карточка, архив, кнопка «Создать стандартные» — 12 штук на языке пользователя).
// Форма расхода, итоги месяца и файлы — следующими шагами (см. claude/raskhody-karkas-decisions-2026-12-20.md).
// База: таблицы suppliers и expense_categories (SQL-файл 01, 21.12.2026). Доступ в базе — только владелец (is_org_owner), удалять нельзя, только архив (archived_at).
// Поставщики грузятся при открытии раздела (не входят в loadAllData). Журнал действий пока не пишем.
// Зависит от: db, currentOrgId, currentOrgRole, hasPermission, _d2NewTiles (documents2.js), COUNTRY_OPTIONS, _localizedLabel (company.js),
//             openAppPage/closeAppPage (helpers.js), showLoading/hideLoading/showInfo/showConfirm/showDbError/updateChecked/showAutosaveToast,
//             escapeHtml, t.
// Откат: убрать страницы docs2Exp* и script expenses.js из index.html, строку в sw.js, вернуть плитку в documents2.js.
// Откат только этапа 2: вернуть expenses.js, index.html, sw.js, i18n-* из upload-v1079 (таблицы в базе не трогать).

let _expSuppliers = [];
let _expSupOrg = null;
let _expSupLoaded = false;
let _expSupLoadErr = false;
let _expSupArchive = false;
let _expSupQuery = '';
let _expSupId = null;          // открытая карточка: id поставщика или null (новый)
let _expSupType = 'company';
let _expSupDirty = false;

let _expCats = [];
let _expCatOrg = null;
let _expCatLoaded = false;
let _expCatLoadErr = false;
let _expCatArchive = false;
let _expCatId = null;          // открытая карточка: id категории или null (новая)
let _expCatModeVal = 'deduct'; // 'deduct' | 'nodeduct' | 'novat'
let _expCatDirty = false;
let _expCatBusy = false;

function _expEsc(s) { return escapeHtml(String(s == null ? '' : s)); }

// Раздел доступен: пилотные пекарни (id1, id34) + владелец или сотрудник с правом «Работать с расходами» (v1109).
// Архив, категории и дата учёта — только владелец (expIsOwner).
function expIsOwner() {
    return typeof currentOrgRole !== 'undefined' && currentOrgRole === 'owner'
        && typeof currentEmployee !== 'undefined' && !!(currentEmployee && currentEmployee.is_owner);
}
function expAllowed() {
    try {
        return !!(typeof _d2NewTiles === 'function' && _d2NewTiles()
            && (expIsOwner() || (typeof currentEmployee !== 'undefined' && currentEmployee && !currentEmployee.is_owner && currentEmployee.can_manage_expenses)));
    } catch (e) { return false; }
}

async function expLoadSuppliers(force) {
    if (!force && _expSupLoaded && _expSupOrg === currentOrgId) return true;
    try {
        const { data, error } = await db.from('suppliers').select('*').eq('org_id', currentOrgId).order('name');
        if (error) throw error;
        _expSuppliers = data || [];
        _expSupOrg = currentOrgId;
        _expSupLoaded = true;
        _expSupLoadErr = false;
        return true;
    } catch (e) {
        console.error('Расходы: ошибка загрузки поставщиков', e);
        _expSupLoadErr = true;
        return false;
    }
}

// ---- Главный экран «Расходы» ----
async function openExpHome() {
    if (!expAllowed()) { showInfo(t('exp_owner_only')); return; }
    if (_expSupOrg !== currentOrgId) { _expSuppliers = []; _expSupLoaded = false; }
    if (_expCatOrg !== currentOrgId) { _expCats = []; _expCatLoaded = false; }
    // v1084: промежуточного экрана больше нет — плитка «Расходы» открывает список; контрагенты и категории — в меню «⋯» списка
    await openExpList();
}

function expRenderHome() {
    const box = document.getElementById('docs2ExpHome');
    if (!box) return;
    const n = _expSuppliers.filter(s => !s.archived_at).length;
    const sub = _expSupLoadErr ? t('exp_sup_load_error') : (_expSupLoaded ? t('exp_sup_count').replace('{n}', n) : '\u2026');
    const nc = _expCats.filter(c => !c.archived_at).length;
    const subC = _expCatLoadErr ? t('exp_cat_load_error') : (_expCatLoaded ? t('exp_cat_count').replace('{n}', nc) : '\u2026');
    box.innerHTML = `<div class="order-card" style="cursor:pointer;" onclick="openExpList()">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(t('exp_list_card'))}</div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(t('exp_list_card_sub'))}</div>
            </div>
        </div>
        <div class="order-card" style="cursor:pointer;" onclick="openExpSuppliers()">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(t('exp_suppliers'))}</div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(sub)}</div>
            </div>
        </div>
        <div class="order-card" style="cursor:pointer;" onclick="openExpCategories()">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(t('exp_cats'))}</div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(subC)}</div>
            </div>
        </div>
        <p style="font-size:12.5px; color:#9a9488; margin:14px 2px; line-height:1.4;">${_expEsc(t('exp_home_hint'))}</p>`;
}

// ---- Список поставщиков ----
function openExpSuppliers() {
    if (!expAllowed()) return;
    _expSupQuery = '';
    const inp = document.getElementById('docs2ExpSupSearch');
    if (inp) inp.value = '';
    openAppPage('docs2ExpSupPage');
    expRenderSupList();
}

function expSupSearch(v) { _expSupQuery = String(v || ''); expRenderSupList(); }
function expSupToggleArchive() { _expSupArchive = !_expSupArchive; expRenderSupList(); }

function expRenderSupList() {
    const box = document.getElementById('docs2ExpSupList');
    if (!box) return;
    const nArch = _expSuppliers.filter(s => s.archived_at).length;
    if (!nArch) _expSupArchive = false;
    const row = document.getElementById('docs2ExpSupArchRow');
    const btn = document.getElementById('docs2ExpSupArchBtn');
    if (row) row.classList.toggle('hidden', !nArch);
    if (btn) btn.textContent = _expSupArchive ? t('exp_sup_archive_hide') : t('exp_sup_archive_show').replace('{n}', nArch);
    if (_expSupLoadErr && !_expSuppliers.length) {
        box.innerHTML = `<p style="font-size:13px; color:#a3493d; margin:24px 0; text-align:center;">${_expEsc(t('exp_sup_load_error'))}</p>`;
        return;
    }
    const q = _expSupQuery.trim().toLowerCase();
    const lang = (typeof currentLang !== 'undefined' && currentLang) ? currentLang : undefined;
    const list = _expSuppliers
        .filter(s => !!s.archived_at === _expSupArchive && (!q || String(s.name || '').toLowerCase().includes(q)))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), lang));
    if (!list.length) {
        const msg = (_expSupQuery.trim() || _expSupArchive) ? t('exp_sup_empty_search') : t('exp_sup_empty');
        box.innerHTML = `<p style="font-size:13px; color:#9a9488; margin:24px 0; text-align:center;">${_expEsc(msg)}</p>`;
        return;
    }
    box.innerHTML = list.map(s => {
        const meta = [s.vat_code, s.reg_number, s.personal_code].filter(x => x && String(x).trim()).join(' \u00b7 ') || '\u2014';
        const tags = s.is_foreign ? `<div class="oc-tags"><span class="oc-tag">${_expEsc(t('exp_sup_foreign_badge'))}</span></div>` : '';
        return `<div class="order-card" style="cursor:pointer;" onclick="openExpSupplier(${Number(s.id)})">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(s.name)}</div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(meta)}</div>
                ${tags}
            </div>
        </div>`;
    }).join('');
}

// ---- Карточка поставщика ----
function _expV(id) { return (document.getElementById(id)?.value || '').trim(); }
function _expSet(id, v) { const el = document.getElementById(id); if (el) el.value = (v == null ? '' : v); }

function expSupDirty() { _expSupDirty = true; }

function expSupSetType(type, silent) {
    _expSupType = type === 'individual' ? 'individual' : 'company';
    const isCompany = _expSupType === 'company';
    document.getElementById('expSupRegWrap')?.classList.toggle('hidden', !isCompany);
    document.getElementById('expSupPersonalWrap')?.classList.toggle('hidden', isCompany);
    document.getElementById('expSupTypeCompanyBtn')?.classList.toggle('active', isCompany);
    document.getElementById('expSupTypeIndividualBtn')?.classList.toggle('active', !isCompany);
    if (!silent) _expSupDirty = true;
}

function _expFillCountries(selected) {
    const sel = document.getElementById('expSupCountry');
    if (!sel) return;
    const opts = (typeof COUNTRY_OPTIONS !== 'undefined' ? COUNTRY_OPTIONS : []).map(c => `<option value="${_expEsc(c.code)}">${_expEsc(_localizedLabel(c))}</option>`);
    sel.innerHTML = `<option value="">${_expEsc(t('company_country_not_specified'))}</option>` + opts.join('');
    sel.value = selected || '';
}

function _expFillCatSelect(selected) {
    const sel = document.getElementById('expSupCategory');
    if (!sel) return;
    const active = _expCatSorted(false);
    const cur = (selected != null) ? _expCats.find(c => c.id === selected) : null;
    let html = `<option value="">${_expEsc(t('exp_sup_cat_none'))}</option>` + active.map(c => `<option value="${Number(c.id)}">${_expEsc(c.name)}</option>`).join('');
    if (cur && cur.archived_at) html += `<option value="${Number(cur.id)}">${_expEsc(t('exp_sup_cat_arch').replace('{name}', cur.name))}</option>`;
    sel.innerHTML = html;
    sel.value = (selected != null && _expCats.some(c => c.id === selected)) ? String(selected) : '';
}

function openExpSupplier(id) {
    if (!expAllowed()) return;
    const s = (id == null) ? null : _expSuppliers.find(x => x.id === id);
    if (id != null && !s) return;
    _expSupId = s ? s.id : null;
    _expSet('expSupName', s && s.name);
    _expSet('expSupReg', s && s.reg_number);
    _expSet('expSupVat', s && s.vat_code);
    _expSet('expSupPersonal', s && s.personal_code);
    _expSet('expSupAddress', s && s.address);
    _expSet('expSupEmail', s && s.email);
    _expSet('expSupPhone', s && s.phone);
    _expSet('expSupNotes', s && s.notes);
    _expFillCountries(s && s.country);
    _expFillCatSelect(s ? s.default_category_id : null);
    const f = document.getElementById('expSupForeign');
    if (f) f.checked = !!(s && s.is_foreign);
    expSupSetType(s ? s.entity_type : 'company', true);
    const title = document.getElementById('expSupTitle');
    if (title) title.textContent = s ? (s.name || '') : t('exp_sup_title_new');
    document.getElementById('expSupArchiveBtn')?.classList.toggle('hidden', !s || !!s.archived_at || !expIsOwner());
    document.getElementById('expSupRestoreBtn')?.classList.toggle('hidden', !s || !s.archived_at || !expIsOwner());
    _expSupDirty = false;
    openAppPage('docs2ExpSupCardPage');
}

async function expSupSave() {
    const name = _expV('expSupName');
    if (!name) { showInfo(t('exp_sup_name_required')); document.getElementById('expSupName')?.focus(); return; }
    const low = name.toLowerCase();
    const dup = _expSuppliers.find(s => s.id !== _expSupId && String(s.name || '').trim().toLowerCase() === low);
    if (dup) { showInfo(t(dup.archived_at ? 'exp_sup_dup_arch' : 'exp_sup_dup').replace('{name}', dup.name)); return; }
    const isCompany = _expSupType === 'company';
    const row = {
        name,
        entity_type: _expSupType,
        reg_number: isCompany ? (_expV('expSupReg') || null) : null,
        personal_code: isCompany ? null : (_expV('expSupPersonal') || null),
        vat_code: _expV('expSupVat') || null,
        country: _expV('expSupCountry') || null,
        address: _expV('expSupAddress') || null,
        email: _expV('expSupEmail') || null,
        phone: (_expV('expSupPhone') || '').slice(0, 40) || null,
        notes: _expV('expSupNotes') || null,
        is_foreign: !!document.getElementById('expSupForeign')?.checked
    };
    // Категорию пишем только если список категорий загружен (иначе не затираем сохранённую)
    if (_expCatLoaded) row.default_category_id = _expV('expSupCategory') ? Number(_expV('expSupCategory')) : null;
    showLoading();
    try {
        if (_expSupId == null) {
            const { data, error } = await db.from('suppliers').insert({ org_id: currentOrgId, ...row }).select().single();
            if (error) throw error;
            _expSuppliers.push(data);
            _expLastNewSup = data.id;   // форма расхода выберет его при возврате (expenses-form.js)
        } else {
            await updateChecked(db.from('suppliers').update(row).eq('id', _expSupId).eq('org_id', currentOrgId));
            const cur = _expSuppliers.find(x => x.id === _expSupId);
            if (cur) Object.assign(cur, row);
        }
        _expSupDirty = false;
        showAutosaveToast();
        await closeAppPage(true);
        expRenderSupList();
        expRenderHome();
    } catch (e) { showDbError(e, t('error_save_check_connection')); }
    finally { hideLoading(); }
}

async function _expSupSetArchived(archived) {
    const s = _expSuppliers.find(x => x.id === _expSupId);
    if (!s) return;
    if (archived && !(await showConfirm(t('exp_sup_archive_ask').replace('{name}', s.name)))) return;
    const stamp = archived ? new Date().toISOString() : null;
    showLoading();
    try {
        await updateChecked(db.from('suppliers').update({ archived_at: stamp }).eq('id', s.id).eq('org_id', currentOrgId));
        s.archived_at = stamp;
        _expSupDirty = false;
        await closeAppPage(true);
        expRenderSupList();
        expRenderHome();
    } catch (e) { showDbError(e, t('exp_sup_archive_error')); }
    finally { hideLoading(); }
}
function expSupArchive() { return _expSupSetArchived(true); }
function expSupRestore() { return _expSupSetArchived(false); }

// Выход из карточки с несохранёнными изменениями — спрашиваем (механизм страниц helpers.js)
const _expSupLeave = async () => {
    if (!_expSupDirty) return true;
    return !!(await showConfirm(t('exp_sup_discard')));
};
_expSupLeave.needed = () => _expSupDirty;
(window._appPageCanLeave = window._appPageCanLeave || {}).docs2ExpSupCardPage = _expSupLeave;

(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpPage = () => expRenderHome();
(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpSupPage = () => expRenderSupList();

// ==================== Этап 2 (v1080): категории расходов ====================
// Стандартный набор (11): [метка, НДС по умолчанию]. Названия берутся из i18n (exp_cat_s_<метка>) на языке пользователя в момент создания и дальше живут в базе как обычный текст.
// «Транспорт и доставка» пока без вычета: ждём ответ бухгалтера (вопрос 41, ограничения вычета на топливо и легковой транспорт).
const _EXP_STD_CATS = [
    ['ingredients', 'deduct'], ['packaging', 'deduct'], ['rent', 'deduct'], ['utilities', 'deduct'],
    ['transport', 'nodeduct'], ['equipment', 'deduct'], ['services', 'deduct'], ['advertising', 'deduct'],
    ['banking', 'novat'], ['taxes', 'novat'], ['representation', 'nodeduct']
];

function _expModeFlags(mode) { return { vat_deduct_default: mode === 'deduct', no_vat_default: mode === 'novat' }; }
function _expCatModeOf(c) { return c.no_vat_default ? 'novat' : (c.vat_deduct_default ? 'deduct' : 'nodeduct'); }
function _expCatTag(mode) { return t(mode === 'novat' ? 'exp_cat_tag_novat' : (mode === 'nodeduct' ? 'exp_cat_tag_nodeduct' : 'exp_cat_tag_deduct')); }

async function expLoadCategories(force) {
    if (!force && _expCatLoaded && _expCatOrg === currentOrgId) return true;
    try {
        const { data, error } = await db.from('expense_categories').select('*').eq('org_id', currentOrgId).order('sort_order');
        if (error) throw error;
        _expCats = data || [];
        _expCatOrg = currentOrgId;
        _expCatLoaded = true;
        _expCatLoadErr = false;
        return true;
    } catch (e) {
        console.error('Расходы: ошибка загрузки категорий', e);
        _expCatLoadErr = true;
        return false;
    }
}

async function openExpCategories() {
    if (!expAllowed() || !expIsOwner()) return;
    _expCatArchive = false;
    openAppPage('docs2ExpCatPage');
    expRenderCatList();
    if (!_expCatLoaded || _expCatLoadErr) { await expLoadCategories(true); expRenderCatList(); expRenderHome(); }
}

function expCatToggleArchive() { _expCatArchive = !_expCatArchive; expRenderCatList(); }

function _expCatSorted(archived) {
    return _expCats.filter(c => !!c.archived_at === archived)
        .sort((a, b) => ((a.sort_order || 0) - (b.sort_order || 0)) || (Number(a.id) - Number(b.id)));
}

function expRenderCatList() {
    const box = document.getElementById('docs2ExpCatList');
    if (!box) return;
    const nArch = _expCats.filter(c => c.archived_at).length;
    if (!nArch) _expCatArchive = false;
    const row = document.getElementById('docs2ExpCatArchRow');
    const btn = document.getElementById('docs2ExpCatArchBtn');
    if (row) row.classList.toggle('hidden', !nArch);
    if (btn) btn.textContent = _expCatArchive ? t('exp_sup_archive_hide') : t('exp_sup_archive_show').replace('{n}', nArch);
    if (_expCatLoadErr && !_expCats.length) {
        box.innerHTML = `<p style="font-size:13px; color:#a3493d; margin:24px 0; text-align:center;">${_expEsc(t('exp_cat_load_error'))}</p>`;
        return;
    }
    if (!_expCats.length) {
        if (!_expCatLoaded) { box.innerHTML = ''; return; }
        box.innerHTML = `<p style="font-size:14px; margin:20px 2px 4px; font-weight:600;">${_expEsc(t('exp_cat_empty'))}</p>
            <p style="font-size:12.5px; color:#9a9488; margin:0 2px 14px; line-height:1.4;">${_expEsc(t('exp_cat_empty_hint'))}</p>
            <button type="button" class="pill-btn" style="width:100%; justify-content:center; margin-bottom:8px;" onclick="expCatCreateStd()">${_expEsc(t('exp_cat_make_std'))}</button>
            <button type="button" class="pill-btn-secondary" style="width:100%; justify-content:center;" onclick="openExpCategory(null)">${_expEsc(t('exp_cat_add_own'))}</button>`;
        return;
    }
    const list = _expCatSorted(_expCatArchive);
    box.innerHTML = list.map(c => `<div class="order-card" style="cursor:pointer;" onclick="openExpCategory(${Number(c.id)})">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(c.name)}</div>
                <div class="oc-tags"><span class="oc-tag">${_expEsc(_expCatTag(_expCatModeOf(c)))}</span></div>
            </div>
        </div>`).join('');
}

async function expCatCreateStd() {
    if (!expAllowed() || !expIsOwner() || _expCatBusy || _expCats.length) return;
    _expCatBusy = true;
    showLoading();
    try {
        const rows = _EXP_STD_CATS.map(([key, mode], i) => ({
            org_id: currentOrgId, name: t('exp_cat_s_' + key), system_key: key, ..._expModeFlags(mode), sort_order: (i + 1) * 10
        }));
        const { data, error } = await db.from('expense_categories').insert(rows).select();
        if (error) throw error;
        _expCats = _expCats.concat(data || []);
        _expCatOrg = currentOrgId;
        _expCatLoaded = true;
        showAutosaveToast();
        expRenderCatList();
        expRenderHome();
    } catch (e) { showDbError(e, t('error_save_check_connection')); }
    finally { hideLoading(); _expCatBusy = false; }
}

// ---- Карточка категории ----
function expCatDirty() { _expCatDirty = true; }

function expCatSetMode(mode, silent) {
    _expCatModeVal = (mode === 'nodeduct' || mode === 'novat') ? mode : 'deduct';
    document.getElementById('expCatModeDeductBtn')?.classList.toggle('active', _expCatModeVal === 'deduct');
    document.getElementById('expCatModeNodeductBtn')?.classList.toggle('active', _expCatModeVal === 'nodeduct');
    document.getElementById('expCatModeNovatBtn')?.classList.toggle('active', _expCatModeVal === 'novat');
    if (!silent) _expCatDirty = true;
}

function openExpCategory(id) {
    if (!expAllowed() || !expIsOwner()) return;
    const c = (id == null) ? null : _expCats.find(x => x.id === id);
    if (id != null && !c) return;
    _expCatId = c ? c.id : null;
    _expSet('expCatName', c && c.name);
    expCatSetMode(c ? _expCatModeOf(c) : 'deduct', true);
    const title = document.getElementById('expCatTitle');
    if (title) title.textContent = c ? (c.name || '') : t('exp_cat_title_new');
    document.getElementById('expCatArchiveBtn')?.classList.toggle('hidden', !c || !!c.archived_at);
    document.getElementById('expCatRestoreBtn')?.classList.toggle('hidden', !c || !c.archived_at);
    _expCatDirty = false;
    openAppPage('docs2ExpCatCardPage');
}

async function expCatSave() {
    const name = _expV('expCatName');
    if (!name) { showInfo(t('exp_cat_name_required')); document.getElementById('expCatName')?.focus(); return; }
    const low = name.toLowerCase();
    const same = _expCats.filter(c => c.id !== _expCatId && String(c.name || '').trim().toLowerCase() === low);
    const activeDup = same.find(c => !c.archived_at);
    if (activeDup) { showInfo(t('exp_cat_dup').replace('{name}', activeDup.name)); return; }
    if (_expCatId == null && same.length) { showInfo(t('exp_cat_dup_arch').replace('{name}', same[0].name)); return; }
    const flags = _expModeFlags(_expCatModeVal);
    showLoading();
    try {
        if (_expCatId == null) {
            const maxSort = _expCats.reduce((m, c) => Math.max(m, c.sort_order || 0), 0);
            const { data, error } = await db.from('expense_categories').insert({ org_id: currentOrgId, name, ...flags, sort_order: maxSort + 10 }).select().single();
            if (error) throw error;
            _expCats.push(data);
        } else {
            await updateChecked(db.from('expense_categories').update({ name, ...flags }).eq('id', _expCatId).eq('org_id', currentOrgId));
            const cur = _expCats.find(x => x.id === _expCatId);
            if (cur) Object.assign(cur, { name, ...flags });
        }
        _expCatDirty = false;
        showAutosaveToast();
        await closeAppPage(true);
        expRenderCatList();
        expRenderHome();
    } catch (e) { showDbError(e, t('error_save_check_connection')); }
    finally { hideLoading(); }
}

async function _expCatSetArchived(archived) {
    const c = _expCats.find(x => x.id === _expCatId);
    if (!c) return;
    if (archived) {
        if (!(await showConfirm(t('exp_cat_archive_ask').replace('{name}', c.name)))) return;
    } else {
        const low = String(c.name || '').trim().toLowerCase();
        const clash = _expCats.find(x => x.id !== c.id && !x.archived_at && String(x.name || '').trim().toLowerCase() === low);
        if (clash) { showInfo(t('exp_cat_restore_dup').replace('{name}', clash.name)); return; }
    }
    const stamp = archived ? new Date().toISOString() : null;
    showLoading();
    try {
        await updateChecked(db.from('expense_categories').update({ archived_at: stamp }).eq('id', c.id).eq('org_id', currentOrgId));
        c.archived_at = stamp;
        _expCatDirty = false;
        await closeAppPage(true);
        expRenderCatList();
        expRenderHome();
    } catch (e) { showDbError(e, t('exp_sup_archive_error')); }
    finally { hideLoading(); }
}
function expCatArchive() { return _expCatSetArchived(true); }
function expCatRestore() { return _expCatSetArchived(false); }

const _expCatLeave = async () => {
    if (!_expCatDirty) return true;
    return !!(await showConfirm(t('exp_sup_discard')));
};
_expCatLeave.needed = () => _expCatDirty;
(window._appPageCanLeave = window._appPageCanLeave || {}).docs2ExpCatCardPage = _expCatLeave;
(window._appPageOnShow = window._appPageOnShow || {}).docs2ExpCatPage = () => expRenderCatList();
