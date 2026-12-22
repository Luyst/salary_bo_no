// ═══ LUẬT CA RIÊNG CỦA CHI NHÁNH ═════════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
(function(root){
'use strict';

const FULL_WORK=5*60;                        // làm đủ 5 tiếng = trọn 1 ca
// Mốc phân biệt ca gãy với ca tối 17h–22h ở Núi Thành
const SPLIT_IN_FROM=14*60+30, SPLIT_IN_TO=16*60+45, SPLIT_OUT_BEFORE=21*60+55;
const SPLIT_OUT_FROM=19*60;                  // về trước 19h thì là ca 2 vào trễ, không phải ca gãy
const minOf=t=>t.h*60+t.m+(t.s||0)/60;

function isSplitShift(vaoMin, raMin){
  return vaoMin>=SPLIT_IN_FROM&&vaoMin<=SPLIT_IN_TO&&raMin>=SPLIT_OUT_FROM&&raMin<SPLIT_OUT_BEFORE;
}

// Núi Thành, bán hàng, ca buổi chiều (ca 2 và ca gãy): làm đủ 5 tiếng là trọn 1 ca,
// không trừ trễ / về sớm / phạt 3k; dưới 5 tiếng thì trừ và phạt theo khung ca như thường.
// Khung ca trọn lấy đúng giờ vào–ra để công thức Excel cũng ra 0. Ca tối không áp dụng.
function nuiThanhAfternoonShift(shift, vaoMin, raMin, {sessions=[],otDay=false}={}){
  if(!shift) return shift;
  if(!shift.name.includes('+')&&isSplitShift(vaoMin,raMin))
    shift={ name:'Ca gãy (16h–21h)', start:16*60, end:21*60, grace:3 };
  // Ngày được tính tăng ca cần khung ca gốc để đếm phút thêm giờ
  if(otDay||!/^Ca (2 \(|gãy)/.test(shift.name)) return shift;
  if(vaoMin<=shift.start&&raMin>=shift.end) return shift;
  const worked=sessions.length>=2
    ? sessions.reduce((t,s)=>t+Math.max(0,minOf(s.ra)-minOf(s.vao)),0)
    : raMin-vaoMin;
  if(Math.round(worked)<FULL_WORK) return shift;
  return { name:'Ca chiều Núi Thành (đủ 5 tiếng)', start:vaoMin, end:raMin, grace:shift.grace, paidMins:FULL_WORK, baseName:shift.name };
}

const api={nuiThanhAfternoonShift};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.ShiftRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
