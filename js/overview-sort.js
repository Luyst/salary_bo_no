// ═══ SẮP XẾP BẢNG TỔNG HỢP ═══════════════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
(function(root){
'use strict';

const collator=new Intl.Collator('vi',{numeric:true});
const isBlank=v=>v===null||v===undefined||v==='';

// Bấm cột mới: chữ A→Z, số lớn→nhỏ. Bấm lại cột đang xếp: đảo chiều.
// Bấm cột "#" (key 'stt'): bỏ sắp xếp, về thứ tự gốc.
function nextSort(cur, key, isText){
  if(key==='stt') return null;
  if(cur&&cur.key===key) return {key,dir:-cur.dir};
  return {key,dir:isText?1:-1};
}

// Trả về mảng mới. Ô trống luôn nằm cuối; bằng nhau thì giữ thứ tự gốc.
function sortBy(list, valueOf, dir){
  return list.map((item,i)=>({item,i,v:valueOf(item)})).sort((a,b)=>{
    const ba=isBlank(a.v), bb=isBlank(b.v);
    if(ba||bb) return ba-bb||a.i-b.i;
    const c=typeof a.v==='string'?collator.compare(a.v,b.v):a.v-b.v;
    return c*dir||a.i-b.i;
  }).map(x=>x.item);
}

const api={nextSort,sortBy};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.OverviewSort=api;
})(typeof globalThis!=='undefined'?globalThis:this);
