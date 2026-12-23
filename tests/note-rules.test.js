// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../js/note-rules.js');
const P=N.periodFromDates(['20/11/2026']);
const g=(...l)=>N.parseGlobalNote(l,P);
const brief=r=>r.perShift.map(x=>[x.role,x.unit,x.amount,x.dates&&x.dates.map(d=>d.slice(0,5)).join(',')]);
const LE='19/11,20/11';

test('đọc được các cách viết số tiền',()=>{
  for(const [s,v] of [['100k',100000],['100.000',100000],['100,000đ',100000],['100000',100000],['100 nghìn',100000],['100 ngàn',100000],['1.5tr',1500000],['1 triệu',1000000],['+300k',300000]])
    assert.equal(N.moneyMatch(s)?.amount,v,s);
  assert.equal(N.moneyMatch('ngày 19/11/2026'),null);
});
test('các ngày của khoản thưởng',()=>{
  const d=s=>N.bonusDates(s,P).map(x=>x.slice(0,5)).join(',');
  assert.equal(d('19-20/11'),LE); assert.equal(d('19, 20/11'),LE); assert.equal(d('19 và 20/11'),LE);
  assert.equal(d('19/11 và 20/11'),LE); assert.equal(d('từ 18/11 đến 20/11'),'18/11,19/11,20/11');
  assert.equal(d('30/10-1/11'),'30/10,31/10,01/11'); assert.equal(d('30-1/11'),'30/10,31/10,01/11');
  assert.equal(d('24/12'),'');
});
test('mỗi ca được 100.000: mọi cách viết đều ra một quy tắc',()=>{
  for(const l of ['bán hàng mỗi ca được 100.000','Bán hàng mỗi ca +100k','bán hàng 100k/ca','bán hàng 100k 1 ca','bán hàng được 100 nghìn mỗi ca','bán hàng một ca 100.000đ','bán hàng 1 ca 100.000','bán hàng mỗi ca được 100.000'.normalize('NFD')]){
    const r=g('thưởng lễ 19-20/11',l);
    assert.deepEqual(brief(r),[['ban_hang','ca',100000,LE]],l);
    assert.deepEqual(r.unparsed,[],l); assert.deepEqual(r.holidayTiers,[],l);
  }
});
test('ngày ghi cùng dòng, kể cả dạng "Ngày 19/11: ..."',()=>{
  for(const l of ['Ngày 19-20/11: bán hàng mỗi ca được 100.000','thưởng lễ 19-20/11 bán hàng mỗi ca được 100k','bán hàng mỗi ca được 100.000 ngày 19, 20/11','Ngày 19/11, 20/11 bán hàng mỗi ca 100k']){
    const r=g(l); assert.deepEqual(brief(r),[['ban_hang','ca',100000,LE]],l); assert.deepEqual(r.lateList,[],l); assert.deepEqual(r.unparsed,[],l);
  }
});
test('không ghi ngày: theo ngày lễ nếu ghi chú có, không thì cả kỳ',()=>{
  assert.deepEqual(brief(g('bán hàng mỗi ca được 100.000','thưởng lễ 19-20/11')),[['ban_hang','ca',100000,LE]]);
  assert.deepEqual(brief(g('bán hàng mỗi ca được 100.000')),[['ban_hang','ca',100000,null]]);
  // lễ ngoài kỳ thì không được cộng cho cả kỳ
  assert.deepEqual(brief(g('thưởng lễ 24/12','bán hàng mỗi ca được 100.000')),[['ban_hang','ca',100000,'']]);
  assert.deepEqual(brief(g('Noel 24/12','bán hàng mỗi ca được 100.000')),[['ban_hang','ca',100000,'']]);
});
test('bán hàng và bếp trên cùng một dòng',()=>{
  const r=g('thưởng lễ 19-20/11: bán hàng mỗi ca 100.000, bếp 500.000');
  assert.deepEqual(brief(r),[['ban_hang','ca',100000,LE]]); assert.equal(r.holidayKitchen,500000); assert.deepEqual(r.unparsed,[]);
  assert.deepEqual(brief(g('19/11 bếp mỗi ngày được 200k')),[['lam_banh','ngay',200000,'19/11']]);
});
test('điều kiện app chưa tính được thì báo, không đoán',()=>{
  for(const l of ['bán hàng mỗi ca tối được 100k','cuối tuần bán hàng mỗi ca 50k','bán hàng Núi Thành mỗi ca 100k']){
    const r=g(l); assert.deepEqual(r.perShift,[],l); assert.equal(r.unparsed.length,1,l);
  }
  assert.equal(N.parsePerShift('phạt mỗi ca trễ 20k'),null);
});
test('mức thưởng kiểu cũ vẫn đúng',()=>{
  const r=g('Tính thêm giờ làm cho bán hàng các ngày 12/12-18/11-19/11-20/11','thưởng lễ 19-20/11 theo mức','từ 1-2 ca:+100k','từ 3-4 :+200k','trên 5ca:+300k','bếp+rep ib:+500k','Ngày 9/11: Lan xin đi trễ');
  assert.deepEqual(r.holidayTiers,[{min:1,max:2,amount:100000},{min:3,max:4,amount:200000},{min:5,max:Infinity,amount:300000}]);
  assert.equal(r.holidayKitchen,500000); assert.deepEqual(r.perShift,[]); assert.deepEqual(r.unparsed,[]);
  assert.equal(r.salesOtDates.length,3); assert.equal(r.lateList.length,1);
  assert.deepEqual(g('thưởng lễ 19-20/11','bán hàng 1 ca 100.000, 2 ca 200.000, 3 ca 300.000').holidayTiers.map(t=>[t.min,t.max,t.amount]),[[1,1,100000],[2,2,200000],[3,3,300000]]);
});
test('ghi chú riêng từng người',()=>{
  const p=N.parseEmployeeNote(['LAN 5000(bán hàng)','thưởng mỗi ca 20.000','thưởng 50k (20/11)','ứng 500.000','thưởng xếp lịch +300k','giữ 1000k,sau 17h x1'],P);
  assert.deepEqual(p.perShift.map(x=>[x.amount,x.dates]),[[20000,null]]);
  assert.deepEqual(p.items.map(i=>[i.kind,i.amount,i.date]),[['thuong',50000,'20/11'],['ung',-500000,null],['thuong',300000,null]]);
  assert.deepEqual(p.unparsed,[]); assert.equal(p.otFromHour,17);
});
test('phân biệt dòng chung của tiệm với dòng tên người',()=>{
  for(const l of ['Bán hàng mỗi ca được 100.000','Ngày 19/11 bán hàng mỗi ca 100k','thưởng lễ 19-20/11 bán hàng mỗi ca 100k','nhân viên bán hàng mỗi ca 100k']) assert.ok(N.isShopBonusLine(l),l);
  for(const l of ['LAN 5000 bán hàng mỗi ca 20k','thưởng mỗi ca 20k','LAN CHI bếp 5000+500']) assert.ok(!N.isShopBonusLine(l),l);
});
test('khối "-Thưởng...", "-Bán hàng..." không phải tên người',()=>{
  for(const l of ['thưởng lễ 19-20/11: bán hàng 1 ca 100.000, 2 ca 200.000','Bán hàng 1 ca 100.000']) assert.ok(N.isShopRuleHeader(l),l);
  for(const l of ['THƯƠNG 5000(bán hàng)','NGÂN 5000 bán hàng']) assert.ok(!N.isShopRuleHeader(l),l);
  assert.ok(N.isHolidayHeader('thưởng lễ 19-20/11 theo mức')); assert.ok(!N.isHolidayHeader('thưởng lễ 20/11 +100k'));
});
