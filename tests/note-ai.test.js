// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../js/note-rules.js');
const A=require('../js/note-ai.js');
const P=N.periodFromDates(['20/11/2026']);

const person=o=>({name:'',headerLine:1,lines:[],monthWage:0,hourlyRate:0,mealAllowance:0,mealsIncluded:false,role:'khong_ro',fulltime:false,
  workStart:'',workEnd:'',otFromHour:0,otDouble:'khong_ghi',bhxh:0,excuseAll:false,excuseDates:[],otDates:[],trialFrom:'',trialTo:'',
  loan:{principal:0,monthly:0,paidBefore:0,line:0},items:[],perShift:[],memoLines:[],unclearLines:[],...o});
const shop=o=>({salesOtDates:[],holidayDates:[],holidayTiers:[],holidayKitchen:0,perShift:[],late:[],lines:[],unclearLines:[],...o});
const read=(text,people,s)=>A.convertAnswer({people,shop:shop(s||{})},text,P);

test('hồ sơ một người bếp giống hệt cách đọc theo cú pháp',()=>{
  const lines=['ALY bếp hv 8200+750(8h-18h)','sau 18h x1,sau 19h x2','trừ 512k BHXH','ứng 1500k(30/10)','NVSX 200k'];
  const {people:[p]}=read('-'+lines.join('\n'),[person({name:'ALY bếp',lines:[1,2,3,4,5],monthWage:8200000,mealAllowance:750000,role:'bep',workStart:'08:00',workEnd:'18:00',
    otFromHour:18,otDouble:'co',bhxh:512000,items:[{kind:'ung',amount:1500000,date:'30/10/2026',line:4},{kind:'thuong',amount:200000,date:'',line:5}]})]);
  const old=N.parseEmployeeNote(lines,P);
  assert.deepEqual({...p.prof,items:p.prof.items.map(i=>({...i,date:i.date&&i.date.slice(0,5)}))},{...old,items:old.items.map(i=>({...i,date:i.date||null}))});
  assert.deepEqual(p.lines,lines);
});
test('thưởng mỗi ca viết tự do, có ngày và không có ngày',()=>{
  const r=read('Lễ 19 với 20 tháng 11 ai bán hàng thì cứ mỗi ca thêm 100 nghìn',[],{lines:[1],holidayDates:['19/11/2026','20/11/2026'],
    perShift:[{role:'ban_hang',amount:100000,unit:'ca',dates:[],line:1}]}).shop;
  assert.deepEqual(r.perShift.map(x=>[x.role,x.amount,x.unit,x.dates]),[['ban_hang',100000,'ca',['19/11/2026','20/11/2026']]]);
  assert.deepEqual(r.unparsed,[]);
  const all=read('bán hàng mỗi ca 100k',[],{lines:[1],perShift:[{role:'ban_hang',amount:100000,unit:'ca',dates:[],line:1}]}).shop;
  assert.equal(all.perShift[0].dates,null);
});
test('ngày ngoài kỳ không biến thành "mọi ngày"',()=>{
  const r=read('24/12 bán hàng mỗi ca 100k',[],{lines:[1],perShift:[{role:'ban_hang',amount:100000,unit:'ca',dates:['24/12/2026'],line:1}]}).shop;
  assert.deepEqual(r.perShift[0].dates,[]);
});
test('khoản ngoài kỳ lương không bị trừ',()=>{
  const {people:[p]}=read('-MY 4000\nứng 500k(20/10)',[person({name:'MY',lines:[1,2],monthWage:4000000,items:[{kind:'ung',amount:500000,date:'20/10/2026',line:2}]})]);
  assert.deepEqual(p.prof.items,[]); assert.match(p.prof.info[0],/ngoài kỳ lương/);
});
test('app tự tính khoản trả nợ tháng này',()=>{
  const loan=paidBefore=>read('-MY 4000\nmượn 5000k tháng trả 1000k',[person({name:'MY',lines:[1,2],monthWage:4000000,loan:{principal:5000000,monthly:1000000,paidBefore,line:2}})]).people[0].prof.items.map(i=>i.amount);
  assert.deepEqual(loan(2000000),[-1000000]); assert.deepEqual(loan(4500000),[-500000]); assert.deepEqual(loan(5000000),[]);
});
test('số tiền không có trong ghi chú thì báo để xem tay',()=>{
  const {people:[p]}=read('-MY 4000\nứng 500k',[person({name:'MY',lines:[1,2],monthWage:4000000,items:[{kind:'ung',amount:5000000,date:'',line:2}]})]);
  assert.match(p.prof.unparsed[0],/không có số này/);
  for(const [v,s] of [[8200000,'8200+750'],[1500000,'1,5tr'],[1500000,'1.5tr'],[100000,'100.000'],[512000,'512k'],[40000,'40k/giờ']]) assert.ok(A.amountWritten(v,s),s);
});
test('dòng Claude bỏ sót hoặc không hiểu đều hiện ra',()=>{
  const r=read('-MY 4000\nlàm sáng HV 11/11\n\ncuối tháng liên hoan',[person({name:'MY',lines:[1,2],monthWage:4000000,unclearLines:[2]})]);
  assert.deepEqual(r.people[0].prof.unparsed,['làm sáng HV 11/11']);
  assert.deepEqual(r.missed,['cuối tháng liên hoan']); assert.match(r.shop.unparsed[0],/bỏ sót/);
});
test('ngày sai dạng thì báo, không đoán',()=>{
  const {people:[p]}=read('-MY 4000\nxin trễ 31/11',[person({name:'MY',lines:[1,2],monthWage:4000000,excuseDates:['31/11/2026']})]);
  assert.deepEqual(p.prof.excuseDates,[]); assert.match(p.prof.unparsed[0],/ngày lạ/);
});
test('lời nhắn gửi Claude: đánh số dòng gốc, có kỳ lương',()=>{
  const m=A.buildUserMessage('-MY 4000\n\nứng 500k',P);
  assert.match(m,/24\/10\/2026 đến 23\/11\/2026/); assert.match(m,/^1: -MY 4000\n3: ứng 500k$/m);
});
