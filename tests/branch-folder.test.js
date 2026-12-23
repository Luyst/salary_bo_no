// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const {branchOfPath,groupByBranch}=require('../js/branch-folder.js');

test('nhận chi nhánh qua thư mục cha hoặc thư mục chi nhánh, cả NFC lẫn NFD',()=>{
  for(const form of ['NFC','NFD']){
    assert.equal(branchOfPath('Data/Đống Đa/An.xlsx'.normalize(form)),'dong_da');
    assert.equal(branchOfPath('Hùng Vương/An.xls'.normalize(form)),'hung_vuong');
    assert.equal(branchOfPath('Data/Núi Thành/An.xlsx'.normalize(form)),'nui_thanh');
  }
});
test('chấp nhận tên không dấu, viết liền, kèm tháng, có thư mục con',()=>{
  assert.equal(branchOfPath('DONG DA T11/a.xls'),'dong_da');
  assert.equal(branchOfPath('1. HungVuong/bếp/a.xls'),'hung_vuong');
  assert.equal(branchOfPath('Đống Đa cũ/Núi Thành/a.xls'),'nui_thanh');
});
test('không đoán khi không rõ',()=>{
  assert.equal(branchOfPath('Data/a.xls'),null);
  assert.equal(branchOfPath('Data/Đống Đa.xls'),null);
  assert.equal(branchOfPath('Đống Đa + Núi Thành/a.xls'),null);
});
test('gom file, bỏ file tạm và file không phải Excel, báo file lạc',()=>{
  const items=['Data/Đống Đa/a.xls','Data/Đống Đa/~$a.xls','Data/.DS_Store','Data/Núi Thành/b.XLSX','Data/Núi Thành/x.pdf','Data/c.xlsx']
    .map(path=>({path,file:path}));
  assert.deepEqual(groupByBranch(items),{
    groups:{dong_da:['Data/Đống Đa/a.xls'],hung_vuong:[],nui_thanh:['Data/Núi Thành/b.XLSX']},
    unknown:['Data/c.xlsx']});
});
test('thứ tự file không phụ thuộc trình duyệt',()=>{
  const items=['Đống Đa/B.xls','Đống Đa/A.xls'].map(path=>({path,file:path}));
  assert.deepEqual(groupByBranch(items),groupByBranch([...items].reverse()));
});
