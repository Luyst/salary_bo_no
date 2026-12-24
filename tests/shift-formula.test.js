// Chạy: node --test
// Công thức Excel cho ngày quên chấm công phải chọn ca giống hệt app.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const ShiftRules=require('../js/shift-rules.js');

// Lấy đúng hàm chọn ca đang chạy trong app.js (file đó cần DOM nên không require được)
const src=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8');
const pick=name=>{ const m=src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\r?\\n`)); assert.ok(m,name); return m[0]; };
const app=vm.createContext({});
vm.runInContext(pick('detectShift')+pick('countShifts'),app);

// Bộ tính nhỏ cho các hàm Excel dùng trong công thức
const XL={ IF:(c,a,b)=>c?a:b, AND:(...x)=>x.every(Boolean), OR:(...x)=>x.some(Boolean),
  ROUND:(n,d)=>{ const p=10**d; return Math.round(n*p+1e-7)/p; } };
const compile=f=>new Function('IN','OUT',...Object.keys(XL),`return ${f}`);
const run=(fn,v,o)=>fn(v/1440,o/1440,...Object.values(XL));

function appShift(v,o,branch,otDay){
  let s=app.detectShift(v,o,branch,'ban_hang',[]);
  if(!otDay&&s.name.startsWith('Ca 1 (')&&o>=15*60) s={name:'Ca 1+2 (8h–18h)',start:8*60,end:18*60,grace:3};
  if(branch==='nui_thanh') s=ShiftRules.nuiThanhAfternoonShift(s,v,o,{otDay});
  return {start:s.start,end:s.end,count:app.countShifts(s.name)};
}

for(const branch of ['dong_da','hung_vuong','nui_thanh']) for(const otDay of [false,true])
  test(`công thức chọn ca giống app: ${branch}${otDay?', ngày tính tăng ca':''}`,()=>{
    const f=ShiftRules.salesShiftFormulas('IN','OUT',{branch,otDay});
    const fx={start:compile(f.start),end:compile(f.end),count:compile(f.count)};
    for(let v=6*60;v<=20*60;v+=5) for(let o=v+5;o<=23*60+30;o+=5) for(const [dv,dO] of [[0,0],[-1,-1],[1,0]]){
      const a=v+dv,b=o+dO, want=appShift(a,b,branch,otDay);
      for(const k of ['start','end','count'])
        assert.equal(Math.round(run(fx[k],a,b)),want[k],`${k} vào ${a} ra ${b}`);
    }
  });
