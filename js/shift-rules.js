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

// Núi Thành, bán hàng, chuẩn là đủ 5 tiếng làm chứ không theo giờ vào:
// - Ca gãy: khung ca tính từ giờ vào, thiếu bao nhiêu phút trừ bấy nhiêu (không có giờ vào cố định nên không phạt 3k).
// - Ca 2: đủ 5 tiếng thì trọn ca; dưới 5 tiếng thì trừ và phạt theo khung 13h–18h như thường.
// - Ca tối, ca sáng, ca 2+3: giữ nguyên.
function nuiThanhAfternoonShift(shift, vaoMin, raMin, {sessions=[],otDay=false}={}){
  if(!shift) return shift;
  const split=!shift.name.includes('+')&&(shift.name.startsWith('Ca gãy')||isSplitShift(vaoMin,raMin));
  // Ngày được tính tăng ca cần khung ca cố định để đếm phút thêm giờ
  if(otDay) return split?{ name:'Ca gãy (16h–21h)', start:16*60, end:21*60, grace:3 }:shift;
  const worked=sessions.length>=2
    ? sessions.reduce((t,s)=>t+Math.max(0,minOf(s.ra)-minOf(s.vao)),0)
    : raMin-vaoMin;
  const end=vaoMin+FULL_WORK+(raMin-vaoMin-worked);
  if(split) return { name:'Ca gãy (đủ 5 tiếng)', start:vaoMin, end, grace:3 };
  if(!shift.name.startsWith('Ca 2 (')||(vaoMin<=shift.start&&raMin>=shift.end)||Math.round(worked)<FULL_WORK) return shift;
  return { name:'Ca 2 (đủ 5 tiếng)', start:vaoMin, end, grace:3 };
}

const api={nuiThanhAfternoonShift};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.ShiftRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
