// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const {nuiThanhAfternoonShift}=require('../js/shift-rules.js');

const hm=s=>{ const [h,m]=s.split(':').map(Number); return h*60+m; };
const CA1={name:'Ca 1 (8h–13h)',start:8*60,end:13*60,grace:3};
const CA2={name:'Ca 2 (13h–18h)',start:13*60,end:18*60,grace:3};
const GAY={name:'Ca gãy (16h–21h)',start:16*60,end:21*60,grace:3};
const CA3={name:'Ca 3 (17h–22h)',start:17*60,end:22*60,grace:3};
const CA23={name:'Ca 2+3 (13h–22h)',start:13*60,end:22*60,grace:3};
const apply=(shift,vao,ra,opts)=>nuiThanhAfternoonShift(shift,hm(vao),hm(ra),opts);
const isFull=(s,vao,ra)=>{ assert.equal(s.start,hm(vao)); assert.equal(s.end,hm(ra)); assert.equal(s.paidMins,300); };

test('ca 2 vào trễ nhưng làm đủ 5 tiếng: khung ca bằng giờ làm thật, trả đủ 1 ca',()=>{
  isFull(apply(CA2,'13:55','19:05'),'13:55','19:05');
});
test('đúng 5 tiếng thì được tính, thiếu 1 phút thì theo luật thường',()=>{
  isFull(apply(CA2,'13:30','18:30'),'13:30','18:30');
  assert.deepEqual(apply(CA2,'13:30','18:29'),CA2);
});
test('ca gãy đủ 5 tiếng thì trọn ca',()=>{
  isFull(apply(GAY,'16:23','21:23'),'16:23','21:23');
});
test('ca gãy dưới 5 tiếng: trừ và phạt theo khung 16h–21h',()=>{
  assert.deepEqual(apply(GAY,'16:23','21:16'),GAY);
});
test('vào 14h30–16h45, ra trước 21h55 là ca gãy chứ không phải ca 3',()=>{
  assert.deepEqual(apply(CA3,'15:20','21:20'),GAY);
  assert.equal(apply(CA3,'16:33','21:35').baseName,GAY.name);
  assert.deepEqual(apply(CA3,'16:40','21:10'),GAY);
});
test('ra từ 21h55 là ca tối',()=>{
  assert.equal(apply(CA3,'16:10','21:55'),CA3);
});
test('ca tối giữ luật cũ dù làm đủ 4 hay 5 tiếng',()=>{
  assert.equal(apply(CA3,'17:07','22:06'),CA3);
  assert.equal(apply(CA3,'17:02','22:05'),CA3);
  assert.equal(apply(CA3,'16:50','21:50'),CA3);
});
test('vào ca 2 rất trễ rồi về lúc 18h vẫn là ca 2',()=>{
  assert.equal(apply(CA2,'14:40','18:00'),CA2);
});
test('ca sáng và ca 2+3 không đổi',()=>{
  assert.equal(apply(CA1,'08:30','14:00'),CA1);
  assert.equal(apply(CA23,'13:10','22:00'),CA23);
});
test('không trễ, không về sớm thì giữ tên ca cũ',()=>{
  assert.equal(apply(CA2,'12:55','18:05'),CA2);
});
test('ngày tính thêm giờ: chỉ xếp lại ca, giữ khung ca để tính tăng ca',()=>{
  assert.deepEqual(apply(CA3,'16:02','21:54',{otDay:true}),GAY);
  assert.equal(apply(CA2,'13:30','18:40',{otDay:true}),CA2);
});
test('chấm công nhiều lượt: không đếm khoảng nghỉ giữa hai lượt',()=>{
  const t=s=>({h:+s.split(':')[0],m:+s.split(':')[1],s:0});
  const sessions=[{vao:t('13:30'),ra:t('15:30')},{vao:t('18:00'),ra:t('20:00')}];
  assert.equal(apply(CA2,'13:30','20:00',{sessions}),CA2);
});
