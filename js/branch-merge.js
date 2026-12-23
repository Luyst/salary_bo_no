// ═══ GỘP FILE CHẤM CÔNG MỚI VÀO DỮ LIỆU ĐANG CÓ ═══════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
(function(root){
'use strict';

const norm=s=>String(s||'').normalize('NFC').trim().toLowerCase();
const nameKey=e=>norm(e.empName);

// Số ngày có giờ chấm khác nhau giữa bản cũ và bản mới của một người
function changedDays(oldRows, newRows){
  const byDate=rows=>new Map(rows.map(r=>[r.dateStr,JSON.stringify([r.vao,r.ra,r.sessions,r.kyHieu])]));
  const a=byDate(oldRows), b=byDate(newRows);
  return [...new Set([...a.keys(),...b.keys()])].filter(d=>a.get(d)!==b.get(d)).length;
}

// File mới thay bản cũ của cùng nhân viên, đúng vị trí cũ; người khác giữ nguyên.
// Khi trong chi nhánh có hai file trùng tên nhân viên thì dùng tên file để biết thay file nào.
// Tên file không được dùng ngoài trường hợp đó, vì máy chấm công có thể xuất mọi người cùng một tên file.
function mergeBranch(existing, incoming){
  const oldCount={};
  existing.forEach(e=>{ const k=nameKey(e); oldCount[k]=(oldCount[k]||0)+1; });
  const incomingNames=new Set(incoming.map(nameKey));
  const slots=existing.map(e=>({old:e,now:e,taken:false}));
  const matched=new Map();
  const take=(emp,slot)=>{ if(!slot) return; slot.taken=true; slot.now=emp; matched.set(emp,slot); };
  const sameFile=(emp,old)=>!!emp.fileName&&norm(emp.fileName)===norm(old.fileName);

  // Khớp chắc nhất trước: cùng tên và cùng file, rồi cùng tên, cuối cùng là file từng ghi nhầm tên trùng
  incoming.forEach(emp=>take(emp,slots.find(s=>!s.taken&&nameKey(s.old)===nameKey(emp)&&sameFile(emp,s.old))));
  incoming.forEach(emp=>{ if(!matched.has(emp)) take(emp,slots.find(s=>!s.taken&&nameKey(s.old)===nameKey(emp))); });
  incoming.forEach(emp=>{ if(!matched.has(emp)) take(emp,slots.find(s=>!s.taken&&oldCount[nameKey(s.old)]>1&&sameFile(emp,s.old))); });

  // Bản cũ chưa lưu tên file (dữ liệu từ bản app trước) thì không biết là file nào: bỏ, để không giữ số cũ
  const kept=slots.filter(s=>s.taken||s.old.fileName||!incomingNames.has(nameKey(s.old)));
  const fresh=incoming.filter(e=>!matched.has(e));
  return {
    list:kept.map(s=>s.now).concat(fresh),
    replaced:incoming.filter(e=>matched.has(e)).map(e=>{
      const old=matched.get(e).old;
      const r={name:e.empName,changedDays:changedDays(old.rows,e.rows)};
      return nameKey(old)===nameKey(e)?r:{...r,oldName:old.empName};
    }),
    added:fresh.map(e=>e.empName),
  };
}

// Các tên có nhiều hơn một file trong cùng chi nhánh
function duplicates(list){
  const map=new Map();
  list.forEach(e=>{ const k=nameKey(e); if(!map.has(k)) map.set(k,[]); map.get(k).push(e); });
  return [...map.values()].filter(g=>g.length>1).map(g=>({name:g[0].empName,files:g.map(e=>e.fileName).filter(Boolean)}));
}

function mostCommon(values){
  const n=new Map();
  values.forEach(v=>{ if(v) n.set(v,(n.get(v)||0)+1); });
  return [...n].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?1:-1))[0]?.[0]??null;
}
// Kỳ lương 24 → 23, trả về 'năm-tháng' của ngày kết thúc. Lấy theo đa số ngày vì có máy xuất dư vài ngày đầu kỳ.
function periodOf(rows){
  return mostCommon((rows||[]).map(r=>{
    let [d,m,y]=String(r.dateStr).split('/').map(Number);
    if(!y) return null;
    if(d>23){ m++; if(m>12){ m=1; y++; } }
    return `${y}-${String(m).padStart(2,'0')}`;
  }));
}
const mainPeriod=list=>mostCommon(list.map(e=>periodOf(e.rows)));

const api={mergeBranch,duplicates,periodOf,mainPeriod};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.BranchMerge=api;
})(typeof globalThis!=='undefined'?globalThis:this);
