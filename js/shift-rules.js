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

// Công thức Excel chọn ca cho ngày bán hàng quên chấm công: kế toán gõ giờ còn thiếu vào file
// là ra ca. Phải cho cùng kết quả với detectShift + nuiThanhAfternoonShift (tests/shift-formula.test.js).
// Kết quả: số phút từ 0h (start, end) và số ca (count), chưa kèm điều kiện đã đủ hai giờ.
function salesShiftFormulas(vIn, vOut, {branch='',otDay=false}={}){
  const V=`ROUND(${vIn}*1440,3)`, O=`ROUND(${vOut}*1440,3)`;
  // Ngày thường, ca 1 về từ 15h tính 2 ca rồi trừ về sớm; ngày tính tăng ca thì phải tới 17h30
  const two=otDay?1050:900;
  const split=`AND(${V}>=930,${V}<990,${O}<1305)`;
  let start=`IF(${V}<690,480,IF(${V}<930,IF(AND(${O}>=1260,${V}>=870),1020,780),IF(${split},960,1020)))`;
  let end=`IF(${V}<690,IF(${O}>=1260,1320,IF(${O}>=${two},1080,780)),IF(${V}<930,IF(${O}>=1260,1320,1080),IF(${split},1260,1320)))`;
  const count=`IF(${V}<690,IF(${O}>=1260,3,IF(${O}>=${two},2,1)),IF(AND(${V}<870,${O}>=1260),2,1))`;
  if(branch==='nui_thanh'){
    const ntSplit=`OR(${split},AND(${V}>=${SPLIT_IN_FROM},${V}<=${SPLIT_IN_TO},${O}>=${SPLIT_OUT_FROM},${O}<${SPLIT_OUT_BEFORE}))`;
    if(otDay){ start=`IF(${ntSplit},960,${start})`; end=`IF(${ntSplit},1260,${end})`; }
    else {
      const flex=`OR(${ntSplit},AND(${V}>=690,${V}<930,${O}<1260,OR(${V}>780,${O}<1080),ROUND(${O}-${V},0)>=${FULL_WORK}))`;
      start=`IF(${flex},${V},${start})`; end=`IF(${flex},${V}+${FULL_WORK},${end})`;
    }
  }
  return {start,end,count};
}

const api={nuiThanhAfternoonShift,salesShiftFormulas};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.ShiftRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
