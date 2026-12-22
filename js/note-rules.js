// ═══ ĐỌC QUY TẮC LƯƠNG TỪ FILE GHI CHÚ ═════════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
// Quy ước ghi chú của tiệm (ví dụ):
//   -ALY bếp hv 8200+750(8h-18h)      → lương 8.200.000, tiền ăn 750.000, bếp 8h–18h
//   sau 18h x1,sau 19h x2             → OT giờ đầu x1, từ giờ thứ 2 x2
//   trừ 512k BHXH · ứng 1500k(30/10) · mượn 5000k trả hàng tháng 1000k · NVSX 200k
//   Ngày 9/11: Truyền xin đi trễ      → miễn phạt 3k ngày đó
(function(root){
'use strict';

function normVn(str){
  return String(str||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/đ/g,'d').replace(/Đ/g,'D')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

// "512k" → 512000 · "1 triệu"/"1 triuk"/"1tr" → 1000000 · "1.5tr" → 1500000
function moneyOf(numStr, unit){
  const n=parseFloat(String(numStr).replace(',','.'));
  if(!isFinite(n)) return 0;
  const u=normVn(unit||'');
  if(/^tr/.test(u)) return Math.round(n*1000000);
  return Math.round(n*1000);
}
const MONEY_RE='(\\d+(?:[.,]\\d+)?)\\s*(k|tri[eệ]u|triuk|tr)\\b';

// ── Kỳ lương: 24 tháng trước → 23 tháng này (theo ngày chấm công cuối cùng) ──
function periodFromDates(dateStrs){
  let maxMs=-Infinity;
  (dateStrs||[]).forEach(s=>{ const [d,m,y]=String(s).split('/').map(Number); if(y){ const t=Date.UTC(y,m-1,d); if(t>maxMs) maxMs=t; } });
  if(!isFinite(maxMs)) return null;
  const last=new Date(maxMs);
  let y=last.getUTCFullYear(), m=last.getUTCMonth();
  if(last.getUTCDate()>23){ m++; if(m>11){m=0;y++;} }
  const end=Date.UTC(y,m,23);
  const start=Date.UTC(m===0?y-1:y,(m+11)%12,24);
  return {start,end,days:Math.round((end-start)/86400000)+1,endMonth:m+1,endYear:y};
}
// "20/11" → mốc thời gian (UTC) trong năm hợp lý với kỳ lương
function dayMsOf(dm, period){
  const p=String(dm).split('/').map(Number);
  const d=p[0], m=p[1];
  if(!d||!m||m>12||d>31) return null;
  let y=p[2]?(p[2]<100?p[2]+2000:p[2]):(period?period.endYear:new Date().getFullYear());
  if(!p[2]&&period&&m>period.endMonth+1) y--;      // tháng 12 năm trước khi kỳ là tháng 1
  return Date.UTC(y,m-1,d);
}
function dateStrOfMs(ms){
  const t=new Date(ms);
  return String(t.getUTCDate()).padStart(2,'0')+'/'+String(t.getUTCMonth()+1).padStart(2,'0')+'/'+t.getUTCFullYear();
}
function inPeriod(ms, period){ return ms!=null&&(!period||(ms>=period.start&&ms<=period.end)); }
function datesIn(text){ return (String(text).match(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g)||[]); }

// ── Dòng tiêu đề của một nhân viên ──
function parseHeader(header){
  const out={};
  const h=String(header);
  const nh=normVn(h);
  const hourly=h.match(/(\d+)\s*k\s*\/\s*gi/i);
  if(hourly) out.hourlyRate=moneyOf(hourly[1],'k');
  else{
    // số đầu tiên có 3–5 chữ số, không phải một phần của ngày "4/11"
    const m=h.match(/(^|[^\d\/])(\d{3,5})(?:\s*\+\s*(\d{2,4}))?(?![\d\/])/);
    if(m){
      const base=+m[2];
      out.monthWage=base<100000?base*1000:base;
      if(m[3]) out.allowance=+m[3]<10000?+m[3]*1000:+m[3];
    }
  }
  const hrs=h.match(/\(\s*(\d{1,2})h(\d{2})?\s*[-–]\s*(\d{1,2})h(\d{2})?\s*\)/i);
  if(hrs){ out.dayStart=+hrs[1]*60+(+hrs[2]||0); out.dayEnd=+hrs[3]*60+(+hrs[4]||0); }
  if(/\bban hang\b/.test(nh)) out.role='ban_hang';
  else if(/\bbep\b|\brep ib\b/.test(nh)||out.allowance) out.role='lam_banh';
  if(/\bfulltime\b|\bfull time\b/.test(nh)) out.fulltime=true;
  if(/\blun an\b|\bluon an\b|\bbao an\b/.test(nh)) out.noMeal=true;
  if(/\brep ib\b/.test(nh)) out.repIb=true;
  if(/\bxin tre\b|\bxt\b/.test(nh)) out.excuseAll=true;
  return out;
}

// ── Toàn bộ khối ghi chú của một nhân viên ──
function parseEmployeeNote(lines, period){
  const prof={items:[],excuseDates:[],otDates:[],unparsed:[],info:[]};
  if(!lines||!lines.length) return prof;
  Object.assign(prof,parseHeader(lines[0]));
  const loan={principal:0,monthly:0,paid:0,label:''};
  // phần sau lương/giờ ở dòng tiêu đề cũng có thể là quy tắc, xử lý như một dòng
  const headerRest=String(lines[0]).replace(/^[^\d]*\d{3,5}(\s*\+\s*\d{2,4})?/,'').replace(/\([^)]*\)/g,' ').trim();
  const body=[headerRest,...lines.slice(1)];
  body.forEach((raw,idx)=>{
    raw=String(raw||'').trim();
    if(!raw) return;
    // một dòng có thể chứa nhiều ý ngăn cách bằng dấu phẩy ("giữ 1000k,sau 17h x1,sau 18h x2")
    const parts=/,/.test(raw)&&!/xin\s*tr/i.test(raw)?raw.split(','):[raw];
    parts.forEach(part=>{
      const line=part.trim(); if(!line) return;
      const n=normVn(line);
      const dates=datesIn(line);
      const date=dates.length?dates[dates.length-1]:null;
      const dms=date?dayMsOf(date,period):null;
      const money=line.match(new RegExp(MONEY_RE,'i'));
      const amt=money?moneyOf(money[1],money[2]):0;
      const used=()=>{};
      if(/\bsau\s*\d+h\b/.test(n)){
        const x1=n.match(/sau\s*(\d+)h\s*x\s*1/); if(x1) prof.otFromHour=+x1[1];
        if(/x\s*2/.test(n)) prof.otX2=true;
        else if(x1&&prof.otX2===undefined) prof.otX2=false;
        return used();
      }
      if(/\bbhxh\b/.test(n)){ prof.bhxh=amt||512000; return used(); }
      if(/^(da\s+)?tra\s+\d/.test(n)){            // "đã trả 1000k(25/9)" — tiền đã trả nợ
        if(dms!=null&&period&&dms<period.start) loan.paid+=amt;
        else if(dms!=null&&inPeriod(dms,period)) loan.paidInPeriod=(loan.paidInPeriod||0)+amt;
        return used();
      }
      if(/\bmuon\b/.test(n)){
        const all=[...line.matchAll(new RegExp(MONEY_RE,'gi'))];
        if(all[0]) loan.principal=moneyOf(all[0][1],all[0][2]);
        if(all[1]) loan.monthly=moneyOf(all[1][1],all[1][2]);
        loan.label=line;
        return used();
      }
      if(/^ung\b/.test(n)){
        if(dms==null||inPeriod(dms,period)) prof.items.push({kind:'ung',label:line,amount:-amt,date});
        else prof.info.push(line+' (ngoài kỳ lương)');
        return used();
      }
      if(/\b(giu|coc)\b/.test(n)){ prof.info.push(line); return used(); }
      if(/\bthu viec\b/.test(n)){
        // "thử việc 2/11-3/11" → các ngày này trả nửa lương ngày + tiền ăn
        const r=line.match(/(\d{1,2}\/\d{1,2})\s*[-–]\s*(\d{1,2}\/\d{1,2})/);
        const a=r?dayMsOf(r[1],period):(dms!=null?dms:null), b=r?dayMsOf(r[2],period):a;
        if(a!=null&&b!=null){ prof.trial={from:a,to:b,label:line}; return used(); }
        prof.unparsed.push(line); return used();
      }
      if(/\bxin\s*tre\b/.test(n)){
        if(dates.length) dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) prof.excuseDates.push(dateStrOfMs(ms)); });
        else prof.excuseAll=true;
        return used();
      }
      if(/\btinh them gio\b/.test(n)){
        dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) prof.otDates.push(dateStrOfMs(ms)); });
        return used();
      }
      if(/\bnvsx\b/.test(n)&&amt){ prof.items.push({kind:'thuong',label:line,amount:amt,date:inPeriod(dms,period)?date:null}); return used(); }
      if(/\bthuong\b/.test(n)&&/\+/.test(line)&&amt){
        if(dms==null||inPeriod(dms,period)) prof.items.push({kind:'thuong',label:line,amount:amt,date});
        return used();
      }
      if(amt&&(/-\s*\d/.test(line)||/\btru\b|\bphat\b/.test(n))){
        if(dms==null||inPeriod(dms,period)) prof.items.push({kind:'tru',label:line,amount:-amt,date});
        else prof.info.push(line+' (ngoài kỳ lương)');
        return used();
      }
      if(idx===0) return;                          // phần thừa của dòng tiêu đề (vd "bán hàng")
      prof.unparsed.push(line);
    });
  });
  if(loan.principal&&loan.monthly){
    const left=loan.principal-loan.paid;
    const due=Math.min(loan.monthly,Math.max(0,left));
    if(due>0) prof.items.push({kind:'no',label:`Trả nợ (${loan.label})`,amount:-due});
  }
  if(prof.role==='lam_banh'&&prof.dayStart==null&&prof.otFromHour){
    prof.dayEnd=prof.otFromHour*60; prof.dayStart=prof.dayEnd-10*60;
  }
  return prof;
}

// ── Các dòng chung của cả tiệm (không thuộc nhân viên nào) ──
function parseGlobalNote(lines, period){
  const g={salesOtDates:[],holidayDates:[],holidayTiers:[],holidayKitchen:0,lateList:[],unparsed:[]};
  let inHoliday=false;
  (lines||[]).forEach(raw=>{
    const line=String(raw||'').trim(); if(!line) return;
    const n=normVn(line);
    const dates=datesIn(line);
    const late=line.match(/^\s*ng[aà]y\s*(\d{1,2}\/\d{1,2})\s*:\s*(.+)$/i);
    if(late){
      const ms=dayMsOf(late[1],period);
      if(!inPeriod(ms,period)) return;
      // "Tú Uyên, Aly đau bụng xin đi trễ" → [Tú Uyên, Aly]
      late[2].split(/,|\bvà\b/i).forEach(chunk=>{
        const STOP=new Set(['xin','bao','di','hu','dau','do','nen','toi','den']);
        const words=chunk.trim().split(/\s+/); const keep=[];
        for(const w of words){ if(STOP.has(normVn(w))) break; keep.push(w); }
        const name=keep.join(' ').trim();
        if(name) g.lateList.push({date:dateStrOfMs(ms),name,raw:line});
      });
      inHoliday=false; return;
    }
    if(/\btinh them gio\b/.test(n)&&/\bban hang\b/.test(n)){
      dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) g.salesOtDates.push(dateStrOfMs(ms)); });
      inHoliday=false; return;
    }
    if(/\bthuong le\b/.test(n)){
      // "thưởng lễ 19-20/11" → 19/11, 20/11
      const m=line.match(/(\d{1,2})\s*[-–]\s*(\d{1,2})\/(\d{1,2})/);
      if(m){ for(let d=+m[1];d<=+m[2];d++){ const ms=dayMsOf(`${d}/${m[3]}`,period); if(inPeriod(ms,period)) g.holidayDates.push(dateStrOfMs(ms)); } }
      else dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) g.holidayDates.push(dateStrOfMs(ms)); });
      inHoliday=true; return;
    }
    if(inHoliday){
      const money=line.match(/\+\s*(\d+)\s*k/i);
      if(money){
        const amt=moneyOf(money[1],'k');
        if(/\bbep\b|\brep ib\b/.test(n)){ g.holidayKitchen=amt; return; }
        const range=n.match(/(\d+)\s+(\d+)\s*(ca)?\s+\d+\s*k/);
        const over=n.match(/tren\s*(\d+)\s*ca/);
        if(range){ g.holidayTiers.push({min:+range[1],max:+range[2],amount:amt}); return; }
        if(over){ g.holidayTiers.push({min:+over[1],max:Infinity,amount:amt}); return; }
      }
    }
    if(/^luong nhan vien$/.test(n)) return;
    g.unparsed.push(line);
  });
  return g;
}

// Tên ngắn trong ghi chú ("My", "Q.Anh", "Nhi (bếp)") → nhân viên
// emps: [{name, role}] · trả về {emp, cands}
function matchShortName(short, emps){
  const kitchen=/\(\s*b[eế]p\s*\)|\bb[eế]p\b/i.test(short);
  let s=normVn(String(short).replace(/\([^)]*\)/g,' ').replace(/\bb[eế]p\b/ig,' '));
  if(!s) return {emp:null,cands:[]};
  let tok=s.split(' ');
  // "Q.Anh"/"QAnh" → chữ cái đầu + tên
  const initialForms=[];
  const raw=String(short).replace(/\([^)]*\)/g,'').trim();
  const ini=raw.match(/^([A-Za-zÀ-ỹĐđ])\s*\.\s*(.+)$/)||raw.match(/^([A-ZĐ])([A-ZÀ-Ỹ][a-zà-ỹ]+.*)$/);
  if(ini) initialForms.push([normVn(ini[1]),...normVn(ini[2]).split(' ')]);
  const pool=emps.filter(e=>!kitchen||e.role==='lam_banh');
  const etok=e=>normVn(e.name).split(' ').filter(t=>t&&t!=='bep');
  let cands=pool.filter(e=>{ const t=etok(e); return t.join(' ')===tok.join(' '); });
  if(!cands.length) cands=pool.filter(e=>{ const t=etok(e); return t.length>=tok.length&&t.slice(-tok.length).join(' ')===tok.join(' '); });
  if(!cands.length&&initialForms.length) cands=pool.filter(e=>initialForms.some(f=>{
    const t=etok(e); const rest=f.slice(1);
    return t.length>rest.length&&t[t.length-rest.length-1][0]===f[0]&&t.slice(-rest.length).join(' ')===rest.join(' ');
  }));
  if(!cands.length) cands=pool.filter(e=>etok(e).join('')===tok.join(''));
  if(!cands.length) cands=pool.filter(e=>{ const t=etok(e); return tok.every(x=>t.includes(x)); });
  return {emp:cands.length===1?cands[0].name:null,cands:cands.map(c=>c.name)};
}

// ── Gắn khối ghi chú vào nhân viên ──
// Phần tên ở đầu dòng tiêu đề: "BẢO NGUYÊN bếp dda 8200+750" → ['bao','nguyen']
function noteNameTokens(header){
  let tok=normVn(String(header).split(/[\d(]/)[0]).split(' ').filter(Boolean);
  if(tok[0]==='bep') tok=tok.slice(1);
  const cut=tok.findIndex((t,i)=>t==='bep'||t==='fulltime'||(t==='ban'&&tok[i+1]==='hang')||(t==='rep'&&tok[i+1]==='ib'));
  return cut<0?tok:tok.slice(0,cut);
}
function isSuffix(short, long){
  return short.length>0&&short.length<long.length&&long.slice(-short.length).join(' ')===short.join(' ');
}
// Mỗi nhân viên chỉ nhận MỘT khối và chỉ khi tên khớp thật: trùng cả tên, hoặc
// tên máy chấm công là tên gọi ở cuối ("Truyền" ↔ "MỸ TRUYỀN"). Trùng chữ đầu
// ("BẢO NGUYÊN" / "Bảo Trân") không tính. Còn phân vân thì để kế toán chọn.
// headers: dòng tiêu đề từng khối · names: tên NV chưa có ghi chú
// trả về mảng cùng thứ tự: {emp, partial, cands}
function assignNoteBlocks(headers, names){
  const res=headers.map(()=>({emp:null,partial:false,cands:[]}));
  const heads=headers.map(noteNameTokens);
  const emps=names.map(name=>({name,tok:normVn(name).split(' ').filter(t=>t&&t!=='bep')}));
  const taken=new Set();
  const tiers=[
    (h,e)=>h.length>0&&h.join(' ')===e.join(' '),
    (h,e)=>h.length>0&&h.join('')===e.join(''),
    (h,e)=>isSuffix(e,h)||isSuffix(h,e),
  ];
  tiers.forEach((fits,tier)=>{
    const cands=heads.map((h,i)=>res[i].emp||res[i].cands.length?[]
      :emps.filter(e=>!taken.has(e.name)&&fits(h,e.tok)).map(e=>e.name));
    const claims={};
    cands.forEach(c=>c.forEach(n=>{ claims[n]=(claims[n]||0)+1; }));
    cands.forEach((c,i)=>{
      if(!c.length) return;
      if(c.length===1&&claims[c[0]]===1){ res[i].emp=c[0]; res[i].partial=tier>1; }
      else res[i].cands=c;
      c.forEach(n=>taken.add(n));
    });
  });
  return res;
}

// Gợi ý những tên chấm công có thể là cùng một người
function suggestAliases(names){
  const out=[];
  const key=n=>normVn(n).replace(/\bbep\b/g,'').replace(/\s+/g,'');
  for(let i=0;i<names.length;i++) for(let j=0;j<names.length;j++){
    if(i===j) continue;
    const a=names[i], b=names[j];
    const ta=normVn(a).split(' '), tb=normVn(b).split(' ');
    const same=key(a)===key(b)&&a!==b&&i<j;
    const shortOf=ta.length===1&&tb.length>1&&tb[tb.length-1]===ta[0];
    if(same||shortOf) out.push({from:a,to:b});
  }
  return out;
}

// ── File phạt trễ của bếp ("tháng 11.xlsx") ──
// Bảng dưới: một dòng tên NV, dưới mỗi tên có cột ngày (bên trái) và cột phút trễ.
function parseKitchenLateSheet(raw){
  const res={};                                    // tên trong file → {dd/mm/yyyy: phút}
  if(!raw||!raw.length) return res;
  const isDate=v=>v!=null&&/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(v).trim());
  for(let r=0;r<raw.length-1;r++){
    const row=raw[r]||[], next=raw[r+1]||[];
    const cols=[];
    row.forEach((v,c)=>{ if(typeof v==='string'&&v.trim()&&c>0&&isDate(next[c-1])) cols.push(c); });
    if(cols.length<2) continue;
    cols.forEach(c=>{
      const name=String(row[c]).trim(); const map={};
      for(let k=r+1;k<raw.length;k++){
        const d=(raw[k]||[])[c-1];
        if(!isDate(d)) continue;
        const [dd,mm,yy]=String(d).trim().split('/');
        const mins=Number((raw[k]||[])[c])||0;
        if(mins>0) map[`${dd.padStart(2,'0')}/${mm.padStart(2,'0')}/${yy}`]=mins;
      }
      res[name]=map;
    });
    break;
  }
  return res;
}

const api={normVn,moneyOf,periodFromDates,dayMsOf,dateStrOfMs,datesIn,parseHeader,parseEmployeeNote,parseGlobalNote,matchShortName,noteNameTokens,assignNoteBlocks,suggestAliases,parseKitchenLateSheet};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.NoteRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
