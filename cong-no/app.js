(function () {
  'use strict';
  const R = CongNoRecon, VER = 1, DB = 'cong-no-san', LS = 'cong-no-san-lua-chon';
  const $ = id => document.getElementById(id);
  let files = [], model = null, results = [], prev = [], sel = null;
  const blank = () => ({ month: '', wallet: {}, assign: {}, tabMap: {}, extraOn: {}, extraOff: {}, notes: {} });
  let st = blank();

  // h('td.n', {title}, con...) : mọi chữ từ file đều đi qua textContent
  function h(tag, attr, ...kids) {
    const [t, ...cls] = tag.split('.'), e = document.createElement(t); if (cls.length) e.className = cls.join(' ');
    if (attr && (typeof attr !== 'object' || attr.nodeType || Array.isArray(attr))) { kids.unshift(attr); attr = null; }
    for (const k in attr || {}) k.startsWith('on') ? e.addEventListener(k.slice(2), attr[k]) : k in e ? e[k] = attr[k] : e.setAttribute(k, attr[k]);
    e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
  }
  const money = (v, sign) => h('span' + (sign && v ? '.bad' : sign ? '.ok' : ''), R.fmt(v));
  const table = (head, rows) => h('div.scroll', h('table', h('thead', h('tr', head.map(x => h(x[0] === '#' ? 'th.n' : 'th', x.replace(/^#/, ''))))), h('tbody', rows)));

  // ---- Lưu trên máy: dữ liệu file trong IndexedDB (localStorage chỉ chứa được khoảng 5 MB), lựa chọn trong localStorage ----
  const db = new Promise((ok, no) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore('files', { keyPath: 'name' }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const tx = (mode, fn) => db.then(d => new Promise((ok, no) => { const t = d.transaction('files', mode), r = fn(t.objectStore('files')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }));
  const status = (t, bad) => { $('save').textContent = t; $('save').className = bad ? 'bad' : ''; };
  const saved = () => status('Đã lưu trên máy này');
  const failed = e => { console.error(e); status('Không lưu được trên máy, tải lại trang sẽ mất dữ liệu', true); };
  function saveChoices() { try { localStorage.setItem(LS, JSON.stringify(st)); saved(); } catch (e) { failed(e); } }

  async function addFiles(list) {
    const errs = [];
    for (const f of list) {
      $('busy').replaceChildren(`Đang đọc ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
      try {
        const r = await readWorkbook(f);
        const rec = { name: f.name, ver: VER, at: Date.now(), recs: r.recs, unknown: r.unknown };
        rec.recs.forEach(x => x.file = f.name);
        if (!rec.recs.length) { errs.push(`${f.name}: không thấy sheet nào dùng được.`); continue; }
        files = files.filter(x => x.name !== f.name).concat(rec);
        try { await tx('readwrite', s => s.put(rec)); saved(); } catch (e) { failed(e); }
      } catch (e) { console.error(e); errs.push(`${f.name}: không đọc được (${e.message}).`); }
    }
    $('busy').replaceChildren(...errs.map(t => h('div.err', t)));
    refresh();
  }

  function refresh() {
    model = R.build(files.flatMap(f => f.recs), st);
    if (!model.months.includes(st.month)) st.month = model.months[model.months.length - 1] || '';
    calc(); drawFiles(); draw();
  }
  function calc() {
    results = st.month ? R.reconcile(model, st.month, st) : [];
    const p = st.month && R.addMonth(st.month, -1); prev = p && model.months.includes(p) ? R.reconcile(model, p, st).flatMap(e => e.shops) : [];
  }
  const change = rebuild => { saveChoices(); if (rebuild) refresh(); else { calc(); draw(); } };

  const KIND = { ledger: 'Tổng hợp công nợ', journal: 'Sổ nhật ký chung', register: 'Sổ bán hàng', orders: 'Đơn hàng sàn', wallet: 'Lịch sử ví' };
  const range = r => {
    if (r.kind === 'ledger') return 'Tháng ' + (r.month ? r.month.split('-').reverse().join('/') : 'không rõ');
    if (r.kind === 'journal') return `${R.viDay(r.min)} đến ${R.viDay(r.max)}`;
    if (r.kind === 'register') return `${r.rows.length} đơn`;
    const d = (r.kind === 'orders' ? r.rows.map(x => x.settle) : r.tx.map(x => x.t.slice(0, 10))).filter(Boolean).sort();
    return d.length ? `${d.length} dòng, ${R.viDay(d[0])} đến ${R.viDay(d[d.length - 1])}` : 'Không có dòng nào';
  };
  function drawFiles() {
    const open = new Set([...document.querySelectorAll('#files details[open]')].map(d => d.dataset.n));
    $('files').replaceChildren(...files.map(f => {
      const lost = model.tabs.filter(t => t.rec.file === f.name && !t.shop && (t.rec.rows || t.rec.tx).length);
      const d = h('details.file', { open: open.has(f.name) },
        h('summary', h('b', f.name), h('span.mut', `${f.recs.length} sheet dùng được`), lost.length ? h('span.tag.t-need', `${lost.length} sheet chưa biết của shop nào`) : null,
          h('button.btn.sm', { type: 'button', onclick: e => { e.preventDefault(); files = files.filter(x => x !== f); tx('readwrite', s => s.delete(f.name)).then(saved, failed); refresh(); } }, 'Bỏ file')),
        table(['Sheet', 'Loại', 'Thời gian', 'Shop / pháp nhân'], f.recs.map(r => {
          const t = model.tabs.find(x => x.rec === r);
          return h('tr', h('td', r.sheet), h('td', KIND[r.kind] + (r.platform ? ' ' + R.PLAT[r.platform] : '')), h('td', range(r)), h('td', t ? shopSelect(t) : r.entity || ''));
        })),
        f.unknown.length ? h('p.mut', { style: 'padding:0 12px' }, 'Không dùng: ' + f.unknown.join(', ')) : null);
      d.dataset.n = f.name; return d;
    }));
  }
  function shopSelect(t) {
    const s = [...model.shops.values()].filter(x => x.platform === t.rec.platform);
    if (!s.length) return h('span.mut', 'Chưa có file công nợ');
    return h('select', { 'aria-label': 'Shop của sheet ' + t.rec.sheet, onchange: e => { e.target.value ? st.tabMap[t.key] = e.target.value : delete st.tabMap[t.key]; change(true); } },
      h('option', { value: '' }, t.shop ? 'Tự nhận' : 'Chọn shop…'), s.map(x => h('option', { value: x.code, selected: t.shop === x }, x.name)));
  }

  const loose = s => { const e = results.find(x => x.shops.includes(s)); return e.unassigned.some(u => !u.platform || u.platform === s.platform); };
  const state = s => s.diff == null ? ['Thiếu số dư ví', 'need'] : s.notes.some(n => n.lv === 'need') ? ['Thiếu dữ liệu', 'need'] : loose(s) ? ['Còn khoản chưa gán shop', 'need'] : s.diff === 0 ? ['Khớp', 'ok'] : ['Lệch', 'bad'];
  function draw() {
    $('result').hidden = !files.length; if (!files.length) { $('detail').hidden = true; return; }
    $('month').replaceChildren(...model.months.map(m => h('option', { value: m, selected: m === st.month }, m.split('-').reverse().join('/'))));
    const shops = results.flatMap(e => e.shops); $('export').disabled = !shops.length;
    $('entity').replaceChildren(...(shops.length ? results.flatMap(e => [
      ...e.notes.map(n => h('div.note.' + n.lv, h('b', e.name + ': '), n.t)),
      e.unassigned.length ? h('div.note.warn', h('b', `${e.name}: ${e.unassigned.length} khoản trên sổ chưa rõ của shop nào, chưa được tính.`), ' Chọn shop cho từng khoản:',
        table(['Đối tượng', 'Tài khoản', '#Số tiền', 'Thuộc shop'], e.unassigned.map(u => h('tr', h('td', `${u.name} (${u.code})`), h('td', u.acc), h('td.n', R.fmt(u.v)), h('td', assignSelect(e, u, '')))))) : null].filter(Boolean))
      : [h('div.note.need', 'Chưa có file "Tổng hợp công nợ theo đối tượng" nên chưa tính được. Thả thêm file này ở trên.')]));
    $('table').replaceChildren(...(shops.length ? [
      h('thead', h('tr', ['Sàn', 'Shop', 'Pháp nhân'].map(x => h('th', x)), ['Số dư ví cuối tháng', 'Sàn chưa trả', 'Số dư trên sổ', 'Lệch'].map(x => h('th.n', x)), ['Tình trạng', 'Kế toán'].map(x => h('th', x)))),
      h('tbody', shops.map(s => {
        const k = s.code + '|' + st.month, [t, c] = state(s);
        const inp = h('input.wal', { type: 'text', inputMode: 'numeric', value: s.wallet == null ? '' : R.fmt(s.wallet), placeholder: 'Nhập số dư', title: s.walletHow, 'aria-label': 'Số dư ví ' + s.name, onclick: e => e.stopPropagation(),
          onchange: e => { const v = e.target.value.trim(); if (!v) delete st.wallet[k]; else if (/\d/.test(v)) st.wallet[k] = CongNoParse.num(v); change(); } });
        return h('tr.pick' + (sel === s.code ? '.sel' : ''), { onclick: () => pick(s.code) }, h('td', R.PLAT[s.platform]),
          h('td', h('button.btn.sm', { type: 'button', onclick: e => { e.stopPropagation(); pick(s.code); } }, s.name)), h('td', s.entity),
          h('td.n', inp), h('td.n', R.fmt(s.unpaidSum)), h('td.n', R.fmt(s.ledgerBal)), h('td.n.big', s.diff == null ? '' : money(s.diff, true)), h('td', h('span.tag.t-' + c, t)), h('td', (st.notes[k] || {}).ok ? 'Đã xem' : h('span.mut', 'Chưa xem')));
      }))] : []));
    drawDetail(shops.find(s => s.code === sel));
  }
  function pick(c) { sel = c; draw(); $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function assignSelect(ent, u, cur) {
    const id = ent.id + '|' + u.code, s = ent.shops.filter(x => x.platform === (u.platform || platOf(ent, cur)));
    return h('select', { 'aria-label': 'Shop của ' + u.name, onchange: e => { e.target.value ? st.assign[id] = e.target.value : delete st.assign[id]; change(); } },
      h('option', { value: '' }, 'Chọn…'), s.map(x => h('option', { value: x.code, selected: cur === x.code }, x.name)), h('option', { value: '-' }, 'Không tính khoản này'));
  }
  const platOf = (ent, code) => (ent.shops.find(s => s.code === code) || {}).platform;

  function drawDetail(s) {
    const box = $('detail'); box.hidden = !s; if (!s) return;
    const ent = results.find(e => e.shops.includes(s)), k = s.code + '|' + st.month, nt = st.notes[k] || {}, p = prev.find(x => x.code === s.code);
    const off = s.balance.filter(b => b.optional && !b.on);
    const bad = s.rows.filter(r => r.dif), shown = h('div');
    const orders = all => shown.replaceChildren(!all && !bad.length ? '' : table(['Mã đơn', 'Chứng từ', 'Ngày quyết toán', '#Tiền hàng theo sàn', '#Ghi sổ', '#Lệch', '#Phí sàn', '#Thực trả', 'Ghi chú'],
      (all ? s.rows : bad).map(r => h('tr', h('td', r.oid), h('td', r.v), h('td', R.viDay(r.settle)), h('td.n', R.fmt(r.gross)), h('td.n', R.fmt(r.booked)), h('td.n', money(r.dif, true)), h('td.n', R.fmt(r.fee)), h('td.n', R.fmt(r.paid)), h('td', r.note)))));
    orders(false);
    const eq = (t, v, x) => h('div', h('small', t), h('b' + (x ? (v ? '.bad' : '.ok') : ''), v == null ? 'Chưa có' : R.fmt(v)));
    box.replaceChildren(...[
      h('h2', `${R.PLAT[s.platform]}: ${s.name}, tháng ${st.month.split('-').reverse().join('/')}`),
      h('div.eq', eq('Số dư ví', s.wallet), h('span', '+'), eq('Sàn chưa trả', s.unpaidSum), h('span', '−'), eq('Số dư trên sổ', s.ledgerBal), h('span', '='), eq('Lệch', s.diff, true)),
      s.walletHow ? h('p.mut', 'Số dư ví: ' + s.walletHow) : null,
      s.notes.map(n => h('div.note.' + n.lv, n.t)),
      h('h3', 'Vì sao lệch'),
      s.causes.length || s.rest ? table(['Loại', 'Chi tiết', '#Số tiền'], [...s.causes.map(c => h('tr', h('td', c.type), h('td', c.t), h('td.n', money(c.amt)))),
        s.rest ? h('tr', h('td', h('b', 'Phần còn lại')), h('td', p && p.diff != null ? `Lệch cuối tháng trước là ${R.fmt(p.diff)}` : 'Có từ trước tháng này hoặc chưa rõ. Nạp thêm file công nợ tháng trước để so.'), h('td.n', h('b', R.fmt(s.rest)))) : null].filter(Boolean)) : h('p.mut', s.diff === 0 ? 'Không lệch.' : 'Chưa đủ dữ liệu để dò.'),
      s.checks.feeBook != null ? h('p.mut', `Phí trong tháng: sổ ${R.fmt(s.checks.feeBook)}, sàn trừ ${R.fmt(s.checks.feePlat)}.` + (s.checks.cashBook != null ? ` Tiền rút về: sổ ${R.fmt(s.checks.cashBook)}, ví ${R.fmt(s.checks.cashPlat)}.` : '')) : null,
      h('h3', 'Số dư trên sổ gồm những khoản nào'),
      table(['Đối tượng', 'Tài khoản', '#Số tiền', 'Lấy từ', 'Thuộc shop'], [...s.balance.filter(b => !off.includes(b)).map(b => h('tr', h('td', `${b.name} (${b.code})`), h('td', b.acc), h('td.n', R.fmt(b.v)), h('td', b.src, b.optional ? [' ', toggle(b, false)] : null), h('td', b.code === s.code || b.optional ? '' : assignSelect(ent, b, s.code)))),
        h('tr', h('td', { colSpan: 2 }, h('b', 'Cộng')), h('td.n', h('b', R.fmt(s.ledgerBal))), h('td'), h('td'))]),
      off.length ? h('div.note', h('b', 'Có trên Sổ nhật ký chung nhưng chưa tính vì chưa chắc:'), table(['Đối tượng', '#Số tiền', ''], off.map(b => h('tr', h('td', b.name), h('td.n', R.fmt(b.v)), h('td', toggle(b, true)))))) : null,
      h('h3', `Đơn đã ghi sổ mà sàn chưa trả (${s.unpaid.length})`),
      s.unpaid.length ? table(['Mã đơn', 'Chứng từ', 'Ngày sàn trả', '#Số tiền', 'Ghi chú'], s.unpaid.map(u => h('tr', h('td', u.oid), h('td', u.v || ''), h('td', R.viDay(u.settle)), h('td.n', R.fmt(u.amt)), h('td', u.why)))) : h('p.mut', 'Không có.'),
      s.rows.length ? h('h3', `Đơn quyết toán trong tháng: ${s.rows.length} đơn, ${bad.length} đơn lệch `) : null,
      s.rows.length ? h('label', h('input', { type: 'checkbox', onchange: e => orders(e.target.checked) }), ' Hiện cả đơn khớp') : null, s.rows.length ? shown : null,
      h('h3', 'Kế toán ghi chú'),
      h('textarea', { value: nt.t || '', 'aria-label': 'Ghi chú của kế toán', placeholder: 'Ghi lý do hoặc cách xử lý. Phần này có trong file xuất ra.', onchange: e => { st.notes[k] = { ...st.notes[k], t: e.target.value }; saveChoices(); } }),
      h('label', h('input', { type: 'checkbox', checked: !!nt.ok, onchange: e => { st.notes[k] = { ...st.notes[k], ok: e.target.checked }; change(); } }), ' Đã xem xong shop này'),
    ].flat().filter(Boolean));
    function toggle(b, on) { return h('button.btn.sm', { type: 'button', onclick: () => { const id = ent.id + '|' + b.code; if (on) { delete st.extraOff[id]; st.extraOn[id] = 1; } else { delete st.extraOn[id]; st.extraOff[id] = 1; } change(); } }, on ? 'Tính khoản này' : 'Bỏ khoản này'); }
  }

  $('month').addEventListener('change', e => { st.month = e.target.value; change(); });
  $('export').addEventListener('click', () => XLSX.writeFile(CongNoExport.build(XLSX, results, st.month, st), `doi-chieu-cong-no-san-${st.month}.xlsx`));
  $('wipe').addEventListener('click', () => {
    if (!confirm('Xóa hết file đã nạp, số đã nhập và ghi chú trên máy này?')) return;
    files = []; st = blank(); sel = null; localStorage.removeItem(LS);
    tx('readwrite', s => s.clear()).then(() => status('Đã xóa hết'), failed); refresh();
  });
  const drop = $('drop');
  $('file').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; addFiles(l); });
  ['dragenter', 'dragover'].forEach(n => document.addEventListener(n, e => { e.preventDefault(); drop.classList.add('on'); }));
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('on'); });
  document.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('on'); addFiles([...e.dataTransfer.files].filter(f => /\.xls[xm]?$/i.test(f.name))); });

  try { st = { ...blank(), ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch (e) { console.error(e); }
  tx('readonly', s => s.getAll()).then(l => {
    const old = l.filter(f => f.ver !== VER); files = l.filter(f => f.ver === VER).sort((a, b) => a.at - b.at);
    if (old.length) $('busy').replaceChildren(h('div.err', `Tool vừa cập nhật cách đọc file. Thả lại giúp: ${old.map(f => f.name).join(', ')}`));
    status(files.length ? 'Đã mở lại dữ liệu lần trước' : 'Dữ liệu tự lưu trên máy này'); refresh();
  }).catch(e => { failed(e); refresh(); });
})();
