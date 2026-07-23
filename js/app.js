// ═══ BRANCHES ═══════════════════════════════════════
const BRANCHES = {
  dong_da:    { label:'Đống Đa' },
  hung_vuong: { label:'Hùng Vương' },
  nui_thanh:  { label:'Núi Thành' },
};

function detectShift(vaoMin, raMin, branch) {
  if (vaoMin === null) return null;
  if (branch === 'dong_da' && vaoMin < 7*60+30)
    return { name:'Bếp DD (7h–17h)', start:7*60, end:17*60, grace:3, lunchBreak:60 };
  if (vaoMin >= 15*60+30)
    return { name:'Ca 3 (17h–22h)', start:17*60, end:22*60, grace:3 };
  if (vaoMin >= 11*60+30) {
    if (raMin !== null && raMin >= 21*60)
      return { name:'Ca 2+3 (13h–22h)', start:13*60, end:22*60, grace:3 };
    return { name:'Ca 2 (13h–18h)', start:13*60, end:18*60, grace:3 };
  }
  if (raMin !== null && raMin >= 17*60+30) {
    if (branch === 'hung_vuong')
      return { name:'Bếp HV (8h–18h)', start:8*60, end:18*60, grace:3, lunchBreak:60 };
    return { name:'Ca 1+2 (8h–18h)', start:8*60, end:18*60, grace:3 };
  }
  return { name:'Ca 1 (8h–13h)', start:8*60, end:13*60, grace:3 };
}

function countShifts(n) {
  if (!n) return 0;
  return (n.includes('1+2') || n.includes('2+3')) ? 2 : 1;
}

// ═══ STATE ═══════════════════════════════════════════
let branchRaw = { dong_da:[], hung_vuong:[], nui_thanh:[] };
let allEmployeesData = [];
let notificationState = {}, bonusState = {}, roleState = {}, wageState = {}, clockOutOverride = {};
let dateBonus = []; // [{date, amount, note}]
let currentEmpIndex = 0;
let cloudSession = null, activePeriodId = null, saveDirty = false, saveInFlight = false, saveVersion = 0;

// ═══ CLOUD WORKSPACE ═══════════════════════════════════
function setSaveStatus(message, state='') {
  const el=document.getElementById('save-status');
  if (!el) return;
  el.className=`save-status ${state}`;
  el.textContent=message;
}
function markDirty() {
  saveDirty=true;
  saveVersion++;
  if (activePeriodId) setSaveStatus('Có thay đổi chưa lưu');
}
function captureSnapshot() {
  return {
    version: 1,
    branchRaw,
    dateBonus,
    notificationState,
    bonusState,
    roleState,
    wageState,
    clockOutOverride,
    currentEmpIndex,
    defaultWage: document.getElementById('default-wage').value,
  };
}
function restoreSnapshot(snapshot={}) {
  branchRaw=snapshot.branchRaw||{ dong_da:[], hung_vuong:[], nui_thanh:[] };
  dateBonus=snapshot.dateBonus||[];
  notificationState=snapshot.notificationState||{};
  bonusState=snapshot.bonusState||{};
  roleState=snapshot.roleState||{};
  wageState=snapshot.wageState||{};
  clockOutOverride=snapshot.clockOutOverride||{};
  document.getElementById('default-wage').value=snapshot.defaultWage||22000;
  renderDateBonusList();
  const all=[...branchRaw.dong_da,...branchRaw.hung_vuong,...branchRaw.nui_thanh];
  if (all.length) rebuildAndCalculate(snapshot.currentEmpIndex||0);
  else {
    allEmployeesData=[];
    document.getElementById('calc-btn').disabled=true;
    document.getElementById('results').style.display='none';
    document.getElementById('overview-panel').style.display='none';
    document.getElementById('empty-note').style.display='block';
  }
}
async function refreshPeriods(selectId=activePeriodId) {
  const periods=await PayrollStore.listPeriods();
  const selector=document.getElementById('period-selector');
  selector.innerHTML='<option value="">Chọn kỳ lương</option>'+periods.map(p=>`<option value="${p.id}">${p.name}</option>`).join('');
  selector.value=selectId||'';
  return periods;
}
async function createPeriod() {
  const input=document.getElementById('new-period-name');
  const name=input.value.trim();
  if (!name) { alert('Nhập tên kỳ lương, ví dụ: Tháng 7/2026'); return; }
  try {
    if (activePeriodId) await saveNow();
    const period=await PayrollStore.createPeriod(name,captureSnapshot());
    activePeriodId=period.id;
    saveDirty=false;
    input.value='';
    await refreshPeriods(activePeriodId);
    setSaveStatus(`Đã tạo ${period.name}`,'saved');
  } catch (error) {
    console.error(error);
    setSaveStatus(`Không tạo được kỳ: ${error.message}`,'error');
  }
}
async function changePeriod() {
  const id=document.getElementById('period-selector').value;
  if (!id || id===activePeriodId) return;
  try {
    if (activePeriodId) await saveNow();
    setSaveStatus('Đang tải kỳ lương...');
    const period=await PayrollStore.loadPeriod(id);
    activePeriodId=period.id;
    restoreSnapshot(period.snapshot);
    saveDirty=false;
    setSaveStatus(`Đã tải ${period.name}`,'saved');
  } catch (error) {
    console.error(error);
    setSaveStatus(`Không tải được kỳ: ${error.message}`,'error');
  }
}
async function saveNow() {
  if (!activePeriodId || !saveDirty || saveInFlight) return;
  saveInFlight=true;
  const version=saveVersion;
  try {
    setSaveStatus('Đang lưu...');
    const saved=await PayrollStore.savePeriod(activePeriodId,captureSnapshot());
    if (version===saveVersion) {
      saveDirty=false;
      setSaveStatus(`Đã lưu ${new Date(saved.updated_at).toLocaleTimeString('vi-VN')}`,'saved');
    }
  } catch (error) {
    console.error(error);
    setSaveStatus(`Lỗi lưu: ${error.message}`,'error');
  } finally { saveInFlight=false; }
}
async function signInWithGoogle() {
  if (window.location.protocol==='file:') {
    alert('Google đăng nhập cần chạy app qua http://localhost hoặc tên miền đã cấu hình, không mở trực tiếp file index.html.');
    return;
  }
  try { await PayrollStore.signInWithGoogle(); }
  catch (error) { console.error(error); alert(`Không thể đăng nhập Google: ${error.message}`); }
}
async function signOut() {
  try { await PayrollStore.signOut(); }
  catch (error) { console.error(error); alert(`Không thể đăng xuất: ${error.message}`); }
}
async function handleAuthState(session) {
  cloudSession=session;
  const wall=document.getElementById('auth-wall');
  const logout=document.getElementById('logout-btn');
  const userLabel=document.getElementById('cloud-user');
  const periodSelector=document.getElementById('period-selector');
  const newPeriod=document.getElementById('new-period-name');
  const newPeriodBtn=document.getElementById('new-period-btn');
  if (!session) {
    activePeriodId=null; saveDirty=false;
    wall.hidden=false; logout.hidden=true; userLabel.textContent='Chưa đăng nhập';
    periodSelector.disabled=true; newPeriod.disabled=true; newPeriodBtn.disabled=true;
    setSaveStatus('Đăng nhập để lưu dữ liệu');
    return;
  }
  wall.hidden=true; logout.hidden=false;
  userLabel.textContent=session.user.email||'Đã đăng nhập Google';
  periodSelector.disabled=false; newPeriod.disabled=false; newPeriodBtn.disabled=false;
  try {
    const periods=await refreshPeriods();
    setSaveStatus(periods.length?'Chọn một kỳ lương để tiếp tục':'Tạo kỳ lương đầu tiên');
  } catch (error) {
    console.error(error);
    setSaveStatus(`Không kết nối được dữ liệu: ${error.message}`,'error');
  }
}
async function initCloud() {
  if (!window.PayrollStore) { setSaveStatus('Không tải được Supabase','error'); return; }
  const session=await PayrollStore.getSession();
  await handleAuthState(session);
  PayrollStore.onAuthStateChange((_event,nextSession)=>{ handleAuthState(nextSession); });
  setInterval(()=>{ if (saveDirty) saveNow(); },5000);
  document.addEventListener('keydown',event=>{
    if ((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s') { event.preventDefault(); saveNow(); }
  });
  document.getElementById('default-wage').addEventListener('change',()=>{ calculate(); markDirty(); });
}

// ─ Date Bonus ─
function normalizeDateStr(raw) {
  // Chấp nhận: 8/3/2025 | 08/03/2025 | 8/3/25 → DD/MM/YYYY
  const s = raw.trim().replace(/[-\.]/g, '/');
  const p = s.split('/');
  if (p.length !== 3) return null;
  let [d, m, y] = p.map(Number);
  if (isNaN(d)||isNaN(m)||isNaN(y)) return null;
  if (y < 100) y += 2000; // 25 → 2025
  if (d<1||d>31||m<1||m>12) return null;
  return String(d).padStart(2,'0')+'/'+String(m).padStart(2,'0')+'/'+y;
}
function addDateBonus() {
  const rawDt = (document.getElementById('db-date').value||'').trim();
  const amt = parseFloat(document.getElementById('db-amount').value)||0;
  const nt  = (document.getElementById('db-note').value||'').trim();
  if (!rawDt || !amt) { alert('Nhập ngày và số tiền'); return; }
  const dt = normalizeDateStr(rawDt);
  if (!dt) { alert('Ngày không hợp lệ. Nhập dạng DD/MM/YYYY\nVí dụ: 8/3/2025 hoặc 08/03/2025'); return; }
  // Cập nhật input hiển thị ngày đã chuẩn hóa
  document.getElementById('db-date').value = dt;
  dateBonus.push({date:dt, amount:amt, note:nt});
  document.getElementById('db-amount').value='';
  document.getElementById('db-note').value='';
  renderDateBonusList();
  if (allEmployeesData.length) calculate();
  markDirty();
}
function removeDateBonus(i) {
  dateBonus.splice(i,1);
  renderDateBonusList();
  if (allEmployeesData.length) calculate();
  markDirty();
}
function renderDateBonusList() {
  const el=document.getElementById('db-list');
  if (!dateBonus.length) { el.className='db-empty'; el.textContent='Chưa có khoản thưởng nào theo ngày'; return; }
  el.className='db-chips';
  el.innerHTML=dateBonus.map((db,i)=>`
    <div class="db-chip">
      <span class="db-dt">${db.date}</span>
      <span class="db-amt">+${fmtMoney(db.amount)}</span>
      <span class="db-nt">${db.note||'—'}</span>
      <button class="db-del" onclick="removeDateBonus(${i})">&#215;</button>
    </div>`).join('');
}

function setCurrentRole() {
  const emp = allEmployeesData[currentEmpIndex];
  if (emp) { roleState[emp.empName] = document.getElementById('role-select').value; calculate(); markDirty(); }
}
function setWage(name, val) { wageState[name] = parseFloat(val)||0; calculate(); markDirty(); }
function setWageFromDetail(val) {
  const emp = allEmployeesData[currentEmpIndex];
  if (emp) { wageState[emp.empName] = parseFloat(val)||0; calculate(); markDirty(); }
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
initCloud();

// ═══ PROCESS FILES ════════════════════════════════════
function processFiles(files, branch) {
  const statusEl = document.getElementById('status-'+{dong_da:'dd',hung_vuong:'hv',nui_thanh:'nt'}[branch]);
  const promises = Array.from(files).map(file => new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(e.target.result, {type:'array',cellDates:false});
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, {header:1,raw:true,defval:null});
        const parsed = branch==='hung_vuong' ? parseSheetHungVuong(raw,file.name)
                     : branch==='nui_thanh'  ? parseSheetNuiThanh(raw,file.name)
                     : parseSheetDongDa(raw,file.name);
        if (parsed) { parsed.branch = branch; resolve(parsed); } else resolve(null);
      } catch(err) { console.error(err); resolve(null); }
    };
    reader.readAsArrayBuffer(file);
  }));
  Promise.all(promises).then(results => {
    const valid = results.filter(r => r && r.rows.length > 0);
    branchRaw[branch] = valid;
    const zone = document.getElementById('drop-'+{dong_da:'dd',hung_vuong:'hv',nui_thanh:'nt'}[branch]);
    zone.classList.add('has-file');
    if (statusEl) statusEl.textContent = valid.length > 0 ? `✓ ${files.length} file · ${valid.length} NV` : '⚠ Không đọc được';
    rebuildAndCalculate();
    markDirty();
  });
}

function rebuildAndCalculate(selectedIndex=0) {
  const all = [...branchRaw.dong_da, ...branchRaw.hung_vuong, ...branchRaw.nui_thanh];
  if (!all.length) return;
  allEmployeesData = mergeEmployees(all);
  document.getElementById('calc-btn').disabled = false;
  const sel = document.getElementById('emp-selector');
  sel.innerHTML = allEmployeesData.map((e,i) => `<option value="${i}">${e.empName}</option>`).join('');
  currentEmpIndex=Math.min(Math.max(0,selectedIndex),allEmployeesData.length-1);
  sel.value=currentEmpIndex;
  calculate();
}

// ═══ PARSERS ══════════════════════════════════════════
function parseSheetDongDa(raw, fallback) {
  const empName = extractEmpName(raw, fallback);
  const rows = [];
  for (const r of raw) {
    if (!r || r[0]==null) continue;
    const dateStr = toDateStr(r[0]);
    if (!dateStr) continue;
    rows.push({ dateStr, thu:str(r[1]), vao:parseTime(r[2]), ra:parseTime(r[3]), kyHieu:str(r[17]) });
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
    rows.push({
      dateStr, thu:str(r[1]),
      vao: parseTime(firstNE(r[2],r[4],r[6])),
      ra:  parseTime(lastNE(r[3],r[5],r[7])),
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
  if(/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return mdYYYYtoDateStr(s);
  if(!isNaN(v)&&v>1&&v<200000){ try{ const dt=XLSX.SSF.parse_date_code(Math.floor(v)); if(dt&&dt.y>2000) return `${String(dt.d).padStart(2,'0')}/${String(dt.m).padStart(2,'0')}/${dt.y}`; }catch{} }
  return '';
}
function serialToDateStr(n){ try{const dt=XLSX.SSF.parse_date_code(n);if(dt&&dt.y>2000)return `${String(dt.d).padStart(2,'0')}/${String(dt.m).padStart(2,'0')}/${dt.y}`;}catch{} return '';}
function mdYYYYtoDateStr(s){ const p=s.split('/'); if(p.length!==3)return ''; const[m,d,y]=[+p[0],+p[1],+p[2]]; if(isNaN(m)||isNaN(d)||isNaN(y))return ''; return `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`; }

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

// Keep every salary view on the same per-day formula.
function getEarlyDeduct(row) {
  return Math.max(0, Math.round((row.expectedSalaryWage||0)-row.baseWage-(row.lateDeductMoney||0)));
}
function getDayWage(row) {
  return (row.expectedSalaryWage||0)+(row.otEarnings||0)+(row.bonusAmt||0)
    -(row.lateDeductMoney||0)-getEarlyDeduct(row)-(row.pLate3k||0);
}

// ═══ MERGE ════════════════════════════════════════════
function mergeEmployees(list) {
  const map = {};
  list.forEach(emp => {
    const key = emp.empName.trim().toLowerCase();
    if (!map[key]) map[key] = { empName:emp.empName.trim(), rows:[], branches:new Set() };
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
function calculate() {
  if (!allEmployeesData.length) return;
  const defaultWage   = parseFloat(document.getElementById('default-wage').value)||22000;
  const defaultRole   = 'ban_hang';

  allEmployeesData.forEach(emp => {
    const wageHour = wageState[emp.empName]??defaultWage;
    const wageMin  = wageHour/60;
    const role=roleState[emp.empName]||defaultRole;
    let totalBase=0,totalPenalty3k=0,totalBonusExtra=0,totalShifts=0;
    let workDays=0,lateDays=0,earlyDays=0,otDays=0;
    let totalOTEarnings=0,totalOTPremium=0,totalLateDeduct=0,totalExpectedSalary=0;
    const perBranch={};
    emp.processedRows=[];

    emp.rows.forEach(row => {
      const {dateStr,thu,kyHieu,branch}=row;
      const isHoliday = dateBonus.some(db => db.date === dateStr);
      let {vao,ra}=row;
      const br=branch||'dong_da';
      const notiKey=emp.empName+'|'+dateStr;
      const manualBonus=bonusState[notiKey]||0;
      const overrideRa=clockOutOverride[notiKey];
      if(!perBranch[br]) perBranch[br]={shifts:0,otEarnings:0,otPremium:0,lateDeduct:0,bonusExtra:0,penalty3k:0,expectedSalary:0,workDays:0};

      // Apply clock-out override if vao exists but ra missing
      if(vao&&!ra&&overrideRa) ra=overrideRa;

      const vaoMin=toMin(vao), raMin=toMin(ra);
      let workedMins=0,lateMins=0,lateFromStart=0,diffFromEnd=0,baseWage=0,pLate3k=0,adjust=0;
      let shiftCount=0,otEarnings=0,lateDeductMoney=0,expectedSalaryWage=0;
      let statusBadge='',statusLabel='',shiftName='',ghuchu='';
      let dateBonusAmt=0,dateBonusNote='',bonusAmt=0;

      if(!vao&&!ra){
        statusBadge='vang'; statusLabel=kyHieu==='V'?'Vắng':(kyHieu||'—');
      } else if(vao&&!ra){
        statusBadge='warn'; statusLabel='Thiếu giờ ra'; ghuchu='⚠️ Nhập giờ ra để tính';
      } else {
        workDays++; perBranch[br].workDays++;
        workedMins=Math.max(0,Math.round(raMin-vaoMin));
        // Date-based auto bonus (applies because employee worked this day)
        dateBonusAmt = dateBonus.filter(db=>db.date===dateStr).reduce((s,db)=>s+db.amount,0);
        dateBonusNote = dateBonus.filter(db=>db.date===dateStr).map(db=>db.note).filter(Boolean).join(', ');
        // bonusAmt sẽ tính sau khi biết shiftCount (thưởng × số ca)

        const shift=detectShift(vaoMin,raMin,br);
        if(shift){
          shiftName=shift.name; shiftCount=countShifts(shiftName);
          // Ca 2+3 (13h-22h) = 9h nhưng tính 2 ca × 5h = 10h
          // Bếp trừ 1h nghỉ trưa → tính 9h tiêu chuẩn; Ca 2+3 giữ nguyên
          expectedSalaryWage=shiftName.includes('2+3')?shiftCount*5*wageHour:((shift.end-shift.start)/60-(shift.lunchBreak||0)/60)*wageHour;
          totalExpectedSalary+=expectedSalaryWage; perBranch[br].expectedSalary+=expectedSalaryWage;

          const allowed=shift.start+shift.grace;
          // Trễ dù 1 phút → trừ vào giờ làm
          if(vaoMin>shift.start){
            lateFromStart=Math.round(vaoMin-shift.start);
            lateDeductMoney=lateFromStart*wageMin; totalLateDeduct+=lateDeductMoney; perBranch[br].lateDeduct+=lateDeductMoney;
            lateDays++; if(!statusBadge){statusBadge='late'; statusLabel='Trễ';}
            // Phạt 3k chỉ khi trễ quá grace (>3 phút)
            if(vaoMin>allowed){
              const raw=Math.round(vaoMin-allowed); lateMins=raw<=60?raw:0;
              if(lateMins>0){ pLate3k=notificationState[notiKey]?0:lateMins*3000; totalPenalty3k+=pLate3k; perBranch[br].penalty3k+=pLate3k; }
            }
          }

          diffFromEnd=Math.round(raMin-shift.end);
          if(role==='lam_banh'){
            // Bếp ngày lễ đến sớm: tính OT 1x cho phần giờ trước ca
            if(isHoliday&&vaoMin<shift.start){
              const earlyArrMins=Math.round(shift.start-vaoMin);
              if(earlyArrMins>0){
                otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (đến sớm)';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT (đến sớm)';}
                const earlyOT=earlyArrMins*wageMin;
                otEarnings+=earlyOT; totalOTEarnings+=earlyOT; perBranch[br].otEarnings+=earlyOT;
              }
            }
            // Bếp: phân tầng OT khi về muộn (1x giờ đầu, 2x từ giờ thứ 2 trở đi)
            if(diffFromEnd>0){
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT';}
              const tier1Mins=Math.min(diffFromEnd,60);
              const tier2Mins=Math.max(0,diffFromEnd-60);
              const lateOT=(tier1Mins+tier2Mins*2)*wageMin;
              const otPremium=tier2Mins*wageMin;
              otEarnings+=lateOT; totalOTEarnings+=lateOT; perBranch[br].otEarnings+=lateOT;
              totalOTPremium+=otPremium; perBranch[br].otPremium+=otPremium;
            } else if(diffFromEnd<0){
              earlyDays++;if(!statusBadge){statusBadge='early';statusLabel='Về sớm';}else statusLabel+=' + Về sớm';
            }
          } else if(isHoliday){
            // Bán hàng ngày lễ: cả đến sớm, về sớm, về muộn đều tính là OT (badge + tiền)
            // 1) Về muộn: raMin > shift.end
            if(diffFromEnd>0){
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (về muộn)';}else statusLabel+=' + OT (về muộn)';
              const lateOTMins=diffFromEnd;
              otEarnings+=lateOTMins*wageMin; totalOTEarnings+=lateOTMins*wageMin; perBranch[br].otEarnings+=lateOTMins*wageMin;
            }
            // 2) Đến sớm: vaoMin < shift.start — giờ làm thêm trước ca
            if(vaoMin<shift.start){
              const earlyArrMins=Math.round(shift.start-vaoMin);
              if(earlyArrMins>0){
                otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (đến sớm)';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT (đến sớm)';}
                otEarnings+=earlyArrMins*wageMin; totalOTEarnings+=earlyArrMins*wageMin; perBranch[br].otEarnings+=earlyArrMins*wageMin;
              }
            }
            // 3) Về sớm: raMin < shift.end — vẫn tính OT cho giờ thực làm (không phạt), badge OT thay vì Về sớm
            if(diffFromEnd<0){
              // Không phạt earlyDays cho ngày lễ; lương base đã tính giờ thực qua isBanHangNormal=false
              otDays++;if(!statusBadge){statusBadge='ot';statusLabel='OT (đến sớm về)';}else{if(!statusLabel.includes('OT'))statusLabel+=' + OT';}
            }
          } else {
            // Bán hàng ngày thường
            if(diffFromEnd<0){earlyDays++;if(!statusBadge){statusBadge='early';statusLabel='Về sớm';}else statusLabel+=' + Về sớm';}
            // diffFromEnd > 0 ngày thường: không note, không tính tiền
          }
        }
        // Lương cơ bản: đến trong grace period → tính từ shift.start (không mất giờ)
        // Bán hàng ngày thường: cap cả 2 đầu [shift.start, shift.end]
        {
          const isBanHangNormal=(shift&&role==='ban_hang'&&!isHoliday);
          // Luôn dùng giờ đến thực (không chấp nhận grace miễn trừ lương)
          // Nếu đến trước ca → bắt đầu từ shift.start (không trả trước ca)
          const effectiveVaoMin=shift&&vaoMin<shift.start ? shift.start : vaoMin;
          const payVaoMin=isBanHangNormal ? Math.max(effectiveVaoMin,shift.start) : effectiveVaoMin;
          const payRaMin=isBanHangNormal ? Math.min(raMin,shift.end) : raMin;
          const payMinsRaw=Math.max(0,Math.round(payRaMin-payVaoMin));
          // Ca 2+3: +60phút bù overlap; Bếp: trừ 1h nghỉ trưa
          const payMins=shiftName.includes('2+3')?payMinsRaw+60:Math.max(0,payMinsRaw-(shift&&shift.lunchBreak||0));
          baseWage=(payMins/60)*wageHour;
          totalBase+=baseWage;
        }
        if(!statusBadge){statusBadge='ok';statusLabel='Đúng giờ';}
        if(shiftName) statusLabel+=' · '+shiftName;
        totalShifts+=shiftCount; perBranch[br].shifts+=shiftCount;
        bonusAmt = manualBonus + dateBonusAmt * (shiftCount || 1);
        totalBonusExtra+=bonusAmt; perBranch[br].bonusExtra+=bonusAmt;
        adjust=bonusAmt-pLate3k;
        if(overrideRa&&row.ra==null) ghuchu='📝 Giờ ra nhập tay';
        if(dateBonusAmt>0) ghuchu=(ghuchu?ghuchu+' · ':'')+`🎁 ${dateBonusNote||'Thưởng ngày '+dateStr}${shiftCount>1?' ×'+shiftCount+' ca':''}`;
      }
      emp.processedRows.push({...row,vao:row.vao,ra:row.ra,raEffective:ra,workedMins,lateMins,lateFromStart,diffFromEnd,baseWage,pLate3k,bonusAmt,adjust,otEarnings,lateDeductMoney,shiftCount,statusBadge,statusLabel,shiftName,ghuchu,expectedSalaryWage});
    });

    const autoBonus200k=((role==='ban_hang'&&totalShifts>30)||(role==='lam_banh'&&workDays>=30))?200000:0;
    const grossWage=totalBase+totalBonusExtra+totalOTPremium+autoBonus200k-totalPenalty3k;
    emp.stats={workDays,lateDays,earlyDays,otDays,totalShifts,totalBase,totalPenalty3k,totalBonusExtra,totalOTEarnings,totalOTPremium,totalLateDeduct,totalExpectedSalary,autoBonus200k,grossWage,role,perBranch,wageHour};
  });

  renderOverview(); renderDetail();
  document.getElementById('results').style.display='block';
  document.getElementById('overview-panel').style.display=allEmployeesData.length>1?'block':'none';
  document.getElementById('empty-note').style.display='none';
}

// ═══ RENDER OVERVIEW ══════════════════════════════════
function renderOverview() {
  document.getElementById('overview-body').innerHTML = allEmployeesData.map((emp,i) => {
    const s=emp.stats;
    const bonusTotal=s.totalBonusExtra+s.autoBonus200k;
    const note=s.autoBonus200k>0?'🎉 +200k':(s.totalShifts>25?'🟡 Gần đủ ca':s.workDays>25?'🟡 Gần đủ ngày':'');
    const roleLabel=s.role==='lam_banh'?'🍞 Bếp':'🛍 Bán hàng';
    const wv=wageState[emp.empName]??s.wageHour;
    return `<tr class="${i===currentEmpIndex?'selected-row':''}" onclick="selectEmp(${i})" style="cursor:pointer">
      <td class="c-muted">${i+1}</td>
      <td class="c-bold">${emp.empName}</td>
      <td style="font-size:11px">${roleLabel}</td>
      <td style="font-size:11px;color:var(--text-muted)">${emp.branchLabel||'—'}</td>
      <td><input type="number" class="wage-emp-inp" value="${wv}" onchange="setWage('${escJs(emp.empName)}',this.value)" onclick="event.stopPropagation()"></td>
      <td>${s.workDays}</td>
      <td><strong>${s.totalShifts}</strong></td>
      <td class="${s.lateDays+s.earlyDays>0?'c-red':''}">${s.lateDays+s.earlyDays}</td>
      <td>${fmtMoney(s.totalExpectedSalary)}</td>
      <td class="${(s.totalExpectedSalary-s.totalBase)>0?'c-red':'c-muted'}">${(s.totalExpectedSalary-s.totalBase)>0?'-'+fmtMoney(s.totalExpectedSalary-s.totalBase):'—'}</td>
      <td class="${s.totalPenalty3k>0?'c-red':''}">${s.totalPenalty3k>0?'-'+fmtMoney(s.totalPenalty3k):'—'}</td>
      <td class="${bonusTotal>0?'c-green':''}">${bonusTotal>0?'+'+fmtMoney(bonusTotal):'—'}</td>
      <td class="c-bold c-caramel">${fmtMoney(s.grossWage)}</td>
      <td style="font-size:11px;color:var(--green)">${note}</td>
    </tr>`;
  }).join('');
}

function selectEmp(i) { currentEmpIndex=i; document.getElementById('emp-selector').value=i; renderDetail(); renderOverview(); document.getElementById('detail-header')||document.querySelector('.detail-header').scrollIntoView({behavior:'smooth',block:'start'}); }
function changeEmployee() { currentEmpIndex=parseInt(document.getElementById('emp-selector').value); const emp=allEmployeesData[currentEmpIndex]; if(emp) document.getElementById('role-select').value=roleState[emp.empName]||'ban_hang'; renderDetail(); renderOverview(); }

// ═══ RENDER DETAIL ════════════════════════════════════
function renderDetail() {
  const emp=allEmployeesData[currentEmpIndex]; if(!emp) return;
  const s=emp.stats;
  const bonusTotal=s.totalBonusExtra+s.autoBonus200k;
  document.getElementById('role-select').value=roleState[emp.empName]||'ban_hang';
  const detailWageEl=document.getElementById('detail-wage');
  if(detailWageEl) detailWageEl.value=wageState[emp.empName]??s.wageHour;

  document.getElementById('sum-grid').innerHTML=`
    <div class="sum-card"><div class="sum-val">${s.workDays}</div><div class="sum-lbl">Ngày làm</div></div>
    <div class="sum-card"><div class="sum-val"><strong>${s.totalShifts}</strong></div><div class="sum-lbl">Tổng ca</div></div>
    <div class="sum-card"><div class="sum-val ${s.lateDays+s.earlyDays>0?'c-red':''}">${s.lateDays+s.earlyDays}</div><div class="sum-lbl">Vi phạm</div></div>
    <div class="sum-card"><div class="sum-val c-green">${fmtMoney(bonusTotal)}${s.autoBonus200k>0?'<span class="tag-bonus">+200k🎉</span>':''}</div><div class="sum-lbl">Thưởng</div></div>
    <div class="sum-card hl"><div class="sum-val">${fmtMoney(s.grossWage)}</div><div class="sum-lbl">Thực nhận</div></div>`;

  document.getElementById('final-box').innerHTML=`
    <div>
      <div class="final-name">${emp.empName}</div>
      <div class="final-sub">
        <span>Nơi làm: <strong>${emp.branchLabel}</strong></span>
        <span>Lương gốc: <strong>${fmtMoney(s.totalExpectedSalary)}</strong></span>
        ${(s.totalExpectedSalary-s.totalBase)>0?`<span>Trừ trễ/sớm: <strong class="c-red">-${fmtMoney(s.totalExpectedSalary-s.totalBase)}</strong></span>`:''}
        <span>Phạt 3k: <strong class="c-red">${s.totalPenalty3k>0?'-'+fmtMoney(s.totalPenalty3k):'0'}</strong></span>
        <span>Thưởng: <strong class="c-green">+${fmtMoney(bonusTotal)}</strong></span>
        ${s.autoBonus200k>0?'<span class="c-green">🎉 Thưởng đầy ca!</span>':''}
      </div>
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
    const wm=(wageState[emp.empName]??s.wageHour)/60;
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
    const chk=r.lateMins>0?`<input type="checkbox" onchange="toggleNoti('${escJs(emp.empName)}','${r.dateStr}')" ${notificationState[nk]?'checked':''}>`:` <span class="c-muted">—</span>`;
    const bval=bonusState[nk]||'';
    const bInp=(r.vao||r.ra)?`<input type="number" class="bonus-inp" value="${bval}" placeholder="0" onchange="updateBonus('${escJs(emp.empName)}','${r.dateStr}',this.value)">`:`<span class="c-muted">—</span>`;
    const brLbl=BRANCHES[r.branch]?.label||'—';

    // Editable clock-out if vao exists but no original ra
    let raCell;
    if(r.vao && !r.ra) {
      const ovKey=emp.empName+'|'+r.dateStr;
      const ov=clockOutOverride[ovKey];
      const ovVal=ov?`${String(ov.h).padStart(2,'0')}:${String(ov.m).padStart(2,'0')}`:'';
      raCell=`<input type="time" class="time-inp" value="${ovVal}" placeholder="--:--" onchange="setClockOut('${escJs(emp.empName)}','${r.dateStr}',this.value)" title="Nhập giờ ra">`;
    } else { raCell=fmtTime(r.raEffective); }

    const tr=document.createElement('tr');
    tr.innerHTML=`
      <td style="color:var(--text-muted)">${r.dateStr}</td>
      <td style="color:var(--text-dim);font-size:11px">${r.thu}</td>
      <td style="font-size:11px;color:var(--text-muted)">${brLbl}</td>
      <td style="font-family:monospace">${fmtTime(r.vao)}</td>
      <td style="font-family:monospace">${raCell}</td>
      <td><span class="badge ${bmap[r.statusBadge]||'b-ok'}">${r.statusLabel}</span></td>
      <td>${lateC}</td><td>${penMinsC}</td><td>${earlyC}</td><td>${otC}</td><td>${chk}</td>
      <td>${bInp}</td>
      <td>${baseC}</td><td>${lateDeductC}</td><td>${earlyDeductC}</td><td>${pen3kC}</td>
      <td>${dayWageC}</td>
      <td style="font-size:11px;color:var(--caramel)">${r.ghuchu||''}</td>`;
    tbody.appendChild(tr);
  });

  // ── Hàng tổng cộng ─────────────────────────────────────────
  const wm2=(wageState[emp.empName]??s.wageHour)/60;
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
    sumBonus+=r.bonusAmt||0;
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

function toggleNoti(n,d){const k=n+'|'+d;notificationState[k]=!notificationState[k];calculate();markDirty();}
function updateBonus(n,d,v){bonusState[n+'|'+d]=parseFloat(v)||0;calculate();markDirty();}

// ═══ EXPORT ═══════════════════════════════════════════
// ── Màu & style cho Excel ──────────────────────────────
const XL_CLR={headerBg:'FF2C3E50',headerFg:'FFFFFFFF',subHdrBg:'FFD97706',subHdrFg:'FF000000',totBg:'FFFFF3E0',totFg:'FFB45309',redFg:'FFDC2626',greenFg:'FF059669',caramelFg:'FFB45309',mutedFg:'FF9CA3AF',borderClr:'FFD1D5DB'};
function xlCell(v,opts={}){
  const c={v:v??'',t:typeof v==='number'?'n':'s'};
  const font={bold:!!opts.bold,sz:opts.sz||11,name:'Arial'};
  if(opts.color) font.color={rgb:opts.color.replace('#','')};
  const border={top:{style:'thin',color:{rgb:XL_CLR.borderClr}},bottom:{style:'thin',color:{rgb:XL_CLR.borderClr}},left:{style:'thin',color:{rgb:XL_CLR.borderClr}},right:{style:'thin',color:{rgb:XL_CLR.borderClr}}};
  const alignment={horizontal:opts.align||'left',vertical:'center',wrapText:false};
  c.s={font,border,alignment,fill:{fgColor:{rgb:(opts.bg||'#FFFFFF').replace('#','')},patternType:'solid'}};
  if(opts.fmt) c.z=opts.fmt;
  return c;
}
function hdr(v){return xlCell(v,{bold:true,bg:'#2C3E50',color:'#FFFFFF',sz:11});}
function subHdr(v){return xlCell(v,{bold:true,bg:'#D97706',color:'#000000',sz:11});}
function totCell(v,fmt){const c=xlCell(v,{bold:true,bg:'#FFF3E0',color:'#B45309'});if(fmt&&typeof v==='number')c.z=fmt;return c;}
function redCell(v,fmt){const c=xlCell(v,{color:'#DC2626'});if(fmt&&typeof v==='number')c.z=fmt;return c;}
function greenCell(v,fmt){const c=xlCell(v,{color:'#059669'});if(fmt&&typeof v==='number')c.z=fmt;return c;}
function boldCell(v,fmt){const c=xlCell(v,{bold:true});if(fmt&&typeof v==='number')c.z=fmt;return c;}
// Formula cell: kiểu totCell nhưng có gắn công thức Excel
function fmlCell(f,v,fmt){
  const c=totCell(typeof v==='number'?v:0,fmt); c.f=f; c.t='n';
  if(fmt) c.z=fmt; return c;
}
const NUM='#,##0';

function setCell(ws,R,C,cell){
  const addr=XLSX.utils.encode_cell({r:R,c:C});
  ws[addr]=cell;
  const ref=ws['!ref']?XLSX.utils.decode_range(ws['!ref']):{s:{r:999,c:999},e:{r:0,c:0}};
  if(R<ref.s.r)ref.s.r=R; if(C<ref.s.c)ref.s.c=C;
  if(R>ref.e.r)ref.e.r=R; if(C>ref.e.c)ref.e.c=C;
  ws['!ref']=XLSX.utils.encode_range(ref);
}

function reportCell(v, opts={}) {
  return xlCell(v, { ...opts, bg: opts.bg||'#FFF200', color: opts.color||'#000000' });
}

function buildReportSheet(emp) {
  const s=emp.stats;
  const ws={}; let R=0;
  const COLS=['Ngày','Thứ','Chi nhánh','Giờ Vào','Giờ Ra','Ca / Trạng thái',
              'Trễ (phút)','Phút phạt','Về sớm (phút)','OT (phút)','Báo trước',
              'Thưởng (₫)','Trừ trễ (₫)','Trừ về sớm (₫)','Phạt 3k (₫)',
              'Phạt ca vô trễ (phút)','Phạt ca vô trễ (₫)','Ghi chú'];
  const rows=emp.processedRows.filter(r=>!(r.statusBadge==='vang'&&!r.vao&&!r.ra));
  const firstDataRow=16;
  const lastDataRow=firstDataRow+rows.length-1;
  const sumLateDeduct=rows.reduce((total,r)=>total+(r.lateDeductMoney||0),0);
  const sumEarlyDeduct=rows.reduce((total,r)=>total+getEarlyDeduct(r),0);
  const sumBonus=rows.reduce((total,r)=>total+(r.bonusAmt||0),0);
  const sumPenalty=rows.reduce((total,r)=>total+(r.pLate3k||0),0);
  const finalRow=15+rows.length;

  // Fill the report canvas so empty cells render as the same white paper as the template.
  for(let row=0;row<=finalRow;row++) for(let col=0;col<COLS.length;col++) setCell(ws,row,col,xlCell(''));

  // Thông tin và các chỉ tiêu tóm tắt theo đúng bố cục sheet báo cáo mẫu.
  [
    [],
    [subHdr('Tên nhân viên'),boldCell(emp.empName),'','',subHdr('Loại NV'),boldCell(s.role==='lam_banh'?'Làm bánh/Bếp':'Bán hàng'),'','',subHdr('Lương/giờ'),boldCell(s.wageHour,NUM)],
    [subHdr('Nơi làm'),boldCell(emp.branchLabel),'','',subHdr('Tổng ca'),boldCell(s.totalShifts),'','',subHdr('Ngày làm'),boldCell(s.workDays)],
    [],
    [reportCell('Tổng số ngày',{bold:true}),reportCell(s.workDays,{bold:true,align:'right'})],
    [reportCell('Làm thêm giờ',{bold:true}),reportCell(Math.round(s.totalOTEarnings),{bold:true,align:'right',fmt:NUM})],
    [reportCell('Trừ đi trễ/về sớm',{bold:true}),fmlCell(`=SUM(M${firstDataRow}:N${lastDataRow})`,-Math.round(sumLateDeduct+sumEarlyDeduct),NUM)],
    [reportCell('Thưởng',{bold:true}),fmlCell(`=SUM(L${firstDataRow}:L${lastDataRow})`,Math.round(sumBonus),NUM)],
    [reportCell('Chuyên cần',{bold:true}),reportCell(s.autoBonus200k,{bold:true,align:'right',fmt:NUM})],
    [reportCell('Phạt',{bold:true}),fmlCell(`=SUM(O${firstDataRow}:Q${lastDataRow})`,-Math.round(sumPenalty),NUM)],
    [reportCell('Lương tính theo ca',{bold:true}),reportCell(Math.round(s.totalExpectedSalary),{bold:true,align:'right',fmt:NUM})],
    [reportCell('Ứng',{bold:true}),reportCell(0,{bold:true,align:'right',fmt:NUM})],
    [reportCell('Còn lại',{bold:true,color:'#DC2626'}),fmlCell('=SUM(B6:B11)-B12',Math.round(s.grossWage),NUM)],
    [],
  ].forEach(row=>{ row.forEach((cell,C)=>setCell(ws,R,C,typeof cell==='string'?xlCell(cell):cell)); R++; });

  COLS.forEach((col,C)=>setCell(ws,R,C,reportCell(col,{bold:true,align:'center'}))); R++;
  let sumLate=0,sumPenaltyMins=0,sumEarly=0,sumOT=0;
  rows.forEach(r=>{
    const earlyMins=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
    const otMins=s.wageHour>0?Math.round((r.otEarnings||0)/(s.wageHour/60)):0;
    const earlyDeduct=getEarlyDeduct(r);
    sumLate+=r.lateFromStart||0; sumPenaltyMins+=r.lateMins||0;
    sumEarly+=earlyMins; sumOT+=otMins;
    [xlCell(r.dateStr),xlCell(r.thu),xlCell(BRANCHES[r.branch]?.label||''),
     xlCell(fmtTime(r.vao)),xlCell(fmtTime(r.raEffective||r.ra)),xlCell(r.statusLabel),
     r.lateFromStart>0?redCell(-(r.lateFromStart)):xlCell(0),
     r.lateMins>0?redCell(-(r.lateMins)):xlCell(0),
     earlyMins>0?redCell(-earlyMins):xlCell(0),
     otMins>0?greenCell(otMins):xlCell(0),
     xlCell(r.lateMins>0?(notificationState[emp.empName+'|'+r.dateStr]?'Có':'Không'):'—'),
     r.bonusAmt>0?greenCell(Math.round(r.bonusAmt),NUM):xlCell(0),
     r.lateDeductMoney>0?redCell(-Math.round(r.lateDeductMoney),NUM):xlCell(0),
     earlyDeduct>0?redCell(-earlyDeduct,NUM):xlCell(0),
     r.pLate3k>0?redCell(-Math.round(r.pLate3k),NUM):xlCell(0),
     xlCell(0),xlCell(0,NUM),xlCell(r.ghuchu||''),
    ].forEach((cell,C)=>setCell(ws,R,C,cell)); R++;
  });
  [totCell('TỔNG CỘNG'),totCell(''),totCell(''),totCell(''),totCell(''),totCell(''),
   totCell(-sumLate),totCell(-sumPenaltyMins),totCell(-sumEarly),totCell(sumOT),totCell(''),
   totCell(Math.round(sumBonus),NUM),totCell(-Math.round(sumLateDeduct),NUM),
   totCell(-Math.round(sumEarlyDeduct),NUM),totCell(-Math.round(sumPenalty),NUM),
   totCell(0),totCell(0,NUM),totCell(''),
  ].forEach((cell,C)=>setCell(ws,R,C,cell));

  ws['!cols']=[80,42,82,65,65,175,60,58,75,60,62,95,95,110,85,110,110,190].map(w=>({wpx:w}));
  ws['!merges']=[{s:{r:1,c:1},e:{r:1,c:3}},{s:{r:1,c:5},e:{r:1,c:7}},{s:{r:2,c:1},e:{r:2,c:3}},{s:{r:2,c:5},e:{r:2,c:7}}];
  return ws;
}

function buildStyledEmpSheet(emp) {
  const s=emp.stats; const wm=(s.wageHour||22000)/60;
  const ws={}; let R=0;
  const COLS=['Ngày','Thứ','Chi nhánh','Giờ Vào','Giờ Ra','Ca / Trạng thái',
              'Trễ (phút)','Phút phạt','Về sớm (phút)','OT (phút)','Báo trước',
              'Thưởng (₫)','Lương gốc (₫)','Trừ trễ (₫)','Trừ về sớm (₫)','Phạt 3k (₫)',
              'Lương ngày (₫)','Ghi chú'];

  // Columns: G=Trễ, H=Phút phạt, I=Về sớm, J=OT, L=Thưởng, M=Lương gốc, N=Trừ trễ, P=Phạt3k, Q=Lương ngày
  const INFO_ROWS=8;
  const DS=INFO_ROWS+2; // Excel row data start (1-based): info(8)+header(1)+1 = 10

  // Pre-compute aggregates từ processedRows
  const filtRows=emp.processedRows.filter(r=>!(r.statusBadge==='vang'&&!r.vao&&!r.ra));
  const DE=DS+filtRows.length-1; // last data row (Excel)
  let aLateM=0,aPenM=0,aOTM=0,aBonus=0,aPen3k=0;
  filtRows.forEach(r=>{
    aLateM+=(r.lateFromStart||0); aPenM+=(r.lateMins||0);
    aOTM+=wm>0?Math.round(r.otEarnings/wm):0;
    aBonus+=(r.bonusAmt||0); aPen3k+=(r.pLate3k||0);
  });
  const chdVal=s.role==='lam_banh'?s.workDays:s.totalShifts;
  const chdLabel=s.role==='lam_banh'?'ngày':'ca';
  const chdStatus=chdVal>=30?`🏆 ĐẠT (${chdVal}/30 ${chdLabel})`:`❌ Chưa đủ (${chdVal}/30 ${chdLabel})`;
  const detailFinalRow=INFO_ROWS+1+filtRows.length+1;

  // Preserve a white worksheet background for blank cells in style-aware exports.
  for(let row=0;row<=detailFinalRow;row++) for(let col=0;col<COLS.length;col++) setCell(ws,row,col,xlCell(''));

  // ─ Thông tin NV (8 dòng header) ────────────────────────────────────────
  const infoRows=[
    // Row 0: Tên NV / Loại NV / Lương giờ
    [subHdr('Tên nhân viên'),xlCell(emp.empName,{bold:true,sz:12}),'','',
     subHdr('Loại NV'),xlCell(s.role==='lam_banh'?'Làm bánh/Bếp':'Bán hàng',{bold:true}),'','',
     subHdr('Lương/giờ'),boldCell(s.wageHour,NUM)],
    // Row 1: Nơi làm / Tổng ca / Ngày làm
    [subHdr('Nơi làm'),xlCell(emp.branchLabel,{bold:true}),'','',
     subHdr('Tổng ca'),boldCell(s.totalShifts),'','',
     subHdr('Ngày làm'),boldCell(s.workDays)],
    // Row 2: empty
    [],
    // Row 3: Tổng trễ / Tổng phút phạt / Phạt 3k
    [subHdr('Tổng trễ (phút)'),fmlCell(`=-SUMIF(G${DS}:G${DE},"<0")`,aLateM),'','',
     subHdr('Tổng phút phạt'),fmlCell(`=-SUMIF(H${DS}:H${DE},"<0")`,aPenM),'','',
     subHdr('Phạt 3k (₫)'),fmlCell(`=-SUMIF(P${DS}:P${DE},"<0")`,Math.round(aPen3k),NUM)],
    // Row 4: Tổng thưởng / 200k / Chuyên cần
    [subHdr('Tổng thưởng (₫)'),fmlCell(`=SUMIF(L${DS}:L${DE},">0")`,Math.round(aBonus),NUM),'','',
     subHdr('Thưởng 200k'),boldCell(s.autoBonus200k,NUM),'','',
     subHdr('Chuyên cần'),xlCell(chdStatus,{bold:true,color:chdVal>=30?'#059669':'#DC2626'})],
    // Row 5: empty
    [],
    // Row 6: Lương gốc tổng / Thực nhận
    [subHdr('Lương gốc (₫)'),fmlCell(`=SUMIF(M${DS}:M${DE},">0")`,Math.round(s.totalExpectedSalary),NUM),'','',
     subHdr('Tổng OT (phút)'),fmlCell(`=SUMIF(J${DS}:J${DE},">0")`,aOTM),'','',
     subHdr('Thực nhận (₫)'),totCell(Math.round(s.grossWage),NUM)],
    // Row 7: empty
    [],
  ];
  infoRows.forEach(row=>{ row.forEach((c,ci)=>setCell(ws,R,ci,typeof c==='string'?xlCell(c):c)); R++; });

  // ─ Header bảng chi tiết ──────────────────────────────────────────────
  COLS.forEach((c,ci)=>setCell(ws,R,ci,hdr(c))); R++;

  // ─ Data rows ─────────────────────────────────────────────────────────
    let sumLateM=0,sumPenM=0,sumEarlyM=0,sumOTM=0,sumBase=0,sumLateD=0,sumEarlyD=0,sumBonus=0,sumPen3k=0,sumDayWage=0;
  emp.processedRows.forEach(r=>{
    if(r.statusBadge==='vang'&&!r.vao&&!r.ra) return;
    const nk=emp.empName+'|'+r.dateStr;
    const earlyMins=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
    const otMins=wm>0?Math.round(r.otEarnings/wm):0;
    const earlyDeduct=getEarlyDeduct(r);
    const dayWage=Math.round(getDayWage(r));
    sumLateM+=(r.lateFromStart||0); sumPenM+=(r.lateMins||0); sumEarlyM+=earlyMins; sumOTM+=otMins;
    sumBase+=(r.expectedSalaryWage||0); sumLateD+=r.lateDeductMoney||0; sumEarlyD+=earlyDeduct;
    sumBonus+=r.bonusAmt||0; sumPen3k+=(r.pLate3k||0); sumDayWage+=dayWage;
    [xlCell(r.dateStr), xlCell(r.thu),
     xlCell(BRANCHES[r.branch]?.label||''),
     xlCell(fmtTime(r.vao)), xlCell(fmtTime(r.raEffective||r.ra)),
     xlCell(r.statusLabel),
     r.lateFromStart>0?redCell(-(r.lateFromStart)):xlCell(0),
     r.lateMins>0?redCell(-(r.lateMins)):xlCell(0),
     earlyMins>0?redCell(-earlyMins):xlCell(0),
     otMins>0?greenCell(otMins):xlCell(0),
     xlCell(r.lateMins>0?(notificationState[nk]?'Có':'Không'):'—'),
     r.bonusAmt>0?greenCell(Math.round(r.bonusAmt),NUM):xlCell(0),
     boldCell(Math.round(r.expectedSalaryWage)||0,NUM),
     (r.lateDeductMoney||0)>0?redCell(-Math.round(r.lateDeductMoney),NUM):xlCell(0),
     earlyDeduct>0?redCell(-earlyDeduct,NUM):xlCell(0),
     (r.pLate3k||0)>0?redCell(-Math.round(r.pLate3k),NUM):xlCell(0),
     totCell(dayWage,NUM),
     xlCell(r.ghuchu||''),
    ].forEach((c,ci)=>setCell(ws,R,ci,c)); R++;
  });

  // ─ Hàng tổng ─────────────────────────────────────────────────────────
  [totCell('TỔNG CỘNG'),totCell(''),totCell(''),totCell(''),totCell(''),totCell(''),
   totCell(sumLateM?-sumLateM:0), totCell(sumPenM||0),
   totCell(sumEarlyM?-sumEarlyM:0), totCell(sumOTM||0),
   totCell(''), totCell(Math.round(sumBonus),NUM),
   totCell(Math.round(sumBase),NUM),
   totCell(sumLateD?-Math.round(sumLateD):0,NUM),
   totCell(sumEarlyD?-Math.round(sumEarlyD):0,NUM),
   totCell(sumPen3k?-Math.round(sumPen3k):0,NUM),
   totCell(Math.round(sumDayWage),NUM), totCell(''),
  ].forEach((c,ci)=>setCell(ws,R,ci,c));

  ws['!cols']=[80,40,80,65,75,155,60,55,70,60,60,100,110,100,110,90,110,180].map(w=>({wpx:w}));
  return ws;
}

function buildStyledSummarySheet() {
  const ws={}; let R=0;
  const COLS=['Tên nhân viên','Loại NV','Nơi làm','Lương/giờ (₫)',
              'Ngày làm','Tổng ca','Ngày trễ','Ngày về sớm','Ngày OT',
              'Tổng trễ (phút)','Tổng về sớm (phút)','Tổng OT (phút)',
              'Lương gốc (₫)','Trừ trễ (₫)','Trừ về sớm (₫)',
              'Thưởng (₫)','Thưởng 200k (₫)','Phạt 3k (₫)','Thực nhận (₫)','Ghi chú'];
  COLS.forEach((c,ci)=>setCell(ws,R,ci,hdr(c))); R++;

  let sN=0,sD=0,sShift=0,sLateD=0,sEarlyD=0,sOTD=0;
  let sLateM=0,sEarlyM=0,sOTM=0,sBase=0,sDedLate=0,sDedEarly=0,sBonus=0,s200=0,sPen=0,sGross=0;

  allEmployeesData.forEach(emp=>{
    const s=emp.stats; const wm=(s.wageHour||22000)/60;
    let lateM=0,earlyM=0,otM=0,dedLate=0,dedEarly=0;
    emp.processedRows.forEach(r=>{
      if(r.statusBadge==='vang'&&!r.vao&&!r.ra) return;
      lateM+=r.lateMins||0;
      earlyM+=r.diffFromEnd<0?Math.abs(r.diffFromEnd):0;
      otM+=wm>0?Math.round(r.otEarnings/wm):0;
      dedLate+=r.lateDeductMoney||0;
      dedEarly+=getEarlyDeduct(r);
    });
    const note=s.autoBonus200k>0?'🎉 Thưởng đầy ca':(s.totalShifts>25?'🟡 Gần đủ ca':s.workDays>25?'🟡 Gần đủ ngày':'');
    [boldCell(emp.empName),
     xlCell(s.role==='lam_banh'?'Làm bánh/Bếp':'Bán hàng'),
     xlCell(emp.branchLabel), xlCell(s.wageHour,NUM),
     xlCell(s.workDays), xlCell(s.totalShifts),
     s.lateDays>0?redCell(s.lateDays):xlCell(0),
     s.earlyDays>0?redCell(s.earlyDays):xlCell(0),
     s.otDays>0?greenCell(s.otDays):xlCell(0),
     lateM>0?redCell(-lateM):xlCell(0),
     earlyM>0?redCell(-earlyM):xlCell(0),
     otM>0?greenCell(otM):xlCell(0),
     boldCell(Math.round(s.totalExpectedSalary),NUM),
     dedLate>0?redCell(-Math.round(dedLate),NUM):xlCell(0),
     dedEarly>0?redCell(-Math.round(dedEarly),NUM):xlCell(0),
     s.totalBonusExtra>0?greenCell(Math.round(s.totalBonusExtra),NUM):xlCell(0),
     s.autoBonus200k>0?greenCell(s.autoBonus200k,NUM):xlCell(0),
     s.totalPenalty3k>0?redCell(-Math.round(s.totalPenalty3k),NUM):xlCell(0),
     totCell(Math.round(s.grossWage),NUM),
     xlCell(note),
    ].forEach((c,ci)=>setCell(ws,R,ci,c)); R++;
    sN++; sD+=s.workDays; sShift+=s.totalShifts;
    sLateD+=s.lateDays; sEarlyD+=s.earlyDays; sOTD+=s.otDays;
    sLateM+=lateM; sEarlyM+=earlyM; sOTM+=otM;
    sBase+=s.totalExpectedSalary; sDedLate+=dedLate; sDedEarly+=dedEarly;
    sBonus+=s.totalBonusExtra; s200+=s.autoBonus200k; sPen+=s.totalPenalty3k; sGross+=s.grossWage;
  });

  // Dòng tổng
  [totCell(`TỔNG (${sN} NV)`),totCell(''),totCell(''),totCell(''),
   totCell(sD),totCell(sShift),
   totCell(sLateD),totCell(sEarlyD),totCell(sOTD),
   totCell(-sLateM),totCell(-sEarlyM),totCell(sOTM),
   totCell(Math.round(sBase),NUM), totCell(-Math.round(sDedLate),NUM), totCell(-Math.round(sDedEarly),NUM),
   totCell(Math.round(sBonus),NUM), totCell(s200,NUM), totCell(-Math.round(sPen),NUM),
   totCell(Math.round(sGross),NUM), totCell(''),
  ].forEach((c,ci)=>setCell(ws,R,ci,c));

  ws['!cols']=[130,90,110,80,60,60,65,70,55,80,90,70,110,100,110,100,90,80,110,120].map(w=>({wpx:w}));
  return ws;
}

function sanitize(n){return n.replace(/[:\\\\/\?\*\[\]]/g,'').slice(0,31);}

function appendEmployeeSheets(wb, emp, reportName, detailName) {
  XLSX.utils.book_append_sheet(wb,buildReportSheet(emp),sanitize(reportName));
  XLSX.utils.book_append_sheet(wb,buildStyledEmpSheet(emp),sanitize(detailName));
}

function exportCurrentEmployee() {
  if(!allEmployeesData.length) return;
  const emp=allEmployeesData[currentEmpIndex];
  const wb=XLSX.utils.book_new();
  appendEmployeeSheets(wb,emp,'Báo cáo','Chi tiết tính toán');
  XLSX.writeFile(wb,`BangLuong_${emp.empName.replace(/\s+/g,'_')}.xlsx`);
}

async function exportAllInOne() {
  if(!allEmployeesData.length) return;
  const d=new Date(); const tag=`${d.getDate().toString().padStart(2,'0')}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getFullYear()}`;

  // ── 1. File tổng hợp ─────────────────────────────────────────────────
  const wbAll=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbAll,buildStyledSummarySheet(),'Tổng Hợp');
  const used={};
  allEmployeesData.forEach(emp=>{
    let sn=sanitize(emp.empName);
    if(used[sn]){used[sn]++;sn=sn.slice(0,28)+'_'+used[sn];}else used[sn]=1;
    appendEmployeeSheets(wbAll,emp,`BC_${sn}`,`CT_${sn}`);
  });
  const allBuf=XLSX.write(wbAll,{bookType:'xlsx',type:'array',cellStyles:true});

  // ── 2. ZIP ────────────────────────────────────────────────────────────
  const zip=new JSZip();
  zip.file(`BangLuong_TatCa_${tag}.xlsx`, allBuf);
  const used2={};
  allEmployeesData.forEach(emp=>{
    const wbEmp=XLSX.utils.book_new();
    let sn=sanitize(emp.empName);
    if(used2[sn]){used2[sn]++;sn=sn.slice(0,28)+'_'+used2[sn];}else used2[sn]=1;
    appendEmployeeSheets(wbEmp,emp,'Báo cáo','Chi tiết tính toán');
    const empBuf=XLSX.write(wbEmp,{bookType:'xlsx',type:'array',cellStyles:true});
    zip.file(`BangLuong_${emp.empName.replace(/\s+/g,'_')}.xlsx`, empBuf);
  });

  const zipBlob=await zip.generateAsync({type:'blob'});
  saveAs(zipBlob, `BangLuong_${tag}.zip`);
}
