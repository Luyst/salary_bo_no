// Đọc file Excel trong luồng riêng để trang không bị đơ. File chỉ nằm trong bộ nhớ trình duyệt.
(function (root) {
  'use strict';
  const base = new URL('.', document.currentScript.src).href;
  const code = `
    importScripts(${JSON.stringify(base + 'vendor/xlsx.bundle.js')}, ${JSON.stringify(base + 'parse.js')});
    onmessage = function (e) {
      try {
        var all = XLSX.read(e.data.buf, { type: 'array', bookSheets: true }).SheetNames;
        var names = all.filter(function (n) { return !CongNoParse.skipSheet(n); });
        var wb = XLSX.read(e.data.buf, { type: 'array', sheets: names, dense: true, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false });
        var recs = [], unknown = [];
        names.forEach(function (n) {
          var ws = wb.Sheets[n]; if (!ws) return;
          var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }); wb.Sheets[n] = null;
          var r = CongNoParse.parseSheet(n, rows);
          if (r) { r.sheet = n; recs.push(r); } else unknown.push(n);
        });
        postMessage({ recs: recs, unknown: unknown, skipped: all.length - names.length });
      } catch (err) { postMessage({ error: String(err && err.message || err) }); }
    };`;
  root.readWorkbook = file => file.arrayBuffer().then(buf => new Promise((ok, fail) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), w = new Worker(url);
    const end = () => { w.terminate(); URL.revokeObjectURL(url); };
    w.onmessage = e => { end(); e.data.error ? fail(new Error(e.data.error)) : ok(e.data); };
    w.onerror = e => { end(); fail(new Error(e.message || 'Không đọc được file')); };
    w.postMessage({ buf }, [buf]);
  }));
})(window);
