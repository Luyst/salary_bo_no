// Phần tính: Lệch = số dư ví cuối tháng + đơn đã ghi sổ mà sàn chưa trả − số dư trên sổ (131, 331 của sàn).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parse.js'));
  else root.CongNoRecon = factory(root.CongNoParse);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const { fold, platformOf, orderKey: K } = P;
  const PLAT = { shopee: 'Shopee', tiktok: 'TikTok', lazada: 'Lazada' };
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const endOf = m => { const [y, k] = m.split('-').map(Number); return `${m}-${new Date(Date.UTC(y, k, 0)).getUTCDate()}`; };
  const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); const t = new Date(Date.UTC(y, k - 1 + n, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
  const viDay = d => d ? d.split('-').reverse().join('/') : '';

  const ALIAS = { hog: 'herbsofgold', sh: 'superhealth', mh: 'megahealth', mg: 'megahealth', mega: 'megahealth', hc: 'healthycare', bb: 'beautybesties', beautybestie: 'beautybesties' };
  function norm(s) {
    const t = fold(s).replace(/shopee|lazada|tik ?tok|khach san|khach le|creator|kenh|doi tac cua|cong ty tnhh|\bkl\b|\bshop\b/g, ' ')
      .replace(/viet ?nam|\bvn\b|official|\bstore\b/g, ' ').replace(/[^a-z0-9]/g, '');
    return ALIAS[t] || t;
  }
  function sameName(a, b) {
    const x = norm(a), y = norm(b);
    if (!x || !y) return false;
    return x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
  }

  // ---- Gom dữ liệu từ mọi sheet đã nạp ----
  function build(recs, opt) {
    opt = opt || {}; const tabMap = opt.tabMap || {};
    const ledgers = recs.filter(r => r.kind === 'ledger');
    const isShopRow = r => /^131/.test(r.acc) && /^\d{8,}$/.test(r.code) && platformOf(r.name);

    // Pháp nhân: các file công nợ có chung mã shop là cùng một pháp nhân
    const entities = [];
    for (const l of ledgers) {
      const codes = l.rows.filter(isShopRow).map(r => r.code); if (!codes.length) continue;
      let e = entities.find(x => codes.some(c => x.codes.has(c)));
      if (!e) { e = { codes: new Set(), name: '', ledgers: {}, replaced: [] }; entities.push(e); }
      codes.forEach(c => e.codes.add(c)); if (l.entity && !e.name) e.name = l.entity;
      if (e.ledgers[l.month]) e.replaced.push({ month: l.month, old: e.ledgers[l.month].file, now: l.file });
      e.ledgers[l.month] = l;
    }
    entities.forEach((e, i) => { e.auto = !e.name; e.name = e.name || 'Pháp nhân ' + (i + 1); e.id = [...e.codes].sort()[0]; });

    const shops = new Map();
    for (const e of entities) for (const m in e.ledgers) for (const r of e.ledgers[m].rows) if (isShopRow(r) && !shops.has(r.code))
      shops.set(r.code, { code: r.code, name: r.name.trim(), platform: platformOf(r.name), entity: e, hints: new Set([r.name]), lazCode: '', logins: new Set() });

    // Sổ nhật ký: bản mới nhất được ưu tiên, bản cũ chỉ bù phần thời gian trước đó
    const groups = [];
    for (const j of recs.filter(r => r.kind === 'journal' && r.lines.length)) {
      const cs = new Set(j.lines.map(l => l.code));
      let g = groups.find(x => x.entity && x.entity === j.entity) || groups.find(x => [...cs].some(c => /^\d{8,}$/.test(c) && x.codes.has(c)));
      if (!g) { g = { entity: j.entity, codes: new Set(), list: [] }; groups.push(g); }
      cs.forEach(c => g.codes.add(c)); g.list.push(j);
    }
    for (const g of groups) {
      // Bản xuất sau có nhiều bút toán hơn trong cùng khoảng ngày
      const lo = g.list.map(j => j.min).sort().pop(), hi = g.list.map(j => j.max).sort()[0];
      const cnt = j => j.lines.filter(l => l.d >= lo && l.d <= hi).length;
      g.list.sort((a, b) => cnt(b) - cnt(a) || (a.max < b.max ? 1 : -1));
      g.lines = []; g.vOrder = {}; g.min = '9999'; g.max = g.list[0].max; g.used = [];
      for (const j of g.list) {
        Object.assign(g.vOrder, { ...j.vOrder, ...g.vOrder });
        if (j.min >= g.min) continue;
        for (const l of j.lines) if (l.d < g.min) g.lines.push(l);
        g.used.push(j); g.min = j.min;
      }
      g.owner = entities.find(e => [...e.codes].some(c => g.codes.has(c)));
      if (g.owner) { g.owner.journal = g; if (g.owner.auto && g.entity) g.owner.name = g.entity; }
    }

    // Mã đơn -> chứng từ (mã chứng từ chỉ duy nhất trong một pháp nhân)
    const regs = recs.filter(r => r.kind === 'register');
    for (const g of groups) {
      g.v2o = new Map(Object.entries(g.vOrder).map(([v, o]) => [v, K(o)]));
      const have = new Set(g.lines.map(l => l.v));
      for (const r of regs) if (!r.entity || !g.entity || r.entity === g.entity) for (const x of r.rows) if (have.has(x.v) && !g.v2o.has(x.v)) g.v2o.set(x.v, K(x.oid));
      g.book = new Map(); // mã đơn -> {code, d, amt, v}
      for (const l of g.lines) if (l.cls === 'rev' && /^131/.test(l.acc)) {
        const o = g.v2o.get(l.v); if (!o) continue;
        const b = g.book.get(o) || { d: l.d, vs: {}, code: l.code };
        if (l.d < b.d) b.d = l.d;
        const k = b.vs[l.v] = b.vs[l.v] || { d: l.d, amt: 0 }; k.amt += l.dr - l.cr;
        if (/^\d{8,}$/.test(l.code)) b.code = l.code;
        g.book.set(o, b);
      }
    }

    // Gắn từng sheet đơn hàng / ví với shop: theo lựa chọn tay, theo mã đơn trên sổ, rồi theo tên
    const tabs = [];
    for (const r of recs.filter(x => x.kind === 'orders' || x.kind === 'wallet')) {
      const key = r.platform + '|' + norm(r.shop), t = { rec: r, key, shop: null, how: '' };
      const cand = [...shops.values()].filter(s => s.platform === r.platform);
      if (tabMap[key] && shops.has(tabMap[key])) { t.shop = shops.get(tabMap[key]); t.how = 'chọn tay'; }
      if (!t.shop && r.kind === 'orders') {
        const vote = {};
        for (const o of r.rows) for (const g of groups) { const b = g.book.get(K(o.oid)); if (b && shops.has(b.code)) vote[b.code] = (vote[b.code] || 0) + 1; }
        const top = Object.entries(vote).sort((a, b) => b[1] - a[1])[0];
        if (top && shops.get(top[0]).platform === r.platform) { t.shop = shops.get(top[0]); t.how = 'theo mã đơn'; }
      }
      if (!t.shop) { const f = cand.filter(s => sameName(s.name, r.shop)); if (f.length === 1) { t.shop = f[0]; t.how = 'theo tên'; } }
      tabs.push(t);
    }
    const learn = t => { if (!t.shop) return; t.shop.hints.add(t.rec.shop); if (t.rec.code) t.shop.lazCode = t.rec.code; if (t.rec.login) t.shop.logins.add(t.rec.login); };
    tabs.forEach(learn);
    for (const t of tabs) if (!t.shop) {
      const f = [...shops.values()].filter(s => s.platform === t.rec.platform && ([...s.hints].some(h => sameName(h, t.rec.shop)) || (t.rec.code && s.lazCode === t.rec.code)));
      if (f.length === 1) { t.shop = f[0]; t.how = 'theo tên'; learn(t); }
    }

    const months = [...new Set(ledgers.map(l => l.month).filter(Boolean))].sort();
    return { entities, shops, groups, tabs, months };
  }

  // Dòng sổ này thuộc shop nào? Trả về mã shop, '' nếu chưa rõ
  function ownerOf(line, shops, assign, entity) {
    const a = assign[entity.id + '|' + line.code];
    if (a) return a === '-' ? '-' : a;
    const plat = platformOf(line.code + ' ' + line.name), s = shops.filter(x => x.platform === plat);
    const own = s.find(x => x.code === line.code); if (own) return own.code;
    const d = line.desc || '';
    const byLaz = s.find(x => x.lazCode && d.includes(x.lazCode)); if (byLaz) return byLaz.code;
    const byLogin = s.find(x => [...x.logins].some(l => l && d.includes(l))); if (byLogin) return byLogin.code;
    const nm = line.name + ' ' + line.code;
    const tag = (line.code.match(/\(([^)]+)\)/) || line.code.match(/^[A-Za-z]+_(.+)$/) || [])[1] || '';
    const f = s.filter(x => [...x.hints].some(h => (tag && sameName(h, tag.replace(/^[A-Za-z]+_/, ''))) || (/^KL_/i.test(line.code) && sameName(h, line.name.replace(/^.*?_/, '').replace(/^shop /i, '')))));
    if (f.length === 1) return f[0].code;
    if (/^KL_/i.test(line.code) && norm(nm)) return '';
    const dn = fold(d).replace(/[^a-z0-9]/g, '');
    const g = dn ? s.filter(x => [...x.hints].some(h => { const k = norm(h); return (k.length >= 5 && dn.includes(k)) || Object.entries(ALIAS).some(([q, v]) => v === k && q.length >= 3 && new RegExp('\\b' + q + '\\b').test(fold(d))); })) : [];
    if (g.length === 1) return g[0].code;
    return s.length === 1 ? s[0].code : '';
  }

  function walletAt(shop, tabs, E, manual) {
    if (manual != null && manual !== '') return { v: +manual, how: 'Nhập tay' };
    const ws = tabs.filter(t => t.shop === shop && t.rec.kind === 'wallet').map(t => t.rec);
    for (const w of ws) if (w.platform === 'shopee') {
      const l = w.tx.filter(x => x.t.slice(0, 10) <= E).sort((a, b) => a.t < b.t ? 1 : -1)[0];
      // Báo cáo phải bao trùm ngày cuối tháng thì số dư mới đúng
      if (l && (!w.to || w.to >= E)) return { v: l.bal, how: `Số dư sau giao dịch ${viDay(l.t.slice(0, 10))}, sheet ${w.sheet}` };
    }
    for (const w of ws) if (w.known && w.known.d >= E) {
      const mv = sum(w.tx.filter(x => x.t.slice(0, 10) > E && x.t.slice(0, 10) <= w.known.d), x => x.amt);
      return { v: w.known.v - mv, how: `Số dư ngày ${viDay(w.known.d)} trừ biến động sau ${viDay(E)}, sheet ${w.sheet}` };
    }
    for (const w of ws) if (w.platform === 'lazada') {
      const tx = w.tx.filter(x => x.t.slice(0, 10) <= E).sort((a, b) => a.t < b.t ? -1 : 1);
      const i = tx.map(x => !!x.auto).lastIndexOf(true);
      if (i >= 0 && tx[i].t.slice(0, 7) === E.slice(0, 7)) return { v: sum(tx.slice(i + 1), x => x.amt), how: `Lazada tự rút hết ngày ${viDay(tx[i].t.slice(0, 10))}, cộng các khoản về sau đó` };
    }
    return { v: null, how: '' };
  }

  function mergedOrders(shop, tabs) {
    const m = new Map();
    for (const t of tabs) if (t.shop === shop && t.rec.kind === 'orders') for (const o of t.rec.rows) {
      const k = [K(o.oid), o.settle, o.paid, o.stmt || ''].join('|'); if (!m.has(k)) m.set(k, { ...o, sheet: t.rec.file + ' / ' + t.rec.sheet });
    }
    return [...m.values()];
  }

  function reconcile(model, month, opt) {
    opt = opt || {}; const assign = opt.assign || {}, manual = opt.wallet || {}, extraOff = opt.extraOff || {}, extraOn = opt.extraOn || {};
    const E = endOf(month), S = month + '-01', inM = d => d >= S && d <= E;
    const out = [];
    for (const e of model.entities) {
      const led = e.ledgers[month]; if (!led) continue;
      const g = e.journal || null, shopsE = [...model.shops.values()].filter(s => s.entity === e);
      const jl = g ? g.lines.filter(l => l.d <= E) : [];
      const ent = { id: e.id, name: e.name, ledger: led.file, shops: [], unassigned: [], notes: [] };
      if (!g) ent.notes.push({ lv: 'warn', t: 'Chưa có Sổ nhật ký chung của pháp nhân này, nên không dò được từng đơn trên sổ và phí ghi sổ.' });
      else if (g.max < E) ent.notes.push({ lv: 'warn', t: `Sổ nhật ký chung mới tới ngày ${viDay(g.max)}, chưa hết tháng.` });
      for (const r of e.replaced) if (r.month === month) ent.notes.push({ lv: 'info', t: `Có hai file công nợ cùng tháng. Đang dùng "${r.now}", bỏ qua "${r.old}".` });

      for (const plat of ['shopee', 'tiktok', 'lazada']) {
        const ps = shopsE.filter(s => s.platform === plat); if (!ps.length) continue;
        const rows = led.rows.filter(r => /^(131|331)/.test(r.acc) && platformOf(r.code + ' ' + r.name) === plat);
        // Số dư từng đối tượng theo sổ nhật ký
        const J = new Map();
        for (const l of jl) if (platformOf(l.code + ' ' + l.name) === plat) { const k = l.acc.slice(0, 3) + '|' + l.code, x = J.get(k) || { code: l.code, name: l.name, acc: l.acc, v: 0 }; x.v += l.dr - l.cr; J.set(k, x); }
        const inLed = new Set(rows.map(r => r.acc.slice(0, 3) + '|' + r.code));
        const missing = [...J.entries()].filter(([k, x]) => /^331/.test(k) && !inLed.has(k) && x.v).map(x => x[1]);
        const openKL = new Map(rows.filter(r => /^KL_/i.test(r.code)).map(r => [r.code, r.close - ((J.get('131|' + r.code) || { v: 0 }).v)]));
        const full = g && g.min.slice(5, 7) === '01'; // có sổ từ đầu năm
        const TL = sum(rows, r => r.close), TJ = sum([...J.values()], x => x.v) + sum([...openKL.values()], v => v), M = sum(missing, x => x.v);
        const gap = TL - TJ;
        // Phần chênh do file công nợ thiếu nhà cung cấp (có thể đã cấn trừ một phần)
        const state = !full ? 'unknown' : gap === 0 ? 'same' : missing.length && gap * M < 0 && Math.abs(gap) <= Math.abs(M) ? 'missing' : 'differ';
        if (state === 'missing' && gap !== -M) missing.splice(0, missing.length, { code: missing.map(x => x.code).join(' + '), name: missing.map(x => x.name).join(' + '), acc: missing[0].acc, v: -gap });

        const parts = {}; ps.forEach(s => parts[s.code] = []); const un = [];
        const put = (code, item) => { if (code === '-') return; (parts[code] || un).push(item); };
        // Bút toán cấn trừ 331/1311 không ghi mã gian hàng: lấy theo shop nằm cùng chứng từ
        const partner = new Map(); for (const l of g ? g.lines : []) if (parts[l.code]) partner.set(l.v, partner.has(l.v) && partner.get(l.v) !== l.code ? '' : l.code);
        const canSplit = ps.length > 1 && (state === 'same' || state === 'missing');
        if (canSplit) {
          // Nhiều shop dùng chung đối tượng: chia theo mã gian hàng ghi trong diễn giải
          const agg = new Map();
          for (const l of jl) if (platformOf(l.code + ' ' + l.name) === plat) {
            const o = ownerOf(l, ps, assign, e) || partner.get(l.v) || ''; const k = o + '|' + l.acc.slice(0, 3) + '|' + l.code;
            const x = agg.get(k) || { o, code: l.code, name: l.name, acc: l.acc, v: 0, src: 'Sổ nhật ký chung' }; x.v += l.dr - l.cr; agg.set(k, x);
          }
          for (const [c, v] of openKL) if (v) { const r = rows.find(q => q.code === c), o = ownerOf({ code: c, name: r.name }, ps, assign, e); const k = o + '|131|' + c, x = agg.get(k) || { o, code: c, name: r.name, acc: r.acc, v: 0, src: 'Sổ nhật ký chung' }; x.v += v; x.src = 'Sổ nhật ký chung + số dư đầu năm'; agg.set(k, x); }
          for (const x of agg.values()) if (x.v) put(x.o, x);
        } else {
          for (const r of rows) if (r.close) put(ownerOf(r, ps, assign, e), { code: r.code, name: r.name, acc: r.acc, v: r.close, src: 'File công nợ' });
          // Tổng hai nơi khớp: file công nợ đã cấn trừ các khoản này rồi, tính thêm là trừ hai lần
          if (state !== 'same') for (const x of missing) {
            const k = e.id + '|' + x.code, auto = state === 'missing', on = auto ? !extraOff[k] : !!extraOn[k];
            const item = { code: x.code, name: x.name, acc: x.acc, v: x.v, src: 'Sổ nhật ký chung, file công nợ không có', optional: true, on };
            put(ownerOf(x, ps, assign, e), item);
          }
        }
        ent.unassigned.push(...un.map(x => ({ ...x, platform: plat })));

        for (const s of ps) {
          const res = one(s, plat, parts[s.code]);
          if (state === 'differ') res.notes.push({ lv: 'warn', t: `File công nợ và Sổ nhật ký chung lệch nhau ${fmt(gap)} ở nhóm ${PLAT[plat]}. Có thể hai file xuất ở hai thời điểm khác nhau.` });
          if (state === 'missing' && !canSplit) res.notes.push({ lv: 'info', t: `File công nợ thiếu ${missing.map(x => x.name).join(', ')} (${fmt(-gap)}). Đã lấy thêm từ Sổ nhật ký chung.` });
          if (state === 'missing' && canSplit) res.notes.push({ lv: 'info', t: `File công nợ thiếu ${missing.map(x => x.name).join(', ')} (${fmt(-gap)} của cả nhóm ${PLAT[plat]}). Đã lấy thêm từ Sổ nhật ký chung và chia theo mã gian hàng.` });
          if (!canSplit && state === 'same' && missing.length) res.notes.push({ lv: 'info', t: `${missing.map(x => x.name).join(', ')} còn ${fmt(M)} trên Sổ nhật ký chung nhưng file công nợ đã cấn trừ vào số dư shop (tổng hai nơi khớp nhau), nên không trừ thêm lần nữa.` });
          if (canSplit && state === 'same') res.notes.push({ lv: 'info', t: 'Tổng của nhóm khớp file công nợ. Phần của từng shop chia theo mã gian hàng ghi trong Sổ nhật ký chung.' });
          if (state === 'unknown' && g && missing.length) res.notes.push({ lv: 'warn', t: 'Sổ nhật ký chung không bắt đầu từ tháng 1 nên chưa kiểm được file công nợ có thiếu đối tượng nào không. Xem các dòng chưa tính bên dưới.' });
          ent.shops.push(res);
        }

        function one(s, plat, bal) {
          const notes = [], W = walletAt(s, model.tabs, E, manual[s.code + '|' + month]);
          const orders = mergedOrders(s, model.tabs), mine = l => (ownerOf(l, ps, assign, e) || (l.cls === 'net' && partner.get(l.v)) || '') === s.code;
          const ledgerBal = sum(bal.filter(x => !x.optional || x.on), x => x.v);
          const settledMonths = new Set(orders.map(o => o.settle.slice(0, 7)));
          const hasNext = settledMonths.has(addMonth(month, 1)), hasNow = settledMonths.has(month);
          const linked = g ? sum(orders, o => g.book.has(K(o.oid)) ? 1 : 0) : 0;
          const useBook = g && linked > 0;
          const bookedAt = (oid, d) => { const b = g.book.get(K(oid)); return b ? sum(Object.values(b.vs).filter(x => x.d <= d), x => x.amt) : 0; };

          // 1. Đơn đã ghi sổ mà sàn chưa trả
          const unpaid = [], seen = new Set();
          for (const o of orders) {
            seen.add(K(o.oid));
            if (o.pay <= E || (!o.gross && !o.paid)) continue;
            const base = { oid: o.oid, created: o.created, settle: o.pay };
            if (o.settle <= E) { unpaid.push({ ...base, amt: o.paid, why: 'Sao kê trong tháng, tiền về ví sau' }); continue; }
            if (!o.gross) continue;
            if (useBook) { const a = bookedAt(o.oid, E); if (a) unpaid.push({ ...base, v: vOf(o.oid), amt: a, why: 'Sàn trả sau cuối tháng' }); }
            else if (o.created && o.created <= E) unpaid.push({ ...base, amt: o.gross, why: 'Tạm tính theo ngày đặt hàng, chưa dò được trên sổ' });
          }
          function vOf(oid) { const b = g.book.get(K(oid)); return b ? Object.keys(b.vs).join(', ') : ''; }
          // 2. Từng đơn sàn quyết toán trong tháng so với sổ, kèm phiếu trả hàng
          const causes = [], rows = [], inMonth = orders.filter(o => inM(o.settle));
          const retMap = new Map(); if (g) for (const l of g.lines) if (l.cls === 'rev' && l.code === s.code && !g.v2o.has(l.v)) { const x = retMap.get(l.v) || { v: l.v, d: l.d, amt: 0 }; x.amt += l.cr - l.dr; retMap.set(l.v, x); }
          const rets = [...retMap.values()].filter(x => x.amt > 0).sort((a, b) => a.d < b.d ? -1 : 1);
          const takeRet = (amt, from) => { const i = rets.findIndex(x => !x.used && x.amt === amt && x.d >= from); if (i >= 0) rets[i].used = true; return rets[i]; };
          if (useBook) for (const o of [...inMonth].sort((a, b) => a.settle < b.settle ? -1 : 1)) {
            if (!o.gross) continue;
            const booked = bookedAt(o.oid, E), row = { oid: o.oid, v: vOf(o.oid), created: o.created, settle: o.settle, gross: o.gross, booked, dif: o.gross - booked, refund: o.refund, paid: o.paid, fee: o.fee, note: '' };
            rows.push(row);
            if (o.refund && booked) {
              const full = o.gross + o.refund === 0, amt = full ? booked : -o.refund, x = takeRet(amt, o.created);
              row.dif = o.rev - booked + (x && x.d <= E ? amt : 0);
              row.note = x ? `Trả hàng, phiếu ${x.v} ngày ${viDay(x.d)}` : 'Trả hàng, chưa thấy phiếu trả hàng';
              if (row.dif) causes.push({ amt: row.dif, oid: o.oid, type: x ? 'Hàng trả lại ghi giảm sang tháng sau' : 'Hàng trả lại chưa ghi giảm', t: `Đơn ${o.oid} (${row.v})${x ? `, phiếu ${x.v} ngày ${viDay(x.d)}` : ''}` });
              continue;
            }
            if (row.dif) causes.push({ amt: row.dif, oid: o.oid, type: booked ? 'Doanh thu ghi sổ khác sàn' : 'Sàn đã trả, sổ chưa ghi', t: `Đơn ${o.oid}${row.v ? ' (' + row.v + ')' : ''}: sàn ${fmt(o.gross)}, sổ ${fmt(booked)}` });
          }
          const lost = [];
          if (useBook && hasNow) {
            const first = [...settledMonths].filter(Boolean).sort()[0] + '-01';
            for (const [oid, b] of g.book) {
              if (b.code !== s.code || seen.has(oid) || b.d < first || b.d > E) continue;
              const a = bookedAt(oid, E); if (!a) continue;
              const x = takeRet(a, b.d); if (x && x.d <= E) continue; // đã có phiếu trả hàng, sàn không ghi nhận
              lost.push({ oid: oid.replace(/^T/, ''), v: vOf(oid), created: b.d, settle: '', amt: a, why: hasNext ? 'Không thấy trong sheet tháng này và tháng sau' : 'Chưa có sheet tháng sau, tạm coi là chưa trả' });
            }
          }
          unpaid.push(...lost);
          if (useBook && hasNow) for (const x of rets) if (!x.used && inM(x.d)) causes.push({ amt: x.amt, type: 'Phiếu trả hàng của đơn tháng trước', t: `${x.v} ngày ${viDay(x.d)}` });

          const ml = g ? g.lines.filter(l => inM(l.d) && platformOf(l.code + ' ' + l.name) === plat && mine(l)) : [];
          const wtx = model.tabs.filter(t => t.shop === s && t.rec.kind === 'wallet').map(t => t.rec).filter(w => w.tx.some(x => inM(x.t.slice(0, 10))))[0];
          const inW = wtx ? wtx.tx.filter(x => inM(x.t.slice(0, 10))) : [];
          const chk = {};
          if (g && g.max >= E && (hasNow || hasNext) && ml.length) {
            chk.feeBook = -sum(ml.filter(l => l.cls === 'fee' || l.cls === 'net'), l => l.dr - l.cr);
            chk.feePlat = sum(inMonth, o => o.fee) - sum(inW.filter(x => x.cls === 'fee'), x => x.amt);
            const com = sum(ml.filter(l => l.cls === 'fee' && /creator/i.test(l.code)), l => l.cr - l.dr) - sum(inMonth, o => o.com || 0);
            if (plat === 'tiktok' && com > 0 && unpaid.length) { chk.feeEarly = com; unpaid.push({ oid: '', amt: -com, why: 'Hoa hồng creator đã ghi sổ trong tháng, sàn sẽ trừ khi trả đơn' }); }
            const feeDif = chk.feeBook - chk.feePlat - (chk.feeEarly || 0);
            if (feeDif) causes.push({ amt: feeDif, type: chk.feeBook > chk.feePlat ? 'Phí ghi sổ cao hơn sàn trừ' : 'Phí ghi sổ thấp hơn sàn trừ', t: `Sổ ${fmt(chk.feeBook)}, sàn trừ ${fmt(chk.feePlat)}` });
            if (inW.length) {
              chk.cashBook = -sum(ml.filter(l => l.cls === 'cash'), l => l.dr - l.cr); chk.cashPlat = -sum(inW.filter(x => x.cls === 'cash'), x => x.amt);
              if (chk.cashBook !== chk.cashPlat) causes.push({ amt: chk.cashBook - chk.cashPlat, type: 'Tiền rút về ngân hàng', t: `Sổ ${fmt(chk.cashBook)}, ví ${fmt(chk.cashPlat)}` });
            } else notes.push({ lv: 'info', t: 'Chưa có lịch sử ví của tháng này nên chưa so được tiền rút về và phí trừ thẳng vào ví.' });
          }
          // 3. Hóa đơn phí ghi hai lần, hoặc ghi vào shop khác
          if (g) {
            const seenInv = new Map();
            for (const l of jl) if (l.cls === 'fee' && l.inv && l.cr > l.dr && mine(l) && inM(l.d)) {
              const k = l.code + '|' + l.inv, x = seenInv.get(k) || new Set(); x.add(l.v); seenInv.set(k, x);
            }
            for (const [k, x] of seenInv) if (x.size > 1) notes.push({ lv: 'warn', t: `Hóa đơn phí ${k.split('|')[1]} nằm ở ${x.size} chứng từ: ${[...x].join(', ')}.` });
            const wrong = new Map();
            for (const l of jl) if (l.code === s.code) { const o = ps.find(x => x !== s && x.lazCode && l.desc.includes(x.lazCode)); if (o) wrong.set(l.v, `${l.v} (${viDay(l.d)}) ghi ở shop này nhưng diễn giải là gian hàng ${o.lazCode}, ${fmt(l.dr - l.cr)}`); }
            wrong.forEach(t => notes.push({ lv: 'warn', t }));
          }

          if (W.v == null) notes.push({ lv: 'need', t: 'Chưa có số dư ví cuối tháng. Nhập vào ô số dư ví, hoặc thả sheet lịch sử ví.' });
          if (!orders.length) notes.push({ lv: 'need', t: 'Chưa có sheet đơn hàng của shop này.' });
          else if (!hasNow) notes.push({ lv: 'warn', t: `Chưa có đơn quyết toán trong tháng ${+month.slice(5)}.` });
          if (orders.length && !hasNext) notes.push({ lv: 'warn', t: `Chưa có sheet tháng ${+addMonth(month, 1).slice(5)}, nên phần đơn sàn chưa trả có thể thiếu.` });
          if (orders.length && g && !useBook) notes.push({ lv: 'warn', t: 'Không nối được mã đơn với chứng từ. Cần thêm Sổ bán hàng của pháp nhân này.' });
          if (lost.length && hasNext) notes.push({ lv: 'warn', t: `${lost.length} đơn đã ghi sổ nhưng không thấy trong sheet sàn (${fmt(sum(lost, x => x.amt))}). Đang tính là sàn chưa trả, cần kiểm lại.` });

          const unpaidSum = sum(unpaid, x => x.amt);
          const diff = W.v == null ? null : W.v + unpaidSum - ledgerBal;
          const known = sum(causes, x => x.amt);
          return { code: s.code, name: s.name, platform: plat, entity: e.name, wallet: W.v, walletHow: W.how, unpaid, unpaidSum, balance: bal, ledgerBal, diff,
            causes, rest: diff == null ? null : diff - known, rows, checks: chk, notes, sheets: model.tabs.filter(t => t.shop === s).map(t => t.rec.file + ' / ' + t.rec.sheet + ' (' + t.how + ')') };
        }
      }
      out.push(ent);
    }
    return out;
  }

  function fmt(n) { return n == null ? '' : Math.round(n).toLocaleString('vi-VN'); }
  return { build, reconcile, fmt, viDay, norm, sameName, endOf, addMonth, PLAT };
});
