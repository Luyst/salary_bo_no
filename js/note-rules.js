// ═══ ĐỌC QUY TẮC LƯƠNG TỪ FILE GHI CHÚ ═════════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
// Quy ước ghi chú của tiệm (ví dụ):
//   -ALY bếp hv 8200+750(8h-18h)      → lương 8.200.000, tiền ăn 750.000, bếp 8h–18h
//   sau 18h x1,sau 19h x2             → OT giờ đầu x1, từ giờ thứ 2 x2
//   trừ 512k BHXH · ứng 1500k(30/10) · mượn 5000k trả hàng tháng 1000k · NVSX 200k
//   Ngày 9/11: Truyền xin đi trễ      → miễn phạt 3k ngày đó
//   thưởng lễ 19-20/11 / bán hàng mỗi ca được 100.000 → mỗi ca trong 2 ngày đó +100.000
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
// Số tiền đầu tiên trong dòng, hiểu cả cách viết đủ số: 100k · 100.000 · 100,000đ · 100000 · 100 nghìn
const FULL_MONEY_RE=/(?<![\d.,\/])(?:(\d{1,3}(?:[.,]\d{3})+|\d{5,8})(?![\d\/]|[.,]\d|\s*(?:k|tr)(?!\p{L}))|(\d+)\s*(?:ngh[iì]n|ng[aà]n)(?!\p{L}))/iu;
// Các cách viết tiền khác đưa về dạng app đọc được:
// "1tr5" · "1tr500" · "1 triệu rưỡi" → 1.5tr · "1,5tr" → 1.5tr · "2 củ" → 2tr · "1.500k" → 1500k
function canonMoney(text){
  return String(text)
    .replace(/(?<![\d.,\/])(\d+)\s*(?:triệu|trieu|triuk|tr|củ)\s*rưỡi(?!\p{L})/giu,'$1.5tr')
    .replace(/(?<![\d.,\/])(\d+)\s*(?:triệu|trieu|triuk|tr|củ)\s*(\d{1,3})(?:k(?!\p{L})|(?![\d\/.,\-]|\s*(?:k|tr|h|x|ca)))/giu,(m,a,b)=>/k$/i.test(m)&&b.length<3?m:`${a}.${b}tr`)
    .replace(/(?<![\d.,\/])(\d+(?:[.,]\d+)?)\s*củ(?!\p{L})/giu,'$1tr')
    .replace(/(?<![\d.,\/])(\d{1,2}),(\d{1,2})(?=\s*(?:triệu|trieu|tr)(?!\p{L}))/giu,'$1.$2')
    .replace(/(?<![\d.,\/])(\d{1,3})[.,](\d{3})(?=\s*k(?!\p{L}))/giu,'$1$2');
}
function moneyMatch(text){
  const line=canonMoney(text);
  const a=String(line).match(new RegExp(MONEY_RE,'i')), b=String(line).match(FULL_MONEY_RE);
  const short=a&&{index:a.index,amount:moneyOf(a[1],a[2])};
  const full=b&&{index:b.index,amount:b[1]?+b[1].replace(/[.,]/g,''):+b[2]*1000};
  if(short&&full) return full.index<short.index?full:short;
  return short||full||null;
}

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

// Các ngày của một khoản thưởng: "19/11", "19-20/11", "19, 20/11", "24/12-1/1", "từ 19/11 đến 21/11"
function bonusDates(text, period){
  const out=new Set();
  const span=(a,b)=>{ if(a==null||b==null) return; for(let t=a,i=0;t<=b&&i<62;t+=86400000,i++) out.add(t); };
  let s=String(text);
  if(datesIn(s).length===2)
    s=s.replace(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*(?:-|–|đến|tới)\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/iu,(_,a,b)=>{
      let from=dayMsOf(a,period); const to=dayMsOf(b,period);
      if(from>to){ const d=new Date(from); from=Date.UTC(d.getUTCFullYear()-1,d.getUTCMonth(),d.getUTCDate()); }
      span(from,to); return ' '; });
  s=s.replace(/(?<![\d.,\/])(\d{1,2})\s*[-–]\s*(\d{1,2})\/(\d{1,2})(?![\d\/])/g,(_,a,b,m)=>{
    const to=dayMsOf(b+'/'+m,period);
    if(to!=null){ const d=new Date(to); span(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-(+a>+b?1:0),+a),to); }
    return ' '; });
  s=s.replace(/(?<![\d.,\/])((?:\d{1,2}\s*(?:,|và|&|\+)\s*)+)(\d{1,2})\/(\d{1,2})(?![\d\/])/giu,(_,list,d,m)=>{
    [...list.match(/\d+/g),d].forEach(x=>{ const t=dayMsOf(x+'/'+m,period); if(t!=null) out.add(t); });
    return ' '; });
  datesIn(s).forEach(d=>{ const t=dayMsOf(d,period); if(t!=null) out.add(t); });
  return [...out].sort((a,b)=>a-b).filter(t=>inPeriod(t,period)).map(dateStrOfMs);
}

// ── Thưởng theo ca: "bán hàng mỗi ca được 100.000", "100k/ca", "mỗi ngày thưởng 50k" ──
const PER_SHIFT_RE=/\b(?:moi|tung|mot)(?: (?:1|mot))? ca\b|\d ?k? 1 ca\b/;
const PER_DAY_RE=/\b(?:moi|tung)(?: (?:1|mot))? ngay\b/;
// Điều kiện app chưa tính được (ca tối, cuối tuần, riêng chi nhánh...) → để kế toán xem tay, không đoán
const RULE_LIMIT_RE=/\bca (?:sang|chieu|toi|gay|dem|tui|[2-9])\b|\bthu [2-7]\b|\bchu nhat\b|\bcn\b|\bcuoi tuan\b|\bneu\b|\b(?:tu|tren|duoi|sau|du) (?:ca )?\d+\b(?! \d+ den\b)|\bdong da\b|\bhung vuong\b|\bnui thanh\b|\bhv\b|\bdda\b|\bchi nhanh\b|\bco so\b/;
function parsePerShift(line){
  const raw=String(line||'').normalize('NFC');
  const money=moneyMatch(raw);
  if(!money||!money.amount) return null;
  const n=normVn(raw);
  const perShift=PER_SHIFT_RE.test(n)||/\/\s*(?:1\s*|một\s*|mỗi\s*)?ca(?!\p{L})/iu.test(raw);
  const perDay=!perShift&&(PER_DAY_RE.test(n)||/\/\s*ngày(?!\p{L})/iu.test(raw));
  if(!perShift&&!perDay) return null;
  if(/\b(?:tru|phat|tre|ung|muon|tra|giu|coc)\b/.test(n)||/(?:^|\s)-\s*\d/.test(raw.replace(/^\s*-/,''))) return null;
  const noDates=normVn(raw.replace(/\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/g,' '));
  if(RULE_LIMIT_RE.test(noDates)) return {limited:true};
  const sales=/\bban hang\b/.test(n), kitchen=/\bbep\b|\brep ib\b/.test(n);
  return {amount:money.amount,unit:perShift?'ca':'ngay',role:kitchen&&!sales?'lam_banh':'ban_hang',named:sales||kitchen,both:sales&&kitchen,label:raw.trim()};
}
// Dòng nói về cả tiệm ("bán hàng mỗi ca được 100.000"), không phải ghi chú riêng của một người
function isShopBonusLine(line){
  if(!parsePerShift(line)) return false;
  const n=normVn(line).replace(/^(?:(?:thuong(?: le)?|cac|ngay|tu|den|va|noel|tet|nhan vien|nv|moi|\d+) )+/,'');
  return /^(?:ban hang|bep|rep ib)\b/.test(n);
}

// Khối mở đầu bằng "-Thưởng...", "-Ngày 19/11...", "-Bán hàng..." là quy tắc chung, không phải tên người.
// So cả dấu để không nhầm với tên "THƯƠNG"
function isShopRuleHeader(line){
  return isShopBonusLine(line)||/^\s*(?:thưởng|ngày|(?:nhân viên |nv )?bán hàng)(?!\p{L})/iu.test(String(line).normalize('NFC'));
}
function isHolidayHeader(line){ return /\bthuong le\b/.test(normVn(line))&&datesIn(line).length>0&&!moneyMatch(line); }

// ── Ứng lương ──
// Ghi trống số ("ứng 1000") hiểu là nghìn, giống lương và cọc trong ghi chú ("3500", "giữ 500")
function bareToK(text){ return canonMoney(text).replace(/(?<![\d.,\/])(\d{3,4})(?![\d\/]|[.,]\d|\s*(?:k|tr|h|p|phút|ca|ngh|ng[aà]n)(?!\p{L})|\s*(?:triệu|trieu|triuk|nghìn))/giu,'$1k'); }
function withoutDates(text){ return String(text).replace(/\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/g,' '); }
function tidyAdvance(text){
  return bareToK(String(text).normalize('NFC')
    .replace(/(ứng|(?<!\p{L})ung)(?=\d)/giu,'$1 ')
    .replace(/(?<!\d)(\d{1,2})[-.](\d{1,2})[-.](\d{4})(?!\d)/g,'$1/$2/$3'));
}
// Dòng có nhắc tới ứng lương kèm con số. "đối ứng", "phản ứng"... không phải
function isAdvanceLine(text){
  const n=normVn(withoutDates(tidyAdvance(text))).replace(/\b(?:doi|dap|phan|thich|tuong|cung) ung\b/g,' ');
  return /\bung\b/.test(n)&&(/\d/.test(n)||/\b(?:tram|trieu|nghin|ngan)\b/.test(n));
}
const ADV_BEFORE=/^(?:(?:da|tam|xin|cho|co|luong|tien|ngay|tru|lay|nhan|them|\d+) )*$/;
const ADV_BETWEEN=/^(?:(?:va|ngay|them|da|tam|ung|luong|tien|dong|d|lan \d) ?)*$/;
// → {items:[{amount,date,label}]} khi chắc chắn, hoặc {why} khi có nhắc ứng mà app không dám tự trừ
function parseAdvance(text){
  const line=tidyAdvance(text), n=normVn(withoutDates(line));
  const before=n.slice(0,n.search(/\bung\b/));
  if(/\b(?:chua|khong|ko|hok|hong|tra|hoan)\b|\bda tru\b/.test(n)) return {why:'không rõ còn phải trừ hay không'};
  if(!ADV_BEFORE.test(before)) return {why:'không rõ của ai, hãy ghi “ứng ...” ở đầu dòng'};
  if(/\b\d+ lan\b|\bx ?\d\b/.test(n)) return {why:'ghi nhiều lần, hãy ghi mỗi lần một dòng'};
  const cuts=[]; let from=0;
  for(;;){
    const m=moneyMatch(line.slice(from)); if(!m) break;
    const at=from+m.index, end=at+line.slice(at).match(/^[\d.,]+\s*(?:\p{L}+)?/u)[0].length;
    cuts.push({at,end,amount:m.amount}); from=end;
  }
  if(!cuts.length||cuts.some(c=>c.amount<10000)) return {why:'không đọc được số tiền'};
  for(let i=1;i<cuts.length;i++)
    if(!ADV_BETWEEN.test(normVn(withoutDates(line.slice(cuts[i-1].end,cuts[i].at))))) return {why:'có nhiều số tiền, hãy ghi mỗi lần ứng một dòng'};
  if(cuts.length===1){ const d=datesIn(line); return {items:[{amount:cuts[0].amount,date:d.length?d[d.length-1]:null,label:String(text).trim()}]}; }
  const lead=datesIn(line.slice(0,cuts[0].at)).pop()||null;     // "4/11 ứng 500k, 15/11 ứng 800k": ngày đứng trước tiền
  return {items:cuts.map((c,i)=>{
    const prev=i?cuts[i-1].end:0, next=i+1<cuts.length?cuts[i+1].at:line.length;
    const date=(lead?datesIn(line.slice(prev,c.at)):datesIn(line.slice(c.end,next))).pop()||null;
    return {amount:c.amount,date,label:`ứng ${line.slice(c.at,c.end).trim()}${date?`(${date})`:''}`};
  })};
}
// "giữ cọc 500k ứng 300k" → ["giữ cọc 500k","ứng 300k"]; "ứng 500k giữ 500k" cũng tách
function splitAdvance(part){
  if(!isAdvanceLine(part)) return [part];
  const out=[], m=part.match(/(?<!\p{L})(?:(?:đã|tạm|xin|cho)\s+)*(?:ứng|ung)(?!\p{L})/iu);
  let rest=part;
  if(m&&/\d{3}|\d\s*(?:k|tr)/i.test(withoutDates(part.slice(0,m.index)))&&!isAdvanceLine(part.slice(0,m.index))){ out.push(part.slice(0,m.index)); rest=part.slice(m.index); }
  const k=rest.search(/(?<=\d.*)(?<!\p{L})(?:giữ|cọc|phạt|thưởng|mượn|nvsx|bhxh|trừ\s+(?:\d+\s*k?\s*)?bhxh)(?!\p{L})/iu);
  if(k>0){ out.push(rest.slice(0,k)); rest=rest.slice(k); }
  out.push(rest);
  return out.map(x=>x.trim()).filter(Boolean);
}
// Tách tên/lương với khoản ghi liền sau: "LAN 5000(bán hàng) ứng 500k(4/11)" → {head:"LAN 5000(bán hàng)",rest:"ứng 500k(4/11)"}
function splitHeader(header){
  const h=String(header).normalize('NFC');
  const k=h.search(/(?<!\p{L})(?:(?:đã|tạm|xin|cho|tiền)\s+)*(?:ứng|ung|mượn|trừ|giữ|cọc|phạt|thưởng|bhxh|nvsx)(?!\p{L})/iu);
  return k<0?{head:h,rest:''}:{head:h.slice(0,k).trim(),rest:h.slice(k).trim()};
}
// "-ứng 500k(4/11)", "-giữ 500", "-trừ 512k BHXH": gạch đầu dòng nhưng là khoản của người ngay phía trên
function isPersonalItem(header){
  const n=normVn(header);
  return splitHeader(header).head===''&&(isAdvanceLine(header)||/^(?:muon|giu|coc)\b/.test(n)&&/\d/.test(n)||/\bbhxh\b/.test(n));
}

// ── Dòng tiêu đề của một nhân viên ──
function parseHeader(header){
  const out={};
  const h=String(header);
  const nh=normVn(h);
  const hourly=h.match(/(\d+)\s*k\s*\/\s*gi/i);
  if(hourly) out.hourlyRate=moneyOf(hourly[1],'k');
  else{
    // số đầu tiên có 3–5 chữ số, không phải một phần của ngày "4/11"
    // và phải đứng trước "ứng/giữ/trừ...": "THÚY NGA ứng 500k" không phải lương 500k
    const m=splitHeader(h).head.match(/(^|[^\d\/])(\d{3,5})(?:\s*\+\s*(\d{2,4}))?(?![\d\/])/);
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

function vnd(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g,'.')+'đ'; }
function hhmm(m){ return Math.floor(m/60)+'h'+(m%60?String(m%60).padStart(2,'0'):''); }
// App lấy được gì từ dòng tiêu đề, và phần nào trong đó app không dùng tới
function headerEffects(header,prof){
  const out=[], head=splitHeader(header).head;
  if(prof.hourlyRate) out.push([`Lương theo giờ ${vnd(prof.hourlyRate)}`,'ok']);
  else if(prof.monthWage) out.push([`Lương tháng ${vnd(prof.monthWage)}`,'ok']);
  if(prof.allowance) out.push([prof.noMeal?'Lương đã gồm ăn, không cộng tiền ăn':`Tiền ăn ${vnd(prof.allowance)}/tháng, tính theo ngày làm`,'ok']);
  else if(prof.noMeal) out.push(['Lương đã gồm ăn, không cộng tiền ăn','ok']);
  if(prof.role) out.push([prof.role==='lam_banh'?'Tính theo cách của bếp':'Tính theo cách của bán hàng','ok']);
  if(prof.fulltime) out.push(['Fulltime','ok']);
  if(prof.dayStart!=null) out.push([`Giờ làm ${hhmm(prof.dayStart)} đến ${hhmm(prof.dayEnd)}`,'ok',]);
  if(prof.excuseAll) out.push(['Xin trễ cả kỳ: không phạt 3k/phút','ok']);
  const rest=(head.match(/\([^)]*\)/g)||[]).filter(x=>{
    const n=normVn(x);
    return n&&!/^\d{1,2}h(?:\d{2})? \d{1,2}h(?:\d{2})?$/.test(n)&&!/^(?:ban hang|bep|rep ib|xin tre|xt|fulltime|full time)$/.test(n);
  });
  if(rest.length) out.push([`Chỉ để xem, app không dùng: ${rest.join(' ')}`,'info']);
  return out;
}

// ── Toàn bộ khối ghi chú của một nhân viên ──
function parseEmployeeNote(lines, period){
  const prof={items:[],perShift:[],excuseDates:[],otDates:[],unparsed:[],info:[],advLost:[],trace:[]};
  if(!lines||!lines.length) return prof;
  lines=lines.map(l=>String(l||'').normalize('NFC'));
  Object.assign(prof,parseHeader(lines[0]));
  // trace: từng dòng gốc và việc app làm với dòng đó, để hiện cho kế toán xem.
  // lv: ok = có tính · info = chỉ ghi nhớ · warn = không tính vì ngoài kỳ · bad = không hiểu, chưa tính gì
  const said=[]; const say=(src,does,lv='ok',more)=>{ const t={src,does,lv,...more}; said.push(t); return t; };
  let loanSaid=null; const paidSaid=[];
  headerEffects(lines[0],prof).forEach(([does,lv])=>say(0,does,lv));
  const loan={principal:0,monthly:0,paid:0,label:''};
  // phần sau lương/giờ ở dòng tiêu đề cũng có thể là quy tắc, xử lý như một dòng
  const header=splitHeader(lines[0]);
  const headerRest=header.head.replace(/^[^\d]*\d{3,5}(\s*\+\s*\d{2,4})?/,'').replace(/\([^)]*\)/g,' ').trim();
  const body=[headerRest,header.rest,...lines.slice(1)];
  body.forEach((raw,idx)=>{
    const src=Math.max(0,idx-1);
    raw=canonMoney(raw).trim();
    if(!raw) return;
    // một dòng có thể chứa nhiều ý ngăn cách bằng dấu phẩy ("giữ 1000k,sau 17h x1,sau 18h x2")
    const parts=/,/.test(raw)&&!/xin\s*tr/i.test(raw)?raw.split(/,(?!\d{3}(?!\d))/):[raw];
    // "ứng 500k(4/11), 800k(15/11)": phần sau chỉ có tiền thì vẫn là ứng
    for(let i=1;i<parts.length;i++){
      const p=bareToK(parts[i]), m=moneyMatch(p);
      if(m&&isAdvanceLine(parts[i-1])&&/^(?:va |ngay )*\d[\d ]*(?:k|tr|trieu|nghin|ngan)?(?: d| dong| ngay)?$/.test(normVn(withoutDates(p)))) parts[i]='ứng '+parts[i].trim();
    }
    parts.flatMap(splitAdvance).forEach(part=>{
      const line=part.trim(); if(!line) return;
      const n=normVn(line);
      const dates=datesIn(line);
      const date=dates.length?dates[dates.length-1]:null;
      const dms=date?dayMsOf(date,period):null;
      const money=moneyMatch(line);
      const amt=money?money.amount:0;
      const used=(does,lv,more)=>{ say(src,does,lv,more); };
      const lost=(why='app không hiểu dòng này, chưa tính gì')=>{ prof.unparsed.push(line); say(src,`“${line}”: ${why}`,'bad'); };
      const period0=period?`${dateStrOfMs(period.start).slice(0,5)} đến ${dateStrOfMs(period.end).slice(0,5)}`:'';
      const outside=`“${line}”: ngày nằm ngoài kỳ lương ${period0}, không tính`;
      if(/\bsau\s*\d+h\b/.test(n)){
        const x1=n.match(/sau\s*(\d+)h\s*x\s*1/); if(x1) prof.otFromHour=+x1[1];
        if(/x\s*2/.test(n)) prof.otX2=true;
        else if(x1&&prof.otX2===undefined) prof.otX2=false;
        const x2=/x\s*2/.test(n);
        if(!x1&&!x2) return lost('không thấy x1 hay x2, chưa tính gì');
        return used([x1?'Giờ tăng ca đầu tiên tính x1':'',x2?'Tăng ca từ giờ thứ hai tính x2':''].filter(Boolean).join(', '),'ok',{kitchenOnly:true});
      }
      if(/\bbhxh\b/.test(n)){ prof.bhxh=amt||512000; return used(`Trừ BHXH ${vnd(prof.bhxh)}`); }
      if(/^(da\s+)?tra\s+\d/.test(n)){            // "đã trả 1000k(25/9)" — tiền đã trả nợ
        if(dms!=null&&period&&dms<period.start) loan.paid+=amt;
        else if(dms!=null&&inPeriod(dms,period)) loan.paidInPeriod=(loan.paidInPeriod||0)+amt;
        paidSaid.push(say(src,!amt||dms==null?`“${line}”: thiếu số tiền hoặc ngày trả, chưa tính gì`
          :period&&dms<period.start?`Đã trả nợ ${vnd(amt)}, trừ vào số còn nợ`
          :`Ngày trả không nằm trước kỳ này, không làm đổi khoản trừ nợ tháng này`,!amt||dms==null?'bad':'info'));
        return;
      }
      if(/\bmuon\b/.test(n)){
        const all=[...bareToK(line).matchAll(new RegExp(MONEY_RE,'gi'))];
        if(all[0]) loan.principal=moneyOf(all[0][1],all[0][2]);
        if(all[1]) loan.monthly=moneyOf(all[1][1],all[1][2]);
        loan.label=line;
        if(!all[0]) return lost();
        if(!all[1]){ prof.advLost.push({line,why:'không ghi mỗi tháng trừ bao nhiêu'}); return used(`“${line}”: không ghi mỗi tháng trừ bao nhiêu, chưa trừ`,'bad',{adv:true}); }
        loanSaid=say(src,'');
        return;
      }
      if(isAdvanceLine(line)){
        const adv=parseAdvance(line);
        if(adv.why){ prof.advLost.push({line,why:adv.why}); used(`“${line}”: ${adv.why}, chưa trừ`,'bad',{adv:true}); }
        else adv.items.forEach(a=>{
          const ms=a.date?dayMsOf(a.date,period):null;
          if(ms==null||inPeriod(ms,period)){ prof.items.push({kind:'ung',label:a.label,amount:-a.amount,date:a.date}); used(`Trừ ứng lương ${vnd(a.amount)}${a.date?` (ngày ${a.date})`:''}`); return; }
          used(`Ứng ${vnd(a.amount)} ngày ${a.date}: ngoài kỳ lương ${period0}, không trừ`,'warn');
          prof.advLost.push({line:a.label,outside:true,why:`ngày nằm ngoài kỳ lương ${dateStrOfMs(period.start).slice(0,5)} đến ${dateStrOfMs(period.end).slice(0,5)}`});
        });
        return;
      }
      if(/\b(giu|coc)\b/.test(n)){ prof.info.push(line); return used('Tiền cọc: chỉ ghi nhớ, không cộng trừ vào lương','info'); }
      if(/\bthu viec\b/.test(n)){
        // "thử việc 2/11-3/11" → các ngày này trả nửa lương ngày + tiền ăn
        const r=line.match(/(\d{1,2}\/\d{1,2})\s*[-–]\s*(\d{1,2}\/\d{1,2})/);
        const a=r?dayMsOf(r[1],period):(dms!=null?dms:null), b=r?dayMsOf(r[2],period):a;
        if(a!=null&&b!=null){ prof.trial={from:a,to:b,label:line}; return used(`Thử việc ${dateStrOfMs(a).slice(0,5)}${b!==a?` đến ${dateStrOfMs(b).slice(0,5)}`:''}: trả nửa lương ngày`); }
        return lost('không thấy ngày thử việc, chưa tính gì');
      }
      if(/\bxin\s*tre\b/.test(n)){
        if(dates.length) dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) prof.excuseDates.push(dateStrOfMs(ms)); });
        else{ prof.excuseAll=true; return used('Xin trễ cả kỳ: không phạt 3k/phút'); }
        const ok=dates.filter(d=>inPeriod(dayMsOf(d,period),period));
        return ok.length?used(`Xin trễ ngày ${ok.join(', ')}: không phạt 3k/phút`):used(outside,'warn');
      }
      if(/\btinh them gio\b/.test(n)){
        dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) prof.otDates.push(dateStrOfMs(ms)); });
        if(!dates.length) return lost('không ghi ngày, chưa tính thêm giờ');
        const ok=dates.filter(d=>inPeriod(dayMsOf(d,period),period));
        return ok.length?used(`Tính thêm giờ ngày ${ok.join(', ')}`):used(outside,'warn');
      }
      const rule=idx===0?null:parsePerShift(line);
      if(rule){                                    // "thưởng mỗi ca 20k": nhân theo số ca của chính người này
        if(rule.limited) return lost('có điều kiện app chưa tính được, chưa cộng');
        prof.perShift.push({...rule,dates:dates.length?bonusDates(line,period):null});
        return used(`Thưởng ${vnd(rule.amount)} mỗi ${rule.unit==='ca'?'ca':'ngày'}${dates.length?` (ngày ${dates.join(', ')})`:', mọi ngày trong kỳ'}`);
      }
      if(/\bnvsx\b/.test(n)&&amt){ prof.items.push({kind:'thuong',label:line,amount:amt,date:inPeriod(dms,period)?date:null}); return used(`Cộng NVSX ${vnd(amt)}`); }
      if(/\bthuong\b/.test(n)&&amt&&(/\+/.test(line)||!(/-\s*\d/.test(line)||/\btru\b|\bphat\b/.test(n)))){
        if(dms==null||inPeriod(dms,period)) prof.items.push({kind:'thuong',label:line,amount:amt,date});
        else return used(outside,'warn');
        return used(`Cộng thưởng ${vnd(amt)}${date?` (ngày ${date})`:''}`);
      }
      if(amt&&(/-\s*\d/.test(line)||/\btru\b|\bphat\b/.test(n))){
        if(dms==null||inPeriod(dms,period)) prof.items.push({kind:'tru',label:line,amount:-amt,date});
        else{ prof.info.push(line+' (ngoài kỳ lương)'); return used(outside,'warn'); }
        return used(`Trừ ${vnd(amt)}${date?` (ngày ${date})`:''}`);
      }
      if(idx===0) return;                          // phần thừa của dòng tiêu đề (vd "bán hàng")
      lost();
    });
  });
  if(loan.principal&&loan.monthly){
    const left=loan.principal-loan.paid;
    const due=Math.min(loan.monthly,Math.max(0,left));
    if(due>0) prof.items.push({kind:'no',label:`Trả nợ (${loan.label})`,amount:-due});
    if(loanSaid) loanSaid.does=due>0?`Trừ nợ tháng này ${vnd(due)} (mượn ${vnd(loan.principal)}, trước kỳ này đã trả ${vnd(loan.paid)})`:'Đã trả hết nợ, không trừ nữa';
  }
  if(prof.role==='lam_banh'&&prof.dayStart==null&&prof.otFromHour){
    prof.dayEnd=prof.otFromHour*60; prof.dayStart=prof.dayEnd-10*60;
  }
  if(!loan.principal) paidSaid.forEach(t=>{ if(t.lv!=='bad'){ t.lv='bad'; t.does='Có dòng trả nợ nhưng không thấy dòng mượn bao nhiêu, chưa tính gì'; } });
  prof.trace=lines.map((line,k)=>({line:line.trim(),does:said.filter(t=>t.src===k)})).filter(t=>t.line);
  return prof;
}

// ── Các dòng chung của cả tiệm (không thuộc nhân viên nào) ──
function parseGlobalNote(lines, period){
  const g={salesOtDates:[],holidayDates:[],holidayTiers:[],holidayKitchen:0,perShift:[],lateList:[],unparsed:[],advLost:[]};
  let inHoliday=false, sawHoliday=false, headDates=null;
  (lines||[]).forEach(raw=>{
    const line=String(raw||'').trim(); if(!line) return;
    const n=normVn(line);
    const dates=datesIn(line);
    // Thưởng theo ca xét trước, để "Ngày 19/11: bán hàng mỗi ca 100k" không bị hiểu là danh sách xin trễ
    const segs=bonusSegments(line);
    if(segs.some(parsePerShift)){
      const own=dates.length?bonusDates(line,period):null;
      if(/\bthuong le\b/.test(n)&&own){ addHoliday(own); headDates=own; inHoliday=true; }
      segs.forEach(seg=>{
        const rule=parsePerShift(seg);
        if(rule&&!rule.limited){
          const when=own||(inHoliday?headDates:null);
          (rule.both?['ban_hang','lam_banh']:[rule.role]).forEach(role=>g.perShift.push({...rule,role,dates:when}));
        } else if(rule||!(inHoliday&&holidayAmount(seg))){ if(rule||moneyMatch(seg)) g.unparsed.push(seg.trim()); }
      });
      return;
    }
    const late=line.match(/^\s*ng[aà]y\s*(\d{1,2}\/\d{1,2})\s*:\s*(.+)$/i);
    if(late){
      const ms=dayMsOf(late[1],period);
      if(!inPeriod(ms,period)) return;
      // "Tú Uyên, Aly đau bụng xin đi trễ" → [Tú Uyên, Aly]
      late[2].split(/,|\bvà\b/i).forEach(chunk=>{
        if(isAdvanceLine(chunk)){ g.advLost.push(`Ngày ${late[1]}: ${chunk.trim()}`); return; }
        const STOP=new Set(['xin','bao','di','hu','dau','do','nen','toi','den']);
        const words=chunk.trim().split(/\s+/); const keep=[];
        for(const w of words){ if(STOP.has(normVn(w))) break; keep.push(w); }
        const name=keep.join(' ').trim();
        if(name) g.lateList.push({date:dateStrOfMs(ms),name,raw:line});
      });
      inHoliday=false; return;
    }
    if(isAdvanceLine(line)){ g.advLost.push(line); inHoliday=false; return; }
    if(/\btinh them gio\b/.test(n)&&/\bban hang\b/.test(n)){
      dates.forEach(d=>{ const ms=dayMsOf(d,period); if(inPeriod(ms,period)) g.salesOtDates.push(dateStrOfMs(ms)); });
      inHoliday=false; return;
    }
    if(/\bthuong le\b/.test(n)||(dates.length&&!moneyMatch(line)&&/\b(thuong|le|tet|noel|giang sinh)\b/.test(n))){
      // "thưởng lễ 19-20/11" → 19/11, 20/11
      headDates=bonusDates(line,period); addHoliday(headDates);
      inHoliday=true;
      if(moneyMatch(line)) segs.filter(moneyMatch).forEach(seg=>{ if(!holidayAmount(seg)) g.unparsed.push(seg.trim()); });
      return;
    }
    if(inHoliday&&moneyMatch(line)){
      const bad=segs.filter(seg=>moneyMatch(seg)&&!holidayAmount(seg));
      if(!bad.length) return;
      g.unparsed.push(...bad.map(x=>x.trim())); return;
    }
    if(/^luong nhan vien$/.test(n)) return;
    g.unparsed.push(line);
  });
  // Chỉ ghi "1 ca 100k" mà không có mức nào khác → hiểu là mỗi ca 100k
  if(g.holidayTiers.length===1&&g.holidayTiers[0].min===1&&g.holidayTiers[0].max===1){
    const t=g.holidayTiers.pop();
    g.perShift.push({amount:t.amount,unit:'ca',role:'ban_hang',named:true,label:t.label,dates:g.holidayDates});
  }
  // Dòng không ghi ngày: có thưởng lễ trong ghi chú thì theo ngày lễ, không thì mọi ca trong kỳ (dates=null)
  g.perShift.forEach(r=>{ if(!r.dates&&sawHoliday) r.dates=g.holidayDates; });
  return g;

  function addHoliday(list){ sawHoliday=true; list.forEach(d=>{ if(!g.holidayDates.includes(d)) g.holidayDates.push(d); }); }
  // Một mức thưởng lễ: "từ 1-2 ca:+100k", "trên 5ca:+300k", "2 ca 200.000", "bếp+rep ib:+500k"
  function holidayAmount(seg){
    const text=seg.replace(/\d{1,2}(?:\s*[-–]\s*\d{1,2})?\/\d{1,2}(?:\/\d{2,4})?/g,' ');
    const money=moneyMatch(text); if(!money) return false;
    const n=normVn(text), head=normVn(text.slice(0,money.index));
    if(/\btru\b|\bphat\b/.test(n)||/-\s*$/.test(text.slice(0,money.index))) return false;
    if(/\bbep\b|\brep ib\b/.test(n)){ g.holidayKitchen=money.amount; return true; }
    const range=head.match(/(\d+) (?:den )?(\d+)(?: ca)?\b/), over=head.match(/tren (\d+) ?ca/), one=head.match(/(?:^|\s)(\d) ?ca$/);
    if(range) g.holidayTiers.push({min:+range[1],max:+range[2],amount:money.amount});
    else if(over) g.holidayTiers.push({min:+over[1],max:Infinity,amount:money.amount});
    else if(one) g.holidayTiers.push({min:+one[1],max:+one[1],amount:money.amount,label:seg.trim()});
    else return false;
    return true;
  }
}
// "bán hàng mỗi ca 100k, bếp 500k" → từng ý; chỉ tách khi có từ 2 khoản tiền trở lên
function bonusSegments(line){
  const segs=line.split(/[,;](?!\d{3}(?!\d))|\s+và\s+/iu);
  return segs.filter(moneyMatch).length>1?segs:[line];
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

// ── File phạt trễ của bếp ("tháng N.xlsx") ──
// Đọc được 2 dạng:
//  · file gốc: dòng đầu là các ngày của kỳ, mỗi nhân viên một dòng, cuối dòng là "Tổng"
//  · file đã xử lý: mỗi nhân viên một cặp cột "ngày | phút trễ". File có cả hai thì dùng bảng này,
//    vì kế toán đã cộng thêm các dòng ghi tay ("9/11 trễ 15p") vào đó.
// Ô ngày có thể là chữ "24/10/2026" hoặc số ngày của Excel (46319).
function lateCellMs(v){
  if(typeof v==='number') return Number.isInteger(v)&&v>=40000&&v<80000?Date.UTC(1899,11,30)+v*86400000:null;
  return v!=null&&/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(v).trim())?dayMsOf(String(v).trim()):null;
}
// → {table:{tên: {dd/mm/yyyy: phút}}, dates:[mốc ngày có trong bảng], unread:[ô/dòng app không hiểu]}
function parseKitchenLate(raw){
  const table={}, dates=new Set(), unread=[];
  const put=(name,ms,v)=>{
    dates.add(ms);
    if(v==null||String(v).trim()==='') return;
    const mins=Number(v), day=dateStrOfMs(ms);
    if(!(mins>=0)) unread.push(`${name} ${day}: "${String(v).trim()}"`);
    else if(mins>0) table[name][day]=mins;
  };
  const done=()=>({table,dates:[...dates].sort((a,b)=>a-b),unread});
  const rows=raw||[];
  for(let r=0;r<rows.length-1;r++){
    const row=rows[r]||[], next=rows[r+1]||[];
    const cols=[];
    row.forEach((v,c)=>{ if(typeof v==='string'&&v.trim()&&c>0&&lateCellMs(v)==null&&lateCellMs(next[c-1])!=null) cols.push(c); });
    if(cols.length<2) continue;
    cols.forEach(c=>{
      const name=String(row[c]).trim(); table[name]={};
      for(let k=r+1;k<rows.length;k++){
        const ms=lateCellMs((rows[k]||[])[c-1]);
        if(ms!=null) put(name,ms,(rows[k]||[])[c]);
      }
    });
    return done();
  }
  for(let r=0;r<rows.length-1;r++){
    const cols=[];
    (rows[r]||[]).forEach((v,c)=>{ const ms=lateCellMs(v); if(c>0&&ms!=null) cols.push({c,ms}); });
    if(cols.length<2) continue;
    const nameCol=cols[0].c-1;
    let inTable=true;
    for(let k=r+1;k<rows.length;k++){
      const cells=rows[k]||[], name=String(cells[nameCol]==null?'':cells[nameCol]).trim();
      if(/^(nhan vien|tong|tong cong)$/.test(normVn(name))) inTable=false;   // bảng cộng tổng ở dưới
      if(inTable&&name){
        table[name]=table[name]||{};
        cols.forEach(({c,ms})=>put(name,ms,cells[c]));
      }else cells.forEach(v=>{                                               // "Hoa 30/10 trễ 15p" ghi ngoài bảng
        if(typeof v==='string'&&/\d/.test(v)&&(/\btre\b/.test(normVn(v))||/\d\s*(p|phút|')(?![\wÀ-ỹ])/i.test(v))) unread.push(v.trim());
      });
    }
    return done();
  }
  return done();
}
function parseKitchenLateSheet(raw){ return parseKitchenLate(raw).table; }

// Dòng ngày trong file hay bị để nguyên của tháng trước. Khi KHÔNG ngày nào thuộc kỳ đang tính,
// trả về số ngày phải dời để cột đầu kỳ của file trùng ngày đầu kỳ đang tính; còn lại trả về 0.
function kitchenLateShift(dates, period){
  if(!period||!dates.length||dates.some(ms=>inPeriod(ms,period))) return 0;
  return Math.round((period.start-periodFromDates(dates.map(dateStrOfMs)).start)/86400000);
}
// Dời ngày của cả bảng; phút rơi ra ngoài kỳ thì trả về trong lost để báo, không lặng lẽ bỏ
function shiftKitchenLate(table, days, period){
  const out={}, lost=[];
  Object.keys(table).forEach(name=>{
    out[name]={};
    Object.keys(table[name]).forEach(d=>{
      const ms=dayMsOf(d)+days*86400000;
      if(inPeriod(ms,period)) out[name][dateStrOfMs(ms)]=table[name][d]; else lost.push(`${name} ${d}: ${table[name][d]}'`);
    });
  });
  return {table:out,lost};
}

const api={normVn,moneyOf,moneyMatch,isAdvanceLine,splitHeader,isPersonalItem,bonusDates,parsePerShift,isShopBonusLine,isShopRuleHeader,isHolidayHeader,periodFromDates,dayMsOf,dateStrOfMs,datesIn,parseHeader,parseEmployeeNote,parseGlobalNote,matchShortName,noteNameTokens,assignNoteBlocks,suggestAliases,parseKitchenLate,parseKitchenLateSheet,kitchenLateShift,shiftKitchenLate};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.NoteRules=api;
})(typeof globalThis!=='undefined'?globalThis:this);
