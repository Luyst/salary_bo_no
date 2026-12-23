// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const {mergeBranch,periodOf,mainPeriod,duplicates}=require('../js/branch-merge.js');
const T=h=>({h,m:0,s:0});
const row=(dateStr,vao=8,ra=13)=>({dateStr,thu:'',vao:T(vao),ra:T(ra),kyHieu:''});
const emp=(empName,fileName,rows=[row('01/11/2026'),row('02/11/2026')])=>({empName,fileName,rows});
const names=l=>l.map(e=>e.empName);

test('nạp lại một người: thay đúng chỗ, người khác giữ nguyên, đếm ngày đổi',()=>{
  const old=[emp('An','An.xlsx'),emp('Bình','Bình.xlsx'),emp('Chi','Chi.xlsx')];
  const moi=emp('Bình','Bình (1).xlsx',[row('01/11/2026'),row('02/11/2026',9)]);
  const r=mergeBranch(old,[moi]);
  assert.deepEqual(names(r.list),['An','Bình','Chi']);
  assert.equal(r.list[1],moi); assert.equal(r.list[0],old[0]); assert.equal(r.list[2],old[2]);
  assert.deepEqual(r.replaced,[{name:'Bình',changedDays:1}]);
  assert.deepEqual(r.added,[]);
});
test('file y hệt bản cũ: đổi 0 ngày; thêm hoặc bớt ngày cũng tính là đổi',()=>{
  const old=[emp('An','An.xlsx')];
  assert.equal(mergeBranch(old,[emp('An','An.xlsx')]).replaced[0].changedDays,0);
  assert.equal(mergeBranch(old,[emp('An','An.xlsx',[row('01/11/2026'),row('03/11/2026')])]).replaced[0].changedDays,2);
});
test('so tên không phân biệt hoa thường, khoảng trắng và kiểu Unicode của Mac',()=>{
  const r=mergeBranch([emp('Hồng Ngọc')],[emp(' hồng ngọc '.normalize('NFD'))]);
  assert.equal(r.list.length,1); assert.equal(r.replaced.length,1);
});
test('tên chưa có thì thêm vào cuối và báo là người mới',()=>{
  const r=mergeBranch([emp('An')],[emp('Dung')]);
  assert.deepEqual(names(r.list),['An','Dung']); assert.deepEqual(r.added,['Dung']);
});
test('hai file trùng tên: nạp lại một file chỉ thay file đó',()=>{
  const old=[emp('Mai Lan','Mai Lan.xlsx'),emp('Mai Lan','Thu Cúc.xlsx',[row('05/11/2026')])];
  const r=mergeBranch(old,[emp('Mai Lan','Mai Lan.xlsx')]);
  assert.deepEqual(r.list.map(e=>e.fileName),['Mai Lan.xlsx','Thu Cúc.xlsx']);
  assert.equal(r.list[1],old[1]);
});
test('hai file trùng tên: sửa lại tên trong một file thì thay file ghi nhầm',()=>{
  const old=[emp('Mai Lan','Mai Lan.xlsx'),emp('Mai Lan','Thu Cúc.xlsx')];
  const r=mergeBranch(old,[emp('Thu Cúc','Thu Cúc.xlsx')]);
  assert.deepEqual(names(r.list),['Mai Lan','Thu Cúc']);
  assert.deepEqual(r.replaced,[{name:'Thu Cúc',changedDays:0,oldName:'Mai Lan'}]);
});
test('trùng tên file nhưng khác người thì không được thay nhầm người',()=>{
  assert.deepEqual(names(mergeBranch([emp('An','ChiTiet.xlsx')],[emp('Bình','ChiTiet.xlsx')]).list),['An','Bình']);
});
test('nạp lại cả hai file trùng tên cùng lúc: vẫn đủ hai file',()=>{
  const two=()=>[emp('Mai Lan','Mai Lan.xlsx'),emp('Mai Lan','Thu Cúc.xlsx')];
  assert.equal(mergeBranch(two(),two()).list.length,2);
  // dữ liệu lưu từ bản app cũ chưa có tên file
  assert.equal(mergeBranch([emp('Mai Lan'),emp('Mai Lan')],two()).list.length,2);
});
test('liệt kê các tên có nhiều hơn một file',()=>{
  assert.deepEqual(duplicates([emp('Mai Lan','a.xlsx'),emp('An','b.xlsx'),emp('Mai Lan','c.xlsx')]),
    [{name:'Mai Lan',files:['a.xlsx','c.xlsx']}]);
  assert.deepEqual(duplicates([emp('An')]),[]);
});
test('kỳ lương 24 → 23, lấy theo đa số ngày trong file',()=>{
  assert.equal(periodOf([row('24/10/2026'),row('23/11/2026')]),'2026-11');
  assert.equal(periodOf([row('24/12/2026')]),'2027-01');
  // Núi Thành xuất dư một tuần đầu
  assert.equal(periodOf([row('17/02/2026'),row('18/02/2026'),row('24/02/2026'),row('01/03/2026'),row('23/03/2026')]),'2026-03');
  assert.equal(periodOf([]),null);
});
test('kỳ của một lượt tải là kỳ của đa số file',()=>{
  assert.equal(mainPeriod([emp('An'),emp('Bình'),emp('Chi',null,[row('01/10/2026')])]),'2026-11');
  assert.equal(mainPeriod([]),null);
});
