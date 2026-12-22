// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const {nuiThanhAfternoonShift}=require('../js/shift-rules.js');

const hm=s=>{ const [h,m]=s.split(':').map(Number); return h*60+m; };
const CA1={name:'Ca 1 (8h–13h)',start:8*60,end:13*60,grace:3};
const CA2={name:'Ca 2 (13h–18h)',start:13*60,end:18*60,grace:3};
const CA3={name:'Ca 3 (17h–22h)',start:17*60,end:22*60,grace:3};
const CA23={name:'Ca 2+3 (13h–22h)',start:13*60,end:22*60,grace:3};
const apply=(shift,vao,ra,sessions)=>nuiThanhAfternoonShift(shift,hm(vao),hm(ra),sessions);

test('vào chiều làm đủ 4 tiếng: khung ca bằng giờ làm thật, trả đủ 1 ca 5 tiếng',()=>{
  const s=apply(CA3,'15:20','21:20');
  assert.equal(s.start,hm('15:20'));
  assert.equal(s.end,hm('21:20'));
  assert.equal(s.paidMins,300);
});
test('đúng 4 tiếng thì được tính',()=>{
  assert.equal(apply(CA2,'13:30','17:30').paidMins,300);
});
test('thiếu 1 phút mới đủ 4 tiếng thì giữ ca cũ',()=>{
  assert.equal(apply(CA2,'13:30','17:29'),CA2);
});
test('đến trước 13h: chỉ đếm giờ làm từ 13h',()=>{
  assert.equal(apply(CA2,'12:50','17:05').paidMins,300);
  assert.equal(apply(CA2,'12:50','16:55'),CA2);
});
test('ca sáng không đổi dù làm đủ 4 tiếng',()=>{
  assert.equal(apply(CA1,'08:30','12:45'),CA1);
});
test('ca 2+3 vẫn là 2 ca',()=>{
  assert.equal(apply(CA23,'13:10','22:00'),CA23);
});
test('không trễ, không về sớm thì giữ tên ca cũ',()=>{
  assert.equal(apply(CA2,'12:55','18:05'),CA2);
});
test('chấm công nhiều lượt: không đếm khoảng nghỉ giữa hai lượt',()=>{
  const t=s=>({h:+s.split(':')[0],m:+s.split(':')[1],s:0});
  const sessions=[{vao:t('13:30'),ra:t('14:30')},{vao:t('18:00'),ra:t('20:00')}];
  assert.equal(apply(CA2,'13:30','20:00',sessions),CA2);
});
