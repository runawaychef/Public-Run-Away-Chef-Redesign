// ==================== ПРОСМОТР И ПЕЧАТЬ PDF (Программа-34, v1094) ====================
// ОДИН экран на всю программу: страницы готового PDF + «Печать», «Отправить», «Сохранить».
// Использование: await openPdfPreview(pdf, filename)  — pdf это документ jsPDF.
// Страницы рисует PDF.js (подгружается при первом открытии), на печать уходят те же картинки.
// Если PDF.js не загрузился, файл отдаётся по-старому (pdfSaveOrShare).
// Зависит от: helpers.js (pdfSaveOrShare, showLoading, hideLoading, showInfo).

const PV_PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/';
let _pvLib = null;
let _pv = null; // { pdf, filename }

async function _pvLoadLib() {
    if (_pvLib) return _pvLib;
    const lib = await import(PV_PDFJS + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PV_PDFJS + 'pdf.worker.min.mjs';
    _pvLib = lib;
    return lib;
}

// Все страницы PDF в картинки (~190 точек на дюйм — для принтера хватает)
async function _pvRender(pdf) {
    const lib = await _pvLoadLib();
    const task = lib.getDocument({ data: new Uint8Array(pdf.output('arraybuffer')) });
    const doc = await task.promise;
    const pages = [];
    try {
        for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const vp = page.getViewport({ scale: 2.6 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
            await page.render({ canvas, viewport: vp, intent: 'print' }).promise;
            const size = page.getViewport({ scale: 1 });
            pages.push({ src: canvas.toDataURL('image/png'), w: size.width, h: size.height });
            canvas.width = canvas.height = 0; // освобождаем память телефона
        }
    } finally { task.destroy(); }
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
            <img class="pv-page" src="${p.src}" alt="" onclick="this.classList.toggle('zoom')">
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

async function openPdfPreview(pdf, filename) {
    showLoading(t('customers_pdf_generating'));
    let pages = null;
    try { pages = await _pvRender(pdf); }
    catch (e) { console.error('Просмотр PDF:', e); }
    hideLoading();
    if (!pages || !pages.length) { await pdfSaveOrShare(pdf, filename); return; }
    _pv = { pdf, filename };
    _pvBuild(pages);
}

// Кнопка, открывающая этот экран: одинаковая во всех разделах
function pvOpenBtnHtml(onclick, style) {
    return `<button type="button" class="d2btn pv-openbtn" style="${style || ''}" onclick="${onclick}">${_pvIcon('<path d="M6 9V3h12v6M6 17H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>')}<span>${t('pv_title')}</span></button>`;
}

function pvIsOpen() { return !!_pv; }
function pvClose() {
    _pv = null;
    document.body.classList.remove('pv-open');
    const el = document.getElementById('pdfPreview'); if (el) el.remove();
    const st = document.getElementById('pvPageStyle'); if (st) st.remove();
}
function pvPrint() { if (_pv) window.print(); }

// «Отправить» — меню телефона. Закрыли меню — ничего не происходит. Меню нет (компьютер) — файл сохраняется.
async function pvShare() {
    if (!_pv) return;
    const { pdf, filename } = _pv;
    const file = new File([pdf.output('blob')], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
    }
    await pvDownload();
}
async function pvDownload() {
    if (!_pv) return;
    const { pdf, filename } = _pv;
    pdf.save(filename);
    await showInfo(`${t('common_done')}: ${t('backup_file_saved_prefix')} «${filename}» ${t('backup_file_saved_suffix')}.`);
}
