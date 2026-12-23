// ==================== ПРОСМОТР И ПЕЧАТЬ (Программа-34, v1094–v1095) ====================
// ОДИН экран на всю программу: страницы документа + «Печать», «Отправить», «Сохранить».
//   openPdfPreview(pdf, filename)          — pdf это документ jsPDF (отчёты и наши документы)
//   openFilesPreview([{blob,name,mime}])   — готовые файлы: фото и PDF (приложения к расходу)
// Страницы PDF рисует PDF.js (подгружается при первом открытии), на печать уходят те же картинки.
// Зависит от: helpers.js (pdfSaveOrShare, showLoading, hideLoading, showInfo, paperForCountry).

const PV_PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/';
let _pvLib = null;
let _pv = null; // { items: [{blob,name,mime}], urls: [], opts }

async function _pvLoadLib() {
    if (_pvLib) return _pvLib;
    const lib = await import(PV_PDFJS + 'legacy/build/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PV_PDFJS + 'legacy/build/pdf.worker.min.mjs';
    _pvLib = lib;
    return lib;
}

// Все страницы PDF в картинки (~190 точек на дюйм — для принтера хватает)
async function _pvRenderPdf(blob) {
    const lib = await _pvLoadLib();
    // cMaps, шрифты и wasm нужны чужим PDF (сканы, счета поставщиков)
    const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()),
        cMapUrl: PV_PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PV_PDFJS + 'standard_fonts/', wasmUrl: PV_PDFJS + 'wasm/' });
    const pages = [];
    try {
        const doc = await task.promise;
        for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const size = page.getViewport({ scale: 1 });
            // не крупнее ~2200 точек по длинной стороне: сканы бывают огромными, память телефона не резиновая
            const vp = page.getViewport({ scale: Math.min(2.6, 2200 / Math.max(size.width, size.height)) });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
            await page.render({ canvas, viewport: vp, intent: 'print' }).promise;
            pages.push({ src: canvas.toDataURL('image/png'), w: size.width, h: size.height });
            canvas.width = canvas.height = 0; // освобождаем память телефона
        }
    } finally { task.destroy(); }
    return pages;
}

// Фото печатается на листе бумаги пекарни целиком, без обрезки
function _pvPaper() {
    let p = 'a4';
    try { if (typeof paperForCountry === 'function') p = paperForCountry(orgCountryCode()); } catch (e) { p = 'a4'; }
    return String(p).toLowerCase() === 'letter' ? { w: 612, h: 792 } : { w: 595, h: 842 };
}

async function _pvPages(items, urls) {
    const pages = [];
    for (const it of items) {
        if (it.mime === 'application/pdf') { pages.push(...await _pvRenderPdf(it.blob)); continue; }
        const src = URL.createObjectURL(it.blob); urls.push(src);
        pages.push({ src, ..._pvPaper(), img: true });
    }
    return pages;
}

function _pvIcon(d) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; }

function _pvBuild(pages) {
    let el = document.getElementById('pdfPreview');
    if (!el) { el = document.createElement('div'); el.id = 'pdfPreview'; document.body.appendChild(el); }
    let st = document.getElementById('pvPageStyle');
    if (!st) { st = document.createElement('style'); st.id = 'pvPageStyle'; document.head.appendChild(st); }
    // Размер бумаги при печати = размер страницы самого PDF (A4 или Letter)
    st.textContent = `@page { size: ${pages[0].w}pt ${pages[0].h}pt; margin: 0; }`;
    const total = pages.length;
    const o = _pv.opts;
    // Кнопки внизу: у черновика (o.noActions) их нет, «Отправить» можно убрать (o.onSend === null)
    const sendBtn = o.onSend === null ? '' : `
                <button type="button" class="pv-sec" onclick="pvShare()">${_pvIcon('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>')}<span>${t('pv_send')}</span></button>`;
    const actions = o.noActions ? '' : `
            <button type="button" class="pv-main" onclick="pvPrint()">${_pvIcon('<path d="M6 9V3h12v6M6 17H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>')}<span>${t('pv_print')}</span></button>
            <div class="pv-two">${sendBtn}
                <button type="button" class="pv-sec" onclick="pvDownload()">${_pvIcon('<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>')}<span>${t('pv_save')}</span></button>
            </div>`;
    const bar = actions + (o.barExtra || '');
    el.innerHTML = `
        <div class="pv-top">
            <button type="button" class="pill-btn" onclick="pvClose()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg><span>${t('common_back')}</span></button>
            <b>${t('pv_title')}</b>${o.rebuild ? `
            <button type="button" class="lang-pick-btn pv-lang" onclick="pvOpenLangPicker()" title="${t('rp_pdf_lang')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path stroke-linecap="round" d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg><span>${_pvLang().toUpperCase()}</span></button>` : ''}
        </div>
        <div class="pv-area">${o.banner || ''}${pages.map((p, i) => `
            <img class="pv-page${p.img ? ' pv-img' : ''}" src="${p.src}" alt="" onclick="this.classList.toggle('zoom')">
            <div class="pv-num">${t('pv_page').replace('{n}', String(i + 1)).replace('{m}', String(total))}</div>`).join('')}${o.below ? `<div class="pv-below">${o.below}</div>` : ''}
        </div>${bar ? `
        <div class="pv-bar">${bar}
        </div>` : ''}`;
    document.body.classList.add('pv-open');
}

async function _pvOpen(items, opts) {
    showLoading(t('customers_pdf_generating'));
    const urls = [];
    let pages = null;
    try { pages = await _pvPages(items, urls); }
    catch (e) { console.error('Просмотр:', e); }
    hideLoading();
    if (!pages || !pages.length) { urls.forEach(u => URL.revokeObjectURL(u)); return false; }
    pvDiscard();
    _pv = { items, urls, opts: opts || {} };
    _pvBuild(pages);
    return true;
}
// Если PDF.js не загрузился, отчёт отдаётся по-старому (pdfSaveOrShare)
// opts.rebuild — как собрать тот же документ заново после смены языка (тогда в окне появляется кнопка языка)
// opts для наших документов (счёт, накладная, v1102): lang()/setLang(l) — язык самого документа;
// onSend — свой путь «Отправить» (null — без кнопки); noActions — черновик; onClose — «Назад»;
// banner, below, barExtra — HTML над страницами, под страницами и под кнопками.
async function openPdfPreview(pdf, filename, opts) {
    const ok = await _pvOpen([{ blob: pdf.output('blob'), name: filename, mime: 'application/pdf' }], opts);
    if (!ok) await pdfSaveOrShare(pdf, filename);
}
function openFilesPreview(files, opts) { return _pvOpen(files, opts); }

// ---------- Язык документа (v1096): выбирается внутри окна, общий с отчётом по счетам (ключ rp_pdf_lang) ----------
function _pvLang() { if (_pv && _pv.opts.lang) return _pv.opts.lang(); try { return (typeof _rpPdfLang === 'function') ? _rpPdfLang() : 'en'; } catch (e) { return 'en'; } }
function pvOpenLangPicker() {
    const list = document.getElementById('langPickerList'), modal = document.getElementById('langPickerModal');
    if (!list || !modal) return;
    const cur = _pvLang();
    list.innerHTML = AVAILABLE_LANGS.map(code => {
        const meta = LANG_META[code], selected = code === cur;
        const draftBadge = meta.draft ? `<span class="lang-draft-badge">${t('lang_draft_badge')}</span>` : '';
        return `<div class="lang-list-item${selected ? ' selected' : ''}" onclick="pvSetLang('${code}')">
            <span>${meta.native} <span class="lang-native-hint">${meta.english}</span>${draftBadge}</span>
            ${selected ? '<svg class="lang-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5"/></svg>' : ''}
        </div>`;
    }).join('');
    modal.style.display = 'flex';
}
async function pvSetLang(l) {
    const m = document.getElementById('langPickerModal'); if (m) m.style.display = 'none';
    if (!_pv || !_pv.opts.rebuild || !AVAILABLE_LANGS.includes(l) || l === _pvLang()) return;
    if (_pv.opts.setLang) await _pv.opts.setLang(l);
    else { try { localStorage.setItem('rp_pdf_lang', l); } catch (e) { /* не критично */ } }
    await _pv.opts.rebuild();
}

// Кнопка, открывающая этот экран: одинаковая во всех разделах
function pvOpenBtnHtml(onclick, style) {
    return `<button type="button" class="d2btn pv-openbtn" style="${style || ''}" onclick="${onclick}">${_pvIcon('<path d="M6 9V3h12v6M6 17H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>')}<span>${t('pv_title')}</span></button>`;
}

function pvIsOpen() { return !!_pv; }
// pvClose — человек закрыл экран («Назад»); pvDiscard — убрать экран перед переходом дальше
function pvClose() {
    const onClose = _pv && _pv.opts.onClose;
    pvDiscard();
    if (onClose) onClose();
}
function pvDiscard() {
    if (_pv) _pv.urls.forEach(u => URL.revokeObjectURL(u));
    _pv = null;
    document.body.classList.remove('pv-open');
    const el = document.getElementById('pdfPreview'); if (el) el.remove();
    const st = document.getElementById('pvPageStyle'); if (st) st.remove();
}
function pvPrint() { if (_pv) window.print(); }

// «Отправить» — меню телефона. Закрыли меню — ничего не происходит. Меню нет (компьютер) — файлы сохраняются.
async function pvShare() {
    if (!_pv) return;
    if (_pv.opts.onSend) return _pv.opts.onSend();
    const files = _pv.items.map(it => new File([it.blob], it.name, { type: it.mime }));
    if (navigator.canShare && navigator.canShare({ files })) {
        try { await navigator.share({ files, title: files[0].name }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
    }
    await pvDownload();
}
async function pvDownload() {
    if (!_pv) return;
    const items = _pv.items;
    items.forEach(it => {
        const url = URL.createObjectURL(it.blob);
        const a = document.createElement('a');
        a.href = url; a.download = it.name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    await showInfo(`${t('common_done')}: ${t('backup_file_saved_prefix')} «${items.map(i => i.name).join('», «')}» ${t('backup_file_saved_suffix')}.`);
}
