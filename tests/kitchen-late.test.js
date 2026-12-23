// Chạy: node --test · Tên và số phút trong file này là dữ liệu bịa
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../js/note-rules.js');
const D0=46319;                                     // 24/10/2026 theo số ngày của Excel
const head=n=>[null,...Array.from({length:n},(_,i)=>D0+i),'Tổng'];
const mins=(n,o)=>Array.from({length:n},(_,i)=>i in o?o[i]:0);
const goc=()=>[
  head(31),
  ['Hoa bếp',...mins(31,{2:3,30:null}),3],
  ['LAn   (ghi chú)',...mins(31,{0:4,29:7}),11],
  ['Cúc',...mins(31,{}),0],
  [],[],
  ['Nhân  viên','Tổng'],['Hoa bếp',3],['LAn   (ghi chú)',11],['Cuc',0],
];
const T11=N.periodFromDates(['23/11/2026']), T12=N.periodFromDates(['20/12/2026']);

test('file gốc: ngày ở dòng đầu, mỗi người một dòng, không lẫn bảng cộng tổng',()=>{
  const r=N.parseKitchenLate(goc());
  assert.deepEqual(r.table,{'Hoa bếp':{'26/10/2026':3},'LAn   (ghi chú)':{'24/10/2026':4,'22/11/2026':7},'Cúc':{}});
  assert.equal(r.dates.length,31); assert.deepEqual(r.unread,[]);
});
test('file gốc: ngày gõ dạng chữ cũng đọc được',()=>{
  const raw=goc(); raw[0]=raw[0].map(v=>typeof v==='number'?N.dateStrOfMs(Date.UTC(1899,11,30)+v*86400000):v);
  assert.deepEqual(N.parseKitchenLate(raw),N.parseKitchenLate(goc()));
});
test('ô không phải số và dòng ghi tay ngoài bảng được báo ra',()=>{
  const raw=goc(); raw[3][5]='1h15p'; raw[4]=[null,null,'Hoa 30/10 trễ 15p']; raw[5]=[null,'9/11 Lan 20p',' '];
  assert.deepEqual(N.parseKitchenLate(raw).unread,['Cúc 28/10/2026: "1h15p"','Hoa 30/10 trễ 15p','9/11 Lan 20p']);
});
test('file đã xử lý: bảng theo từng người vẫn được ưu tiên',()=>{
  const raw=goc();
  raw[6]=['Nhân  viên','Tổng',null,null,null,'Hoa bếp',null,null,'Cúc'];
  raw[7]=['Hoa bếp',3,null,null,'24/10/2026',0,null,'25/10/2026',0];
  raw[8]=['Lan',11,null,null,'25/10/2026',19,null,'27/10/2026',5];
  assert.deepEqual(N.parseKitchenLateSheet(raw),{'Hoa bếp':{'25/10/2026':19},'Cúc':{'27/10/2026':5}});
});
test('dòng ngày để nguyên của tháng trước: dời đúng sang kỳ đang tính',()=>{
  const r=N.parseKitchenLate(goc());
  assert.equal(N.kitchenLateShift(r.dates,T11),0); assert.equal(N.kitchenLateShift(r.dates,null),0);
  const s=N.shiftKitchenLate(r.table,N.kitchenLateShift(r.dates,T12),T12);
  assert.deepEqual(s,{table:{'Hoa bếp':{'26/11/2026':3},'LAn   (ghi chú)':{'24/11/2026':4,'23/12/2026':7},'Cúc':{}},lost:[]});
  const raw=goc(); raw[3][31]=9;                    // cột thứ 31 trong khi kỳ mới chỉ có 30 ngày
  const r2=N.parseKitchenLate(raw);
  assert.deepEqual(N.shiftKitchenLate(r2.table,31,T12).lost,["Cúc 23/11/2026: 9'"]);
});
test('file không có bảng nào',()=>{ assert.deepEqual(N.parseKitchenLateSheet([['a','b'],['c',1]]),{}); assert.deepEqual(N.parseKitchenLateSheet(null),{}); });
