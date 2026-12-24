// Xuất Excel: sheet Tổng hợp dùng công thức nối tới các sheet chi tiết, sửa chi tiết là tổng tự đổi.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./recon.js'));
  else root.CongNoExport = factory(root.CongNoRecon);
})(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';
  const F = { name: 'Arial', sz: 10 }, NUM = '#,##0;-#,##0;0', LINE = { style: 'thin', color: { rgb: 'D0D0D0' } }, BD = { top: LINE, bottom: LINE, left: LINE, right: LINE };

  function build(XLSX, results, month, ctx) {
    const wb = XLSX.utils.book_new(), shops = results.flatMap(e => e.shops), label = s => `${R.PLAT[s.platform]} | ${s.name} | ${s.code}`;
    // f: công thức, v: giá trị sẵn có để mở ở đâu cũng thấy số
    const fx = (f, v) => ({ f, v });
    function add(name, title, head, rows, widths, opt) {
      opt = opt || {}; const ws = {}, put = (r, c, v, s) => {
        const cell = v && v.f ? { t: 'n', f: v.f, v: v.v || 0 } : typeof v === 'number' ? { t: 'n', v } : { t: 's', v: v == null ? '' : String(v) };
        if (cell.t === 'n') cell.z = NUM; cell.s = s; ws[XLSX.utils.encode_cell({ r, c })] = cell;
      };
      put(0, 0, title, { font: { ...F, sz: 13, bold: true } });
      head.forEach((h, c) => put(2, c, h, { font: { ...F, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1F4E78' } }, border: BD, alignment: { wrapText: true, vertical: 'center', horizontal: 'center' } }));
      rows.forEach((row, i) => row.forEach((v, c) => put(i + 3, c, v, { font: { ...F, color: { rgb: typeof v === 'number' ? '0000FF' : '000000' } }, border: BD, alignment: { vertical: 'top', wrapText: typeof v === 'string' }, ...(opt.hl && opt.hl(row, c) ? { fill: { fgColor: { rgb: 'FFF2CC' } } } : {}) })));
      const last = Math.max(rows.length + 3, 4);
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: last - 1, c: head.length - 1 } });
      ws['!cols'] = widths.map(wch => ({ wch })); ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: last - 1, c: head.length - 1 } }) };
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    const bal = shops.flatMap(s => s.balance.filter(b => !b.optional || b.on).map(b => [label(s), b.acc, b.code, b.name, b.v, b.src]));
    const unp = shops.flatMap(s => s.unpaid.map(u => [label(s), u.oid, u.v || '', R.viDay(u.created), R.viDay(u.settle), u.amt, u.why]));
    const cau = shops.flatMap(s => [...s.causes.map(c => [label(s), c.type, c.t, c.amt]), ...(s.rest ? [[label(s), 'Phần còn lại', 'Có từ trước tháng này hoặc chưa rõ nguyên nhân', s.rest]] : [])]);
    const ord = shops.flatMap(s => s.rows.map(o => [label(s), o.oid, o.v, R.viDay(o.created), R.viDay(o.settle), o.gross, o.booked, o.dif, o.refund, o.fee, o.paid, o.note]));
    const rng = (n, col, len) => `'${n}'!$${col}$4:$${col}$${Math.max(len + 3, 4)}`;
    const tot = shops.map((s, i) => {
      const r = i + 4, nt = ctx.notes[s.code + '|' + month] || {}, has = s.wallet != null;
      return [R.PLAT[s.platform], label(s), s.entity, has ? s.wallet : '',
        fx(`SUMIFS(${rng('Đơn chưa trả', 'F', unp.length)},${rng('Đơn chưa trả', 'A', unp.length)},B${r})`, s.unpaidSum),
        fx(`SUMIFS(${rng('Số dư sổ', 'E', bal.length)},${rng('Số dư sổ', 'A', bal.length)},B${r})`, s.ledgerBal),
        has ? fx(`D${r}+E${r}-F${r}`, s.diff) : 'Thiếu số dư ví',
        has ? fx(`SUMIFS(${rng('Nguyên nhân', 'D', cau.length)},${rng('Nguyên nhân', 'A', cau.length)},B${r},${rng('Nguyên nhân', 'B', cau.length)},"<>Phần còn lại")`, s.diff - s.rest) : '',
        has ? fx(`G${r}-H${r}`, s.rest) : '', nt.ok ? 'Đã xem' : 'Chưa xem', nt.t || ''];
    });
    const [y, m] = month.split('-');
    add('Tổng hợp', `Đối chiếu công nợ sàn tháng ${m}/${y} (VND). Lệch = Số dư ví + Đơn chưa trả − Số dư sổ`, ['Sàn', 'Shop', 'Pháp nhân', 'Số dư ví cuối tháng', 'Đã ghi sổ, sàn chưa trả', 'Số dư trên sổ', 'Lệch', 'Đã tìm ra nguyên nhân trong tháng', 'Phần còn lại', 'Tình trạng', 'Ghi chú của kế toán'], tot, [9, 52, 16, 18, 18, 18, 16, 20, 16, 11, 46], { hl: (r, c) => c === 6 });
    add('Số dư sổ', 'Các khoản tạo nên số dư trên sổ của từng shop', ['Shop', 'Tài khoản', 'Mã đối tượng', 'Tên đối tượng', 'Số tiền (nợ +, có −)', 'Lấy từ'], bal, [52, 10, 30, 42, 18, 46]);
    add('Nguyên nhân', 'Các khoản làm lệch', ['Shop', 'Loại', 'Chi tiết', 'Số tiền'], cau, [52, 36, 80, 16]);
    add('Đơn chưa trả', 'Đơn đã ghi sổ mà cuối tháng tiền chưa về ví', ['Shop', 'Mã đơn', 'Chứng từ', 'Ngày đặt / ghi sổ', 'Ngày sàn trả', 'Số tiền', 'Ghi chú'], unp, [52, 22, 14, 14, 14, 15, 48]);
    add('Đơn trong tháng', 'Đơn sàn quyết toán trong tháng so với sổ', ['Shop', 'Mã đơn', 'Chứng từ', 'Ngày đặt', 'Ngày quyết toán', 'Tiền hàng theo sàn', 'Ghi sổ', 'Lệch', 'Hoàn tiền', 'Phí sàn', 'Thực trả', 'Ghi chú'], ord, [52, 22, 14, 12, 14, 16, 15, 13, 14, 14, 15, 42], { hl: (r, c) => c === 7 && !!r[7] });
    const warn = [...results.flatMap(e => [...e.notes.map(n => [e.name, n.t]), ...e.unassigned.map(u => [e.name, `Chưa gán shop: ${u.name} (${u.code}), ${R.fmt(u.v)}. Khoản này CHƯA được tính.`])]), ...shops.flatMap(s => s.notes.map(n => [label(s), n.t]))];
    add('Cần xem lại', 'Những chỗ tool chưa chắc, kế toán cần xem', ['Shop / pháp nhân', 'Nội dung'], warn, [52, 120]);
    return wb;
  }
  return { build };
});
