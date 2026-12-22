// ==================== ПРОСМОТР И ПЕЧАТЬ (Программа-34, v1094–v1095) ====================
// ОДИН экран на всю программу: страницы документа + «Печать», «Отправить», «Сохранить».
//   openPdfPreview(pdf, filename)          — pdf это документ jsPDF (отчёты и наши документы)
//   openFilesPreview([{blob,name,mime}])   — готовые файлы: фото и PDF (приложения к расходу)
// Страницы PDF рисует PDF.js (подгружается при первом открытии), на печать уходят те же картинки.
// Зависит от: helpers.js (pdfSaveOrShare, showLoading, hideLoading, showInfo, paperForCountry).

const PV_PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/';
let _pvLib = null;
let _pv = null; // { items: [{blob,name,mime}], urls: [] }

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
    el.innerHTML = `
        <div class="pv-top">
            <button type="button" class="pill-btn" onclick="pvClose()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg><span>${t('common_back')}</span></button>
            <b>${t('pv_title')}</b>
        </div>
        <div class="pv-area">${pages.map((p, i) => `
            <img class="pv-page${p.img ? ' pv-img' : ''}" src="${p.src}" alt="" onclick="this.classList.toggle('zoom')">
            <div class="pv-num">${t('pv_page').replace('{n}', String(i + 1)).replace('{m}', String(total))}</div>`).join('')}
        </div>
        <div class="pv-bar">
            <button type="button" class="pv-main" onclick="pvPrint()">${_pvIcon('<path d="M6 9V3h12v6M6 17H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>')}<span>${t('pv_print')}</span></button>
            <div class="pv-two">
                <button type="button" class="pv-sec" onclick="pvShare()">${_pvIcon('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>')}<span>${t('pv_send')}</span></button>
                <button type="button" class="pv-sec" onclick="pvDownload()">${_pvIcon('<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>')}<span>${t('pv_save')}</span></button>
            </div>
        </div>`;
    document.body.classList.add('pv-open');
}

async function _pvOpen(items) {
    showLoading(t('customers_pdf_generating'));
    const urls = [];
    let pages = null;
    try { pages = await _pvPages(items, urls); }
    catch (e) { console.error('Просмотр:', e); }
    hideLoading();
    if (!pages || !pages.length) { urls.forEach(u => URL.revokeObjectURL(u)); return false; }
    if (_pv) pvClose();
    _pv = { items, urls };
    _pvBuild(pages);
    return true;
}
// Если PDF.js не загрузился, отчёт отдаётся по-старому (pdfSaveOrShare)
async function openPdfPreview(pdf, filename) {
    const ok = await _pvOpen([{ blob: pdf.output('blob'), name: filename, mime: 'application/pdf' }]);
    if (!ok) await pdfSaveOrShare(pdf, filename);
}
function openFilesPreview(files) { return _pvOpen(files); }

// Кнопка, открывающая этот экран: одинаковая во всех разделах
function pvOpenBtnHtml(onclick, style) {
    return `<button type="button" class="d2btn pv-openbtn" style="${style || ''}" onclick="${onclick}">${_pvIcon('<path d="M6 9V3h12v6M6 17H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>')}<span>${t('pv_title')}</span></button>`;
}

function pvIsOpen() { return !!_pv; }
function pvClose() {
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
