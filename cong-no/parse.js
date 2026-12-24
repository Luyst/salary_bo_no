// Nhận dạng từng sheet theo tiêu đề cột (không theo tên file) và rút ra đúng phần cần để đối chiếu.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CongNoParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const fold = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

  // "1,234" "1.519.653" "-36,749.00" và số thật
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? Math.round(v) : 0;
    let s = String(v == null ? '' : v).replace(/[₫\s]/g, '');
    if (!s || !/\d/.test(s)) return 0;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^[+-]?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
    const x = Number(s);
    if (!isFinite(x)) return 0;
    return Math.round(neg ? -x : x);
  }

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31)
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';

  // Trả về 'YYYY-MM-DD'. Ngày dạng chữ mơ hồ (03/04/2026) hiểu là ngày/tháng.
  function day(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') {
      if (v < 20000 || v > 80000) return '';
      const t = new Date(Math.round((Math.floor(v) - 25569) * 864e5));
      return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (m) return +m[2] > 12 ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
    m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})/);
    if (m && MONTHS[m[2].toLowerCase()]) return iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    return '';
  }

  // Giữ thứ tự giao dịch trong ngày cho sổ ví
  function stamp(v) {
    if (typeof v === 'number') return day(v) + '#' + (v % 1).toFixed(6);
    const m = String(v || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    return day(v) + '#' + (m ? ((+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400).toFixed(6) : '0.000000');
  }

  const text = v => {
    if (v == null) return '';
    if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('fullwide', { useGrouping: false }) : String(v);
    return String(v).trim();
  };

  function platformOf(s) {
    const f = fold(s);
    if (/shopee|\bspx\b/.test(f)) return 'shopee';
    if (/lazada|recess/.test(f)) return 'lazada';
    if (/ti[kt]{1,2}ok|tokgistic|creator/.test(f)) return 'tiktok';
    return '';
  }

  const isOrderId = s => /^\d{6}[A-Z0-9]{8}$/.test(s) || /^\d{15}$/.test(s) || /^5\d{17}$/.test(s);

  // Excel chỉ giữ 15 chữ số, nên mã đơn TikTok 18 số có thể bị làm tròn phần cuối: so bằng 15 số đầu
  const orderKey = s => /^\d{18}$/.test(s) ? 'T' + s.slice(0, 15) : s;

  function findHeader(rows, need, max = 25) {
    for (let i = 0; i < Math.min(rows.length, max); i++) {
      const h = (rows[i] || []).map(fold);
      if (need.every(n => (Array.isArray(n) ? n : [n]).some(x => h.some(c => c === x)))) return { i, h };
    }
    return null;
  }
  const colOf = (h, ...names) => { for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; };
  const colLike = (h, re) => h.findIndex(c => re.test(c));
  const at = (r, i) => (i < 0 ? '' : r[i]);

  // Tên shop ghi trong tên sheet: "SuperHealth_ tien", "ShopeeSH_Đơn T6..." -> phần tên shop
  function shopHint(name) {
    let s = name.replace(/_?\s*(đơn|don)\s.*$/i, '').replace(/_\s*(tiền|tien)\s*$/i, '');
    s = s.replace(/^(shopee|tiktok|titkok|lazada)[_ -]?/i, '');
    return s.trim() || name.trim();
  }
  const entityHint = name => { const m = name.match(/_\s*([^_]+)$/); return m ? m[1].trim() : ''; };

  function monthOf(rows) {
    for (let i = 0; i < 4; i++) for (const c of rows[i] || []) {
      const m = fold(c).match(/thang (\d{1,2}) nam (\d{4})/) || fold(c).match(/den ngay \d{1,2}\/(\d{1,2})\/(\d{4})/);
      if (m) return `${m[2]}-${String(m[1]).padStart(2, '0')}`;
    }
    return '';
  }

  function parseLedger(name, rows) {
    const hd = findHeader(rows, ['ma doi tuong', 'ten doi tuong', 'so du cuoi ky']);
    if (!hd) return null;
    const h = hd.h, c0 = colOf(h, 'ma doi tuong'), n0 = colOf(h, 'ten doi tuong'), a0 = colLike(h, /^tk/);
    const d0 = colOf(h, 'so du dau ky'), p0 = colOf(h, 'phat sinh'), e0 = colOf(h, 'so du cuoi ky');
    const out = [];
    for (const r of rows.slice(hd.i + 1)) {
      const code = text(at(r, c0)), nm = text(at(r, n0));
      if (!code || !nm || /^tong cong/.test(fold(code))) continue;
      out.push({ code, name: nm, acc: text(at(r, a0)), open: num(at(r, d0)) - num(at(r, d0 + 1)),
        dr: num(at(r, p0)), cr: num(at(r, p0 + 1)), close: num(at(r, e0)) - num(at(r, e0 + 1)) });
    }
    return { kind: 'ledger', month: monthOf(rows), entity: /cong no/.test(fold(name)) ? entityHint(name) : '', rows: out };
  }

  function parseJournal(name, rows) {
    const hd = findHeader(rows, ['ngay hach toan', 'so chung tu', 'tai khoan', 'tk doi ung', 'ma doi tuong']);
    if (!hd) return null;
    const h = hd.h, c = n => colOf(h, n);
    const k = { d: c('ngay hach toan'), v: c('so chung tu'), inv: c('so hoa don'), g: c('dien giai chung'), t: c('dien giai'),
      a: c('tai khoan'), o: c('tk doi ung'), n: c('phat sinh no'), p: c('phat sinh co'), m: c('ma doi tuong'), q: c('ten doi tuong') };
    const idCols = [c('don dat hang'), c('ma dtthcp')].filter(i => i >= 0);
    // Mỗi (chứng từ, tài khoản, đối ứng nhóm, đối tượng) gộp một dòng cho nhẹ
    const map = new Map(), vOrder = {}; let min = '', max = '';
    for (const r of rows.slice(hd.i + 1)) {
      const d = day(at(r, k.d)); if (!d) continue;
      if (!min || d < min) min = d; if (d > max) max = d;
      const v = text(at(r, k.v));
      for (const i of idCols) { const id = text(at(r, i)); if (isOrderId(id)) vOrder[v] = id; }
      const acc = text(at(r, k.a)); if (!/^(131|331)/.test(acc)) continue;
      const code = text(at(r, k.m)), nm = text(at(r, k.q));
      if (!platformOf(code + ' ' + nm)) continue;
      const op = text(at(r, k.o)), desc = text(at(r, k.g)), inv = text(at(r, k.inv));
      const cls = /^(5|3331|156|632)/.test(op) ? 'rev' : /^11/.test(op) ? 'cash' : /^(131|331)/.test(op) ? 'net' : 'fee';
      const key = [d, v, acc, cls, code, inv, desc].join('|');
      const x = map.get(key) || { d, v, inv, desc, acc, cls, code, name: nm, dr: 0, cr: 0 };
      x.dr += num(at(r, k.n)); x.cr += num(at(r, k.p)); map.set(key, x);
    }
    return { kind: 'journal', entity: entityHint(name), min, max, lines: [...map.values()], vOrder };
  }

  function parseRegister(name, rows) {
    const hd = findHeader(rows, ['so don hang tu he thong khac', 'so chung tu', 'ngay hach toan']);
    if (!hd) return null;
    const h = hd.h, o = colOf(h, 'so don hang tu he thong khac'), v = colOf(h, 'so chung tu'), d = colOf(h, 'ngay hach toan'), a = colOf(h, 'tong tien thanh toan');
    const out = [];
    for (const r of rows.slice(hd.i + 1)) {
      const oid = text(at(r, o)), vc = text(at(r, v)); if (!oid || !vc) continue;
      out.push({ oid, v: vc, d: day(at(r, d)), amt: num(at(r, a)) });
    }
    return { kind: 'register', entity: entityHint(name), rows: out };
  }

  function parseShopeeOrders(name, rows) {
    const hd = findHeader(rows, [['ma don hang', 'order id'], ['ngay hoan thanh thanh toan', 'payout completed date'], ['gia san pham', 'product price']]);
    if (!hd) return null;
    const h = hd.h, c = (...n) => colOf(h, ...n);
    const kind = c('don hang / san pham', 'order / product', 'order / sku'), id = c('ma don hang', 'order id'), cd = c('ngay dat hang', 'order creation date');
    const dn = c('ngay hoan thanh thanh toan', 'payout completed date'), pd = c('tong tien da thanh toan', 'total released amount (₫)', 'total released amount'), pr = c('gia san pham', 'product price');
    const vou = h.map((x, i) => /^ma (uu dai|hoan xu)/.test(x) ? i : -1).filter(i => i >= 0);
    const rf = c('so tien hoan lai', 'refund amount');
    const g = new Map();
    for (const r of rows.slice(hd.i + 1)) {
      const oid = text(at(r, id)); if (!isOrderId(oid)) continue;
      if (kind >= 0 && !/^(order|don hang)$/.test(fold(at(r, kind)))) continue;
      const gross = num(at(r, pr)) + vou.reduce((s, i) => s + num(at(r, i)), 0), paid = num(at(r, pd)), refund = num(at(r, rf));
      const rev = gross + refund, settle = day(at(r, dn));
      const x = { oid, created: day(at(r, cd)), settle, pay: settle, rev, gross, refund, paid, fee: rev - paid };
      g.set(oid + '|' + settle + '|' + paid, x);
    }
    return { kind: 'orders', platform: 'shopee', shop: shopHint(name), rows: [...g.values()] };
  }

  function parseTiktokOrders(name, rows) {
    const hd = findHeader(rows, ['id don hang/dieu chinh', 'loai giao dich', 'thoi gian quyet toan don hang', 'tong so tien quyet toan']);
    if (!hd) return null;
    const h = hd.h, c = n => colOf(h, n);
    const id = c('id don hang/dieu chinh'), rel = c('id don hang lien quan'), cd = c('thoi gian tao don hang'), sd = c('thoi gian quyet toan don hang'), pd = c('tong so tien quyet toan'), rv = c('tong doanh thu'), cm = c('hoa hong lien ket');
    const out = [];
    for (const r of rows.slice(hd.i + 1)) {
      let oid = text(at(r, id)); if (!/^\d{15,}$/.test(oid)) continue;
      const rl = text(at(r, rel)); if (isOrderId(rl)) oid = rl;
      const rev = num(at(r, rv)), paid = num(at(r, pd)), settle = day(at(r, sd));
      out.push({ oid, created: day(at(r, cd)), settle, pay: settle, rev, gross: rev, refund: 0, paid, fee: rev - paid, com: -num(at(r, cm)) });
    }
    return { kind: 'orders', platform: 'tiktok', shop: shopHint(name), rows: out };
  }

  // Lazada: tiền hàng trừ các khoản người bán giảm giá = số trên hóa đơn; phần còn lại là phí
  const LAZ_REV = /^(gia tri san pham|phi khuyen mai|giam gia bang xu|item price|promotional charges|hoan tien gia tri|reversal item price)/;
  function parseLazadaOrders(name, rows) {
    const hd = findHeader(rows, ['ma sao ke', 'ten phi', 'ma don hang', 'ngay giao dich']);
    if (!hd) return null;
    const h = hd.h, c = n => colOf(h, n);
    const st = c('ma sao ke'), fn = c('ten phi'), am = colLike(h, /^so tien/), td = c('ngay giao dich'), pd = c('ngay phat hanh'), cd = c('ngay tao don'), id = c('ma don hang'), sc = c('short code');
    const g = new Map(); let code = '';
    for (const r of rows.slice(hd.i + 1)) {
      const s = text(at(r, st)); if (!s) continue;
      code = code || text(at(r, sc)) || s.split('-')[0];
      const settle = day(at(r, td)), oid = text(at(r, id)), key = s + '|' + oid;
      const x = g.get(key) || { oid, created: day(at(r, cd)), settle, pay: day(at(r, pd)) || settle, rev: 0, gross: 0, refund: 0, paid: 0, fee: 0, stmt: s };
      const a = num(at(r, am)); x.paid += a;
      if (LAZ_REV.test(fold(at(r, fn))) && oid) { x.rev += a; x.gross = x.rev; } else x.fee -= a;
      g.set(key, x);
    }
    return { kind: 'orders', platform: 'lazada', shop: shopHint(name), code, rows: [...g.values()] };
  }

  function balanceNote(h, rows, i) {
    const k = h.findIndex(x => /^so du tai ngay \d/.test(x)); if (k < 0) return null;
    const m = h[k].match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (!m) return null;
    for (const r of rows.slice(i + 1, i + 4)) if (r && r[k] !== '' && r[k] != null) return { d: iso(+m[3], +m[2], +m[1]), v: num(r[k]) };
    return null;
  }

  function parseShopeeWallet(name, rows) {
    const hd = findHeader(rows, [['so du vi sau giao dich', 'balance after transactions'], ['so tien', 'amount'], ['ngay', 'date']]);
    if (!hd) return null;
    const h = hd.h, c = (...n) => colOf(h, ...n);
    const d = c('ngay', 'date'), t = c('loai giao dich', 'transaction type'), a = c('so tien', 'amount'), b = c('so du vi sau giao dich', 'balance after transactions'), o = c('ma don hang', 'order id'), ds = c('chi tiet', 'description');
    let login = '', from = '', to = '';
    for (const r of rows.slice(0, hd.i)) {
      const k = fold(r && r[0]);
      if (/^(ten dang nhap|username)/.test(k)) login = text(r[1]);
      if (k === 'tu' || k === 'from') from = day(r[1]);
      if (k === 'den' || k === 'to') to = day(r[1]);
    }
    const tx = [];
    for (const r of rows.slice(hd.i + 1)) {
      if (!day(at(r, d))) continue;
      const ty = fold(at(r, t)), amt = num(at(r, a));
      const cls = /rut tien|withdraw/.test(ty) ? 'cash' : /doanh thu|income/.test(ty) ? 'order' : 'fee';
      tx.push({ t: stamp(at(r, d)), cls, amt, bal: num(at(r, b)), oid: text(at(r, o)), desc: text(at(r, ds)) });
    }
    return { kind: 'wallet', platform: 'shopee', shop: shopHint(name), login, from, to, tx };
  }

  function parseTiktokWallet(name, rows) {
    const hd = findHeader(rows, ['loai giao dich', 'id tham chieu', 'so tien', 'trang thai']);
    if (!hd) return null;
    const h = hd.h, t = colOf(h, 'loai giao dich'), a = colOf(h, 'so tien'), s = colOf(h, 'trang thai');
    const d1 = colOf(h, 'thoi gian thanh cong'), d2 = colOf(h, 'thoi gian yeu cau'), tx = [];
    for (const r of rows.slice(hd.i + 1)) {
      const d = day(at(r, d1)) || day(at(r, d2)); if (!d) continue;
      if (/fail|that bai|cancel/.test(fold(at(r, s)))) continue;
      const ty = fold(at(r, t));
      tx.push({ t: d + '#0', cls: /withdraw|rut/.test(ty) ? 'cash' : /earning|thu nhap/.test(ty) ? 'order' : 'fee', amt: num(at(r, a)), desc: text(at(r, t)) });
    }
    return { kind: 'wallet', platform: 'tiktok', shop: shopHint(name), tx, known: balanceNote(h, rows, hd.i) };
  }

  function parseLazadaWallet(name, rows) {
    const hd = findHeader(rows, ['transaction number', 'transaction time', 'sub type', 'amount']);
    if (!hd) return null;
    const h = hd.h, d = colOf(h, 'transaction time'), s = colOf(h, 'sub type'), a = colOf(h, 'amount'), k = colOf(h, 'remarks'), tx = [];
    let code = '';
    for (const r of rows.slice(hd.i + 1)) {
      if (!day(at(r, d))) continue;
      const rm = text(at(r, k)), m = rm.match(/\b(VN[0-9A-Z]{8})\b/); if (m) code = code || m[1];
      const sb = fold(at(r, s));
      tx.push({ t: stamp(at(r, d)), cls: /withdraw/.test(sb) ? 'cash' : 'order', auto: /auto withdraw/.test(sb), amt: num(at(r, a)), desc: rm });
    }
    return { kind: 'wallet', platform: 'lazada', shop: shopHint(name), code, tx, known: balanceNote(h, rows, hd.i) };
  }

  const PARSERS = [parseLedger, parseJournal, parseRegister, parseShopeeOrders, parseTiktokOrders, parseLazadaOrders, parseShopeeWallet, parseTiktokWallet, parseLazadaWallet];
  const SKIP = /phieu xuat kho|platform fee|delivery fee|phi van chuyen|ams fee|bien nhan|^note$/;

  function parseSheet(name, rows) {
    for (const p of PARSERS) {
      const r = p(name, rows);
      if (r) return r;
    }
    return null;
  }
  const skipSheet = name => SKIP.test(fold(name));

  return { fold, num, day, stamp, text, platformOf, isOrderId, orderKey, parseSheet, skipSheet };
});
