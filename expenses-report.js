// ==================== «РАСХОДЫ» — PDF-отчёт по расходам (Программа-33, v1091) ====================
// Кнопка «Отчёт PDF» в списке расходов: берёт период и фильтры (категория, контрагент) списка; архивные расходы не входят.
// Таблица по датам: дата + наш номер EXP · контрагент + номер документа и тип · без налога · налог · всего · к вычету; итоговая строка.
// Под таблицей справочно: по категориям и блок налога (только у пекарен с возвратом налога). Категории — не колонка таблицы.
// Язык PDF — общий с отчётом по счетам (ключ rp_pdf_lang, выбор — кнопка рядом). Книжная страница A4 (Letter для США и Канады), шапка таблицы на каждой странице.
// Зависит от: expenses-form.js (_expItems, expTotalsCalc, expTaxMode, _expPeriod…), docreport.js (_rpPdfLang), helpers.js (createPdfDoc), pdf-preview.js (openPdfPreview), send-document.js (tLang).

function _erN(c) { return ((c || 0) / 100).toFixed(2); }
function _erLang() { try { return (typeof _rpPdfLang === 'function') ? _rpPdfLang() : 'en'; } catch (e) { return 'en'; } }

// Стандартные категории на языке документа; свои и переименованные остаются как записаны
function _erCatName(id, lang) {
    const c = _expCats.find(x => x.id === id);
    if (!c) return '';
    const key = c.system_key ? 'exp_cat_s_' + c.system_key : '';
    const std = key && typeof I18N !== 'undefined' && Object.values(I18N).some(d => d && d[key] === c.name);
    return std ? tLang(key, lang) : c.name;
}
function _erTaxWord(lang) {
    try { return countryTaxKind(orgCountryCode()) === 'gst' ? 'GST/HST' : tLang('exp_vat_word', lang); } catch (e) { return tLang('exp_vat_word', lang); }
}
// Тип документа на языке отчёта
function _erType(it, L, recover) {
    if (it.doc_type === 'receipt') return L('exp_type_receipt');
    if (!recover) return L('exp_type_invoice');
    const plain = !it.reverse_charge && (it.lines || []).length > 0 && (it.lines || []).every(l => l.rate == null && _expC(l.vat_amount) === 0);
    return plain ? L('exp_kind_novat') : L('exp_type_invoice_vat');
}

// Название периода на языке отчёта
function _erPeriodText(lang) {
    const ym = (typeof _expMonth !== 'undefined' && _expMonth) || _expCurMonth();
    if (_expPeriod === 'range') {
        const r = expBoundsFor('range');
        return formatDateDMY(r.from) + ' \u2013 ' + formatDateDMY(_expPrevDay(r.to));
    }
    if (_expPeriod === 'year') return ym.slice(0, 4);
    if (_expPeriod === 'quarter') return tLang('rp_quarter', lang).replace('{q}', String(Math.floor((+ym.slice(5, 7) - 1) / 3) + 1)).replace('{y}', ym.slice(0, 4));
    let nm;
    try { nm = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleDateString(lang, { month: 'long', timeZone: 'UTC' }); } catch (e) { nm = ym.slice(5, 7); }
    return nm + ' ' + ym.slice(0, 4);
}
function _erFileName(lang) {
    let base = tLang('exp_rep_file', lang).replace('{p}', _erPeriodText(lang));
    const nm = String(typeof currentOrgName !== 'undefined' ? currentOrgName : '').trim();
    if (nm) base = nm + ' - ' + base;
    return base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
}

// Строки таблицы: считаем так же, как плитки «Итоги» (оплачено, налог к вычету), чтобы цифры совпадали
function _erRows(items, lang, recover, taxW) {
    const L = k => tLang(k, lang).split('{tax}').join(taxW);
    const rows = [];
    let any = false;
    items.slice().sort((a, b) => (a.doc_date < b.doc_date ? -1 : a.doc_date > b.doc_date ? 1 : a.id - b.id)).forEach(it => {
        let net = 0, vat = 0;
        (it.lines || []).forEach(l => { net += _expC(l.net_amount); vat += _expC(l.vat_amount); });
        const rc = !!it.reverse_charge, ded = !!it.vat_deduct;
        const paid = rc ? net : net + vat;
        const dedC = ded ? vat : 0;
        let type = _erType(it, L, recover);
        if (rc) type += ' \u00b7 ' + L('exp_tag_reverse');
        const sup = it.supplier_id == null ? '\u2014' : (_expSupName(it.supplier_id) || '\u2014');
        const second = [it.supplier_doc_number, type].filter(x => x).join(' \u00b7 ');
        if (rc && vat) any = true;
        rows.push({
            c0: formatDateDMY(it.doc_date) + '\nEXP-' + it.internal_number,
            c1: sup + '\n' + second,
            net, vat, paid, ded: dedC, rc,
        });
    });
    return { rows, anyRc: any };
}

async function expRepPdf() {
    if (!expAllowed() || _expShowArch || !_expListLoaded || _expListErr) return;
    if (!_expItems.length) { showInfo(t('exp_rep_empty')); return; }
    const lang = _erLang();
    let loading = true;
    showLoading();
    try {
        if (typeof currentLang !== 'undefined' && lang !== currentLang && typeof ensureLangLoaded === 'function') await ensureLangLoaded(lang);
        const recover = expTaxMode() === 'recover';
        const taxW = _erTaxWord(lang);
        const L = k => tLang(k, lang).split('{tax}').join(taxW);
        const items = _expItems.slice();
        const calc = expTotalsCalc(items);
        const { rows, anyRc } = _erRows(items, lang, recover, taxW);

        const pdf = await createPdfDoc(typeof orgCountryCode === 'function' ? orgCountryCode() : undefined, 'p');
        const pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight(), mx = 12;
        const cur = (typeof CURRENCY_SYMBOLS !== 'undefined' && CURRENCY_SYMBOLS[currentOrgCurrency]) || currentOrgCurrency || '';

        pdf.setFont('Roboto', 'bold'); pdf.setFontSize(16); pdf.setTextColor(...PDF_COLORS.textDark);
        pdf.text(String(typeof currentOrgName !== 'undefined' ? currentOrgName : ''), mx, 15);
        pdf.setFontSize(13);
        pdf.text(L('exp_rep_title'), mx, 23);
        pdf.setFont('Roboto', 'normal'); pdf.setFontSize(9.5); pdf.setTextColor(...PDF_COLORS.textGray);
        const flt = [];
        if (_expFilterCat) flt.push(L('exp_f_category') + ': ' + (_erCatName(_expFilterCat, lang) || '\u2014'));
        if (_expFilterSup) flt.push(L('exp_f_supplier') + ': ' + (_expSupName(_expFilterSup) || '\u2014'));
        pdf.text(`${L('rp_pdf_period')}: ${_erPeriodText(lang)}${flt.length ? '  \u00b7  ' + flt.join(', ') : ''}`, mx, 29);
        pdf.text(`${L('rp_pdf_created')}: ${formatDateDMY(getLocalDateStr(0))}`, pageW - mx, 15, { align: 'right' });
        pdf.text(L('exp_rep_count').replace('{n}', String(items.length)), pageW - mx, 21, { align: 'right' });
        pdf.text(`${L('rp_pdf_cur')}: ${cur}`, pageW - mx, 27, { align: 'right' });

        let tNet = 0, tVat = 0, tPaid = 0, tDed = 0;
        rows.forEach(r => { tNet += r.net; tVat += r.vat; tPaid += r.paid; tDed += r.ded; });
        const head = recover
            ? [[L('exp_rep_c_date'), L('exp_rep_c_sup'), L('exp_rep_c_net'), L('exp_rep_c_vat'), L('exp_rep_c_total'), L('exp_rep_c_ded')]]
            : [[L('exp_rep_c_date'), L('exp_rep_c_sup'), L('exp_rep_c_total')]];
        const body = rows.map(r => recover
            ? [r.c0, r.c1, _erN(r.net), _erN(r.vat) + (r.rc && r.vat ? '*' : ''), _erN(r.paid), _erN(r.ded)]
            : [r.c0, r.c1, _erN(r.paid)]);
        const foot = recover
            ? [[L('rp_sum'), '', _erN(tNet), _erN(tVat), _erN(tPaid), _erN(tDed)]]
            : [[L('rp_sum'), '', _erN(tPaid)]];
        const colStyles = recover
            ? { 0: { cellWidth: 27 }, 2: { cellWidth: 22, halign: 'right' }, 3: { cellWidth: 19, halign: 'right' }, 4: { cellWidth: 22, halign: 'right' }, 5: { cellWidth: 20, halign: 'right' } }
            : { 0: { cellWidth: 30 }, 2: { cellWidth: 32, halign: 'right' } };
        const rightCols = recover ? [2, 3, 4, 5] : [2];
        const headStyles = { ...PDF_TABLE_HEAD_STYLE, fontSize: 8.5 };
        const hd = head.map(h => h.map((c, i) => ({ content: c, styles: { halign: rightCols.includes(i) ? 'right' : 'left' } })));
        const ft = foot.map(h => h.map((c, i) => ({ content: c, styles: { halign: rightCols.includes(i) ? 'right' : 'left' } })));
        const tblStyle = { fontSize: 8.5, cellPadding: 1.8, font: 'Roboto', textColor: PDF_COLORS.textDark, lineColor: [225, 220, 205], lineWidth: 0.1 };
        pdf.autoTable({
            startY: 34, margin: { top: 14, bottom: 14, left: mx, right: mx },
            head: hd, body, foot: ft, showHead: 'everyPage', showFoot: 'lastPage', rowPageBreak: 'avoid',
            headStyles, footStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 }, columnStyles: colStyles, styles: tblStyle,
        });
        let y = pdf.lastAutoTable.finalY;
        if (recover && anyRc) {
            pdf.setFont('Roboto', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...PDF_COLORS.textGray);
            pdf.text(L('exp_rep_rc_note'), mx, y + 5);
            y += 5;
        }

        // Справочно: по категориям, затем (если налог возвращается) блок налога — друг под другом на книжной странице
        const blockW = pageW - 2 * mx;
        const need = 22 + calc.cats.length * 6;
        y += 9;
        if (y > pageH - need - 14) { pdf.addPage(); y = 18; }
        pdf.setFont('Roboto', 'bold'); pdf.setFontSize(11); pdf.setTextColor(...PDF_COLORS.textDark);
        pdf.text(L('exp_rep_by_cat'), mx, y);
        pdf.autoTable({
            startY: y + 3, margin: { top: 14, bottom: 14, left: mx, right: mx }, tableWidth: blockW,
            head: [[L('exp_f_category'), { content: L('exp_rep_c_exp'), styles: { halign: 'right' } }]],
            body: calc.cats.map(x => [_erCatName(x.id, lang) || x.name, { content: _erN(x.c), styles: { halign: 'right' } }]),
            foot: [[L('rp_sum'), { content: _erN(calc.expC), styles: { halign: 'right' } }]], showFoot: 'lastPage',
            headStyles, footStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 }, styles: tblStyle,
        });
        if (recover) {
            const vrows = calc.rates.map(r => [L('exp_t_rate_row').replace('{r}', r.rate == null ? '\u2014' : String(r.rate)).replace('{n}', _erN(r.netC)), _erN(r.vatC)]);
            if (calc.rev.n) vrows.push([L('exp_t_reverse_row').replace('{n}', _erN(calc.rev.netC)), _erN(calc.rev.vatC)]);
            vrows.push([L('exp_tag_deduct'), _erN(calc.dedC)]);
            if (calc.noDedC) vrows.push([L('exp_t_nodeduct'), _erN(calc.noDedC)]);
            vrows.push([L('exp_t_paid'), _erN(calc.paidC)]);
            vrows.push([L('exp_t_total'), _erN(calc.expC)]);
            let y2 = pdf.lastAutoTable.finalY + 9;
            if (y2 > pageH - (22 + vrows.length * 6) - 14) { pdf.addPage(); y2 = 18; }
            pdf.setFont('Roboto', 'bold'); pdf.setFontSize(11); pdf.setTextColor(...PDF_COLORS.textDark);
            pdf.text(L('exp_rep_by_vat'), mx, y2);
            pdf.autoTable({
                startY: y2 + 3, margin: { top: 14, bottom: 14, left: mx, right: mx }, tableWidth: blockW,
                head: [[L('exp_rep_c_pos'), { content: L('exp_rep_c_vat'), styles: { halign: 'right' } }]],
                body: vrows.map(r => [r[0], { content: r[1], styles: { halign: 'right' } }]),
                headStyles, styles: tblStyle,
            });
        }

        const n = pdf.internal.getNumberOfPages();
        for (let i = 1; i <= n; i++) {
            pdf.setPage(i); pdf.setFont('Roboto', 'normal'); pdf.setFontSize(8); pdf.setTextColor(...PDF_COLORS.textGray);
            pdf.text(L('rp_pdf_page').replace('{n}', String(i)).replace('{m}', String(n)), pageW / 2, pageH - 6, { align: 'center' });
        }
        hideLoading(); loading = false;
        await openPdfPreview(pdf, _erFileName(lang), { rebuild: expRepPdf });   // v1094: сначала просмотр
    } catch (e) {
        console.error('Расходы: ошибка PDF', e);
        if (loading) { hideLoading(); loading = false; }
        showInfo(String((e && e.message) || t('error_save_check_connection')));
    } finally { if (loading) hideLoading(); }
}

// ---------- Лист одного расхода (v1096): первая страница «Просмотра» внутри расхода ----------
// row и lines — как их сохраняет форма (expFormCollect). Приложенные файлы контрагента идут следом без изменений.
async function expSheetPdf(row, lines, number, lang) {
    if (typeof currentLang !== 'undefined' && lang !== currentLang && typeof ensureLangLoaded === 'function') await ensureLangLoaded(lang);
    const recover = expTaxMode() === 'recover';
    const taxW = _erTaxWord(lang);
    const L = k => tLang(k, lang).split('{tax}').join(taxW).split('\n').join(' ');
    const cur = (typeof CURRENCY_SYMBOLS !== 'undefined' && CURRENCY_SYMBOLS[currentOrgCurrency]) || currentOrgCurrency || '';
    const money = c => _erN(c) + ' ' + cur;
    const receipt = row.doc_type === 'receipt';
    const rc = !!row.reverse_charge;
    let net = 0, vat = 0;
    lines.forEach(l => { net += _expC(l.net_amount); vat += _expC(l.vat_amount); });

    const body = [];
    const add = (k, v) => { if (v !== '' && v != null) body.push([k, String(v)]); };
    add(L('exp_sheet_type'), _erType({ ...row, lines }, L, recover) + (rc ? ' \u00b7 ' + L('exp_tag_reverse') : ''));
    add(L('exp_f_supplier'), row.supplier_id == null ? '' : _expSupName(row.supplier_id));
    add(L(receipt ? 'exp_f_docnum_receipt' : 'exp_f_docnum'), row.supplier_doc_number);
    add(L(receipt ? 'exp_f_docdate_receipt' : 'exp_f_docdate'), formatDateDMY(row.doc_date));
    add(L('exp_f_purchdate'), row.purchase_date ? formatDateDMY(row.purchase_date) : '');
    add(L('exp_f_category'), _erCatName(row.category_id, lang));
    if (recover && (vat || lines.some(l => l.rate != null))) {
        lines.forEach(l => {
            const rate = l.rate == null ? '' : ' ' + Number(l.rate) + ' %';
            add(L('exp_f_net') + (lines.length > 1 ? ',' + rate : ''), money(_expC(l.net_amount)));
            add(L('exp_rep_c_vat') + rate, money(_expC(l.vat_amount)));
        });
        if (row.vat_deduct) add(L('exp_tag_deduct'), money(vat));
    }
    add(L('exp_rep_c_total'), money(rc ? net : net + vat));
    add(L('exp_sheet_note'), row.note);

    const pdf = await createPdfDoc(typeof orgCountryCode === 'function' ? orgCountryCode() : undefined, 'p');
    const pageW = pdf.internal.pageSize.getWidth(), mx = 12;
    pdf.setFont('Roboto', 'bold'); pdf.setFontSize(16); pdf.setTextColor(...PDF_COLORS.textDark);
    pdf.text(String(typeof currentOrgName !== 'undefined' ? currentOrgName : ''), mx, 15);
    pdf.setFontSize(13);
    pdf.text(L('exp_sheet_title').replace('{n}', 'EXP-' + number), mx, 23);
    pdf.autoTable({
        startY: 30, margin: { top: 14, bottom: 14, left: mx, right: mx }, tableWidth: pageW - 2 * mx, body,
        styles: { fontSize: 10, cellPadding: 2.6, font: 'Roboto', textColor: PDF_COLORS.textDark, lineColor: [225, 220, 205], lineWidth: 0.1 },
        columnStyles: { 0: { cellWidth: 70, textColor: PDF_COLORS.textGray }, 1: { halign: 'right' } },
    });
    return pdf;
}
function expSheetFileName(number) {
    const nm = String(typeof currentOrgName !== 'undefined' ? currentOrgName : '').trim();
    return ((nm ? nm + ' - ' : '') + 'EXP-' + number).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
}
