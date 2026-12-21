// ==================== «РАСХОДЫ» — этап 1: поставщики (Программа-33, v1079) ====================
// Плитка «Расходы» (бывшая «Входящие») в разделе «Документы». Пока только id1 и id34, только владелец пекарни.
// Этап 1: главный экран «Расходы» → «Поставщики» (список, поиск, архив, карточка). Категории, форма расхода,
// итоги месяца и файлы — следующими шагами (см. claude/raskhody-karkas-decisions-2026-12-20.md).
// База: таблица suppliers (SQL-файл 01, 21.12.2026). Доступ в базе — только владелец (is_org_owner), удалять нельзя, только архив (archived_at).
// Поставщики грузятся при открытии раздела (не входят в loadAllData). Журнал действий пока не пишем.
// Зависит от: db, currentOrgId, currentOrgRole, hasPermission, _d2NewTiles (documents2.js), COUNTRY_OPTIONS, _localizedLabel (company.js),
//             openAppPage/closeAppPage (helpers.js), showLoading/hideLoading/showInfo/showConfirm/showDbError/updateChecked/showAutosaveToast,
//             escapeHtml, t.
// Откат: убрать три страницы docs2Exp* и script expenses.js из index.html, строку в sw.js, вернуть плитку в documents2.js.

let _expSuppliers = [];
let _expSupOrg = null;
let _expSupLoaded = false;
let _expSupLoadErr = false;
let _expSupArchive = false;
let _expSupQuery = '';
let _expSupId = null;          // открытая карточка: id поставщика или null (новый)
let _expSupType = 'company';
let _expSupDirty = false;

function _expEsc(s) { return escapeHtml(String(s == null ? '' : s)); }

// Раздел доступен: пилотные пекарни (id1, id34) + аккаунт владельца + текущий сотрудник с правом видеть себестоимость (владелец-сотрудник — всегда)
function expAllowed() {
    try {
        return !!(typeof _d2NewTiles === 'function' && _d2NewTiles()
            && typeof currentOrgRole !== 'undefined' && currentOrgRole === 'owner'
            && typeof hasPermission === 'function' && hasPermission('can_view_costs'));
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
    expRenderHome();
    openAppPage('docs2ExpPage');
    await expLoadSuppliers(true);
    expRenderHome();
}

function expRenderHome() {
    const box = document.getElementById('docs2ExpHome');
    if (!box) return;
    const n = _expSuppliers.filter(s => !s.archived_at).length;
    const sub = _expSupLoadErr ? t('exp_sup_load_error') : (_expSupLoaded ? t('exp_sup_count').replace('{n}', n) : '\u2026');
    box.innerHTML = `<div class="order-card" style="cursor:pointer;" onclick="openExpSuppliers()">
            <div class="order-card-body">
                <div class="oc-name">${_expEsc(t('exp_suppliers'))}</div>
                <div class="oc-meta" style="margin-top:3px;">${_expEsc(sub)}</div>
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
    const f = document.getElementById('expSupForeign');
    if (f) f.checked = !!(s && s.is_foreign);
    expSupSetType(s ? s.entity_type : 'company', true);
    const title = document.getElementById('expSupTitle');
    if (title) title.textContent = s ? (s.name || '') : t('exp_sup_title_new');
    document.getElementById('expSupArchiveBtn')?.classList.toggle('hidden', !s || !!s.archived_at);
    document.getElementById('expSupRestoreBtn')?.classList.toggle('hidden', !s || !s.archived_at);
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
    showLoading();
    try {
        if (_expSupId == null) {
            const { data, error } = await db.from('suppliers').insert({ org_id: currentOrgId, ...row }).select().single();
            if (error) throw error;
            _expSuppliers.push(data);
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
