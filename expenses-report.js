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
    const money = c => moneyWithSym(_erN(c), currentOrgCurrency || 'EUR');
    const receipt = row.doc_type === 'receipt';
    const rc = !!row.reverse_charge;
    let net = 0, vat = 0;
    lines.forEach(l => { net += _expC(l.net_amount); vat += _expC(l.vat_amount); });
    const total = rc ? net : net + vat;
    const taxed = recover && (!!vat || lines.some(l => l.rate != null));

    // Реквизиты пекарни — как в наших счетах; не загрузились — остаётся название
    let org = null;
    try {
        const { data, error } = await db.from('organizations').select('*').eq('id', currentOrgId).single();
        if (error) throw error;
        org = data;
    } catch (e) { console.error('Расходы: реквизиты пекарни не загрузились', e); }
    org = org || { name: typeof currentOrgName !== 'undefined' ? currentOrgName : '' };
    const personalLabel = tDoc(((countryCard(org.country) || {}).doc || {}).personalCodeKey || 'inv_personal_code', lang);
    const partyLines = p => [
        p.entity_type === 'individual'
            ? (p.personal_code ? `${personalLabel}: ${p.personal_code}` : '')
            : (p.reg_number ? `${tDoc('inv_reg_number', lang)}: ${p.reg_number}` : ''),
        p.vat_code ? `${vatCodeLabelDoc(org, lang)}: ${p.vat_code}` : '',
        p.address || '',
    ].filter(Boolean);
    const sup = row.supplier_id == null ? null : _expSuppliers.find(x => x.id === row.supplier_id);

    const pdf = await createPdfDoc(typeof orgCountryCode === 'function' ? orgCountryCode() : undefined, 'p');
    const pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight(), mx = 14;
    const font = (size, bold, color) => { pdf.setFontSize(size); pdf.setFont('Roboto', bold ? 'bold' : 'normal'); pdf.setTextColor(...color); };
    const right = (txt, yy) => pdf.text(txt, pageW - mx, yy, { align: 'right' });

    // Заголовок слева, номер и даты справа
    font(18, true, PDF_COLORS.textDark);
    pdf.text(L('exp_sheet_head'), mx, 20);
    font(9.5, false, PDF_COLORS.textGray);
    pdf.text(pdf.splitTextToSize(L('exp_sheet_sub'), 95), mx, 26);
    font(10, false, PDF_COLORS.textGray);
    right(`${tDoc('inv_number', lang)}: EXP-${number}`, 14);
    right(`${L(receipt ? 'exp_f_docdate_receipt' : 'exp_f_docdate')}: ${formatDateDMY(row.doc_date)}`, 19);
    if (row.purchase_date) right(`${L('exp_f_purchdate')}: ${formatDateDMY(row.purchase_date)}`, 24);

    // Продавец (контрагент) и покупатель (пекарня) — две колонки
    const colW = (pageW - mx * 2 - 10) / 2;
    const party = (label, name, list, x) => {
        font(9, true, PDF_COLORS.textGray); pdf.text(label, x, 38);
        font(11, true, PDF_COLORS.textDark);
        const nm = pdf.splitTextToSize(name || '\u2014', colW);
        pdf.text(nm, x, 43);
        font(9.5, false, PDF_COLORS.textGray);
        let ly = 43 + 5 * nm.length;
        list.forEach(line => { const sp = pdf.splitTextToSize(line, colW); pdf.text(sp, x, ly); ly += 4.5 * sp.length; });
        return ly;
    };
    let y = Math.max(
        party(tDoc('inv_seller', lang), sup ? sup.name : '', sup ? partyLines(sup) : [], mx),
        party(tDoc('inv_buyer', lang), org.legal_name || org.name || '', partyLines(org), mx + colW + 10));

    // Какой документ контрагента записан
    y += 5;
    font(9.5, false, PDF_COLORS.textGray);
    const ref = _erType({ ...row, lines }, L, recover)
        + (row.supplier_doc_number ? ' \u00b7 ' + L(receipt ? 'exp_f_docnum_receipt' : 'exp_f_docnum') + ': ' + row.supplier_doc_number : '')
        + (rc ? ' \u00b7 ' + L('exp_tag_reverse') : '');
    const refSplit = pdf.splitTextToSize(ref, pageW - mx * 2);
    pdf.text(refSplit, mx, y);
    y += 4.5 * refSplit.length + 2;

    // Таблица: по строке на ставку
    const cat = _erCatName(row.category_id, lang) || '\u2014';
    const pct = l => l.rate == null ? '\u2014' : Number(l.rate) + ' %';
    const head = taxed
        ? [L('exp_sheet_desc'), L('exp_f_net'), taxW + ' %', taxW, L('exp_rep_c_total')]
        : [L('exp_sheet_desc'), L('exp_rep_c_total')];
    const body = taxed
        ? lines.map(l => [cat, money(_expC(l.net_amount)), pct(l), money(_expC(l.vat_amount)), money(_expC(l.net_amount) + (rc ? 0 : _expC(l.vat_amount)))])
        : [[cat, money(total)]];
    pdf.autoTable({
        startY: y, margin: { top: 14, bottom: 14, left: mx, right: mx }, head: [head], body,
        headStyles: { ...PDF_TABLE_HEAD_STYLE, fontSize: 9 },
        styles: { fontSize: 9, cellPadding: 2.4, font: 'Roboto', textColor: PDF_COLORS.textDark },
        columnStyles: taxed ? { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } } : { 1: { halign: 'right' } },
        didParseCell: d => { if (d.section === 'head' && d.column.index) d.cell.styles.halign = 'right'; },
    });

    // Итоги справа
    y = pdf.lastAutoTable.finalY + 8;
    const need = n => { if (y + n > pageH - 14) { pdf.addPage(); y = 20; } };
    need(30);
    font(10, false, PDF_COLORS.textGray);
    if (taxed) {
        const rows = [[L('exp_f_net'), money(net)], [L('exp_rep_c_vat'), money(vat)]];
        if (row.vat_deduct) rows.push([L('exp_tag_deduct'), money(vat)]);
        rows.forEach(r => { right(`${r[0]}: ${r[1]}`, y); y += 5; });
        y += 2;
    }
    font(13, true, PDF_COLORS.textDark);
    right(`${L('exp_rep_c_total')}: ${money(total)}`, y);

    // Сумма прописью и заметка
    y += 10;
    const tail = [`${tDoc('inv_amount_in_words', lang)}: ${amountInWords(total / 100, currentOrgCurrency || 'EUR', lang)}`];
    if (row.note) tail.push(`${L('exp_sheet_note')}: ${row.note}`);
    font(9, false, PDF_COLORS.textGray);
    tail.forEach(txt => {
        const sp = pdf.splitTextToSize(txt, pageW - mx * 2);
        need(4.5 * sp.length);
        pdf.text(sp, mx, y);
        y += 4.5 * sp.length + 2;
    });
    return pdf;
}
function expSheetFileName(number) {
    const nm = String(typeof currentOrgName !== 'undefined' ? currentOrgName : '').trim();
    return ((nm ? nm + ' - ' : '') + 'EXP-' + number).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() + '.pdf';
}
