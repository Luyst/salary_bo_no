// ═══ BRANCHES ═══════════════════════════════════════
const BRANCHES = {
  dong_da:    { label:'Đống Đa' },
  hung_vuong: { label:'Hùng Vương' },
  nui_thanh:  { label:'Núi Thành' },
};

function detectShift(vaoMin, raMin, branch, role, sessions=[]) {
  if (vaoMin === null) return null;
  // Nui Thanh can contain multiple check-in/out pairs for one day. Keep the
  // midday gap out of payroll when a salesperson works the first and third shift.
  if (role === 'ban_hang' && sessions.length >= 2) {
    const hasFirstShift=sessions.some(s=>toMin(s.vao)<=9*60+30 && toMin(s.ra)<=14*60);
    const hasThirdShift=sessions.some(s=>toMin(s.vao)>=15*60+30 && toMin(s.ra)>=21*60);
    if (hasFirstShift && hasThirdShift)
      return { name:'Ca 1+3 (8h–13h, 17h–22h)', start:8*60, end:22*60, grace:3, paidMins:600 };
  }
  if (role === 'lam_banh' && branch === 'dong_da' && vaoMin < 7*60+30)
    return { name:'Bếp DD (7h–17h)', start:7*60, end:17*60, grace:3, lunchBreak:60 };
  // Ca gãy 16h–21h: vào khoảng 16h và về trước 21h45 (kế toán vẫn tính 1 ca, không trừ về sớm)
  if (vaoMin >= 15*60+30 && vaoMin < 16*60+30 && raMin !== null && raMin < 21*60+45)
    return { name:'Ca gãy (16h–21h)', start:16*60, end:21*60, grace:3 };
  if (vaoMin >= 15*60+30)
    return { name:'Ca 3 (17h–22h)', start:17*60, end:22*60, grace:3 };
  if (vaoMin >= 11*60+30) {
    // Vào sau 14h30 mà về sau 21h: chỉ là Ca 3 (đến sớm), không phải Ca 2+3
    if (raMin !== null && raMin >= 21*60 && vaoMin >= 14*60+30)
      return { name:'Ca 3 (17h–22h)', start:17*60, end:22*60, grace:3 };
    if (raMin !== null && raMin >= 21*60)
      return { name:'Ca 2+3 (13h–22h)', start:13*60, end:22*60, grace:3 };
    return { name:'Ca 2 (13h–18h)', start:13*60, end:18*60, grace:3 };
  }
  if (raMin !== null && raMin >= 21*60)
    return { name:'Ca 1+2+3 (8h–22h)', start:8*60, end:22*60, grace:3 };
  if (raMin !== null && raMin >= 17*60+30) {
    if (role === 'lam_banh' && branch === 'hung_vuong')
      return { name:'Bếp HV (8h–18h)', start:8*60, end:18*60, grace:3, lunchBreak:60 };
    return { name:'Ca 1+2 (8h–18h)', start:8*60, end:18*60, grace:3 };
  }
  return { name:'Ca 1 (8h–13h)', start:8*60, end:13*60, grace:3 };
}

function countShifts(n) {
  if (!n) return 0;
  if (n.includes('1+2+3')) return 3;
  return (n.includes('1+2') || n.includes('1+3') || n.includes('2+3')) ? 2 : 1;
}

// ═══ STATE ═══════════════════════════════════════════
let branchRaw = { dong_da:[], hung_vuong:[], nui_thanh:[] };
let allEmployeesData = [];
let notificationState = {}, bonusState = {}, roleState = {}, wageState = {}, clockOutOverride = {}, clockInOverride = {};
// wageState lưu LƯƠNG THÁNG của từng người; lương/giờ = lương tháng/30/10 (bếp) hoặc /30/5 (bán hàng)
let wageExpr = {}; // biểu thức người dùng gõ, vd "3500000+300000"
const DEFAULT_MONTH_WAGE = 3300000;   // mức tạm tính cho người chưa có lương trong ghi chú (app báo đỏ)
// Bán hàng fulltime (vd "7000+750 bán hàng fulltime") tính lương giờ ÷10 như bếp
function hoursPerDay(role, fulltime){ return (role==='lam_banh'||fulltime)?10:5; }
function monthToHourly(month, role, fulltime){ return (month||0)/30/hoursPerDay(role, fulltime); }
// ── Dữ liệu suy ra từ ghi chú + các lựa chọn kế toán đã chốt (lưu lại cho tháng sau) ──
let aliasMap = {};        // tên chấm công → tên nhân viên được gộp vào
let punchSwap = {};       // 'Tên|ngày' → true: lần chấm duy nhất là giờ ra (không phải giờ vào)
let noteBlockMap = {};    // normVn(dòng tiêu đề ghi chú) → tên NV ('' = không phải NV)
let noteNameMap = {};     // normVn(tên ngắn trong danh sách xin trễ) → tên NV
let kitchenLateRaw = null, kitchenLateFileName = '';  // file phạt trễ của bếp (đã đọc thành bảng)
let kitchenLateShiftTo = null;  // đầu kỳ lương mà kế toán đã đồng ý dời ngày của file phạt bếp sang
let kitchenLateMap = {};  // tên trong file phạt trễ → tên NV
let empProfiles = {};     // tên NV → kết quả NoteRules.parseEmployeeNote
let globalRules = { salesOtDates:[], holidayDates:[], holidayTiers:[], holidayKitchen:0, perShift:[], lateList:[], unparsed:[] };
let lateExcuse = {}, lateUnresolved = [];   // 'Tên|dd/mm/yyyy' → true; tên ngắn chưa gắn được
let kitchenLateInfo = null;   // kỳ của file phạt bếp, phút chưa tính được
let kitchenLate = {}, kitchenLateUnresolved = []; // tên NV → {ngày: phút}
let advanceLost = [];    // dòng ứng/mượn trong ghi chú mà app chưa trừ: {who,emp,line,why,outside}
let noteDuplicates = []; // NV bị gắn ≥2 khối ghi chú
let payPeriod = null;
const KITCHEN_DEFAULT = { dong_da:[7*60,17*60], hung_vuong:[8*60,18*60], nui_thanh:[8*60,18*60] };
let currentEmpIndex = 0;
let overviewSort = null;   // {key,dir} — null = thứ tự gốc. allEmployeesData không bị đổi thứ tự

// ═══ LOCAL WORKSPACE (localStorage) ════════════════════
const STORAGE_KEY='tinh_luong_workspace';
const BACKUP_KEY=STORAGE_KEY+'_du_phong';   // bản đã lưu mà app không mở được, giữ nguyên để còn cứu
const BR_KEY={dong_da:'dd',hung_vuong:'hv',nui_thanh:'nt'};

function setSaveStatus(message, state='') {
  const el=document.getElementById('save-status');
  if (!el) return;
  el.className=`save-status ${state}`;
  el.textContent=message;
}
// Mọi thay đổi được lưu ngay vào localStorage của máy này
function markDirty() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(captureSnapshot()));
    setSaveStatus(`Đã lưu vào máy lúc ${new Date().toLocaleTimeString('vi-VN')}`,'saved');
  } catch (error) {
    console.error(error);
    setSaveStatus(`Lỗi lưu: ${error.message}`,'error');
  }
}
function captureSnapshot() {
  return {
    version: 2,
    branchRaw,
    notificationState,
    bonusState,
    roleState,
    wageState,
    wageExpr,
    clockOutOverride,
    clockInOverride,
    currentEmpIndex,
    notesText,
    notesFileName,
    aliasMap,
    punchSwap,
    noteBlockMap,
    noteNameMap,
    kitchenLateRaw,
    kitchenLateFileName,
    kitchenLateMap,
    kitchenLateShiftTo,
    wageIsMonthly: true,
  };
}
function restoreSnapshot(snapshot={}) {
  branchRaw=snapshot.branchRaw||{ dong_da:[], hung_vuong:[], nui_thanh:[] };
  notificationState=snapshot.notificationState||{};
  bonusState=snapshot.bonusState||{};
  roleState=snapshot.roleState||{};
  wageState=snapshot.wageState||{};
  wageExpr=snapshot.wageExpr||{};
  if(!snapshot.wageIsMonthly){
    // Bản cũ lưu lương/giờ — quy đổi sang lương tháng để không mất dữ liệu đã nhập
    Object.keys(wageState).forEach(n=>{ wageState[n]=Math.round(wageState[n]*30*hoursPerDay(roleState[n]||'ban_hang')); });
    wageExpr={};
  }
  clockOutOverride=snapshot.clockOutOverride||{};
  clockInOverride=snapshot.clockInOverride||{};
  notesText=snapshot.notesText||''; notesFileName=snapshot.notesFileName||'';
  aliasMap=snapshot.aliasMap||{}; punchSwap=snapshot.punchSwap||{}; noteBlockMap=snapshot.noteBlockMap||{}; noteNameMap=snapshot.noteNameMap||{};
  kitchenLateRaw=snapshot.kitchenLateRaw||null; kitchenLateFileName=snapshot.kitchenLateFileName||''; kitchenLateMap=snapshot.kitchenLateMap||{}; kitchenLateShiftTo=snapshot.kitchenLateShiftTo??null;
  noteRawLines=parseNotesText(notesText);
  updateAllZoneStatuses();
  const all=[...branchRaw.dong_da,...branchRaw.hung_vuong,...branchRaw.nui_thanh];
  if (all.length) rebuildAndCalculate(snapshot.currentEmpIndex||0);
  else {
    matchNotesToEmployees(); renderNotesReport();
    allEmployeesData=[];
    document.getElementById('calc-btn').disabled=true;
    document.getElementById('results').style.display='none';
    document.getElementById('overview-panel').style.display='none';
    document.getElementById('empty-note').style.display='block';
  }
}
function initLocal() {
  let raw=null;
  try {
    raw=localStorage.getItem(STORAGE_KEY);
    if (raw) { restoreSnapshot(JSON.parse(raw)); setSaveStatus('Đã khôi phục dữ liệu đã lưu trên máy','saved'); }
    else setSaveStatus('Dữ liệu sẽ tự lưu vào máy này');
  } catch (error) {
    console.error(error);
    // Lần lưu kế tiếp sẽ ghi đè STORAGE_KEY, nên cất bản cũ sang chỗ khác trước
    let kept=false;
    try { if (raw) { if (!localStorage.getItem(BACKUP_KEY)) localStorage.setItem(BACKUP_KEY,raw); kept=true; } } catch (e) { console.error(e); }
    setSaveStatus(`Không mở được dữ liệu đã lưu: ${error.message}`+(kept?'. Bản cũ vẫn được giữ trong máy, hãy báo người làm app trước khi bấm Xóa phiên':''),'error');
  }
  // App đang mở ở hai tab: tab kia vừa lưu thì tab này nạp lại, để không ghi đè bản mới bằng bản cũ
  window.addEventListener('storage',event=>{ if (event.key===STORAGE_KEY||event.key===null) location.reload(); });
  document.addEventListener('keydown',event=>{
    if ((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s') { event.preventDefault(); markDirty(); }
  });
}
function resetWorkspace() {
  if (!confirm('Xóa toàn bộ dữ liệu phiên làm việc này (file đã tải, thưởng, lương/giờ, giờ nhập tay...) để bắt đầu mới?')) return;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(BACKUP_KEY);
  branchRaw={ dong_da:[], hung_vuong:[], nui_thanh:[] };
  allEmployeesData=[];
  notificationState={}; bonusState={}; roleState={}; wageState={}; wageExpr={}; clockOutOverride={}; clockInOverride={};
  notesText=''; notesFileName=''; noteRawLines=[];
  aliasMap={}; punchSwap={}; noteBlockMap={}; noteNameMap={}; kitchenLateRaw=null; kitchenLateFileName=''; kitchenLateMap={}; kitchenLateShiftTo=null;
  matchNotesToEmployees(); renderNotesReport();
  currentEmpIndex=0; overviewSort=null;
  document.getElementById('emp-selector').innerHTML='';
  document.getElementById('calc-btn').disabled=true;
  document.getElementById('results').style.display='none';
  document.getElementById('overview-panel').style.display='none';
  document.getElementById('empty-note').style.display='block';
  Object.values(BR_KEY).forEach(k=>{ document.getElementById('file-'+k).value=''; });
  document.getElementById('status-all').textContent='';
  updateAllZoneStatuses();
  setSaveStatus('Đã xóa — bắt đầu phiên mới');
}
// Đồng bộ ô upload với dữ liệu đang có (kể cả sau khi khôi phục/xóa phiên)
function updateZoneStatus(branch, failedNames=[], messages=[]) {
  const key=BR_KEY[branch];
  const zone=document.getElementById('drop-'+key);
  const statusEl=document.getElementById('status-'+key);
  const n=branchRaw[branch].length;
  zone.classList.toggle('has-file',n>0);
  const lines=n>0?[`✓ ${n} NV`]:[];
  lines.push(...messages);
  if (failedNames.length) lines.push(`⚠ Không đọc được: ${failedNames.join(', ')}`);
  BranchMerge.duplicates(branchRaw[branch]).forEach(d=>
    lines.push(`⚠ Trùng tên ${d.name}${d.files.length>1?` (${d.files.join(', ')})`:''}: mỗi ngày app chỉ tính một file. Sửa tên trong file bị nhầm rồi tải lại file đó`));
  statusEl.textContent=lines.join('\n');
}
// Nói rõ lượt tải vừa rồi đã thay ai, để kế toán biết chỉ cần tải lại file đã sửa
function uploadMessages({list,replaced,added}, hadData) {
  if (!hadData) return [];
  const few=l=>l.slice(0,5).join(', ')+(l.length>5?` và ${l.length-5} người nữa`:'');
  const changed=replaced.filter(r=>r.changedDays||r.oldName), same=replaced.filter(r=>!r.changedDays&&!r.oldName);
  const others=list.length-replaced.length-added.length;
  const out=[];
  if (changed.length) out.push(`↻ Đã thay: ${few(changed.map(r=>`${r.name} (${r.oldName?`trước ghi tên ${r.oldName}, `:''}đổi ${r.changedDays} ngày)`))}`);
  if (same.length) out.push(`= Giống bản cũ, không có gì đổi: ${few(same.map(r=>r.name))}`);
  if (added.length) out.push(`＋ Thêm người mới: ${few(added)}`);
  if (others>0) out.push(`${others} người khác giữ nguyên`);
  return out;
}
function updateAllZoneStatuses(){ Object.keys(BR_KEY).forEach(b=>updateZoneStatus(b)); }

function setCurrentRole() {
  const emp = allEmployeesData[currentEmpIndex];
  if (emp) { roleState[emp.empName] = document.getElementById('role-select').value; calculate(); markDirty(); }
}
// Ô lương/giờ nhận cả biểu thức số học, ví dụ "3500000/(5*30)" → 23333.33
// (không làm tròn, để lương áp vào chuẩn hơn)
function evalWage(val) {
  const raw = String(val ?? '').trim();
  if (!raw) return 0;
  if (!/^[0-9+\-*/().\s]+$/.test(raw)) return parseFloat(raw) || 0;
  try {
    const n = Function('"use strict";return (' + raw + ')')();
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch { return parseFloat(raw) || 0; }
}
function setWage(name, val) { wageExpr[name] = String(val); wageState[name] = evalWage(val); calculate(); markDirty(); }
function setWageFromDetail(val) {
  const emp = allEmployeesData[currentEmpIndex];
  if (emp) setWage(emp.empName, val);
}
function setClockOut(name, date, timeStr) {
  const key = name+'|'+date;
  if (!timeStr) { delete clockOutOverride[key]; }
  else {
    const [h,m] = timeStr.split(':').map(Number);
    clockOutOverride[key] = {h,m,s:0};
  }
  calculate();
  markDirty();
}
function setClockIn(name, date, timeStr) {
  const key = name+'|'+date;
  if (!timeStr) { delete clockInOverride[key]; }
  else {
    const [h,m] = timeStr.split(':').map(Number);
    clockInOverride[key] = {h,m,s:0};
  }
  calculate();
  markDirty();
}

// ═══ GHI CHÚ NHÂN VIÊN (file text) ════════════════════
// Quy ước: mỗi khối ghi chú bắt đầu bằng dòng "-<Tên NV> ..." , các dòng kế
// tiếp (đến khi gặp dòng trống hoặc dấu "-" mới) là nội dung của người đó.
let notesText='', notesFileName='', noteRawLines=[];
let noteBlocks=[], noteOrphans=[], noteMatchReport={matched:[],ambiguous:[],unmatched:[]};
let empNoteLines={}; // tên NV (đúng như trong dữ liệu chấm công) → mảng dòng ghi chú

// Bỏ dấu tiếng Việt + chuẩn hoá để so tên
function normVn(str){
  return String(str||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/đ/g,'d').replace(/Đ/g,'D')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

function parseNotesText(text){
  return String(text||'').split(/\r?\n/).map(l=>l.replace(/\s+$/,''));
}

// So tên nhân viên với phần đầu của một dòng: đếm số từ trùng liên tiếp
function matchEmpPrefix(line, emps){
  const hTok=normVn(line).split(' ').filter(Boolean);
  let best=[],bestKey=-1,bestK=0;
  emps.forEach(e=>{
    let k=0; while(k<e.tok.length&&k<hTok.length&&e.tok[k]===hTok[k]) k++;
    if(!k) return;
    const key=k*10+(k===e.tok.length?1:0);            // ưu tiên khớp trọn tên
    if(key>bestKey){bestKey=key;best=[e];bestK=k;}
    else if(key===bestKey) best.push(e);
  });
  return {best,k:bestK,full:bestKey>=0&&bestKey%10===1};
}

// Cắt khối + ghép vào nhân viên (chạy lại mỗi khi danh sách NV thay đổi)
function matchNotesToEmployees(){
  empNoteLines={}; noteBlocks=[]; noteOrphans=[];
  noteMatchReport={matched:[],ambiguous:[],unmatched:[]};
  const emps=allEmployeesData.map(e=>({name:e.empName,tok:normVn(e.empName).split(' ').filter(Boolean)}));
  const DASH=/^\s*[-\u2010\u2011\u2012\u2013\u2014\u2015\u2022\u00b7*]\s*(.+)$/;
  // Word đôi khi nuốt dấu "-" (bullet tự động): nếu cả file không có dòng nào
  // bắt đầu bằng gạch đầu dòng thì coi dòng mở đầu bằng đúng tên NV là khối mới
  const hasDash=noteRawLines.some(l=>DASH.test(l));
  let cur=null, person=null;                             // person: khối của nhân viên gần nhất phía trên
  noteRawLines.forEach(line=>{
    if(!line.trim()){ cur=person=null; return; }         // dòng trống = hết khối
    const m=line.match(DASH);
    let header=null;
    if(m) header=m[1].trim();
    else if(!hasDash&&emps.length){
      const r=matchEmpPrefix(line,emps);
      // "MỸ QUYÊN bếp 6800+750": tên viết hoa kèm lương cũng là khối mới, kể cả khi
      // không có trong chấm công, để không dính vào ghi chú của người phía trên.
      // Dòng tiền như "trả 1000k(25/9)" không phải tên người (nhân viên "Trà").
      const isMoneyLine=/\d\s*(k|tr)(?![\p{L}]|\s*\/\s*gi)/iu.test(line);
      const isWageHeader=/^\s*\p{Lu}[\p{Lu}\s.]+(?=[\s(])\D{0,30}\d{4,5}(?!\d)/u.test(line);
      if(!isMoneyLine&&((r.full&&r.best.length===1)||isWageHeader)) header=line.trim();
    }
    // "-ứng 500k(4/11)" có gạch đầu dòng vẫn là khoản của người phía trên
    if(header!==null&&person&&NoteRules.isPersonalItem(header)){ cur=person; cur.lines.push(header); return; }
    if(header!==null){
      cur={header,lines:[header]}; noteBlocks.push(cur);
      const h=NoteRules.parseHeader(header);
      if((h.monthWage||h.hourlyRate)&&!NoteRules.isShopRuleHeader(header)) person=cur;
      else if(NoteRules.splitHeader(header).head!=='') person=null;
      return;
    }
    if(cur&&NoteRules.isHolidayHeader(line)) cur=person=null;       // "thưởng lễ 19-20/11" viết liền: hết khối của người phía trên
    // Mức thưởng của cả tiệm viết liền dưới tên một người vẫn là quy tắc chung
    if(cur&&!NoteRules.isShopBonusLine(line)) cur.lines.push(line.trim()); else noteOrphans.push(line.trim());
  });

  payPeriod=NoteRules.periodFromDates(allEmployeesData.flatMap(e=>e.rows.map(r=>r.dateStr)));
  const globalLines=[...noteOrphans];
  const blockCount={};
  noteBlocks.forEach(block=>{
    const prof=NoteRules.parseEmployeeNote(block.lines,payPeriod);
    block.isPerson=!!(prof.monthWage||prof.hourlyRate)&&!NoteRules.isShopRuleHeader(block.header);  // số trong "bán hàng mỗi ca 100.000" không phải lương
    block.key=normVn(block.header);
    block.manual=Object.prototype.hasOwnProperty.call(noteBlockMap,block.key);   // kế toán đã chọn tay
  });
  // Tự gắn các khối có lương, bỏ qua người đã được chọn tay
  const autoBlocks=noteBlocks.filter(b=>b.isPerson&&!b.manual);
  const pickedByHand=new Set(noteBlocks.filter(b=>b.manual).map(b=>noteBlockMap[b.key]));
  const assigned=new Map(NoteRules.assignNoteBlocks(autoBlocks.map(b=>b.header),
    emps.map(e=>e.name).filter(n=>!pickedByHand.has(n))).map((r,i)=>[autoBlocks[i],r]));
  // "-THÚY NGA ứng 500k(18/11)" viết riêng một dòng: về đúng người đã có khối lương cùng tên
  const addOnOwner=head=>{
    const name=NoteRules.noteNameTokens(head).join(' ');
    const same=noteBlocks.filter(b=>b.isPerson&&NoteRules.noteNameTokens(b.header).join(' ')===name);
    if(same.length) return {emp:same.length===1?same[0].emp||null:null,partial:false};
    return NoteRules.assignNoteBlocks([head],emps.map(e=>e.name))[0];
  };
  [...noteBlocks.filter(b=>b.isPerson),...noteBlocks.filter(b=>!b.isPerson)].forEach(block=>{
    const {isPerson,key}=block;
    const {head,rest}=NoteRules.splitHeader(block.header);
    const addOn=!isPerson&&rest&&!NoteRules.isShopRuleHeader(block.header)&&NoteRules.noteNameTokens(head).length>0;
    const isAdvance=addOn&&NoteRules.isAdvanceLine(rest);
    const shortName=block.header.split(/[0-9(]/)[0].trim()||block.header;
    let emp=null, partial=false;
    if(block.manual){
      emp=noteBlockMap[key]||null;
      if(emp&&!emps.some(e=>e.name===emp)) emp=null;
    } else if(isPerson){
      const r=assigned.get(block);
      emp=r.emp; partial=r.partial;
      if(r.cands.length){ noteMatchReport.ambiguous.push({noteName:shortName,header:block.header,cands:r.cands,key}); return; }
    } else {
      // Khối không có lương ("-Linh Nga xin nghỉ..."): chỉ nhận khi mở đầu bằng đủ họ tên
      const r=matchEmpPrefix(block.header,emps);
      if(addOn){ const o=addOnOwner(head); emp=o.emp; partial=o.partial; }
      else if(r.full&&r.best.length===1&&(r.k>1||NoteRules.noteNameTokens(block.header).length===1)) emp=r.best[0].name;
    }
    if(!emp){
      if(isPerson||isAdvance) noteMatchReport.unmatched.push({noteName:shortName,header:block.header,key});
      else globalLines.push(...block.lines);         // quy tắc chung (thưởng lễ, ngày tính OT...)
      return;
    }
    block.emp=emp;
    (empNoteLines[emp]=empNoteLines[emp]||[]).push(...block.lines);
    if(isPerson) blockCount[emp]=(blockCount[emp]||0)+1;
    noteMatchReport.matched.push({noteName:shortName,empName:emp,lines:block.lines.length,partial,key,manual:!!block.manual});
  });
  noteDuplicates=Object.keys(blockCount).filter(n=>blockCount[n]>1);

  // Hồ sơ từng người: khối đầu tiên có lương (khối lương trùng sẽ được cảnh báo),
  // cộng các dòng viết riêng không có lương ("-THÚY NGA ứng 500k")
  empProfiles={}; advanceLost=[];
  const unusedBlocks=noteBlocks.filter(b=>!b.emp&&noteMatchReport.unmatched.concat(noteMatchReport.ambiguous).some(u=>u.key===b.key));
  [...new Set(noteBlocks.map(b=>b.emp).filter(Boolean))].forEach(emp=>{
    const own=noteBlocks.filter(b=>b.emp===emp), main=own.find(b=>b.isPerson);
    unusedBlocks.push(...own.filter(b=>b.isPerson&&b!==main));
    const lines=main?[...main.lines]:[];
    own.filter(b=>!b.isPerson).forEach(b=>{
      const {head,rest}=NoteRules.splitHeader(b.header);
      if(!lines.length) lines.push(head);
      else if(!rest) lines.push(b.header);
      if(rest) lines.push(rest);
      lines.push(...b.lines.slice(1));
    });
    empProfiles[emp]=NoteRules.parseEmployeeNote(lines,payPeriod);
    empProfiles[emp].advLost.forEach(a=>advanceLost.push({who:emp,emp,...a}));
  });
  globalRules=NoteRules.parseGlobalNote(globalLines,payPeriod);
  unusedBlocks.forEach(b=>{
    const p=NoteRules.parseEmployeeNote(b.lines,payPeriod);
    const why=b.emp?'nằm trong khối ghi chú thứ hai của người này':'ghi chú chưa gắn được vào nhân viên nào';
    [...p.items.filter(i=>i.kind==='ung'||i.kind==='no').map(i=>i.label),...p.advLost.filter(a=>!a.outside).map(a=>a.line)]
      .forEach(line=>advanceLost.push({who:b.header.split(/[0-9(]/)[0].trim(),emp:b.emp||null,line,why}));
  });
  globalRules.advLost.forEach(line=>advanceLost.push({who:'',emp:null,line,why:'không rõ của ai, hãy ghi ngay dưới dòng tên người đó'}));
  resolveLateList();
  resolveKitchenLate();
}

// Vai trò dùng để gắn tên ngắn: chọn tay > ghi chú > bán hàng
function roleOf(name){ return roleState[name]||empProfiles[name]?.role||'ban_hang'; }
function empRoleList(){ return allEmployeesData.map(e=>({name:e.empName,role:roleOf(e.empName)})); }

// "Ngày 9/11: Truyền xin đi trễ" → miễn phạt 3k cho Mỹ Truyền ngày 09/11
function resolveLateList(){
  lateExcuse={}; lateUnresolved=[];
  const emps=empRoleList();
  const seen={};
  globalRules.lateList.forEach(it=>{
    const k=normVn(it.name);
    let emp=noteNameMap[k];
    let cands=[];
    if(!emp||!emps.some(e=>e.name===emp)){ const r=NoteRules.matchShortName(it.name,emps); emp=r.emp; cands=r.cands; }
    if(emp){ lateExcuse[emp+'|'+it.date]=true; return; }
    if(!seen[k]){ seen[k]={name:it.name,key:k,dates:[],cands}; lateUnresolved.push(seen[k]); }
    seen[k].dates.push(it.date);
  });
}

// File phạt trễ của bếp: tên trong file → NV làm bếp
function resolveKitchenLate(){
  kitchenLate={}; kitchenLateUnresolved=[]; kitchenLateInfo=null;
  if(!kitchenLateRaw) return;
  const file=NoteRules.parseKitchenLate(kitchenLateRaw);
  const shift=NoteRules.kitchenLateShift(file.dates,payPeriod);
  const shifted=shift!==0&&kitchenLateShiftTo===payPeriod.start;
  const moved=shifted?NoteRules.shiftKitchenLate(file.table,shift,payPeriod):{table:file.table,lost:[]};
  const table=moved.table;
  kitchenLateInfo={dates:file.dates,unread:file.unread,lost:moved.lost,wrongPeriod:shift!==0&&!shifted,shifted,noPunch:[]};
  const emps=empRoleList();
  const kitchen=emps.filter(e=>e.role==='lam_banh');
  Object.keys(table).forEach(fileName=>{
    let emp=kitchenLateMap[fileName];
    let cands=[];
    if(!emp||!emps.some(e=>e.name===emp)){
      const r=NoteRules.matchShortName(fileName,kitchen);
      emp=r.emp; cands=r.cands.length?r.cands:kitchen.map(e=>e.name);
    }
    if(emp) kitchenLate[emp]=Object.assign(kitchenLate[emp]||{},table[fileName]);
    else kitchenLateUnresolved.push({name:fileName,cands,mins:Object.values(table[fileName]).reduce((a,b)=>a+b,0)});
  });
  // Phút trễ rơi vào ngày không có chấm công thì app không trừ: phải nói ra
  if(!kitchenLateInfo.wrongPeriod) allEmployeesData.forEach(e=>{
    const worked=new Set(e.rows.filter(r=>r.vao||r.ra).map(r=>r.dateStr));
    Object.entries(kitchenLate[e.empName]||{}).forEach(([d,m])=>{ if(!worked.has(d)) kitchenLateInfo.noPunch.push(`${e.empName} ${d.slice(0,5)} (${m}')`); });
  });
}
function setKitchenLateShift(on){ kitchenLateShiftTo=on&&payPeriod?payPeriod.start:null; matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty(); }
function setNoteBlockEmp(key,emp){ noteBlockMap[key]=emp; matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty(); }
function setNoteNameEmp(key,emp){ if(emp) noteNameMap[key]=emp; else delete noteNameMap[key]; matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty(); }
function setKitchenLateEmp(name,emp){ if(emp) kitchenLateMap[name]=emp; else delete kitchenLateMap[name]; matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty(); }
function setAlias(from,to){
  if(to&&to!==from) aliasMap[from]=to; else delete aliasMap[from];
  rebuildAndCalculate(0); markDirty();
}

function renderNotesReport(){
  const el=document.getElementById('notes-report'); if(!el) return;
  const st=document.getElementById('status-notes');
  if(st) st.textContent=notesFileName
    ? (noteBlocks.length?`✅ ${notesFileName} · ${noteBlocks.length} khối`
                        :`⚠️ ${notesFileName} · đọc được ${noteRawLines.filter(l=>l.trim()).length} dòng nhưng không thấy khối nào`)
    : '';
  renderKitchenLateStatus();
  if(!noteRawLines.length&&!noteBlocks.length){ el.className='db-empty'; el.textContent='Chưa có ghi chú nào'; return; }
  // Vẽ lại bảng thì giữ nguyên những người đang mở xem
  const opened=new Set([...el.querySelectorAll('details[open]')].map(d=>d.dataset.key));
  const r=noteMatchReport;
  const names=allEmployeesData.map(e=>e.empName);
  const opt=(sel,list=names)=>`<option value="">— chọn —</option>`+list.map(n=>`<option value="${escHtml(n)}" ${n===sel?'selected':''}>${escHtml(n)}</option>`).join('');
  const pick=(fn,key,sel,list)=>`<select class="inp" style="padding:2px 4px;font-size:11px" onchange="${fn}('${escAttr(key)}',this.value)">${opt(sel,list)}</select>`;
  const li=(arr,fn)=>arr.map(fn).join('');
  const dupBlocks=noteBlocks.filter(b=>b.emp&&noteDuplicates.includes(b.emp));
  const g=globalRules;
  const rules=[];
  if(payPeriod) rules.push(`Kỳ lương ${NoteRules.dateStrOfMs(payPeriod.start)} → ${NoteRules.dateStrOfMs(payPeriod.end)} (${payPeriod.days} ngày)`);
  if(g.salesOtDates.length) rules.push(`Bán hàng tính thêm giờ: ${g.salesOtDates.map(d=>d.slice(0,5)).join(', ')}`);
  if(g.holidayDates.length){
    const levels=[...g.holidayTiers.map(t=>`${t.min}${t.max==null||t.max===Infinity?'+':t.max===t.min?'':'–'+t.max} ca +${t.amount/1000}k`),...(g.holidayKitchen?[`bếp +${g.holidayKitchen/1000}k`]:[])];
    rules.push(`Thưởng lễ ${g.holidayDates.map(d=>d.slice(0,5)).join(', ')}${levels.length?': '+levels.join(', '):''}`);
  }
  g.perShift.forEach(p=>rules.push(`${p.role==='lam_banh'?'Bếp':'Bán hàng'} mỗi ${p.unit==='ca'?'ca':'ngày'} +${fmtMoney(p.amount)}: ${p.dates?(p.dates.map(d=>d.slice(0,5)).join(', ')||'ngày ngoài kỳ lương, không tính'):'mọi ngày trong kỳ'}`));
  const perShiftNoDate=g.perShift.some(p=>!p.dates);
  const perShiftTwice=g.holidayTiers.length&&g.perShift.some(p=>p.role==='ban_hang'&&(!p.dates||p.dates.some(d=>g.holidayDates.includes(d))));
  const hasSalesRule=g.holidayTiers.length||g.perShift.some(p=>p.role==='ban_hang'), hasKitchenRule=g.holidayKitchen||g.perShift.some(p=>p.role==='lam_banh');
  const holidayMissing=!g.holidayDates.length?g.perShift.length?'':'Ghi chú không có thưởng lễ trong kỳ này (nếu có lễ, thêm dòng “thưởng lễ 19-20/11” và các mức vào file)'
    :[!hasSalesRule?'bán hàng':'',!hasKitchenRule?'bếp':''].filter(Boolean).map(x=>'chưa có mức thưởng lễ cho '+x).join(', ');
  if(g.lateList.length) rules.push(`Danh sách xin trễ: ${g.lateList.length} lượt`);
  el.className='';
  el.innerHTML=`
    <div style="font-size:12px;line-height:1.7">
      <div style="font-weight:600;margin-bottom:4px">Kết quả gắn ghi chú (${noteBlocks.length} khối)</div>
      ${rules.map(x=>`<div style="color:var(--text-muted)">📌 ${escHtml(x)}</div>`).join('')}
      ${holidayMissing?`<div style="color:var(--caramel)">⚠️ ${escHtml(holidayMissing[0].toUpperCase()+holidayMissing.slice(1))}</div>`:''}
      ${perShiftNoDate?`<div style="color:var(--red)">⚠️ Thưởng mỗi ca không ghi ngày nên đang cộng cho mọi ca trong kỳ. Nếu chỉ áp dụng vài ngày, ghi thêm ngày, ví dụ “Ngày 19-20/11 bán hàng mỗi ca được 100.000”</div>`:''}
      ${perShiftTwice?`<div style="color:var(--red)">⚠️ Cùng ngày lễ có cả mức theo số ca và mức mỗi ca, app đang cộng cả hai. Hãy bỏ bớt một dòng nếu ghi trùng</div>`:''}
      <div style="color:var(--green)">✅ Đã gắn: ${r.matched.length}</div>
      ${r.matched.map(matchedNoteHtml).join('')}
      ${dupBlocks.length?`<div style="color:var(--red);margin-top:4px">⚠️ Nhiều khối cùng gắn vào một người — chọn lại người đúng:</div>`+
        li(dupBlocks,b=>`<div style="padding-left:12px">• ${escHtml(b.header)} → ${pick('setNoteBlockEmp',b.key,b.emp)}</div>`):''}
      ${r.ambiguous.length?`<div style="color:var(--caramel);margin-top:4px">⚠️ Trùng tên, chọn đúng người (chưa chọn thì sheet để trống ghi chú): ${r.ambiguous.length}</div>`:''}
      ${li(r.ambiguous,m=>`<div style="padding-left:12px">• ${escHtml(m.header)} → ${pick('setNoteBlockEmp',m.key,'',m.cands)}</div>`)}
      ${r.unmatched.length?`<div style="color:var(--red);margin-top:4px">❌ Không tìm được nhân viên: ${r.unmatched.length}</div>`:''}
      ${li(r.unmatched,m=>`<div style="padding-left:12px">• ${escHtml(m.header)} → ${pick('setNoteBlockEmp',m.key,'')}</div>`)}
      ${lateUnresolved.length?`<div style="color:var(--caramel);margin-top:4px">⚠️ Tên trong danh sách xin trễ chưa rõ là ai:</div>`:''}
      ${li(lateUnresolved,u=>`<div style="padding-left:12px">• “${escHtml(u.name)}” (${u.dates.map(d=>d.slice(0,5)).join(', ')}) → ${pick('setNoteNameEmp',u.key,'',u.cands.length?u.cands:names)}</div>`)}
      ${advanceLostHtml()}
      ${g.unparsed.length?`<div style="color:var(--text-dim);margin-top:4px">ℹ️ Dòng chung chưa hiểu: ${g.unparsed.map(escHtml).join(' · ')}</div>`:''}
    </div>`;
  el.querySelectorAll('details').forEach(d=>{ d.open=opened.has(d.dataset.key); });
}

// Một người đã gắn ghi chú: bình thường gọn một dòng, bấm vào thì sổ ra từng dòng và việc app làm với dòng đó
const NOTE_LV={ok:['✅','var(--text)'],info:['ℹ️','var(--text-muted)'],warn:['⚠️','var(--caramel)'],bad:['❌','var(--red)']};
function noteEffects(emp){
  const kitchen=roleOf(emp)==='lam_banh';
  return (empProfiles[emp]?.trace||[]).map(t=>({line:t.line,does:t.does.length
    ?t.does.map(d=>d.kitchenOnly&&!kitchen?{...d,lv:'info',does:'Cách tính tăng ca này chỉ dùng cho bếp, không áp dụng'}:d)
    :[{lv:'bad',does:'App không dùng dòng này'}]}));
}
function matchedNoteHtml(m,i,all){
  const first=all.findIndex(x=>x.empName===m.empName)===i;
  const lines=first?noteEffects(m.empName):[];
  const count=lv=>lines.filter(l=>l.does.some(d=>d.lv===lv)).length, bad=count('bad'), warn=count('warn');
  const title=`${escHtml(m.noteName)} → <strong style="color:var(--text)">${escHtml(m.empName)}</strong> (${first?lines.length:m.lines} dòng)`+
    `${m.partial?' <span style="color:var(--caramel)">⚠ khớp một phần</span>':''}${m.manual?' <span style="color:var(--text-dim)">(chọn tay)</span>':''}`+
    `${first&&!bad&&!warn?' <span style="color:var(--green)">✅ đọc đủ</span>':''}${bad?` <strong style="color:var(--red)">❌ ${bad} dòng chưa tính</strong>`:''}${warn?` <span style="color:var(--caramel)">⚠️ ${warn} dòng ngoài kỳ</span>`:''}`;
  if(!first) return `<div style="padding-left:12px;color:var(--text-muted)">• ${title}: ${noteDuplicates.includes(m.empName)?'người này có hai khối lương, app chỉ tính một khối':'đã gộp vào khối của người này ở trên'}</div>`;
  return `<details data-key="${escHtml(m.empName)}" style="padding-left:12px;color:var(--text-muted)"><summary style="cursor:pointer">${title}</summary>
    <div style="margin:2px 0 8px 14px;border-left:2px solid var(--border);padding-left:10px">${lines.map(l=>`<div style="margin:3px 0"><div style="color:var(--text)">${escHtml(l.line)}</div>${
      l.does.map(d=>`<div style="padding-left:12px;color:${NOTE_LV[d.lv][1]}">${NOTE_LV[d.lv][0]} ${escHtml(d.does)}</div>`).join('')}</div>`).join('')}</div></details>`;
}

// Mọi dòng ứng/mượn có trong ghi chú mà app chưa trừ, kèm lý do, để không dòng nào bị bỏ qua lặng lẽ
function advanceLostHtml(){
  const block=(list,color,title)=>list.length?`<div style="color:${color};margin-top:4px"><strong>${title}</strong></div>`+
    list.map(a=>`<div style="padding-left:12px;color:${color}">• ${a.who?`<strong>${escHtml(a.who)}</strong>: `:''}“${escHtml(a.line)}” (${escHtml(a.why)})</div>`).join(''):'';
  const unread=Object.keys(empProfiles).flatMap(emp=>noteEffects(emp).filter(l=>l.does.some(d=>d.lv==='bad'&&!d.adv)).map(l=>({who:emp,line:l.line,why:'bấm tên người này ở “Kết quả gắn ghi chú” để xem chi tiết'})));
  const red=advanceLost.filter(a=>!a.outside), out=advanceLost.filter(a=>a.outside);
  return block(red,'var(--red)',`🔴 ${red.length} dòng ứng lương chưa trừ, cần xem lại:`)+block(out,'var(--caramel)',`⚠️ ${out.length} dòng ứng không trừ vì ngoài kỳ lương này:`)+
    block(unread,'var(--red)',`❌ ${unread.length} dòng ghi chú app không hiểu, chưa tính gì:`);
}

// ── File phạt trễ của bếp ──
function renderKitchenLateStatus(){
  const st=document.getElementById('status-kitchen'); const box=document.getElementById('kitchen-report');
  if(st) st.textContent=kitchenLateFileName?`✅ ${kitchenLateFileName}`:'';
  if(!box) return;
  if(!kitchenLateRaw){ box.innerHTML=''; return; }
  const kitchen=allEmployeesData.map(e=>e.empName).filter(n=>roleOf(n)==='lam_banh');
  const matched=Object.keys(kitchenLate).map(n=>`${escHtml(n)} ${Object.values(kitchenLate[n]).reduce((a,b)=>a+b,0)}'`);
  const info=kitchenLateInfo||{dates:[],unread:[],lost:[],noPunch:[]};
  const day=ms=>NoteRules.dateStrOfMs(ms), span=info.dates.length?`${day(info.dates[0])} → ${day(info.dates[info.dates.length-1])}`:'';
  const cur=payPeriod?`${day(payPeriod.start)} → ${day(payPeriod.end)}`:'';
  const line=(html,red)=>`<div style="font-size:11px;line-height:1.6${red?';color:var(--red)':''}">${html}</div>`;
  const btn=(label,on)=>`<button class="exp-btn" style="font-size:11px" onclick="setKitchenLateShift(${on})">${label}</button>`;
  const list=a=>a.map(escHtml).join(' · ');
  let head=span?line(`Ngày ghi trong file: ${span}`):'';
  if(info.wrongPeriod) head+=line(`🔴 Các ngày này không thuộc kỳ đang tính (${cur}) nên app <strong>chưa trừ phút nào</strong>. Nếu đây đúng là file của kỳ này, chỉ là dòng ngày chưa sửa, bấm: ${btn(`Tính theo kỳ ${cur}`,true)}`,true);
  if(info.shifted) head+=line(`🟡 Đã dời ngày trong file sang kỳ ${cur} (cột đầu kỳ = ${day(payPeriod.start).slice(0,5)}). ${btn('Bỏ dời ngày',false)}`);
  if(info.lost.length) head+=line(`🔴 Dời ngày thì các phút này rơi ra ngoài kỳ, chưa trừ: ${list(info.lost)}`,true);
  if(info.unread.length) head+=line(`🔴 Chưa tính, cần kế toán xem: ${list(info.unread)}`,true);
  if(info.noPunch.length) head+=line(`🟡 Có phút trễ nhưng ngày đó không chấm công nên chưa trừ: ${list(info.noPunch)}`);
  box.innerHTML=head+`<div style="font-size:11px;color:var(--text-muted)">Đã gắn: ${matched.join(' · ')||'—'}</div>`+
    kitchenLateUnresolved.map(u=>`<div style="font-size:11px">⚠️ “${escHtml(u.name)}” (${u.mins}') → <select class="inp" style="padding:2px 4px;font-size:11px" onchange="setKitchenLateEmp('${escAttr(u.name)}',this.value)"><option value="">— chọn —</option>${(u.cands.length?u.cands:kitchen).map(n=>`<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('')}</select></div>`).join('');
}
function setupKitchenZone(){
  const zone=document.getElementById('drop-kitchen'), input=document.getElementById('file-kitchen');
  if(!zone||!input) return;
  const handle=file=>{
    const reader=new FileReader();
    reader.onload=e=>{
      try{
        const wb=XLSX.read(e.target.result,{type:'array',cellDates:false});
        const raw=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null});
        if(!Object.keys(NoteRules.parseKitchenLateSheet(raw)).length) throw new Error('Không thấy bảng "tên NV / ngày / phút trễ" trong file');
        kitchenLateRaw=raw; kitchenLateFileName=file.name; kitchenLateShiftTo=null;
        matchNotesToEmployees(); renderNotesReport(); if(allEmployeesData.length) calculate(); markDirty();
      }catch(err){ console.error(err); const st=document.getElementById('status-kitchen'); if(st) st.textContent='❌ '+err.message+(kitchenLateFileName?` · vẫn dùng ${kitchenLateFileName}`:''); }
      input.value='';
    };
    reader.readAsArrayBuffer(file);
  };
  zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('drag-over');});
  zone.addEventListener('dragleave',()=>zone.classList.remove('drag-over'));
  zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('drag-over');if(e.dataTransfer.files[0]) handle(e.dataTransfer.files[0]);});
  input.addEventListener('change',()=>{ if(input.files[0]) handle(input.files[0]); });
}
function clearKitchenLate(){ kitchenLateRaw=null; kitchenLateFileName=''; kitchenLateShiftTo=null; matchNotesToEmployees(); renderNotesReport(); if(allEmployeesData.length) calculate(); markDirty(); }

// ── Gộp tên trùng (cùng một người chấm công dưới 2 tên ở 2 chi nhánh) ──
function rawEmpNames(){
  const all=[...branchRaw.dong_da,...branchRaw.hung_vuong,...branchRaw.nui_thanh];
  return [...new Set(all.map(e=>e.empName.trim()))];
}
function renderAliasPanel(){
  const el=document.getElementById('alias-panel'); if(!el) return;
  const merged=Object.keys(aliasMap);
  const display=new Set(allEmployeesData.map(e=>e.empName));
  const sugg=NoteRules.suggestAliases([...display]).filter(x=>!aliasMap[x.from]);
  if(!merged.length&&!sugg.length){ el.innerHTML=''; return; }
  el.innerHTML=`<div style="font-size:12px;line-height:1.8">
    ${sugg.length?'<div style="font-weight:600">🔗 Có thể là cùng một người:</div>':''}
    ${sugg.map(x=>`<div style="padding-left:12px">• ${escHtml(x.from)} ↔ ${escHtml(x.to)} <button class="exp-btn" style="font-size:10px;padding:2px 8px" onclick="setAlias('${escAttr(x.from)}','${escAttr(x.to)}')">Gộp vào ${escHtml(x.to)}</button></div>`).join('')}
    ${merged.length?'<div style="font-weight:600;margin-top:4px">Đã gộp:</div>':''}
    ${merged.map(f=>`<div style="padding-left:12px">• ${escHtml(f)} → <strong>${escHtml(aliasMap[f])}</strong> <button class="exp-btn" style="font-size:10px;padding:2px 8px" onclick="setAlias('${escAttr(f)}','')">Tách ra</button></div>`).join('')}
  </div>`;
}
function renderAliasSelect(emp){
  const sel=document.getElementById('alias-select'); if(!sel) return;
  const others=allEmployeesData.map(e=>e.empName).filter(n=>n!==emp.empName);
  sel.innerHTML=`<option value="">— không gộp —</option>`+others.map(n=>`<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
  sel.value='';
}
function mergeCurrentInto(target){
  const emp=allEmployeesData[currentEmpIndex]; if(!emp||!target) return;
  [...(emp.sources||[emp.empName])].forEach(src=>{ aliasMap[src]=target; });
  Object.keys(aliasMap).forEach(k=>{ if(aliasMap[k]===emp.empName) aliasMap[k]=target; });
  const idx=allEmployeesData.findIndex(e=>e.empName===target);
  rebuildAndCalculate(Math.max(0,idx)); markDirty();
}

function applyNotesText(text,fileName){
  notesText=text; notesFileName=fileName||'';
  noteRawLines=parseNotesText(text);
  matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty();
}

function clearNotes(){
  notesText=''; notesFileName=''; noteRawLines=[]; noteBlocks=[]; noteOrphans=[];
  matchNotesToEmployees(); renderNotesReport(); calculate(); markDirty();
}

// Đọc text từ .txt/.md, hoặc rút text từ .docx (dùng JSZip đã có sẵn)
function decodeXmlEntities(t){
  return t.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
          .replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,d)=>String.fromCharCode(+d))
          .replace(/&amp;/g,'&');
}
async function docxToText(file){
  let zip;
  try { zip=await JSZip.loadAsync(await file.arrayBuffer()); }
  catch(e){ throw new Error('File .docx hỏng hoặc không phải định dạng Word (.docx)'); }
  const entry=zip.file('word/document.xml');
  if(!entry) throw new Error('Không tìm thấy nội dung trong file .docx');
  const xml=await entry.async('string');
  const body=xml.split(/<w:body[\s>]/)[1]||xml;
  // Mỗi <w:p> là một đoạn = một dòng; <w:p/> rỗng = dòng trống
  const paras=xml.length?(body.match(/<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)||[]):[];
  // Xuống dòng bằng Shift+Enter (<w:br/>) cũng là hết dòng, không được dính "giữ 500k" với "ứng 500k"
  const lines=paras.map(pr=>{
    const txt=(pr.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:br(?:\s[^>]*)?\/>|<w:cr\/>|<w:tab\/>/g)||[])
      .map(t=>/^<w:(?:br|cr)/.test(t)?'\n':t==='<w:tab/>'?' ':t.replace(/^<w:t(?:\s[^>]*)?>/,'').replace(/<\/w:t>$/,'')).join('');
    return decodeXmlEntities(txt).split('\n').map(l=>l.trim()).filter(Boolean).join('\n');
  });
  if(!lines.join('').trim()) throw new Error('File .docx không có chữ nào đọc được');
  return lines.join('\n');
}
async function readNoteFile(file){
  if(/\.docx$/i.test(file.name)) return await docxToText(file);
  if(/\.doc$/i.test(file.name))
    throw new Error('File .doc (Word cũ) chưa hỗ trợ — hãy lưu lại thành .docx hoặc .txt');
  const txt=await file.text();
  if(txt.indexOf('\u0000')>=0 && txt.indexOf('\u0000')<2000)
    throw new Error('File này không phải văn bản thuần — hãy dùng .txt, .md hoặc .docx');
  return txt;
}

function setupNotesZone(){
  const zone=document.getElementById('drop-notes'), input=document.getElementById('file-notes');
  if(!zone||!input) return;
  const load=async files=>{
    const file=files[0]; if(!file) return;
    try{ applyNotesText(await readNoteFile(file),file.name); }
    catch(err){ console.error(err); const st=document.getElementById('status-notes'); if(st) st.textContent='❌ '+err.message; }
    input.value='';
  };
  zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('drag-over');});
  zone.addEventListener('dragleave',()=>zone.classList.remove('drag-over'));
  zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('drag-over');if(e.dataTransfer.files.length)load(e.dataTransfer.files);});
  input.addEventListener('change',()=>{ if(input.files.length) load(input.files); });
}

// ═══ DROP ZONES ══════════════════════════════════════
function setupZone(zoneId, inputId, branch) {
  const zone = document.getElementById(zoneId);
  const input = document.getElementById(inputId);
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('drag-over'); if (e.dataTransfer.files.length) processFiles(e.dataTransfer.files, branch); });
  input.addEventListener('change', () => { if (input.files.length) processFiles(input.files, branch); });
}
setupZone('drop-dd','file-dd','dong_da');
setupZone('drop-hv','file-hv','hung_vuong');
setupZone('drop-nt','file-nt','nui_thanh');
setupAllBranchesZone();
setupNotesZone();
setupKitchenZone();

// ═══ TẢI CẢ 3 CHI NHÁNH ═══════════════════════════════
// Đọc hết file trong một mục kéo thả (file hoặc thư mục, kể cả thư mục con) → [{path,file}]
async function readDroppedEntry(entry) {
  if (entry.isFile) {
    const file = await new Promise((ok,fail) => entry.file(ok,fail));
    return [{path:entry.fullPath.replace(/^\//,''), file}];
  }
  const reader = entry.createReader(), children = [];
  // readEntries trả từng đợt (Chrome tối đa 100), gọi tới khi rỗng
  for (;;) {
    const batch = await new Promise((ok,fail) => reader.readEntries(ok,fail));
    if (!batch.length) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map(readDroppedEntry))).flat();
}
function setupAllBranchesZone() {
  const zone = document.getElementById('drop-all');
  const input = document.getElementById('file-all');
  const status = document.getElementById('status-all');
  let busy = false;
  const load = async getItems => {
    if (busy) return;
    busy = true;
    status.textContent = 'Đang đọc…';
    try { status.textContent = await processAllBranches(await getItems); }
    catch (err) { console.error(err); status.textContent = `⚠ Không đọc được thư mục: ${err.message}`; }
    finally { busy = false; input.value = ''; }
  };
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('drag-over');
    // Phải lấy entry ngay trong sự kiện drop, sau đó trình duyệt xoá danh sách
    const entries = Array.from(e.dataTransfer.items).map(i => i.webkitGetAsEntry()).filter(Boolean);
    if (entries.length) load(Promise.all(entries.map(readDroppedEntry)).then(lists => lists.flat()));
  });
  input.addEventListener('change', () => {
    if (input.files.length) load(Array.from(input.files, file => ({path:file.webkitRelativePath||file.name, file})));
  });
}
async function processAllBranches(items) {
  const {groups, unknown} = BranchFolder.groupByBranch(items);
  const done = [], missing = [];
  for (const branch of Object.keys(BRANCHES)) {
    const label = BRANCHES[branch].label;
    if (!groups[branch].length) { missing.push(label); continue; }
    const failed = await processFiles(groups[branch], branch);
    done.push(`${label} ${groups[branch].length-failed.length}/${groups[branch].length} file`);
  }
  const parts = [];
  if (done.length) parts.push(`✓ Đã đọc: ${done.join(', ')}`);
  if (missing.length) parts.push(`⚠ Không thấy file Excel của: ${missing.join(', ')}`);
  if (unknown.length) parts.push(`⚠ Bỏ qua ${unknown.length} file không nằm trong thư mục chi nhánh: ${unknown.slice(0,5).join(', ')}${unknown.length>5?'…':''}`);
  return parts.join(' · ');
}

// ═══ PROCESS FILES ════════════════════════════════════
function processFiles(files, branch) {
  // Trả về Promise, xong khi dữ liệu chi nhánh này đã vào bảng
  const promises = Array.from(files).map(file => new Promise(resolve => {
    const reader = new FileReader();
    reader.onerror = () => resolve({name:file.name, parsed:null});
    reader.onload = e => {
      try {
        const wb = XLSX.read(e.target.result, {type:'array',cellDates:false});
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, {header:1,raw:true,defval:null});
        const parsed = branch==='hung_vuong' ? parseSheetHungVuong(raw,file.name)
                     : branch==='nui_thanh'  ? parseSheetNuiThanh(raw,file.name)
                     : parseSheetDongDa(raw,file.name);
        parsed.fileName = file.name;
        resolve({name:file.name, parsed:(parsed&&parsed.rows.length>0)?parsed:null});
      } catch(err) { console.error(err); resolve({name:file.name, parsed:null}); }
    };
    reader.readAsArrayBuffer(file);
  }));
  return Promise.all(promises).then(results => {
    const valid = results.filter(r => r.parsed).map(r => { r.parsed.branch = branch; return r.parsed; });
    const failed = results.filter(r => !r.parsed).map(r => r.name);
    document.getElementById('file-'+BR_KEY[branch]).value='';
    if (!startPeriodIfNew(valid)) {
      updateZoneStatus(branch, failed, ['Đã huỷ, dữ liệu cũ giữ nguyên']);
      return results.map(r => r.name);
    }
    // File mới của cùng nhân viên thay bản cũ, NV khác giữ nguyên
    const hadData = branchRaw[branch].length > 0;
    const merged = BranchMerge.mergeBranch(branchRaw[branch], valid);
    branchRaw[branch] = merged.list;
    updateZoneStatus(branch, failed, uploadMessages(merged, hadData));
    // Giữ đúng người đang xem, kể cả khi danh sách dài thêm
    const viewing = allEmployeesData[currentEmpIndex]?.empName;
    rebuildAndCalculate(currentEmpIndex);
    const at = allEmployeesData.findIndex(e => e.empName === viewing);
    if (at >= 0 && at !== currentEmpIndex) rebuildAndCalculate(at);
    markDirty();
    return failed;
  });
}

// File vừa tải thuộc kỳ lương khác với dữ liệu đang có: hỏi trước, rồi bỏ chấm công kỳ cũ ở cả 3 chi nhánh.
// Chi nhánh nào đã nạp file kỳ mới thì không bị đụng tới. Trả về false nếu kế toán bấm Huỷ.
function startPeriodIfNew(valid) {
  const period = BranchMerge.mainPeriod(valid);
  if (!period) return true;
  const isOld = e => { const p = BranchMerge.periodOf(e.rows); return p && p !== period; };
  const old = Object.values(branchRaw).flat().filter(isOld);
  if (!old.length) return true;
  const label = p => { const [y,m] = p.split('-'); return `${+m}/${y}`; };
  const ok = confirm(`File vừa tải là kỳ lương ${label(period)}, còn trong app đang có chấm công kỳ ${label(BranchMerge.mainPeriod(old))} (${old.length} file).\n\n`
    + `Bấm OK để chuyển sang kỳ ${label(period)}: chấm công kỳ cũ ở cả 3 chi nhánh sẽ bị bỏ khỏi app. Ghi chú và file phạt bếp vẫn giữ, nhớ tải bản của kỳ mới.\n\n`
    + `Bấm Huỷ nếu tải nhầm file, dữ liệu đang có giữ nguyên.`);
  if (!ok) return false;
  Object.keys(branchRaw).forEach(b => { branchRaw[b] = branchRaw[b].filter(e => !isOld(e)); });
  updateAllZoneStatuses();
  return true;
}

function rebuildAndCalculate(selectedIndex=0) {
  const all = [...branchRaw.dong_da, ...branchRaw.hung_vuong, ...branchRaw.nui_thanh];
  if (!all.length) return;
  allEmployeesData = mergeEmployees(all);
  matchNotesToEmployees(); renderNotesReport();
  document.getElementById('calc-btn').disabled = false;
  const sel = document.getElementById('emp-selector');
  sel.innerHTML = allEmployeesData.map((e,i) => `<option value="${i}">${escHtml(e.empName)}</option>`).join('');
  currentEmpIndex=Math.min(Math.max(0,selectedIndex),allEmployeesData.length-1);
  sel.value=currentEmpIndex;
  calculate();
}

// ═══ PARSERS ══════════════════════════════════════════
function parseSheetDongDa(raw, fallback) {
  const empName = extractEmpName(raw, fallback);
  // Một số file xuất ra bị lệch 1 cột (ngày nằm ở cột B thay vì A) — dò cột chứa ngày
  let off = 0;
  outer: for (const r of raw) {
    if (!r) continue;
    for (let j=0; j<=1; j++) {
      if (r[j]!=null && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str(r[j]))) { off=j; break outer; }
    }
  }
  const rows = [];
  for (const r of raw) {
    if (!r || r[off]==null) continue;
    const dateStr = toDateStr(r[off]);
    if (!dateStr) continue;
    rows.push({ dateStr, thu:str(r[off+1]), vao:parseTime(r[off+2]), ra:parseTime(r[off+3]), kyHieu:str(r[off+17]) });
  }
  return { empName, rows };
}

function parseSheetHungVuong(raw, fallback) {
  let empName = '';
  for (let i=0; i<Math.min(raw.length,5); i++) {
    if (!raw[i]) continue;
    const m = str(raw[i][0]).match(/Tên\s+nhân\s+viên\s*[:\-]\s*(.+)/i);
    if (m) { empName = m[1].trim(); break; }
  }
  if (!empName) empName = fallback.replace(/\.[^/.]+$/,'');
  empName = toTitleCase(stripPhongBan(empName));
  const rows = [];
  for (let i=5; i<raw.length; i++) {
    const r = raw[i];
    if (!r || r[0]==null || isNaN(r[0]) || r[0]<1) continue;
    const dateStr = serialToDateStr(Math.floor(r[0]));
    if (!dateStr) continue;
    const vao = r[3] && r[3]>1 ? parseTimeFrac(r[3]-Math.floor(r[3])) : null;
    const ra  = r[4] && r[4]>1 ? parseTimeFrac(r[4]-Math.floor(r[4])) : null;
    const kyHieu = (!vao&&!ra&&(!r[8]||r[8]===0)) ? 'V' : '';
    rows.push({ dateStr, thu:str(r[1]), vao, ra, kyHieu });
  }
  return { empName, rows };
}

function parseSheetNuiThanh(raw, fallback) {
  const empName = extractEmpName(raw, fallback);
  const rows = [];
  let dataStart = 0;
  for (let i=0; i<Math.min(raw.length,15); i++) {
    if (raw[i] && raw[i][0] && /\d+\/\d+\/\d{4}/.test(str(raw[i][0]))) { dataStart=i; break; }
  }
  for (let i=dataStart; i<raw.length; i++) {
    const r = raw[i];
    if (!r || r[0]==null) continue;
    const dateStr = mdYYYYtoDateStr(str(r[0]).trim());
    if (!dateStr) continue;
    const sessions=[[r[2],r[3]],[r[4],r[5]],[r[6],r[7]]]
      .map(([vao,ra])=>({vao:parseTime(vao),ra:parseTime(ra)}))
      .filter(s=>s.vao&&s.ra);
    rows.push({
      dateStr, thu:str(r[1]),
      vao: sessions[0]?.vao||parseTime(firstNE(r[2],r[4],r[6])),
      ra: sessions[sessions.length-1]?.ra||parseTime(lastNE(r[3],r[5],r[7])),
      sessions,
      kyHieu: str(r[17])
    });
  }
  return { empName, rows };
}

// ═══ HELPERS ══════════════════════════════════════════
function firstNE(...v) { return v.find(x => x!=null&&x!==0&&x!=='') ?? null; }
function lastNE(...v)  { let r=null; for(const x of v) if(x!=null&&x!==0&&x!=='') r=x; return r; }
function str(v) { return v!=null?String(v).trim():''; }

function extractEmpName(raw, fallback) {
  let name='';
  outer: for(let i=0;i<Math.min(raw.length,25);i++){
    if(!raw[i]) continue;
    for(let j=0;j<raw[i].length;j++){
      const c=raw[i][j]; if(!c) continue;
      const m=str(c).match(/Tên\s+nhân\s+viên\s*[:\-]\s*(.+?)(?:\s{2,}|\t|(?=\s*(?:Bộ\s*phận|Phòng\s*ban|Mã)\s*[:\-])|$)/i);
      if(m){name=m[1].trim();break outer;}
    }
  }
  if(!name) name=fallback.replace(/\.[^/.]+$/,'');
  return toTitleCase(stripPhongBan(name));
}

function toTitleCase(s) { return s.toLowerCase().replace(/(^|\s)([^\s])/g,(_,sp,c)=>sp+c.toUpperCase()); }
function stripPhongBan(s) {
  s=s.replace(/^(?:Phòng\s*ban|Bộ\s*phận|Phòng|Ban)\s*[:\-]?\s*/gi,'').trim();
  s=s.replace(/\s+(?:Bộ\s*phận|Phòng\s*ban|Phòng|Mã\s*(?:NV|nhân\s*viên))\s*[:\-].*/gi,'').trim();
  return s;
}

function toDateStr(v) {
  if(v==null) return '';
  const s=str(v);
  // Máy Đống Đa xuất "05/03/2026" (đủ 2 chữ số) = DD/MM; dạng viết gọn "3/5/2026" = M/D (kiểu Núi Thành)
  if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)){
    const p=s.split('/');
    let d,m;
    const y=+p[2];
    if(/^\d{2}\/\d{2}\//.test(s)){ d=+p[0]; m=+p[1]; } else { m=+p[0]; d=+p[1]; }
    if(m>12&&d<=12){ const t=d; d=m; m=t; } // format ngược với dự đoán — tự đảo lại
    if(d<1||d>31||m<1||m>12) return '';
    return `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`;
  }
  if(!isNaN(v)&&v>1&&v<200000){ try{ const dt=XLSX.SSF.parse_date_code(Math.floor(v)); if(dt&&dt.y>2000) return `${String(dt.d).padStart(2,'0')}/${String(dt.m).padStart(2,'0')}/${dt.y}`; }catch{} }
  return '';
}
function serialToDateStr(n){ try{const dt=XLSX.SSF.parse_date_code(n);if(dt&&dt.y>2000)return `${String(dt.d).padStart(2,'0')}/${String(dt.m).padStart(2,'0')}/${dt.y}`;}catch{} return '';}
function mdYYYYtoDateStr(s){
  const p=s.split('/'); if(p.length!==3)return '';
  let[m,d,y]=[+p[0],+p[1],+p[2]]; if(isNaN(m)||isNaN(d)||isNaN(y))return '';
  if(m>12&&d<=12){ const t=m; m=d; d=t; } // file ghi D/M thay vì M/D — tự đảo lại
  if(d<1||d>31||m<1||m>12) return '';
  return `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`;
}

function parseTime(v) {
  if(v==null||v==='') return null;
  const s=str(v); const m=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if(m) return {h:+m[1],m:+m[2],s:+(m[3]||0)};
  const n=Number(v); if(!isNaN(n)&&n>0&&n<1) return parseTimeFrac(n);
  return null;
}
function parseTimeFrac(f){ const t=Math.round(f*86400); return {h:Math.floor(t/3600),m:Math.floor((t%3600)/60),s:t%60}; }
function toMin(t){ return t?t.h*60+t.m+t.s/60:null; }
function fmtTime(t){ return t?String(t.h).padStart(2,'0')+':'+String(t.m).padStart(2,'0'):'—'; }
function fmtMoney(n){ return Math.round(n||0).toLocaleString('vi-VN')+' ₫'; }
function parseDateMs(s){ const[d,mo,y]=s.split('/').map(Number); return new Date(y,mo-1,d).getTime(); }
function escJs(s){ return s.replace(/\\/g,'\\\\').replace(/'/g,"\\'"); }
function escHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
// Cho chuỗi nằm trong 'chuỗi JS' bên trong thuộc tính HTML (onclick="fn('...')")
function escAttr(s){ return escHtml(escJs(s)); }

// Keep every salary view on the same per-day formula.
function getEarlyDeduct(row) {
  if (row.earlyDeductMoney!=null) return row.earlyDeductMoney;
  return Math.max(0, Math.round((row.expectedSalaryWage||0)-row.baseWage-(row.lateDeductMoney||0)));
}
// Tiền thưởng của một ngày: nhập tay/theo ngày + phần thưởng lễ + thưởng có ngày trong ghi chú
function getDayBonus(row) { return (row.bonusAmt||0)+(row.holidayAmt||0)+(row.noteBonusAmt||0); }
function getDayWage(row) {
  return (row.expectedSalaryWage||0)+(row.otEarnings||0)+getDayBonus(row)
    -(row.lateDeductMoney||0)-getEarlyDeduct(row)-(row.pLate3k||0)-(row.lateFileDeduct||0);
}

// ═══ MERGE ════════════════════════════════════════════
function mergeEmployees(list) {
  const map = {};
  list.forEach(emp => {
    const display = aliasMap[emp.empName.trim()] || emp.empName.trim();   // gộp tên trùng
    const key = display.toLowerCase();
    if (!map[key]) map[key] = { empName:display, rows:[], branches:new Set(), sources:new Set() };
    map[key].sources.add(emp.empName.trim());
    map[key].rows = map[key].rows.concat(emp.rows.map(r=>({...r,branch:emp.branch})));
    map[key].branches.add(emp.branch);
  });
  return Object.values(map).map(emp => {
    const seen={};
    emp.rows.forEach(r=>{ const k=r.dateStr+'|'+r.branch; if(!seen[k]||(!seen[k].vao&&!seen[k].ra&&(r.vao||r.ra))) seen[k]=r; });
    emp.rows=Object.values(seen).sort((a,b)=>parseDateMs(a.dateStr)-parseDateMs(b.dateStr));
    emp.branchLabel=[...emp.branches].map(b=>BRANCHES[b]?.label||b).join(', ');
    return emp;
  });
}

// ═══ CALCULATE ════════════════════════════════════════
function fmtHM(m){ const h=Math.floor(m/60), mm=m%60; return h+'h'+(mm?String(mm).padStart(2,'0'):''); }
// Bếp luôn tính theo giờ cố định cả ngày (lấy từ ghi chú, không có thì theo chi nhánh)
function kitchenShift(prof, branch){
  const d=KITCHEN_DEFAULT[branch]||[8*60,18*60];
  const start=prof&&prof.dayStart!=null?prof.dayStart:d[0];
  const end=prof&&prof.dayEnd!=null?prof.dayEnd:(prof&&prof.dayStart!=null?start+600:d[1]);
  return { name:`Bếp (${fmtHM(start)}–${fmtHM(end)})`, start, end, grace:3, kitchen:true };
}
function holidayTierAmount(shifts){
  const t=(globalRules.holidayTiers||[]).find(t=>shifts>=t.min&&shifts<=(t.max==null?Infinity:t.max));
  return t?t.amount:0;
}
const MEAL_CUTOFF=13*60+30;   // về trước 13h30 thì ngày đó không có tiền ăn

function calculate() {
  if (!allEmployeesData.length) return;
  const holidaySet = new Set(globalRules.holidayDates||[]);

  allEmployeesData.forEach(emp => {
    const prof=empProfiles[emp.empName]||{items:[],excuseDates:[],otDates:[],unparsed:[],info:[]};
    // Dòng ghi chú chưa hiểu mà có nhắc ngày → gắn cảnh báo vào đúng ngày đó
    const noteDateMap={};
    [...(prof.unparsed||[]),...(prof.info||[])].forEach(line=>{
      NoteRules.datesIn(line).forEach(dm=>{ const ms=NoteRules.dayMsOf(dm,payPeriod); if(ms==null) return;
        const k=NoteRules.dateStrOfMs(ms); (noteDateMap[k]=noteDateMap[k]||[]).push(line); });
    });
    const usedNoteDates=new Set();
    const role=roleOf(emp.empName);
    const isBep=role==='lam_banh';
    const fulltime=!isBep&&!!prof.fulltime;
    // Lương luôn theo ghi chú; số nhập tay chỉ dùng khi ghi chú không có lương của người này
    const hourlyRate=prof.hourlyRate||0;                  // vd "40k/giờ"
    const manualWage=wageState[emp.empName]||0;
    const wageSource=(hourlyRate||prof.monthWage)?'note':manualWage?'manual':'missing';
    const monthWage=prof.monthWage||manualWage||DEFAULT_MONTH_WAGE;
    const wageHour = hourlyRate||monthToHourly(monthWage, role, fulltime);
    const wageMin  = wageHour/60;
    const otDateSet=new Set([...(isBep?[]:globalRules.salesOtDates||[]),...(prof.otDates||[])]);
    const excuseSet=new Set(prof.excuseDates||[]);
    const lateFileOf=isBep?(kitchenLate[emp.empName]||{}):{};
    let totalPenalty3k=0,totalBonusExtra=0,totalShifts=0;
    let workDays=0,lateDays=0,earlyDays=0,otDays=0,noMealDays=0,missingOutDays=0;
    let totalOTEarnings=0,totalLateDeduct=0,totalExpectedSalary=0,totalLateFileDeduct=0,totalLateFileMins=0;
    let holidayShifts=0,holidayDaysWorked=0,trialDays=0;   // trialDays: đếm lại theo ghi chú ở dưới
    emp.processedRows=[];

    emp.rows.forEach(row => {
      const {dateStr,thu,kyHieu,branch}=row;
      const isOtDay = !isBep && otDateSet.has(dateStr);     // ngày ghi chú cho tính thêm giờ
      let {vao,ra}=row;
      // Chỉ có 1 lần chấm: bếp chấm sau 12h thì đó là giờ RA (quên chấm vào).
      // Kế toán có thể bấm ⇄ để đổi lại (punchSwap lưu lựa chọn).
      const swapKey=emp.empName+'|'+dateStr;
      const single=(vao&&!ra)||(!vao&&ra);
      // Bán hàng: không có ca nào bắt đầu sau 17h, nên 1 lần chấm từ 20h trở đi là giờ ra
      const autoSwap=vao&&!ra&&toMin(vao)>=(isBep?12*60:20*60);
      const doSwap=single&&(punchSwap[swapKey]!==undefined?punchSwap[swapKey]:autoSwap);
      if(doSwap){ const t=vao; vao=ra; ra=t; }
      const punchVao=vao, punchRa=ra;
      const br=branch||'dong_da';
      const notiKey=emp.empName+'|'+dateStr;
      const manualBonus=bonusState[notiKey]||0;
      const overrideRa=clockOutOverride[notiKey];
      const overrideVao=clockInOverride[notiKey];
      // Báo trước: kế toán tick tay > ghi chú (XT cả tháng, "xin trễ 9/11", danh sách "Ngày x: ... xin đi trễ")
      const autoExcused=!!(prof.excuseAll||excuseSet.has(dateStr)||lateExcuse[notiKey]);
      const excused=notificationState[notiKey]!==undefined?!!notificationState[notiKey]:autoExcused;

      // Giờ nhập tay cho ngày quên chấm vào/ra
      if(vao&&!ra&&overrideRa) ra=overrideRa;
      if(!vao&&ra&&overrideVao) vao=overrideVao;

      const vaoMin=toMin(vao), raMin=toMin(ra);
      let workedMins=0,lateMins=0,lateFromStart=0,diffFromEnd=0,baseWage=0,pLate3k=0;
      let shiftCount=0,otEarnings=0,lateDeductMoney=0,expectedSalaryWage=0,earlyDeductMoney=null;
      // Dữ liệu ca chuẩn để dựng công thức Excel trong sheet báo cáo
      let shiftStart=null,shiftEnd=null,shiftGrace=3,otMode='none';
      let statusBadge='',statusLabel='',shiftName='',ghuchu='';
      let bonusAmt=0;
      const lateFileMins=(vao||ra)?(lateFileOf[dateStr]||0):0;
      const dayMs=NoteRules.dayMsOf(dateStr,payPeriod);
      const isTrial=!!(prof.trial&&dayMs>=prof.trial.from&&dayMs<=prof.trial.to);
      const lateFileDeduct=lateFileMins*2*wageMin;          // phút trễ trong file phạt bếp × 2 lần lương giờ

      if(!vao&&!ra){
        statusBadge='vang'; statusLabel=kyHieu==='V'?'Vắng':(kyHieu||'—');
      } else if(isTrial){
        // Ngày thử việc: không tính công thường, trả riêng nửa lương ngày + tiền ăn
        statusBadge='ok'; statusLabel='Thử việc'; ghuchu='🧪 '+prof.trial.label;
      } else if(!vao||!ra){
        statusBadge='warn'; statusLabel=vao?'Thiếu giờ ra':'Thiếu giờ vào';
        ghuchu=vao?'⚠️ Nhập giờ ra để tính':'⚠️ Nhập giờ vào để tính';
        missingOutDays++;
        if(isBep){
          // Bếp lương theo ngày: ngày quên chấm vẫn tính công, chỉ chưa tính trễ/về sớm/OT
          workDays++; shiftCount=1; expectedSalaryWage=monthWage/30;
          totalExpectedSalary+=expectedSalaryWage; earlyDeductMoney=0;
          if(holidaySet.has(dateStr)) holidayDaysWorked++;
        }
      } else {
        workDays++;
        workedMins=Math.max(0,Math.round(raMin-vaoMin));
        if(raMin<MEAL_CUTOFF) noMealDays++;

        let shift=isBep?kitchenShift(prof,br):detectShift(vaoMin,raMin,br,role,row.sessions||[]);
        // Ngày thường: bán hàng ca 1 về từ 15h → tính 2 ca rồi trừ về sớm (như kế toán).
        // Ngày được tính tăng ca / ngày lễ thì giữ 1 ca + tăng ca, để không đẩy bậc thưởng lễ.
        if(shift&&!isBep&&!hourlyRate&&!isOtDay&&shift.name.startsWith('Ca 1 (')&&raMin>=15*60)
          shift={ name:'Ca 1+2 (8h–18h)', start:8*60, end:18*60, grace:3 };
        // Núi Thành, ca 2 và ca gãy tính theo đủ 5 tiếng làm
        if(shift&&!isBep&&!hourlyRate&&br==='nui_thanh')
          shift=ShiftRules.nuiThanhAfternoonShift(shift,vaoMin,raMin,{sessions:row.sessions||[],otDay:isOtDay});
        if(shift){
          shiftName=shift.name; shiftCount=isBep?1:countShifts(shiftName);
          shiftStart=shift.start; shiftEnd=shift.end; shiftGrace=shift.grace??3;
          otMode = isBep ? (prof.otX2===false?'bep1':'bep') : (isOtDay?'bh_le':'none');
          if(isBep) expectedSalaryWage=monthWage/30;          // bếp: lương ngày = lương tháng ÷ 30
          // Ca 2+3 (13h-22h) = 9h nhưng tính 2 ca × 5h = 10h
          else expectedSalaryWage=(shift.paidMins||0)>0 ? shift.paidMins/60*wageHour : shiftName.includes('2+3')?shiftCount*5*wageHour:((shift.end-shift.start)/60-(shift.lunchBreak||0)/60)*wageHour;
          totalExpectedSalary+=expectedSalaryWage;

          const allowed=shift.start+shift.grace;
          // Trễ dù 1 phút → trừ tiền theo phút (grace chỉ miễn phạt 3k)
          if(vaoMin>shift.start){
            lateFromStart=Math.round(vaoMin-shift.start);
            lateDeductMoney=lateFromStart*wageMin; totalLateDeduct+=lateDeductMoney;
            lateDays++; if(!statusBadge){statusBadge='late'; statusLabel='Trễ';}
            // Phạt 3k chỉ khi trễ quá grace (>3 phút), tối đa 60 phút phạt
            if(vaoMin>allowed){
              lateMins=Math.min(Math.round(vaoMin-allowed),60);
              if(lateMins>0){ pLate3k=excused?0:lateMins*3000; totalPenalty3k+=pLate3k; }
            }
          }

          diffFromEnd=Math.round(raMin-shift.end);
          if(isBep){
            // Bếp: phân tầng OT khi về muộn (1x giờ đầu, 2x từ giờ thứ 2 — trừ khi ghi chú chỉ có "x1")
            if(diffFromEnd>0){
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT';}
              const tier1Mins=otMode==='bep1'?diffFromEnd:Math.min(diffFromEnd,60);
              const tier2Mins=otMode==='bep1'?0:Math.max(0,diffFromEnd-60);
              const lateOT=(tier1Mins+tier2Mins*2)*wageMin;
              otEarnings+=lateOT; totalOTEarnings+=lateOT;
            } else if(diffFromEnd<0){
              earlyDays++;if(!statusBadge){statusBadge='early';statusLabel='Về sớm';}else statusLabel+=' + Về sớm';
            }
            earlyDeductMoney=diffFromEnd<0?-diffFromEnd*wageMin:0;
          } else if(isOtDay){
            // Bán hàng ngày được tính thêm giờ: đến sớm + về muộn đều tính OT
            // 1) Về muộn: raMin > shift.end
            if(diffFromEnd>0){
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (về muộn)';}else statusLabel+=' + OT (về muộn)';
              const lateOTMins=diffFromEnd;
              otEarnings+=lateOTMins*wageMin; totalOTEarnings+=lateOTMins*wageMin;
            }
            // 2) Đến sớm: vaoMin < shift.start — giờ làm thêm trước ca
            if(vaoMin<shift.start){
              const earlyArrMins=Math.round(shift.start-vaoMin);
              if(earlyArrMins>0){
                otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (đến sớm)';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT (đến sớm)';}
                otEarnings+=earlyArrMins*wageMin; totalOTEarnings+=earlyArrMins*wageMin;
              }
            }
            // 3) Về sớm: raMin < shift.end — không phạt, badge OT thay vì Về sớm
            if(diffFromEnd<0){
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (đến sớm về)';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT';}
            }
          } else {
            // Bán hàng ngày thường
            if(diffFromEnd<0){earlyDays++;if(!statusBadge){statusBadge='early';statusLabel='Về sớm';}else statusLabel+=' + Về sớm';}
            // diffFromEnd > 0 ngày thường: không note, không tính tiền
          }
        }
        // Lương cơ bản theo giờ làm thực tế (bán hàng):
        // - Đến sớm không tính trước ca (kẹp tại shift.start; phần đến sớm ngày lễ đã trả qua otEarnings)
        // - Trễ phút nào mất phút đó (grace 3' chỉ miễn phạt 3k, không miễn trừ giờ)
        // - Bán hàng ngày thường: kẹp cả 2 đầu [shift.start, shift.end]
        if(isBep){
          baseWage=expectedSalaryWage-lateDeductMoney-(earlyDeductMoney||0);
        } else {
          const isBanHangNormal=(shift&&!isOtDay);
          const effectiveVaoMin=shift&&vaoMin<shift.start ? shift.start : vaoMin;
          const payVaoMin=isBanHangNormal ? Math.max(effectiveVaoMin,shift.start) : effectiveVaoMin;
          const payRaMin=isBanHangNormal ? Math.min(raMin,shift.end) : raMin;
          const payMinsRaw=Math.max(0,Math.round(payRaMin-payVaoMin));
          // Ca 2+3: +60phút bù overlap
          const payMins=(shift&&shift.paidMins)|| (shiftName.includes('2+3')?payMinsRaw+60:Math.max(0,payMinsRaw-(shift&&shift.lunchBreak||0)));
          if (shift&&shift.paidMins) workedMins=shift.paidMins;
          baseWage=(payMins/60)*wageHour;
        }
        if(hourlyRate){
          // Nhân viên theo giờ: trả đúng số phút làm, không trừ trễ/về sớm, không OT/phạt
          totalExpectedSalary+=workedMins*wageMin-expectedSalaryWage;
          totalLateDeduct-=lateDeductMoney; totalOTEarnings-=otEarnings; totalPenalty3k-=pLate3k;
          expectedSalaryWage=workedMins*wageMin; baseWage=expectedSalaryWage;
          lateDeductMoney=0; otEarnings=0; pLate3k=0; earlyDeductMoney=0; lateMins=0;
        }
        if(!statusBadge){statusBadge='ok';statusLabel='Đúng giờ';}
        if(shiftName) statusLabel+=' · '+shiftName;
        totalShifts+=shiftCount;
        if(holidaySet.has(dateStr)){ holidayShifts+=shiftCount; holidayDaysWorked++; }
        bonusAmt = manualBonus;
        totalBonusExtra+=bonusAmt;
        const manualNotes=[];
        if(overrideVao&&punchVao==null) manualNotes.push('📝 Giờ vào nhập tay');
        if(overrideRa&&punchRa==null) manualNotes.push('📝 Giờ ra nhập tay');
        if(isOtDay) manualNotes.push('⏱ Ngày tính thêm giờ');
        if(lateMins>0&&autoExcused&&notificationState[notiKey]===undefined) manualNotes.push('✋ Xin trễ (theo ghi chú)');
        if(manualNotes.length) ghuchu=manualNotes.join(' · ');
      }
      if(lateFileMins>0&&!isTrial){
        totalLateFileDeduct+=lateFileDeduct; totalLateFileMins+=lateFileMins;
        ghuchu=(ghuchu?ghuchu+' · ':'')+`⏰ Vô ca trễ ${lateFileMins}' (file phạt bếp)`;
      }
      // ── Mức tin cậy của ngày: 'do' = phải kiểm tra, 'vang' = nên liếc qua ──
      const checks=[];
      if(noteDateMap[dateStr]){ usedNoteDates.add(dateStr); checks.push({lv:'do',msg:'Ghi chú nhắc ngày này: '+noteDateMap[dateStr].join(' · ')}); }
      if(!isTrial&&(vao||ra)){
        if(!vao||!ra) checks.push({lv:'do',msg:vao?'Thiếu giờ ra':'Thiếu giờ vào'});
        else {
          if(doSwap&&punchSwap[swapKey]===undefined) checks.push({lv:'vang',msg:'App tự hiểu lần chấm duy nhất là giờ '+(punchRa?'ra':'vào')});
          if(!isBep&&!hourlyRate&&shiftName){
            if(shiftName.startsWith('Ca 1+2')&&raMin<17*60+30&&!isOtDay) checks.push({lv:'vang',msg:'Về giữa ca 2 ('+fmtTime(ra)+'): app tính 2 ca rồi trừ về sớm'});
            if(!isOtDay&&shiftStart!=null&&shiftStart-vaoMin>=60) checks.push({lv:'vang',msg:'Đến sớm '+Math.round(shiftStart-vaoMin)+' phút trước ca (ngày thường app không tính tăng ca)'});
            if(shiftName.startsWith('Ca 2 (')&&raMin>=19*60) checks.push({lv:'vang',msg:'Về giữa ca 3 ('+fmtTime(ra)+'): app tính 1 ca, kế toán đôi khi tính 2 ca'});
          }
          if(lateFromStart>=30) checks.push({lv:'vang',msg:'Trễ '+lateFromStart+' phút: xem có được miễn trừ lương không'});
          if(!isBep&&otEarnings>0&&wageMin>0&&otEarnings/wageMin>=120) checks.push({lv:'vang',msg:'Tăng ca '+Math.round(otEarnings/wageMin)+' phút'});
        }
      }
      emp.processedRows.push({...row,vao:punchVao,ra:punchRa,swapped:doSwap,vaoEffective:vao,raEffective:ra,workedMins,lateMins,lateFromStart,diffFromEnd,baseWage,pLate3k,bonusAmt,otEarnings,lateDeductMoney,earlyDeductMoney,lateFileMins,lateFileDeduct:lateFileMins?lateFileDeduct:0,excused,shiftCount,statusBadge,statusLabel,shiftName,ghuchu,expectedSalaryWage,shiftStart,shiftEnd,shiftGrace,otMode,isOtDay,checks});
    });

    const totalEarlyDeduct=emp.processedRows.reduce((t,r)=>t+getEarlyDeduct(r),0);
    // ── Điểm tin cậy của nhân viên (100 = app chắc chắn, kế toán khỏi xem) ──
    const empChecks=[];
    if(wageSource==='missing'&&empProfiles[emp.empName]) empChecks.push({lv:'do',msg:'Ghi chú không có lương (đang tạm tính '+fmtMoney(DEFAULT_MONTH_WAGE)+')'});
    if(!empProfiles[emp.empName]) empChecks.push({lv:'do',msg:noteMatchReport.ambiguous.some(a=>a.cands.includes(emp.empName))?'Có ghi chú trùng tên, cần chọn đúng người':'Chưa có ghi chú'});
    if(noteDuplicates.includes(emp.empName)) empChecks.push({lv:'do',msg:'Có 2 khối ghi chú'});
    Object.keys(noteDateMap).filter(d=>!usedNoteDates.has(d)).forEach(d=>empChecks.push({lv:'do',msg:'Ghi chú nhắc ngày '+d.slice(0,5)+' (không có dòng chấm công): '+noteDateMap[d].join(' · ')}));
    advanceLost.filter(a=>a.emp===emp.empName).forEach(a=>empChecks.push({lv:a.outside?'vang':'do',msg:`Ứng chưa trừ: ${a.line} (${a.why})`}));
    (prof.unparsed||[]).filter(l=>!NoteRules.datesIn(l).length).forEach(l=>empChecks.push({lv:'do',msg:'Ghi chú chưa tự tính: '+l}));
    const dayChecks=emp.processedRows.flatMap(r=>r.checks||[]);
    const nRed=empChecks.filter(c=>c.lv==='do').length+dayChecks.filter(c=>c.lv==='do').length;
    const nYellow=empChecks.filter(c=>c.lv==='vang').length+dayChecks.filter(c=>c.lv==='vang').length;
    const confidence=Math.max(0,100-15*nRed-3*nYellow);
    const paidDays=isBep?workDays+1:0;
    const baseSalary=isBep?monthWage/30*paidDays:totalExpectedSalary;
    // Chuyên cần: bếp thực làm đủ mọi ngày của kỳ lương (không tính ngày cộng thêm ở paidDays), bán hàng ≥ 20 ca
    const periodDays=payPeriod?payPeriod.days:30;
    const autoBonus200k=hourlyRate?0:(isBep?(workDays>=periodDays?200000:0):(totalShifts>=20?200000:0));
    // Tiền ăn: chỉ bếp (và bán hàng fulltime) có phụ cấp; về trước 13h30 thì ngày đó không có
    const hasMeal=!!prof.allowance&&!prof.noMeal&&(isBep||fulltime);
    const mealDays=hasMeal?Math.max(0,workDays-noMealDays):0;
    const meals=hasMeal?prof.allowance/30*mealDays:0;
    // Thưởng lễ theo số ca trong các ngày lễ của ghi chú (bếp/rep ib một mức riêng)
    const holidayBonus=hourlyRate?0:(isBep?(holidayDaysWorked>0?(globalRules.holidayKitchen||0):0):holidayTierAmount(holidayShifts));
    // Chia thưởng lễ về từng ngày lễ đã làm (bếp chia đều, bán hàng theo số ca), chẵn nghìn,
    // ngày cuối nhận phần còn lại để tổng luôn đúng bằng mức thưởng
    if(holidayBonus>0){
      const days=emp.processedRows.filter(r=>holidaySet.has(r.dateStr)&&r.shiftCount>0);
      const shares=days.reduce((t,r)=>t+r.shiftCount,0);
      let left=holidayBonus;
      days.forEach((r,i)=>{
        r.holidayAmt=i===days.length-1?left:Math.round(holidayBonus*r.shiftCount/shares/1000)*1000;
        left-=r.holidayAmt;
        r.ghuchu=(r.ghuchu?r.ghuchu+' · ':'')+'🎁 Thưởng lễ';
      });
    }
    // Thưởng trong ghi chú có ghi ngày → vào đúng ngày đó; không ghi ngày thì để ở phần tổng
    const noteItems=(prof.items||[]).map(i=>({...i}));
    noteItems.filter(i=>i.kind==='thuong'&&i.date).forEach(i=>{
      const day=NoteRules.dateStrOfMs(NoteRules.dayMsOf(i.date,payPeriod));
      const r=emp.processedRows.find(x=>x.dateStr===day&&x.shiftCount>0);
      if(!r) return;
      r.noteBonusAmt=(r.noteBonusAmt||0)+i.amount; i.onDay=true;
      r.ghuchu=(r.ghuchu?r.ghuchu+' · ':'')+'🎁 '+i.label;
    });
    // Thưởng mỗi ca / mỗi ngày: nhân theo số ca của từng ngày rồi ghi thẳng vào ngày đó
    const perShiftRules=[...(prof.perShift||[]),...(hourlyRate?[]:(globalRules.perShift||[]).filter(p=>p.role===role))];
    perShiftRules.forEach(p=>{
      let sum=0;
      emp.processedRows.forEach(r=>{
        if(!(r.shiftCount>0)||(p.dates&&!p.dates.includes(r.dateStr))) return;
        const times=p.unit==='ca'?r.shiftCount:1, amount=p.amount*times;
        r.noteBonusAmt=(r.noteBonusAmt||0)+amount; sum+=amount;
        r.ghuchu=(r.ghuchu?r.ghuchu+' · ':'')+`🎁 Thưởng ${times} ${p.unit==='ca'?'ca':'ngày'} × ${fmtMoney(p.amount)}`;
      });
      if(sum) noteItems.push({kind:'thuong',label:p.label,amount:sum,date:null,onDay:true});
    });
    const noteBonus=noteItems.filter(i=>i.kind==='thuong').reduce((t,i)=>t+i.amount,0);
    const noteDeduct=noteItems.filter(i=>i.kind==='tru').reduce((t,i)=>t+i.amount,0);      // số âm
    const advances=noteItems.filter(i=>i.kind==='ung'||i.kind==='no').reduce((t,i)=>t+i.amount,0); // số âm
    const bhxh=prof.bhxh||0;
    // Ngày thử việc thường chưa có dữ liệu chấm công → tính theo khoảng ngày ghi trong ghi chú
    if(prof.trial) trialDays=Math.round((prof.trial.to-prof.trial.from)/86400000)+1;
    const trialPay=trialDays*(monthWage/30/2+(hasMeal?prof.allowance/30:0));
    const grossWage=trialPay+baseSalary+totalOTEarnings+totalBonusExtra+holidayBonus+noteBonus+autoBonus200k+meals
      -totalLateDeduct-totalEarlyDeduct-totalLateFileDeduct-totalPenalty3k-bhxh+noteDeduct+advances;
    emp.stats={workDays,lateDays,earlyDays,otDays,totalShifts,totalPenalty3k,totalBonusExtra,totalOTEarnings,totalLateDeduct,totalEarlyDeduct,
      totalExpectedSalary,autoBonus200k,grossWage,role,wageHour,monthWage,wageSource,fulltime,hourlyRate,paidDays,baseSalary,periodDays,
      meals,mealDays,noMealDays,allowance:hasMeal?prof.allowance:0,holidayBonus,holidayShifts,noteItems,noteBonus,noteDeduct,advances,bhxh,
      totalLateFileDeduct,totalLateFileMins,missingOutDays,trialDays,trialPay,confidence,nRed,nYellow,empChecks};
  });

  renderOverview(); renderDetail(); renderAliasPanel();
  document.getElementById('results').style.display='block';
  document.getElementById('overview-panel').style.display=allEmployeesData.length>1?'block':'none';
  document.getElementById('empty-note').style.display='none';
}

// ═══ RENDER OVERVIEW ══════════════════════════════════
const overviewBonus=s=>s.totalBonusExtra+s.autoBonus200k+s.holidayBonus+s.noteBonus;
const overviewDeduct=s=>s.totalLateDeduct+s.totalEarlyDeduct+s.totalLateFileDeduct;
const overviewRole=s=>s.role==='lam_banh'?'🍞 Bếp':'🛍 Bán hàng';
function overviewNote(emp){
  const s=emp.stats;
  return [s.autoBonus200k>0?'🎉 +200k':'',
    noteDuplicates.includes(emp.empName)?'⚠️ 2 khối ghi chú':'',
    !empProfiles[emp.empName]?'⚠️ Chưa có ghi chú':'',
    s.missingOutDays?`⚠️ ${s.missingOutDays} ngày thiếu giờ`:''].filter(Boolean).join(' ');
}

// Giá trị dùng để xếp của từng cột (khóa = data-sort ở tiêu đề trong index.html)
const OVERVIEW_TEXT_COLS=['name','role','branch','note'];
const OVERVIEW_VALUES={
  name:e=>e.empName, role:e=>stripEmoji(overviewRole(e.stats)), branch:e=>e.branchLabel, note:overviewNote,
  month:e=>e.stats.hourlyRate?null:e.stats.monthWage,     // người trả theo giờ không có lương tháng → nằm cuối
  hour:e=>e.stats.wageHour, days:e=>e.stats.workDays, shifts:e=>e.stats.totalShifts,
  violations:e=>e.stats.lateDays+e.stats.earlyDays, base:e=>e.stats.baseSalary,
  deduct:e=>overviewDeduct(e.stats), penalty:e=>e.stats.totalPenalty3k, advance:e=>-e.stats.advances, bonus:e=>overviewBonus(e.stats),
  gross:e=>e.stats.grossWage, conf:e=>e.stats.confidence,
};
// Thứ tự đang hiện trên bảng tổng hợp; file Excel xuất ra cũng theo thứ tự này
function employeesInOrder(){
  return overviewSort?OverviewSort.sortBy(allEmployeesData,OVERVIEW_VALUES[overviewSort.key],overviewSort.dir):allEmployeesData;
}
function initOverviewSort(){
  const head=document.getElementById('overview-head');
  if(!head||typeof OverviewSort==='undefined') return;   // trình duyệt còn giữ index.html bản cũ: bỏ qua, không chặn việc khôi phục dữ liệu
  const sortFrom=event=>{
    const th=event.target.closest('th[data-sort]'); if(!th) return;
    const key=th.dataset.sort;
    overviewSort=OverviewSort.nextSort(overviewSort,key,OVERVIEW_TEXT_COLS.includes(key));
    renderOverview();
  };
  head.querySelectorAll('th[data-sort]').forEach(th=>{ th.tabIndex=0; });
  head.addEventListener('click',sortFrom);
  head.addEventListener('keydown',event=>{ if(event.key==='Enter'||event.key===' '){ event.preventDefault(); sortFrom(event); } });
}

function renderOverview() {
  document.querySelectorAll('#overview-head th[data-sort]').forEach(th=>{
    if(overviewSort&&th.dataset.sort===overviewSort.key) th.setAttribute('aria-sort',overviewSort.dir>0?'ascending':'descending');
    else th.removeAttribute('aria-sort');
  });
  const indexOf=new Map(allEmployeesData.map((e,i)=>[e,i]));
  document.getElementById('overview-body').innerHTML = employeesInOrder().map((emp,pos) => {
    const s=emp.stats, i=indexOf.get(emp);
    const bonusTotal=overviewBonus(s), deduct=overviewDeduct(s), note=overviewNote(emp), roleLabel=overviewRole(s);
    const confHtml=confidenceBadge(s);
    const wv=wageExpr[emp.empName]??(wageState[emp.empName]??s.monthWage);
    return `<tr class="${i===currentEmpIndex?'selected-row':''}" onclick="selectEmp(${i})" style="cursor:pointer">
      <td class="c-muted">${pos+1}</td>
      <td class="c-bold">${escHtml(emp.empName)}</td>
      <td style="font-size:11px">${roleLabel}</td>
      <td style="font-size:11px;color:var(--text-muted)">${emp.branchLabel||'—'}</td>
      <td>${s.wageSource==='note'?(s.hourlyRate?fmtMoney(s.hourlyRate)+'/giờ':fmtMoney(s.monthWage)):`<input type="text" inputmode="text" class="wage-emp-inp" style="${s.wageSource==='missing'?'border-color:var(--red);color:var(--red)':''}" title="Ghi chú chưa có lương của người này — nhập lương THÁNG" value="${escHtml(wv)}" onchange="setWage('${escAttr(emp.empName)}',this.value)" onclick="event.stopPropagation()">`}</td>
      <td style="font-size:11px;color:var(--text-muted)" title="Lương tháng ÷ 30 ÷ ${hoursPerDay(s.role,s.fulltime)}">${fmtMoney(s.wageHour)}</td>
      <td>${s.workDays}</td>
      <td><strong>${s.totalShifts}</strong></td>
      <td class="${s.lateDays+s.earlyDays>0?'c-red':''}">${s.lateDays+s.earlyDays}</td>
      <td>${fmtMoney(s.baseSalary)}</td>
      <td class="${deduct>0?'c-red':'c-muted'}">${deduct>0?'-'+fmtMoney(deduct):'—'}</td>
      <td class="${s.totalPenalty3k>0?'c-red':''}">${s.totalPenalty3k>0?'-'+fmtMoney(s.totalPenalty3k):'—'}</td>
      <td class="${s.advances<0?'c-red':'c-muted'}" title="${escHtml(s.noteItems.filter(i=>i.kind==='ung'||i.kind==='no').map(i=>i.label).join(' · '))}">${s.advances<0?'-'+fmtMoney(-s.advances):'—'}</td>
      <td class="${bonusTotal>0?'c-green':''}">${bonusTotal>0?'+'+fmtMoney(bonusTotal):'—'}</td>
      <td class="c-bold c-caramel">${fmtMoney(s.grossWage)}</td>
      <td>${confHtml}</td>
      <td style="font-size:11px;color:var(--caramel)">${note}</td>
    </tr>`;
  }).join('');
  renderWageMissing();
  const adv=document.getElementById('advance-lost');
  if(adv){ adv.innerHTML=advanceLostHtml(); adv.style.display=adv.innerHTML?'block':'none'; }
}

// Báo rõ ai chưa có lương trong ghi chú để không lọt số tạm tính vào bảng lương
function renderWageMissing(){
  const names=allEmployeesData.filter(e=>e.stats.wageSource==='missing').map(e=>e.empName);
  const el=document.getElementById('wage-missing');
  el.style.display=names.length?'block':'none';
  el.innerHTML=names.length?`🔴 <strong>${names.length} người chưa có lương trong ghi chú</strong>, đang tạm tính ${fmtMoney(DEFAULT_MONTH_WAGE)}/tháng: ${names.map(escHtml).join(', ')}.<br>Bổ sung vào file ghi chú, chọn đúng tên ở mục Ghi Chú Nhân Viên, hoặc nhập lương ở ô viền đỏ bên dưới.`:'';
}

// Điểm tin cậy: xanh ≥ 90 (khỏi xem), vàng 70–89 (liếc các ngày vàng), đỏ < 70 (phải xem các ngày đỏ)
function confidenceLevel(s){ return s.confidence>=90?'xanh':s.confidence>=70?'vang':'do'; }
function confidenceBadge(s){
  if(s.confidence===undefined) return '';
  const lv=confidenceLevel(s);
  const color={xanh:'var(--green)',vang:'#c99a00',do:'var(--red)'}[lv];
  const icon={xanh:'🟢',vang:'🟡',do:'🔴'}[lv];
  const tip=`${s.nRed} mục phải kiểm tra, ${s.nYellow} mục nên xem`;
  return `<span title="${tip}" style="font-weight:600;color:${color};white-space:nowrap">${icon} ${s.confidence}</span>`;
}

function selectEmp(i) { currentEmpIndex=i; document.getElementById('emp-selector').value=i; renderDetail(); renderOverview(); document.querySelector('.detail-header').scrollIntoView({behavior:'smooth',block:'start'}); }

function changeEmployee() { currentEmpIndex=parseInt(document.getElementById('emp-selector').value); renderDetail(); renderOverview(); }

// Danh sách mục kế toán cần xem cho một nhân viên (đỏ trước, vàng sau)
function checkListHtml(emp){
  const s=emp.stats; if(s.confidence===undefined) return '';
  const items=[...(s.empChecks||[]).map(c=>({...c,d:''})),
    ...emp.processedRows.flatMap(r=>(r.checks||[]).map(c=>({...c,d:r.dateStr.slice(0,5)})))];
  if(!items.length) return `<div class="final-sub" style="color:var(--green)">🟢 Tin cậy ${s.confidence}/100 — không có ngày nào cần xem lại</div>`;
  items.sort((a,b)=>(a.lv==='do'?0:1)-(b.lv==='do'?0:1));
  return `<div class="final-sub" style="display:block;margin-top:6px">${confidenceBadge(s)} <strong>Cần kiểm tra:</strong>
    <ul style="margin:4px 0 0 4px;padding:0;list-style:none">${items.map(c=>`<li style="color:${c.lv==='do'?'var(--red)':'#a07a00'}">${c.lv==='do'?'🔴':'🟡'} ${c.d?'<strong>'+c.d+'</strong> ':''}${escHtml(c.msg)}</li>`).join('')}</ul></div>`;
}

// ═══ RENDER DETAIL ════════════════════════════════════
function renderDetail() {
  const emp=allEmployeesData[currentEmpIndex]; if(!emp) return;
  const s=emp.stats;
  const bonusTotal=s.totalBonusExtra+s.autoBonus200k+s.holidayBonus+s.noteBonus;
  document.getElementById('role-select').value=s.role;
  const detailWageEl=document.getElementById('detail-wage');
  document.getElementById('detail-wage-box').style.display=s.wageSource==='note'?'none':'';
  if(detailWageEl) detailWageEl.value=wageExpr[emp.empName]??(wageState[emp.empName]??s.monthWage);
  const detailRateEl=document.getElementById('detail-rate');
  const wageText=s.wageSource==='note'&&!s.hourlyRate?fmtMoney(s.monthWage)+' ':'';
  if(detailRateEl) detailRateEl.textContent=s.hourlyRate?`${fmtMoney(s.wageHour)}/giờ (theo giờ)`:`${wageText}= ${fmtMoney(s.wageHour)}/giờ (÷30÷${hoursPerDay(s.role,s.fulltime)})`;
  renderAliasSelect(emp);

  document.getElementById('sum-grid').innerHTML=`
    <div class="sum-card"><div class="sum-val">${s.workDays}</div><div class="sum-lbl">Ngày làm</div></div>
    <div class="sum-card"><div class="sum-val"><strong>${s.totalShifts}</strong></div><div class="sum-lbl">Tổng ca</div></div>
    <div class="sum-card"><div class="sum-val ${s.lateDays+s.earlyDays>0?'c-red':''}">${s.lateDays+s.earlyDays}</div><div class="sum-lbl">Vi phạm</div></div>
    <div class="sum-card"><div class="sum-val c-green">${fmtMoney(bonusTotal)}${s.autoBonus200k>0?'<span class="tag-bonus">+200k🎉</span>':''}</div><div class="sum-lbl">Thưởng</div></div>
    <div class="sum-card hl"><div class="sum-val">${fmtMoney(s.grossWage)}</div><div class="sum-lbl">Thực nhận</div></div>`;

  const finalDeduct=s.totalLateDeduct+s.totalEarlyDeduct+s.totalLateFileDeduct;
  const extra=[];
  if(s.trialPay) extra.push(`<span>Thử việc (${s.trialDays} ngày): <strong class="c-green">+${fmtMoney(s.trialPay)}</strong></span>`);
  if(s.meals) extra.push(`<span>Tiền ăn (${s.mealDays} ngày): <strong class="c-green">+${fmtMoney(s.meals)}</strong></span>`);
  // Khoản đã nằm ở từng ngày thì gom một dòng kèm ngày; phần dưới chỉ còn khoản không có ngày
  const bonusDays=emp.processedRows.filter(r=>getDayBonus(r)>0);
  const dayBonusSum=bonusDays.reduce((t,r)=>t+getDayBonus(r),0);
  const dayBonusText=bonusDays.length<=6?` (${bonusDays.map(r=>`${r.dateStr.slice(0,5)}: ${fmtMoney(getDayBonus(r))}`).join(' · ')})`:` (${bonusDays.length} ngày, xem cột Thưởng)`;
  s.noteItems.filter(i=>!i.onDay).forEach(i=>extra.push(`<span title="${escHtml(i.label)}">${escHtml(i.label.length>28?i.label.slice(0,28)+'…':i.label)}: <strong class="${i.amount<0?'c-red':'c-green'}">${i.amount<0?'-':'+'}${fmtMoney(Math.abs(i.amount))}</strong></span>`));
  if(s.bhxh) extra.push(`<span>BHXH: <strong class="c-red">-${fmtMoney(s.bhxh)}</strong></span>`);
  if(s.totalLateFileMins) extra.push(`<span>Vô ca trễ (file bếp) ${s.totalLateFileMins}': <strong class="c-red">-${fmtMoney(s.totalLateFileDeduct)}</strong></span>`);
  const prof=empProfiles[emp.empName];
  const unparsed=prof?[...(prof.unparsed||[])]:[];
  document.getElementById('final-box').innerHTML=`
    <div>
      <div class="final-name">${escHtml(emp.empName)}</div>
      <div class="final-sub">
        <span>Nơi làm: <strong>${emp.branchLabel}</strong></span>
        <span>Lương gốc${s.role==='lam_banh'?` (${s.workDays}+1 ngày)`:''}: <strong>${fmtMoney(s.baseSalary)}</strong></span>
        ${s.totalOTEarnings>0?`<span>OT: <strong class="c-green">+${fmtMoney(s.totalOTEarnings)}</strong></span>`:''}
        ${finalDeduct>0?`<span>Trừ trễ/sớm: <strong class="c-red">-${fmtMoney(finalDeduct)}</strong></span>`:''}
        <span>Phạt 3k: <strong class="c-red">${s.totalPenalty3k>0?'-'+fmtMoney(s.totalPenalty3k):'0'}</strong></span>
        ${dayBonusSum?`<span>Thưởng theo ngày: <strong class="c-green">+${fmtMoney(dayBonusSum)}</strong>${dayBonusText}</span>`:''}
        ${s.autoBonus200k>0?'<span class="c-green">🎉 Chuyên cần +200k</span>':''}
        ${extra.join('')}
      </div>
      ${unparsed.length?`<div class="final-sub" style="color:var(--caramel)">⚠️ Ghi chú chưa tự tính được, kiểm tra tay: ${unparsed.map(escHtml).join(' · ')}</div>`:''}
      ${!prof?'<div class="final-sub" style="color:var(--caramel)">⚠️ Chưa gắn được ghi chú — kiểm tra lại lương</div>':''}
      ${checkListHtml(emp)}
    </div>
    <div style="text-align:right"><div class="final-lbl">Thực nhận</div><div class="final-amount">${fmtMoney(s.grossWage)}</div></div>`;

  const bmap={late:'b-late',early:'b-early',ot:'b-ot',vang:'b-vang',warn:'b-warn',ok:'b-ok'};
  const tbody=document.getElementById('detail-body');
  tbody.innerHTML='';
  emp.processedRows.forEach(r=>{
    if(r.statusBadge==='vang'&&!r.vao&&!r.ra) return;
    const nk=emp.empName+'|'+r.dateStr;
    // Trễ (phút) = phút thực từ đầu ca; Phút phạt = phút sau grace (dùng tính 3k)
    const lateC=r.lateFromStart>0?`<span class="c-red">-${r.lateFromStart}'</span>`:`<span class="c-muted">0</span>`;
    const penMinsC=r.lateMins>0?`<span class="c-red">${r.lateMins}'</span>`:`<span class="c-muted">0</span>`;
    const earlySecs=(!r.vao&&!r.ra)?null:(r.diffFromEnd<0?Math.abs(r.diffFromEnd):0);
    const earlyC=(r.vao||r.ra)?(earlySecs>0?`<span class="c-red">-${earlySecs}'</span>`:`<span class="c-muted">0</span>`):`<span class="c-muted">—</span>`;
    const wm=s.wageHour/60;
    const otMins=(r.vao||r.ra)?(wm>0?Math.round(r.otEarnings/wm):0):null;
    const otC=(r.vao||r.ra)?(otMins>0?`<span class="c-green">+${otMins}'</span>`:`<span class="c-muted">0</span>`):`<span class="c-muted">—</span>`;
    // Lương gốc = lương theo ca chuẩn (luôn chẵn), chưa trừ/cộng gì
    const earlyDeduct=getEarlyDeduct(r);
    // dayWage = expectedSalaryWage - trừ trễ - trừ về sớm - phạt3k + OT + thưởng
    // (không dùng baseWage và trừ thêm vì lateDeduct đã baked vào baseWage)
    const dayWage=getDayWage(r);
    const baseC=r.expectedSalaryWage>0?`<span class="c-bold">${fmtMoney(r.expectedSalaryWage)}</span>`:`<span class="c-muted">—</span>`;
    const lateDeductC=(r.lateDeductMoney||0)>0?`<span class="c-red">-${fmtMoney(r.lateDeductMoney)}</span>`:`<span class="c-muted">0</span>`;
    const earlyDeductC=earlyDeduct>0?`<span class="c-red">-${fmtMoney(earlyDeduct)}</span>`:`<span class="c-muted">0</span>`;
    const pen3kC=(r.pLate3k||0)>0?`<span class="c-red">-${fmtMoney(r.pLate3k)}</span>`:`<span class="c-muted">0</span>`;
    const dayWageC=dayWage>0?`<span class="c-bold c-caramel">${fmtMoney(dayWage)}</span>`:`<span class="c-muted">—</span>`;
    const chk=r.lateMins>0?`<input type="checkbox" onchange="toggleNoti('${escAttr(emp.empName)}','${r.dateStr}',this.checked)" ${r.excused?'checked':''}>`:` <span class="c-muted">—</span>`;
    const bval=bonusState[nk]||'';
    const autoBonus=getDayBonus(r)-(bonusState[nk]||0);   // thưởng app tự cộng, ngoài số nhập tay
    const bInp=(r.vao||r.ra)?`${autoBonus>0?`<div class="c-green c-bold" style="margin-bottom:3px">+${fmtMoney(autoBonus)}</div>`:''}<input type="number" class="bonus-inp" value="${bval}" placeholder="${autoBonus>0?'cộng thêm':'0'}" title="${autoBonus>0?'Thưởng từ ghi chú đã cộng ở trên. Ô này để cộng thêm ngoài ghi chú':'Thưởng nhập tay cho ngày này'}" onchange="updateBonus('${escAttr(emp.empName)}','${r.dateStr}',this.value)">`:`<span class="c-muted">—</span>`;
    const brLbl=BRANCHES[r.branch]?.label||'—';

    // Editable clock-out if vao exists but no original ra
    let raCell;
    if(r.vao && !r.ra) {
      const ov=clockOutOverride[nk];
      const ovVal=ov?`${String(ov.h).padStart(2,'0')}:${String(ov.m).padStart(2,'0')}`:'';
      raCell=`<input type="time" class="time-inp" value="${ovVal}" placeholder="--:--" onchange="setClockOut('${escAttr(emp.empName)}','${r.dateStr}',this.value)" title="Nhập giờ ra"> <button class="db-del" title="Lần chấm này thật ra là giờ RA" onclick="swapPunch('${escAttr(emp.empName)}','${r.dateStr}')">⇄</button>`;
    } else { raCell=fmtTime(r.raEffective); }
    // Editable clock-in if ra exists but no original vao
    let vaoCell;
    if(!r.vao && r.ra) {
      const ov=clockInOverride[nk];
      const ovVal=ov?`${String(ov.h).padStart(2,'0')}:${String(ov.m).padStart(2,'0')}`:'';
      vaoCell=`<input type="time" class="time-inp" value="${ovVal}" placeholder="--:--" onchange="setClockIn('${escAttr(emp.empName)}','${r.dateStr}',this.value)" title="Nhập giờ vào"> <button class="db-del" title="Lần chấm này thật ra là giờ VÀO" onclick="swapPunch('${escAttr(emp.empName)}','${r.dateStr}')">⇄</button>`;
    } else { vaoCell=fmtTime(r.vaoEffective||r.vao); }

    const tr=document.createElement('tr');
    const rc=r.checks||[];
    if(rc.length){ tr.style.background=rc.some(c=>c.lv==='do')?'rgba(220,60,60,.10)':'rgba(230,180,0,.12)'; tr.title=rc.map(c=>c.msg).join('\n'); }
    tr.innerHTML=`
      <td style="color:var(--text-muted)">${r.dateStr}</td>
      <td style="color:var(--text-dim);font-size:11px">${escHtml(r.thu)}</td>
      <td style="font-size:11px;color:var(--text-muted)">${brLbl}</td>
      <td style="font-family:monospace">${vaoCell}</td>
      <td style="font-family:monospace">${raCell}</td>
      <td><span class="badge ${bmap[r.statusBadge]||'b-ok'}">${r.statusLabel}</span></td>
      <td>${lateC}</td><td>${penMinsC}</td><td>${earlyC}</td><td>${otC}</td><td>${chk}</td>
      <td>${bInp}</td>
      <td>${baseC}</td><td>${lateDeductC}</td><td>${earlyDeductC}</td><td>${pen3kC}</td>
      <td>${dayWageC}</td>
      <td style="font-size:11px;color:var(--caramel)">${rc.map(c=>(c.lv==='do'?'🔴 ':'🟡 ')+escHtml(c.msg)).join('<br>')}${rc.length&&r.ghuchu?'<br>':''}${escHtml(r.ghuchu||'')}</td>`;
    tbody.appendChild(tr);
  });

  // ── Hàng tổng cộng ─────────────────────────────────────────
  const wm2=s.wageHour/60;
  let sumLateM=0,sumPenM=0,sumEarlyM=0,sumOTM=0,sumBase=0,sumLateD=0,sumEarlyD=0,sumBonus=0,sumPen3k=0,sumDayWage=0;
  emp.processedRows.forEach(r=>{
    if(r.statusBadge==='vang'&&!r.vao&&!r.ra) return;
    sumLateM+=(r.lateFromStart||0);
    sumPenM+=(r.lateMins||0);
    sumEarlyM+=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
    sumOTM+=wm2>0?Math.round(r.otEarnings/wm2):0;
    sumBase+=(r.expectedSalaryWage||0);
    sumLateD+=r.lateDeductMoney||0;
    const ed=getEarlyDeduct(r);
    sumEarlyD+=ed;
    sumBonus+=getDayBonus(r);
    sumPen3k+=(r.pLate3k||0);
    sumDayWage+=getDayWage(r);
  });
  const totRow=document.createElement('tr');
  totRow.style.cssText='font-weight:700;background:rgba(217,119,6,0.07);border-top:2px solid var(--caramel)';
  totRow.innerHTML=`
    <td colspan="6" style="color:var(--caramel);letter-spacing:1px;font-size:11px">Σ TỔNG CỘNG</td>
    <td><span class="c-red">-${sumLateM}'</span></td>
    <td><span class="c-red">${sumPenM>0?sumPenM+"'":'0'}</span></td>
    <td><span class="c-red">-${sumEarlyM}'</span></td>
    <td><span class="c-green">+${sumOTM}'</span></td>
    <td></td><td><span class="c-green">${fmtMoney(sumBonus)}</span></td>
    <td><span class="c-bold">${fmtMoney(sumBase)}</span></td>
    <td><span class="c-red">${sumLateD>0?'-'+fmtMoney(sumLateD):'0'}</span></td>
    <td><span class="c-red">${sumEarlyD>0?'-'+fmtMoney(sumEarlyD):'0'}</span></td>
    <td><span class="c-red">${sumPen3k>0?'-'+fmtMoney(sumPen3k):'0'}</span></td>
    <td><span class="c-bold c-caramel">${fmtMoney(sumDayWage)}</span></td>
    <td></td>`;
  tbody.appendChild(totRow);
}

function swapPunch(n,d){
  const k=n+'|'+d; const r=(allEmployeesData.find(e=>e.empName===n)?.processedRows||[]).find(x=>x.dateStr===d);
  punchSwap[k]=!(r&&r.swapped);                   // đảo lại cách hiểu hiện tại delete clockInOverride[k]; delete clockOutOverride[k];
  calculate(); markDirty();
}
function toggleNoti(n,d,checked){const k=n+'|'+d;notificationState[k]=checked===undefined?!notificationState[k]:!!checked;calculate();markDirty();}
function updateBonus(n,d,v){bonusState[n+'|'+d]=parseFloat(v)||0;calculate();markDirty();}

// ═══ EXPORT ═══════════════════════════════════════════
// ── Style cho Excel: theo file lương chính thức của kế toán ──
// Arial, 2 cỡ chữ: 11 cho mọi thứ, 14 cho tên nhân viên và số "Còn lại".
// Màu: chữ đen, chữ phụ xám, nền vàng bơ cho tiêu đề / dòng tổng. Đỏ chỉ dành cho tiền bị trừ,
// xanh cho tiền thưởng, cam cho chỗ cần kế toán kiểm tra.
const XL={ink:'#262626',muted:'#6B7280',line:'E7E5E0',lineMid:'BDB9B0',gold:'D4B44A',
          butter:'#FFF3C4',cream:'#FFFBEB',note:'#F7F6F3',red:'#B42318',green:'#047857',amber:'#B45309'};
const BIG=14;
// Đặt từng cạnh viền: edge(cell,{bottom:'E7E5E0'})
function edge(cell,sides){
  cell.s.border={...cell.s.border};
  Object.entries(sides).forEach(([k,rgb])=>{ cell.s.border[k]={style:'thin',color:{rgb}}; });
  return cell;
}
function xlCell(v,opts={}){
  const c={v:v??'',t:typeof v==='number'?'n':'s'};
  const font={bold:!!opts.bold,sz:opts.sz||11,name:'Arial',color:{rgb:(opts.color||XL.ink).replace('#','')}};
  const alignment={horizontal:opts.align||'left',vertical:'center',wrapText:!!opts.wrap};
  if(opts.indent) alignment.indent=opts.indent;
  c.s={font,alignment,fill:{fgColor:{rgb:(opts.bg||'#FFFFFF').replace('#','')},patternType:'solid'}};
  if(opts.fmt) c.z=opts.fmt;
  return c;
}
const TOT_STYLE={bold:true,bg:XL.cream};
function hdr(v){return xlCell(v,{bold:true,bg:XL.butter,align:'center'});}
function totCell(v,fmt){return xlCell(v,{...TOT_STYLE,fmt:typeof v==='number'?fmt:undefined});}
function boldCell(v,fmt){return xlCell(v,{bold:true,fmt:typeof v==='number'?fmt:undefined});}
function labelCell(v){return xlCell(v,{color:XL.muted});}
// Kẻ bảng: chỉ đường ngang mảnh giữa các dòng, đường dọc chỉ ở đầu mỗi nhóm cột (groupCols),
// đường đậm hơn ở cuối tuần (strongRows, dòng 0-based) và trên dòng tổng.
function styleTable(ws,headR,totR,cols,groupCols,strongRows=[]){
  for(let r=headR;r<=totR;r++) cols.forEach((n,c)=>{
    const cell=ws[XLSX.utils.encode_cell({r,c})]; if(!cell) return;
    edge(cell,{bottom:r===headR?XL.gold:(r===totR||r===totR-1||strongRows.includes(r))?XL.lineMid:XL.line});
    if(groupCols.includes(n)) edge(cell,{left:r===headR?XL.gold:XL.lineMid});
  });
}
// Căn cột: chữ dài (tên, ca, ghi chú) căn trái, còn lại căn giữa — tiêu đề, dữ liệu và dòng tổng cùng một kiểu
function alignCols(ws,fromR,toR,cols,leftCols){
  for(let r=fromR;r<=toR;r++) cols.forEach((n,c)=>{
    const cell=ws[XLSX.utils.encode_cell({r,c})];
    if(!cell) return;
    const left=leftCols.includes(n);
    cell.s.alignment.horizontal=left?'left':'center';
    if(left) cell.s.alignment.indent=1;
  });
}
// Bề rộng chữ (px) đo bằng đúng phông Arial 11 của file xuất
const textCtx=document.createElement('canvas').getContext('2d');
function textPx(text,bold,sz=11){ textCtx.font=(bold?'bold ':'')+sz+'pt Arial'; return textCtx.measureText(String(text)).width; }
const CELL_PAD=14, INDENT_PX=9;
// Thư viện quy đổi px → độ rộng cột theo 6px/ký tự, Excel dùng 7px (Calibri 11): tự đổi để cột không bị rộng dư
const colPx=px=>({wch:px/7-5/6});
const LINE_PT=16.5;                                   // chiều cao một dòng chữ Arial 11
const ROW_PT=18, BIG_PT=25;                          // dòng dữ liệu / dòng chữ cỡ 14
function cellPx(cell){
  const text=cell.t==='n'?XLSX.SSF.format(cell.z||'General',cell.v):String(cell.v);
  return textPx(text,cell.s.font.bold,cell.s.font.sz)+CELL_PAD+(cell.s.alignment.indent||0)*INDENT_PX;
}
// Bề rộng (px) vừa với chữ dài nhất trong cột
function fitWidth(ws,c,fromR,toR,min,max){
  let w=min;
  for(let r=fromR;r<=toR;r++){
    const cell=ws[XLSX.utils.encode_cell({r,c})];
    if(cell) w=Math.max(w,cellPx(cell));
  }
  return Math.min(max,Math.ceil(w));
}
// Tên cột dài thì xuống 2 dòng, để cột chỉ rộng bằng số liệu bên dưới
function headerPx(name){
  const words=name.split(' '); let best=textPx(name,true);
  for(let i=1;i<words.length;i++)
    best=Math.min(best,Math.max(textPx(words.slice(0,i).join(' '),true),textPx(words.slice(i).join(' '),true)));
  return Math.ceil(best)+CELL_PAD;
}
function wrapHeader(ws,r,cols){
  cols.forEach((n,c)=>Object.assign(ws[XLSX.utils.encode_cell({r,c})].s.alignment,{wrapText:true,vertical:'center'}));
  (ws['!rows']=ws['!rows']||[])[r]={hpt:2*LINE_PT+3};
}
// Sheet nhân viên không có cột ghi chú: lý do thưởng / giờ nhập tay gắn vào chính ô đó (rê chuột để xem)
function cellNote(cell,rowNote,pattern){
  const text=String(rowNote||'').split(' · ').filter(p=>pattern.test(p)).map(stripEmoji).join(', ');
  if(text){ cell.c=[{a:'Bảng lương',t:text}]; cell.c.hidden=true; }
  return cell;
}
function stripEmoji(t){ return String(t||'').replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu,'').trim(); }
// Ô công thức (SheetJS lưu công thức KHÔNG có dấu '=' đầu — tự bỏ nếu có)
function fmlCell(f,v,fmt,style={}){
  // Giá trị cache: tiền làm tròn về đồng, số khác giữ 2 số lẻ (Excel sẽ tính lại khi mở)
  const n=typeof v==='number'?(fmt===NUM?Math.round(v):Math.round(v*100)/100):0;
  const c=xlCell(n,{...style,fmt}); c.f=String(f).replace(/^=/,'');
  return c;
}
const NUM='#,##0';
const NUM_CLR='#,##0;-#,##0;"–"';   // trong bảng: số 0 hiện gạch ngang (tô xám ở finishWorkbook) để chỉ số khác 0 nổi lên
const SHIFT_FMT='0.##;-0.##;"–"';
const SHIFT_HOURS=5;   // mỗi ca bán hàng tính 5 giờ công

function setCell(ws,R,C,cell){
  const addr=XLSX.utils.encode_cell({r:R,c:C});
  ws[addr]=cell;
  const ref=ws['!ref']?XLSX.utils.decode_range(ws['!ref']):{s:{r:999,c:999},e:{r:0,c:0}};
  if(R<ref.s.r)ref.s.r=R; if(C<ref.s.c)ref.s.c=C;
  if(R>ref.e.r)ref.e.r=R; if(C>ref.e.c)ref.e.c=C;
  ws['!ref']=XLSX.utils.encode_range(ref);
}

// ── Ô công thức trong thân bảng (giữ style thường, không phải style dòng tổng) ─
function fCell(f,v,opts={}){
  const c=xlCell(typeof v==='number'?Math.round(v):0,opts);
  c.f=String(f).replace(/^=/,''); c.t='n';
  if(opts.fmt) c.z=opts.fmt;
  return c;
}
// Giờ ghi dạng SỐ (fraction của ngày) để công thức Excel trừ được, hiển thị hh:mm
const CHECK={color:XL.amber,bg:'#FDEBDD',bold:true};   // ô kế toán cần kiểm tra
function timeCell(t,opts={}){
  if(!t) return xlCell('—',{align:'center',...opts});
  const c=xlCell((t.h*3600+t.m*60+(t.s||0))/86400,{align:'center',...opts}); c.z='h:mm'; return c;
}
function minToTimeCell(m,opts={}){
  if(m==null) return xlCell('—',{align:'center',...opts});
  const c=xlCell(m/1440,{align:'center',...opts}); c.z='h:mm'; return c;
}

// Ghi chú để ở hàng 1 như file chính thức: mỗi ý một ô. Tên, lương và tiền ăn ở dòng
// tiêu đề đã có ở A1/B1/B2 nên bỏ; "(xin trễ)" cả tháng ghi gọn là XT.
function noteCellsOf(empName){
  const out=[];
  noteBlocks.filter(b=>b.emp===empName).forEach(b=>{
    if(!b.isPerson){ out.push(...b.lines); return; }
    if(NoteRules.parseHeader(b.header).excuseAll) out.push('XT');
    const rest=b.header.replace(/^[^\d]*\d+(\s*\+\s*\d+)?(\s*k\s*\/\s*gi\S*)?/i,'').replace(/\([^)]*\)/g,' ').trim();
    if(/\d/.test(rest)) out.push(rest);               // quy tắc viết chung dòng với lương
    out.push(...b.lines.slice(1));
  });
  return out.map(l=>l.trim()).filter(Boolean);
}
// Số dòng chữ khi bẻ theo từ trong ô rộng px
function wrappedLines(text,px){
  let n=1,line='';
  text.split(/\s+/).forEach(w=>{
    const next=line?line+' '+w:w;
    if(line&&textPx(next)>px-CELL_PAD+4){ n++; line=w; } else line=next;
  });
  return n;
}
// "dùng đt -50k(20/11)" → "Dùng đt": số tiền đã nằm ở ô bên cạnh
function noteItemLabel(label){
  const t=label.replace(/\([^)]*\)/g,' ').replace(/[-+]?\s*\d+(?:[.,]\d+)?\s*(?:k|tri[eệ]u|triuk|tr)(?![\p{L}])/giu,' ').replace(/\s+/g,' ').trim();
  return t?t[0].toUpperCase()+t.slice(1):label;
}

// Ô cố định trong sheet báo cáo: A1 = lương tháng (như bảng kế toán), B1 = tiền ăn, J2 = A1
const RP={ month:'$J$2', wage:'$J$3', shifts:'F3', days:'B4' };

// Khối tóm tắt (cột A/B từ dòng 6): mỗi dòng [nhãn, ô] — số dòng thay đổi theo ghi chú
function reportSummaryLines(emp, ctx){
  const s=emp.stats, {isBep,hasRows,sumLateDeduct,sumEarlyDeduct,sumLateFile,sumPenalty,sumDayBonus}=ctx;
  const rg=n=>ctx.rg(n);                      // vị trí cột chỉ biết sau khi đếm số dòng tóm tắt
  const L=[];   // {key,label,make(rowNo)}
  const add=(key,label,make)=>L.push({key,label,make});
  const F=(f,v,fmt)=>hasRows?fmlCell(f,v,fmt):xlCell(Math.round(v)||0,{fmt});
  const V=v=>xlCell(Math.round(v)||0,{fmt:NUM});
  const month=emp.stats.endMonth||(payPeriod?payPeriod.endMonth:'');
  add('days',isBep?'Tổng số ngày':'Tổng số ca',()=>isBep
    ? F(`=${RP.days}+1`,s.paidDays)
    : F(`=SUM(${rg('Số ca')})`,s.totalShifts));
  add('ot','Làm thêm giờ',()=>F(`=ROUND(SUM(${rg('OT (phút)')})*${RP.wage}/60,0)`,s.totalOTEarnings,NUM));
  add('deduct','Trừ đi trễ/về sớm',()=>F(`=SUM(${rg('Trừ trễ (₫)')})+SUM(${rg('Trừ về sớm (₫)')})${isBep?`+SUM(${rg('Trừ vô ca trễ (₫)')})`:''}`,
    -(sumLateDeduct+sumEarlyDeduct+(isBep?sumLateFile:0)),NUM));
  // Gồm cả thưởng lễ: chi tiết nằm ở cột "Thưởng" của từng ngày
  add('bonus','Thưởng',()=>F(`=SUM(${rg('Thưởng (₫)')})`,sumDayBonus,NUM));
  s.noteItems.filter(i=>i.kind==='thuong'&&!i.onDay).forEach((i,k)=>add('nb'+k,noteItemLabel(i.label),()=>V(i.amount)));
  add('cc','Chuyên cần',()=>hasRows&&!s.hourlyRate
    ? fmlCell(isBep?`=IF(${RP.days}>=${s.periodDays},200000,0)`:`=IF(SUM(${rg('Số ca')})>=20,200000,0)`,s.autoBonus200k,NUM)
    : V(s.autoBonus200k));
  add('phat','Phạt',()=>F(`=SUM(${rg('Phạt 3k (₫)')})`,-sumPenalty,NUM));
  s.noteItems.filter(i=>i.kind==='tru').forEach((i,k)=>add('nd'+k,noteItemLabel(i.label),()=>V(i.amount)));
  if(s.trialPay) add('trial',`Thử việc (${s.trialDays} ngày)`,()=>fmlCell(`=${RP.month}/30/2*${s.trialDays}${s.allowance?`+$B$1/30*${s.trialDays}`:''}`,s.trialPay,NUM));
  add('luong',`Lương T${month}`,()=>s.hourlyRate
    ? V(s.baseSalary)
    : isBep?fmlCell(`=${RP.month}/30*B${ctx.rowOf('days')}`,s.baseSalary,NUM)
           :F(`=ROUND(SUM(${rg('Số ca')})*${SHIFT_HOURS}*${RP.wage},0)`,s.baseSalary,NUM));
  if(s.allowance) add('meal','Tiền ăn',()=>hasRows
    ? fmlCell(isBep?`=$B$1/30*(${RP.days}-COUNTIF(${rg('Giờ Ra')},"<"&13.5/24))`
             :`=$B$1/30*COUNTIFS(${rg('Giờ Vào')},">=0",${rg('Giờ Ra')},">="&13.5/24)`,s.meals,NUM)
    : V(s.meals));
  if(s.bhxh) add('bhxh','BHXH',()=>V(-s.bhxh));
  const ung=s.noteItems.filter(i=>i.kind==='ung'||i.kind==='no');
  add('ung','Ứng',()=>ung.length
    ? fmlCell('='+ung.map(i=>String(Math.round(i.amount))).join('+').replace(/\+-/g,'-'),s.advances,NUM)
    : V(0));
  add('conLai','Còn lại',()=>fmlCell(`=SUM(B${ctx.rowOf('ot')}:B${ctx.rowOf('ung')})`,Math.round(s.grossWage),NUM));
  return L;
}

function buildReportSheet(emp) {
  const s=emp.stats;
  const isBep = s.role==='lam_banh';
  const DIV = hoursPerDay(s.role,s.fulltime);   // lương giờ = lương tháng /30/DIV
  const ws={}; let R=0;

  // ── Bố cục cột: bán hàng có "Số ca", bếp có "Trừ vô ca trễ" ──
  const COLS=['Ngày','Thứ','Chi nhánh','Giờ Vào','Giờ Ra',
    ...(isBep?[]:['Số ca']),
    'Ca bắt đầu','Ca kết thúc',
    'Trễ (phút)','Phút phạt','Về sớm (phút)','OT (phút)','Báo trước',
    'Thưởng (₫)',
    'Trừ trễ (₫)','Trừ về sớm (₫)','Phạt 3k (₫)',
    ...(isBep?['Trừ vô ca trễ (phút)','Trừ vô ca trễ (₫)']:[])];
  const C=n=>XLSX.utils.encode_col(COLS.indexOf(n));   // tên cột → chữ cái Excel

  // Ngày thử việc tính riêng ở dòng "Thử việc", không nằm trong bảng ngày công
  const rows=emp.processedRows.filter(r=>!(r.statusBadge==='vang'&&!r.vao&&!r.ra)&&r.statusLabel!=='Thử việc');
  const sumLateDeduct=rows.reduce((t,r)=>t+(r.lateDeductMoney||0),0);
  const sumEarlyDeduct=rows.reduce((t,r)=>t+getEarlyDeduct(r),0);
  const sumDayBonus=rows.reduce((t,r)=>t+getDayBonus(r),0);
  const sumPenalty=rows.reduce((t,r)=>t+(r.pLate3k||0),0);
  const sumLateFile=rows.reduce((t,r)=>t+(r.lateFileDeduct||0),0);
  const sumOTMins=rows.reduce((t,r)=>t+(s.wageHour>0?Math.round((r.otEarnings||0)/(s.wageHour/60)):0),0);
  const hasRows=rows.length>0;

  const SUMMARY_START=6;                               // dòng Excel đầu tiên của khối tóm tắt
  const ctx={isBep,hasRows,sumLateDeduct,sumEarlyDeduct,sumLateFile,sumPenalty,sumDayBonus,rg:null,rowOf:null};
  const lines=reportSummaryLines(emp,ctx);
  ctx.rowOf=key=>SUMMARY_START+lines.findIndex(l=>l.key===key);
  const headerRowIdx=SUMMARY_START+lines.length;       // 0-based
  const firstDataRow=headerRowIdx+2;                   // 1-based
  const lastDataRow=firstDataRow+rows.length-1;
  const totalRowIdx=headerRowIdx+1+rows.length;        // 0-based
  const rg=n=>`${C(n)}${firstDataRow}:${C(n)}${lastDataRow}`;
  ctx.rg=rg;

  // Nền trắng cho toàn bộ vùng báo cáo
  for(let row=0;row<=totalRowIdx;row++) for(let col=0;col<COLS.length;col++) setCell(ws,row,col,xlCell(''));

  // ── Dòng 1: A1 lương tháng (hoặc lương giờ), B1 tiền ăn — sửa ở đây là cả sheet tính lại ──
  setCell(ws,0,0,xlCell(Math.round(s.hourlyRate||s.monthWage),{bold:true,fmt:s.hourlyRate?'"Lương giờ "#,##0':'"Lương "#,##0'}));
  if(s.allowance) setCell(ws,0,1,xlCell(s.allowance,{bold:true,fmt:'"Tiền ăn "#,##0'}));   // nhãn nằm trong định dạng, ô vẫn là số
  // Ghi chú: mỗi ý một ô, nối tiếp sang phải; nhiều hơn số cột thì phần dư dồn vào ô cuối
  const noteFrom=s.allowance?2:1, slots=COLS.length-noteFrom;
  const notes=noteCellsOf(emp.empName);
  const noteTexts=notes.length>slots?[...notes.slice(0,slots-1),notes.slice(slots-1).join(', ')]:notes;
  noteTexts.forEach((t,i)=>setCell(ws,0,noteFrom+i,edge(xlCell(t,{wrap:true,bg:XL.note,indent:1}),{left:XL.lineMid})));
  R=1;
  [
    [labelCell('Tên nhân viên'),xlCell(emp.empName,{bold:true,sz:BIG}),'','',labelCell('Loại NV'),xlCell(isBep?'Làm bánh/Bếp':(s.fulltime?'Bán hàng fulltime':'Bán hàng')),'','',
     labelCell(s.hourlyRate?'Lương/giờ':'Lương tháng'),fmlCell('=A1',Math.round(s.hourlyRate||s.monthWage),NUM)],
    [labelCell('Nơi làm'),xlCell(emp.branchLabel),'','',labelCell('Tổng ca'),
     (isBep||!hasRows)?xlCell(s.totalShifts):fmlCell(`=SUM(${rg('Số ca')})`,s.totalShifts),'','',
     labelCell('Lương/giờ'),fmlCell(s.hourlyRate?'=A1':`=${RP.month}/30/${DIV}`,s.wageHour,'#,##0.00')],
    [labelCell('Ngày làm'),hasRows?fmlCell(isBep?`=COUNTA(${rg('Ngày')})`
       :`=COUNTIFS(${rg('Giờ Vào')},">=0",${rg('Giờ Ra')},">=0")`,isBep?rows.length:s.workDays):xlCell(0),'','',
     labelCell('Giờ/ngày'),xlCell(DIV)],
    [],
  ].forEach(row=>{ row.forEach((cell,ci)=>setCell(ws,R,ci,typeof cell==='string'?xlCell(cell):cell)); R++; });
  lines.forEach(l=>{
    const value=l.make(R+1), label=xlCell(l.label), isTotal=l.key==='conLai';
    value.s.alignment.horizontal='center';
    [label,value].forEach(c=>{
      if(isTotal){ Object.assign(c.s.font,{bold:true,sz:BIG}); c.s.fill.fgColor.rgb=XL.butter.slice(1); edge(c,{top:XL.gold,bottom:XL.gold}); }
      else edge(c,{bottom:XL.line});
    });
    setCell(ws,R,0,label); setCell(ws,R,1,value); R++;
  });
  R++;

  const merges=[{s:{r:1,c:1},e:{r:1,c:3}},{s:{r:1,c:5},e:{r:1,c:7}},{s:{r:2,c:1},e:{r:2,c:3}},{s:{r:2,c:5},e:{r:2,c:7}}];

  // ── Header bảng chi tiết ────────────────────────────────────────────────
  COLS.forEach((col,ci)=>setCell(ws,R,ci,hdr(col))); R++;

  // ── Dòng dữ liệu: mọi cột tính toán đều là CÔNG THỨC EXCEL ──────────────
  rows.forEach(r=>{
    const rr=R+1;                                     // số dòng Excel (1-based)
    const vIn=`${C('Giờ Vào')}${rr}`, vOut=`${C('Giờ Ra')}${rr}`;
    const cS=`${C('Ca bắt đầu')}${rr}`, cE=`${C('Ca kết thúc')}${rr}`;
    const fLate=`${C('Trễ (phút)')}${rr}`, fPen=`${C('Phút phạt')}${rr}`;
    const fEarly=`${C('Về sớm (phút)')}${rr}`;
    const fNoti=`${C('Báo trước')}${rr}`;
    const hasShift=r.shiftStart!=null && (r.vaoEffective||r.vao) && (r.raEffective||r.ra);
    // Ngày quên chấm vào/ra: vẫn đặt đủ công thức (đang ra 0), kế toán gõ giờ còn thiếu là tự tính.
    // NV theo giờ thì lương gốc là số cố định nên không áp dụng.
    const fillIn=!hasShift&&!s.hourlyRate;
    const canDeduct=(hasShift||fillIn)&&!s.hourlyRate;   // NV theo giờ trả đúng phút làm, không trừ/phạt
    const whenFull=(f,empty='0')=>fillIn?`IF(COUNT(${vIn},${vOut})<2,${empty},${f})`:f;
    const kShift=fillIn&&isBep?kitchenShift(empProfiles[emp.empName],r.branch||'dong_da'):null;
    const sShift=fillIn&&!isBep?ShiftRules.salesShiftFormulas(vIn,vOut,{branch:r.branch,otDay:r.isOtDay}):null;
    const shiftCell=f=>{ const c=minToTimeCell(null,{color:XL.muted}); c.f=whenFull(`(${f})/1440`,'"—"'); c.z='h:mm'; return c; };
    const otMode=!fillIn?r.otMode:isBep?(empProfiles[emp.empName]?.otX2===false?'bep1':'bep'):(r.isOtDay?'bh_le':'none');
    const grace=r.shiftGrace??3;

    const earlyMins=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
    const otMins=s.wageHour>0?Math.round((r.otEarnings||0)/(s.wageHour/60)):0;
    const earlyDeduct=getEarlyDeduct(r);

    const lateOut=`MAX(0,ROUND((${vOut}-${cE})*1440,0))`;
    const earlyIn=`MAX(0,ROUND((${cS}-${vIn})*1440,0))`;
    let otFormula='0';
    if(hasShift||fillIn){
      if(otMode==='bep')          otFormula=whenFull(`MIN(${lateOut},60)+MAX(0,${lateOut}-60)*2`);
      else if(otMode==='bep1')    otFormula=whenFull(lateOut);
      else if(otMode==='bh_le')   otFormula=whenFull(`${lateOut}+${earlyIn}`);
    }

    const zero=()=>xlCell(0,{fmt:NUM_CLR});
    const fillNoti=()=>{ const c=labelCell('—'); c.f=`IF(${fPen}<0,"${r.excused?'Có':'Không'}","—")`; return c; };
    const noIn=!(r.vaoEffective||r.vao), noOut=!(r.raEffective||r.ra);   // quên chấm công: tô cho dễ thấy
    const cells={
      'Ngày':xlCell(r.dateStr),
      'Thứ':xlCell(r.thu),
      'Chi nhánh':xlCell(BRANCHES[r.branch]?.label||''),
      'Giờ Vào':timeCell(r.vaoEffective||r.vao,noIn?CHECK:{}),
      'Giờ Ra':timeCell(r.raEffective||r.ra,noOut?CHECK:{}),
      'Số ca':sShift?fCell(whenFull(sShift.count),r.shiftCount||0,{fmt:SHIFT_FMT}):xlCell(r.shiftCount||0,{fmt:SHIFT_FMT}),
      'Ca bắt đầu':sShift?shiftCell(sShift.start):minToTimeCell(kShift?kShift.start:r.shiftStart,{color:XL.muted}),
      'Ca kết thúc':sShift?shiftCell(sShift.end):minToTimeCell(kShift?kShift.end:r.shiftEnd,{color:XL.muted}),
      // Trễ = -(Giờ Vào − Ca bắt đầu), quy ra phút
      'Trễ (phút)':hasShift||fillIn
        ? fCell(whenFull(`-MAX(0,ROUND((${vIn}-${cS})*1440,0))`),-(r.lateFromStart||0),{fmt:NUM_CLR})
        : zero(),
      // Phút phạt = phần trễ vượt quá thời gian miễn trừ, tối đa 60 phút
      'Phút phạt':canDeduct
        ? fCell(`=-MIN(60,MAX(0,-${fLate}-${grace}))`,-(r.lateMins||0),{fmt:NUM_CLR})
        : zero(),
      'Về sớm (phút)':hasShift||fillIn
        ? fCell(whenFull(`-MAX(0,ROUND((${cE}-${vOut})*1440,0))`),-earlyMins,{fmt:NUM_CLR})
        : zero(),
      'OT (phút)':otFormula==='0'?zero():fCell(otFormula,otMins,{fmt:NUM_CLR}),
      'Báo trước':fillIn?fillNoti():r.lateMins>0?(r.excused?boldCell('Có'):xlCell('Không')):labelCell('—'),
      'Thưởng (₫)':getDayBonus(r)>0?xlCell(Math.round(getDayBonus(r)),{color:XL.green,fmt:NUM_CLR}):zero(),
      // Trừ trễ = số phút trễ × lương/giờ ÷ 60
      'Trừ trễ (₫)':canDeduct
        ? fCell(`=ROUND(${fLate}*${RP.wage}/60,0)`,-Math.round(r.lateDeductMoney||0),{color:XL.red,fmt:NUM_CLR})
        : zero(),
      'Trừ về sớm (₫)':canDeduct
        ? fCell(`=ROUND(${fEarly}*${RP.wage}/60,0)`,-Math.round(earlyDeduct),{color:XL.red,fmt:NUM_CLR})
        : zero(),
      // Phạt 3k = phút phạt × 3.000₫, miễn nếu có báo trước
      'Phạt 3k (₫)':canDeduct
        ? fCell(`=IF(${fNoti}="Có",0,${fPen}*3000)`,-Math.round(r.pLate3k||0),{color:XL.red,fmt:NUM_CLR})
        : zero(),
      // Phút vô ca trễ lấy từ file phạt trễ của bếp, trừ gấp đôi lương giờ
      'Trừ vô ca trễ (phút)':xlCell(r.lateFileMins||0,{fmt:NUM_CLR}),
      'Trừ vô ca trễ (₫)':!isBep?zero():fCell(`=-${C('Trừ vô ca trễ (phút)')}${rr}*2*${RP.wage}/60`,-Math.round(r.lateFileDeduct||0),{color:XL.red,fmt:NUM_CLR}),
    };
    cellNote(cells['Thưởng (₫)'],r.ghuchu,/^🎁/u);
    cellNote(cells['Giờ Vào'],r.ghuchu,/Giờ vào nhập tay/);
    cellNote(cells['Giờ Ra'],r.ghuchu,/Giờ ra nhập tay/);
    COLS.forEach((n,ci)=>setCell(ws,R,ci,cells[n])); R++;
  });

  // ── Dòng TỔNG CỘNG: SUM theo cột ────────────────────────────────────────
  const SUMCOLS=['Số ca','Trễ (phút)','Phút phạt','Về sớm (phút)','OT (phút)','Thưởng (₫)',
                 'Trừ trễ (₫)','Trừ về sớm (₫)','Phạt 3k (₫)','Trừ vô ca trễ (phút)','Trừ vô ca trễ (₫)'];
  const totFallback={
    'Số ca':s.totalShifts,
    'Trễ (phút)':-rows.reduce((t,r)=>t+(r.lateFromStart||0),0),
    'Phút phạt':-rows.reduce((t,r)=>t+(r.lateMins||0),0),
    'Về sớm (phút)':-rows.reduce((t,r)=>t+(r.diffFromEnd<0?Math.abs(r.diffFromEnd):0),0),
    'OT (phút)':sumOTMins,
    'Thưởng (₫)':Math.round(sumDayBonus),
    'Trừ trễ (₫)':-Math.round(sumLateDeduct),
    'Trừ về sớm (₫)':-Math.round(sumEarlyDeduct),
    'Phạt 3k (₫)':-Math.round(sumPenalty),
    'Trừ vô ca trễ (phút)':rows.reduce((t,r)=>t+(r.lateFileMins||0),0),
    'Trừ vô ca trễ (₫)':-Math.round(sumLateFile),
  };
  COLS.forEach((n,ci)=>{
    if(n==='Ngày') return setCell(ws,R,ci,totCell('TỔNG CỘNG'));
    if(SUMCOLS.includes(n)&&hasRows)
      return setCell(ws,R,ci,fmlCell(`=SUM(${rg(n)})`,totFallback[n],n==='Số ca'?undefined:NUM_CLR,n.includes('₫')&&!n.startsWith('Thưởng')?{...TOT_STYLE,color:XL.red}:TOT_STYLE));
    setCell(ws,R,ci,totCell(''));
  });

  alignCols(ws,headerRowIdx,totalRowIdx,COLS,[]);
  const weekEnds=rows.map((r,i)=>r.thu==='CN'?headerRowIdx+1+i:-1).filter(r=>r>=0);
  styleTable(ws,headerRowIdx,totalRowIdx,COLS,['Giờ Vào','Trễ (phút)','Thưởng (₫)'],weekEnds);
  // Mỗi cột vừa khít số liệu của nó; cột A, B, E, I, J còn chứa phần thông tin phía trên
  for(let r=0;r<headerRowIdx;r++) ws[XLSX.utils.encode_cell({r,c:0})].s.alignment.indent=1;
  const infoCols=[0,4,8,9];
  const widths=COLS.map((n,c)=>Math.max(headerPx(n),
    fitWidth(ws,c,headerRowIdx+1,totalRowIdx,0,420),
    infoCols.includes(c)?fitWidth(ws,c,c===0?0:1,c===0?headerRowIdx-1:3,0,260):0,
    c===1?Math.max(s.allowance?fitWidth(ws,c,0,0,0,260):0,fitWidth(ws,c,SUMMARY_START-1,headerRowIdx-1,0,260)):0));
  // Ghi chú: cột đủ rộng cho chữ dài nhất, và không ô nào quá 2 dòng
  noteTexts.forEach((t,i)=>{
    const c=noteFrom+i;
    widths[c]=Math.max(widths[c],...t.split(/\s+/).map(w=>Math.ceil(textPx(w))+CELL_PAD+INDENT_PX));
    while(wrappedLines(t,widths[c]-INDENT_PX)>2&&widths[c]<260) widths[c]+=10;
  });
  // Tên và nơi làm nằm trong ô gộp B–D
  const nameW=Math.max(...[1,2].map(r=>cellPx(ws[XLSX.utils.encode_cell({r,c:1})])));
  widths[3]+=Math.max(0,Math.ceil(nameW-widths[1]-widths[2]-widths[3]));
  ws['!cols']=widths.map(colPx);
  const noteRows=Math.max(1,...noteTexts.map((t,i)=>wrappedLines(t,widths[noteFrom+i]-INDENT_PX)));
  ws['!rows']=Array.from({length:totalRowIdx+1},()=>({hpt:ROW_PT}));
  ws['!rows'][0]={hpt:Math.max(ROW_PT,LINE_PT*noteRows+3)};
  ws['!rows'][1]=ws['!rows'][ctx.rowOf('conLai')-1]={hpt:BIG_PT};
  wrapHeader(ws,headerRowIdx,COLS);
  ws['!merges']=merges;
  const meta={isBep,firstDataRow,lastDataRow,hasRows,totalRow:totalRowIdx+1,
              col:Object.fromEntries(COLS.map(n=>[n,C(n)])),
              rows:Object.fromEntries(lines.map(l=>[l.key,ctx.rowOf(l.key)]))};
  return {ws,meta};
}

// Sheet Tổng Hợp: mọi số tiền đều trỏ sang sheet của từng nhân viên, nên sửa
// lương tháng / giờ vào ra ở sheet cá nhân là bảng tổng tự cập nhật theo.
// `built` = [{emp, sheetName, meta}] — bỏ trống thì xuất số tĩnh như cũ.
function buildStyledSummarySheet(built) {
  const ws={}; let R=0;
  const COLS=['Tên nhân viên','Loại NV','Nơi làm','Lương tháng (₫)','Lương/giờ (₫)',
              'Ngày làm','Tổng ca','Ngày trễ','Ngày về sớm','Ngày OT',
              'Tổng trễ (phút)','Tổng về sớm (phút)','Tổng OT (phút)',
              'Lương gốc (₫)','Trừ trễ (₫)','Trừ về sớm (₫)',
              'Thưởng (₫)','Thưởng 200k (₫)','Phạt 3k (₫)','Tiền ăn (₫)','BHXH (₫)','Trừ khác (₫)','Ứng (₫)','Thực nhận (₫)','Ghi chú'];
  COLS.forEach((c,ci)=>setCell(ws,R,ci,hdr(c))); R++;
  const SC=n=>XLSX.utils.encode_col(COLS.indexOf(n));
  const metaOf={}; (built||[]).forEach(b=>{ metaOf[b.emp.empName]={sheet:b.sheetName,meta:b.meta}; });

  let sN=0,sD=0,sShift=0,sLateD=0,sEarlyD=0,sOTD=0;
  let sLateM=0,sEarlyM=0,sOTM=0,sBase=0,sDedLate=0,sDedEarly=0,sBonus=0,s200=0,sPen=0,sGross=0,sMeal=0,sBhxh=0,sOther=0,sUng=0;
  const firstRow=2;

  employeesInOrder().forEach(emp=>{
    const s=emp.stats; const wm=(s.wageHour||1)/60;
    let lateM=0,earlyM=0,otM=0,dedLate=0,dedEarly=0;
    emp.processedRows.forEach(r=>{
      if(r.statusBadge==='vang'&&!r.vao&&!r.ra) return;
      lateM+=r.lateFromStart||0;
      earlyM+=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
      otM+=wm>0?Math.round(r.otEarnings/wm):0;
      dedLate+=r.lateDeductMoney||0;
      dedEarly+=getEarlyDeduct(r);
    });
    const conf=s.confidence===undefined?'':`${{xanh:'🟢',vang:'🟡',do:'🔴'}[confidenceLevel(s)]} Tin cậy ${s.confidence}`;
    const note=[conf,s.wageSource==='missing'?`Chưa có lương, tạm tính ${DEFAULT_MONTH_WAGE.toLocaleString('en-US')}`:'',
      advanceLost.some(a=>a.emp===emp.empName&&!a.outside)?'Có dòng ứng chưa trừ':'',
      s.missingOutDays?`${s.missingOutDays} ngày thiếu giờ`:''].filter(Boolean).join(' · ');
    const needsCheck=s.wageSource==='missing'||s.missingOutDays>0||advanceLost.some(a=>a.emp===emp.empName&&!a.outside);
    const info=metaOf[emp.empName];
    // Tham chiếu sang sheet cá nhân: 'Tên sheet'!Ô  /  SUM('Tên sheet'!X10:X40)
    const SH=info?`'${String(info.sheet).replace(/'/g,"''")}'!`:null;
    const ref=(addr,v,fmt)=>SH?fmlCell(`=${SH}${addr}`,v,fmt):(fmt?xlCell(Math.round(v),{fmt}):xlCell(v));
    const cnt=v=>xlCell(v||0,{fmt:NUM_CLR});
    const RED={color:XL.red};
    const sumRef=(colName,v,style={})=>{
      if(!SH||!info.meta.hasRows||!info.meta.col[colName]) return xlCell(Math.round(v),{...style,fmt:NUM_CLR});
      const L=info.meta.col[colName];
      return fmlCell(`=SUM(${SH}${L}${info.meta.firstDataRow}:${L}${info.meta.lastDataRow})`,Math.round(v),NUM_CLR,style);
    };
    const MR=info?info.meta.rows:{};
    const rowRef=(key,v,style={})=>(SH&&MR[key])?fmlCell(`=${SH}B${MR[key]}`,Math.round(v),NUM_CLR,style):xlCell(Math.round(v),{...style,fmt:NUM_CLR});
    const multiRef=(keys,v,style={})=>{ const ks=Object.keys(MR).filter(k=>keys.some(p=>p instanceof RegExp?p.test(k):p===k));
      return (SH&&ks.length)?fmlCell('='+ks.map(k=>`${SH}B${MR[k]}`).join('+'),Math.round(v),NUM_CLR,style):xlCell(Math.round(v),{...style,fmt:NUM_CLR}); };
    const bonusAll=s.totalBonusExtra+s.holidayBonus+s.noteBonus;

    const nameCell=boldCell(emp.empName);
    if(SH) nameCell.l={Target:`#${SH}A1`,Tooltip:`Mở sheet ${emp.empName}`};
    [nameCell,
     xlCell(s.role==='lam_banh'?'Làm bánh/Bếp':'Bán hàng'),
     xlCell(emp.branchLabel),
     s.hourlyRate?xlCell('Theo giờ'):ref('J2',Math.round(s.monthWage),NUM),
     ref('J3',s.wageHour,'#,##0.00'),
     ref('B4',s.workDays),
     SH?fmlCell(`=${SH}F3`,s.totalShifts):xlCell(s.totalShifts),
     cnt(s.lateDays),cnt(s.earlyDays),cnt(s.otDays),
     sumRef('Trễ (phút)',-lateM),
     sumRef('Về sớm (phút)',-earlyM),
     sumRef('OT (phút)',otM),
     rowRef('luong',s.baseSalary),
     sumRef('Trừ trễ (₫)',-Math.round(dedLate),RED),
     sumRef('Trừ về sớm (₫)',-Math.round(dedEarly),RED),
     multiRef(['bonus',/^nb\d+$/],bonusAll),
     rowRef('cc',s.autoBonus200k),
     rowRef('phat',-s.totalPenalty3k,RED),
     rowRef('meal',s.meals),
     rowRef('bhxh',-s.bhxh,RED),
     multiRef([/^nd\d+$/],s.noteDeduct,RED),
     rowRef('ung',s.advances,RED),
     rowRef('conLai',s.grossWage,{bold:true}),
     xlCell(stripEmoji(note),{color:needsCheck?XL.amber:XL.muted}),
    ].forEach((c,ci)=>setCell(ws,R,ci,c)); R++;
    sN++; sD+=s.workDays; sShift+=s.totalShifts;
    sLateD+=s.lateDays; sEarlyD+=s.earlyDays; sOTD+=s.otDays;
    sLateM+=lateM; sEarlyM+=earlyM; sOTM+=otM;
    sBase+=s.baseSalary; sDedLate+=dedLate; sDedEarly+=dedEarly;
    sBonus+=bonusAll; s200+=s.autoBonus200k; sPen+=s.totalPenalty3k; sGross+=s.grossWage;
    sMeal+=s.meals; sBhxh+=s.bhxh; sOther+=s.noteDeduct; sUng+=s.advances;
  });

  // ── Dòng tổng: SUM theo cột của chính sheet này ──
  const lastRow=R;                                   // 1-based dòng cuối dữ liệu
  const tot=(name,v,fmt=NUM_CLR)=>(lastRow>=firstRow)
    ? fmlCell(`=SUM(${SC(name)}${firstRow}:${SC(name)}${lastRow})`,v,fmt,TOT_STYLE)
    : totCell(v,fmt);
  [totCell(`TỔNG (${sN} NV)`),totCell(''),totCell(''),totCell(''),totCell(''),
   tot('Ngày làm',sD),tot('Tổng ca',sShift),
   tot('Ngày trễ',sLateD),tot('Ngày về sớm',sEarlyD),tot('Ngày OT',sOTD),
   tot('Tổng trễ (phút)',-sLateM),tot('Tổng về sớm (phút)',-sEarlyM),tot('Tổng OT (phút)',sOTM),
   tot('Lương gốc (₫)',Math.round(sBase)),
   tot('Trừ trễ (₫)',-Math.round(sDedLate)),
   tot('Trừ về sớm (₫)',-Math.round(sDedEarly)),
   tot('Thưởng (₫)',Math.round(sBonus)),
   tot('Thưởng 200k (₫)',s200),
   tot('Phạt 3k (₫)',-Math.round(sPen)),
   tot('Tiền ăn (₫)',Math.round(sMeal)),
   tot('BHXH (₫)',-Math.round(sBhxh)),
   tot('Trừ khác (₫)',Math.round(sOther)),
   tot('Ứng (₫)',Math.round(sUng)),
   tot('Thực nhận (₫)',Math.round(sGross)),
   totCell(''),
  ].forEach((c,ci)=>setCell(ws,R,ci,c));

  alignCols(ws,0,lastRow,COLS,['Tên nhân viên','Ghi chú']);
  styleTable(ws,0,lastRow,COLS,['Lương tháng (₫)','Ngày làm','Lương gốc (₫)','Thực nhận (₫)','Ghi chú']);
  ws['!rows']=Array.from({length:lastRow+1},()=>({hpt:ROW_PT}));
  ws['!cols']=COLS.map((n,c)=>colPx(Math.max(headerPx(n)+8,fitWidth(ws,c,1,lastRow,0,800))));
  wrapHeader(ws,0,COLS);
  return ws;
}

// Sheet báo cáo: khối ghi chú nào đã gắn được vào ai, khối nào chưa gắn được
function buildNotesReportSheet(){
  const ws={}; let R=0;
  const COLS=['Trạng thái','Tên trong ghi chú','Gắn vào nhân viên','Số dòng','Chi tiết'];
  COLS.forEach((c,ci)=>setCell(ws,R,ci,hdr(c))); R++;
  const put=(cells)=>{ cells.forEach((c,ci)=>setCell(ws,R,ci,c)); R++; };
  noteMatchReport.matched.forEach(m=>put([
    xlCell(m.partial?'Đã gắn (khớp một phần)':'Đã gắn',{color:m.partial?XL.amber:XL.muted}),
    xlCell(m.noteName),boldCell(m.empName),xlCell(m.lines),
    xlCell(m.partial?'Tên trong ghi chú chỉ khớp một phần — kiểm tra lại':'')]));
  noteMatchReport.ambiguous.forEach(m=>put([
    xlCell('Trùng tên, cần chọn',{color:XL.amber,bold:true}),
    xlCell(m.noteName),xlCell(''),xlCell(''),
    xlCell('Có thể là: '+m.cands.join(' / ')+' — dòng gốc: '+m.header)]));
  noteMatchReport.unmatched.forEach(m=>put([
    xlCell('Chưa tìm được NV',{color:XL.red,bold:true}),
    xlCell(m.noteName),xlCell(''),xlCell(''),xlCell(m.header)]));
  noteOrphans.forEach(line=>put([
    labelCell('Dòng rời'),xlCell(''),xlCell(''),xlCell(''),xlCell(line)]));
  if(R===1) put([xlCell('Chưa có ghi chú nào'),xlCell(''),xlCell(''),xlCell(''),xlCell('')]);
  put([totCell(`TỔNG: ${noteMatchReport.matched.length} đã gắn · ${noteMatchReport.ambiguous.length} trùng tên · ${noteMatchReport.unmatched.length} chưa gắn`),
       totCell(''),totCell(''),totCell(''),totCell('')]);
  alignCols(ws,0,R-1,COLS,COLS.filter(n=>n!=='Số dòng'));
  styleTable(ws,0,R-1,COLS,[]);
  ws['!rows']=Array.from({length:R},()=>({hpt:ROW_PT}));
  ws['!cols']=COLS.map((n,c)=>colPx(fitWidth(ws,c,0,R-2,0,640)));
  ws['!merges']=[{s:{r:R-1,c:0},e:{r:R-1,c:COLS.length-1}}];   // câu tổng kết dài, không để nó kéo rộng cột đầu
  return ws;
}

function sanitize(n){return n.replace(/[:\\\\/\?\*\[\]]/g,'').slice(0,31);}

// Những thứ thư viện xuất Excel không ghi được: ẩn lưới, ghim tiêu đề, khổ in A4 ngang vừa trang.
// Chèn thẳng vào XML của từng sheet; opts[i] = {freezeCol, freezeRow, onePage, zeros} cho sheet thứ i.
async function finishWorkbook(bytes,opts){
  const zip=await JSZip.loadAsync(bytes);
  const styles=await zip.file('xl/styles.xml').async('string');
  zip.file('xl/styles.xml',styles.replace(/<dxfs[^>]*\/>/,'<dxfs count="1"><dxf><font><b val="0"/><color rgb="FFB0ADA6"/></font></dxf></dxfs>'));
  for(let i=0;i<opts.length;i++){
    const path=`xl/worksheets/sheet${i+1}.xml`, {freezeCol=0,freezeRow=0,onePage,zeros}=opts[i];
    let xml=await zip.file(path).async('string');
    const topLeft=XLSX.utils.encode_cell({r:freezeRow,c:freezeCol});
    const pane=freezeCol||freezeRow
      ? `<pane${freezeCol?` xSplit="${freezeCol}"`:''}${freezeRow?` ySplit="${freezeRow}"`:''} topLeftCell="${topLeft}" activePane="${freezeCol&&freezeRow?'bottomRight':freezeRow?'bottomLeft':'topRight'}" state="frozen"/>`:'';
    xml=xml.replace(/<sheetViews>.*?<\/sheetViews>/s,
        `<sheetViews><sheetView showGridLines="0"${i===0?' tabSelected="1"':''} workbookViewId="0">${pane}</sheetView></sheetViews>`)
      .replace('<dimension','<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension')
      .replace(/<pageMargins[^>]*\/>/,m=>`<printOptions horizontalCentered="1"/>${m}<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${onePage?1:0}"/>`);
    // Số 0 trong bảng (vùng zeros) chuyển xám; nhập số khác vào thì tự về màu của cột
    if(zeros) xml=xml.replace(/<\/sheetData>(<mergeCells.*?<\/mergeCells>)?/s,
      m=>`${m}<conditionalFormatting sqref="${zeros}"><cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>0</formula></cfRule></conditionalFormatting>`);
    zip.file(path,xml);
  }
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

async function exportAllInOne() {
  if(!allEmployeesData.length) return;
  const d=new Date(); const tag=`${d.getDate().toString().padStart(2,'0')}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getFullYear()}`;

  const wbAll=XLSX.utils.book_new();
  // Dựng sheet từng người trước để lấy vị trí ô, rồi sheet Tổng Hợp trỏ tham chiếu sang
  const used={};
  const built=employeesInOrder().map(emp=>{
    let sn=sanitize(emp.empName);
    if(used[sn]){used[sn]++;sn=sn.slice(0,28)+'_'+used[sn];}else used[sn]=1;
    const {ws,meta}=buildReportSheet(emp);
    return {emp,sheetName:sn,ws,meta};
  });
  XLSX.utils.book_append_sheet(wbAll,buildStyledSummarySheet(built),'Tổng Hợp');
  if(noteBlocks.length) XLSX.utils.book_append_sheet(wbAll,buildNotesReportSheet(),'Ghi chú');
  built.forEach(b=>XLSX.utils.book_append_sheet(wbAll,b.ws,b.sheetName));
  // In: lề hẹp, sheet Tổng Hợp lặp lại dòng tiêu đề và cột tên ở mỗi trang
  wbAll.SheetNames.forEach(n=>{ wbAll.Sheets[n]['!margins']={left:.3,right:.3,top:.4,bottom:.4,header:.2,footer:.2}; });
  wbAll.Workbook={Names:[{Name:'_xlnm.Print_Titles',Sheet:0,Ref:"'Tổng Hợp'!$A:$A,'Tổng Hợp'!$1:$1"}]};
  const people=wbAll.SheetNames.length-built.length;    // số sheet đứng trước sheet nhân viên
  const opts=wbAll.SheetNames.map((n,i)=>{
    if(i===0) return {freezeCol:1,freezeRow:1,zeros:`F2:X${built.length+2}`};
    if(i<people) return {freezeRow:1};
    const m=built[i-people].meta;
    return {onePage:true,zeros:m.hasRows?`F${m.firstDataRow}:S${m.totalRow}`:''};
  });
  const bytes=XLSX.write(wbAll,{bookType:'xlsx',type:'array',cellStyles:true});
  const url=URL.createObjectURL(await finishWorkbook(bytes,opts));
  const a=document.createElement('a');
  a.href=url; a.download=`BangLuong_TatCa_${tag}.xlsx`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}

// Chạy cuối file: khôi phục dữ liệu đã lưu sẽ tính lương ngay, nên mọi hằng số phải được khai báo xong
initOverviewSort();
initLocal();
