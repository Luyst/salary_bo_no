// Chạy: node --test. Mọi tên và số trong file này đều là số bịa.
const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../cong-no/parse.js'), R=require('../cong-no/recon.js'), X=require('../cong-no/export.js');
require('node:vm').runInThisContext(require('node:fs').readFileSync(require('node:path').join(__dirname,'../cong-no/vendor/xlsx.bundle.js'),'utf8'));
const XLSX=globalThis.XLSX;

function data({fee=20000,close=280000}={}){
  const J=(d,v,desc,tk,op,no,co)=>[d,v,'HD'+v,desc,desc,tk,op,no,co,'90000001','Shopee - Shop Thử'];
  return {
    'Tổng hợp công nợ_ABC':[['TỔNG HỢP CÔNG NỢ'],['Tháng 3 năm 2030'],['Mã đối tượng','Tên đối tượng','TK công nợ','Số dư đầu kỳ','','Phát sinh','','Số dư cuối kỳ',''],['','','','Nợ','Có','Nợ','Có','Nợ','Có'],
      ['90000001','Shopee - Shop Thử','1311',0,0,300000,fee,close,0]],
    'Sổ nhật ký chung_ABC':[['Ngày hạch toán','Số chứng từ','Số hóa đơn','Diễn giải chung','Diễn giải','Tài khoản','TK đối ứng','Phát sinh Nợ','Phát sinh Có','Mã đối tượng','Tên đối tượng'],
      J('2030-01-02','X0','cũ','1311','5111',0,0),
      J('2030-03-05','BH1','Bán hàng','1311','5111',100000,0),J('2030-03-30','BH2','Bán hàng','1311','5111',200000,0),
      J('2030-03-31','PHI1','Phí sàn','1311','6417',0,fee)],
    'Sổ bán hàng_ABC':[['Ngày hạch toán','Số chứng từ','Số đơn hàng từ hệ thống khác','Tổng tiền thanh toán'],['2030-03-05','BH1','300305AAAAAAA1',100000],['2030-03-30','BH2','300330AAAAAAA2',200000]],
    'ShopeeShop Thử_Đơn T3':[['Mã đơn hàng','Ngày đặt hàng','Ngày hoàn thành thanh toán','Tổng tiền đã thanh toán','Giá sản phẩm','Số tiền hoàn lại'],
      ['300305AAAAAAA1','2030-03-05','2030-03-08',80000,100000,0],['300330AAAAAAA2','2030-03-30','2030-04-02',150000,200000,0]],
    'Shop Thử_ tien':[['Từ','2030-03-01'],['Đến','2030-03-31'],['Ngày','Loại giao dịch','Mã đơn hàng','Số tiền','Số dư ví sau giao dịch','Chi tiết'],
      ['2030-03-08 09:00:00','Doanh Thu Đơn Hàng','300305AAAAAAA1',80000,80000,'']],
  };
}
function run(opt){
  const d=data(opt); if(opt&&opt.them) d['Sổ nhật ký chung_ABC'].push(opt.them);
  const recs=Object.keys(d).map(n=>{const r=P.parseSheet(n,d[n]); assert.ok(r,n); return {...r,file:'thử.xlsx',sheet:n};});
  const m=R.build(recs,{tabMap:{}});
  return R.reconcile(m,'2030-03',{assign:{},wallet:{},extraOn:{},extraOff:{}});
}

test('sổ đúng thì lệch bằng 0, đơn trả sang tháng sau nằm trong phần sàn chưa trả',()=>{
  const s=run()[0].shops[0];
  assert.equal(s.wallet,80000); assert.equal(s.unpaidSum,200000); assert.equal(s.ledgerBal,280000); assert.equal(s.diff,0);
  assert.deepEqual(s.unpaid.map(u=>u.oid),['300330AAAAAAA2']);
});
test('phí ghi sổ cao hơn sàn trừ thì tìm ra đúng khoản lệch',()=>{
  const s=run({fee:25000,close:275000})[0].shops[0];
  assert.equal(s.diff,5000); assert.equal(s.rest,0);
  assert.deepEqual(s.causes.map(c=>c.amt),[5000]);
});
test('đọc số và ngày theo cả kiểu Việt lẫn kiểu Anh',()=>{
  assert.deepEqual(['1.234.567','1,234,567.00','-5,000','(300)',12.4,''].map(P.num),[1234567,1234567,-5000,-300,12,0]);
  assert.deepEqual(['31/03/2030','2030-03-31 10:00','31 Mar 2030',47573].map(P.day),['2030-03-31','2030-03-31','2030-03-31','2030-03-31']);
});
test('mã đơn 18 số bị Excel làm tròn vẫn ghép được',()=>assert.equal(P.orderKey('570000000000001234'),P.orderKey('570000000000001200')));
test('file xuất ra tính lệch bằng công thức và có ghi chú',()=>{
  const wb=X.build(XLSX,run({fee:25000,close:275000}),'2030-03',{notes:{'90000001|2030-03':{t:'đã báo',ok:true}}});
  const w=wb.Sheets['Tổng hợp'];
  assert.equal(w.G4.f,'D4+E4-F4'); assert.equal(w.G4.v,5000); assert.equal(w.K4.v,'đã báo'); assert.equal(w.J4.v,'Đã xem');
});
test('nhà cung cấp đã cấn trừ trong file công nợ thì không trừ thêm lần nữa',()=>{
  const them=['2030-03-31','VC1','9','Phí vận chuyển','Phí vận chuyển','331','6417',0,5000,'SPX','CÔNG TY SPX EXPRESS'];
  const daTru=run({close:275000,them})[0].shops[0], chuaTru=run({close:280000,them})[0].shops[0];
  assert.equal(daTru.ledgerBal,275000); assert.equal(daTru.balance.length,1); assert.match(daTru.notes.map(n=>n.t).join(),/không trừ thêm/);
  assert.equal(chuaTru.ledgerBal,275000); assert.equal(chuaTru.balance.length,2);
});
