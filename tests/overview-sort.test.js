// Chạy: node --test
const test=require('node:test');
const assert=require('node:assert/strict');
const {nextSort,sortBy}=require('../js/overview-sort.js');
const names=(l,k,d)=>sortBy(l,x=>x[k],d).map(x=>x.n).join(',');

test('bấm cột mới, bấm lại thì đảo chiều, bấm # về thứ tự gốc',()=>{
  const a=nextSort(null,'gross',false); assert.deepEqual(a,{key:'gross',dir:-1});
  assert.deepEqual(nextSort(a,'gross',false),{key:'gross',dir:1});
  assert.deepEqual(nextSort(a,'name',true),{key:'name',dir:1});
  assert.equal(nextSort(a,'stt',false),null);
});
test('tên xếp theo bảng chữ cái tiếng Việt',()=>{
  const l=['Vy','Đào','Ân','Dung','An','Ến'].map(n=>({n}));
  assert.equal(names(l,'n',1),'An,Ân,Dung,Đào,Ến,Vy');
  assert.equal(names(l,'n',-1),'Vy,Ến,Đào,Dung,Ân,An');
});
test('số xếp theo giá trị, bằng nhau giữ thứ tự gốc, ô trống luôn cuối',()=>{
  const l=[{n:'a',v:9},{n:'b',v:null},{n:'c',v:100},{n:'d',v:9}];
  assert.equal(names(l,'v',-1),'c,a,d,b'); assert.equal(names(l,'v',1),'a,d,c,b');
  assert.equal(l.map(x=>x.n).join(''),'abcd');
});
