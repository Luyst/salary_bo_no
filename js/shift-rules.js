// ═══ LUẬT CA RIÊNG CỦA CHI NHÁNH ═════════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
(function(root){
'use strict';

const AFTERNOON_START=13*60;
const MIN_WORK=4*60;
const SHIFT_PAID=5*60;
const minOf=t=>t.h*60+t.m+(t.s||0)/60;

// Núi Thành, bán hàng, buổi chiều: làm đủ 4 tiếng (đếm từ 13h) là được trọn 1 ca,
// không trừ trễ / về sớm / phạt 3k. Khung ca lấy đúng giờ vào–ra để công thức Excel cũng ra 0.
// Ca 2+3, ca sáng và người đã làm trọn ca thì giữ nguyên ca cũ.
function nuiThanhAfternoonShift(shift, vaoMin, raMin, sessions=[]){
  if(!shift||shift.start<AFTERNOON_START||shift.name.includes('+')) return shift;
  if(vaoMin<=shift.start&&raMin>=shift.end) return shift;
  const spans=sessions.length>=2?sessions.map(s=>[minOf(s.vao),minOf(s.ra)]):[[vaoMin,raMin]];
  const worked=spans.reduce((t,[a,b])=>t+Math.max(0,b-Math.max(a,AFTERNOON_START)),0);
  if(Math.round(worked)<MIN_WORK) return shift;
  return { name:'Ca chiều Núi Thành (đủ 4 tiếng)', start:vaoMin, end:raMin, grace:shift.grace, paidMins:SHIFT_PAID, baseName:shift.name };
}

const api={nuiThanhAfternoonShift};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.ShiftRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
