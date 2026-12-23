// ═══ NHẬN CHI NHÁNH THEO TÊN THƯ MỤC ═════════════
// Hàm thuần (không đụng DOM) để app.js dùng và để chạy thử bằng Node.
(function(root){
'use strict';

const collator=new Intl.Collator('vi',{numeric:true});
const FOLDER_KEYS={dong_da:'dongda',hung_vuong:'hungvuong',nui_thanh:'nuithanh'};

// Bỏ dấu, khoảng trắng, chữ hoa. Mac hay lưu tên kiểu tách dấu (NFD), Windows kiểu liền (NFC): ra cùng kết quả
function folderKey(name){
  return String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/đ/g,'d').replace(/[^a-z0-9]/g,'');
}

// "Data/Đống Đa/An.xlsx" → 'dong_da'. Xét từ thư mục gần file nhất ra ngoài, không xét tên file.
// Tên thư mục nhắc tới hai chi nhánh thì không đoán.
function branchOfPath(path){
  const folders=String(path||'').split('/').slice(0,-1).reverse();
  for(const folder of folders){
    const key=folderKey(folder);
    const hits=Object.keys(FOLDER_KEYS).filter(b=>key.includes(FOLDER_KEYS[b]));
    if(hits.length) return hits.length===1?hits[0]:null;
  }
  return null;
}

// items: [{path,file}] → {groups:{chi nhánh:[file]}, unknown:[đường dẫn file Excel không rõ chi nhánh]}
// File không phải Excel và file tạm (~$…, .…) được bỏ qua. Xếp theo đường dẫn vì mỗi trình duyệt đưa file
// theo thứ tự khác nhau, mà khi hai file trùng nhân viên và ngày thì app lấy file đứng trước.
function groupByBranch(items){
  const groups={dong_da:[],hung_vuong:[],nui_thanh:[]}, unknown=[];
  for(const {path,file} of [...items].sort((a,b)=>collator.compare(a.path,b.path))){
    const name=path.split('/').pop();
    if(!/\.xlsx?$/i.test(name)||/^(~\$|\.)/.test(name)) continue;
    const branch=branchOfPath(path);
    if(branch) groups[branch].push(file); else unknown.push(path);
  }
  return {groups,unknown};
}

const api={branchOfPath,groupByBranch};
if(typeof module!=='undefined'&&module.exports) module.exports=api;
root.BranchFolder=api;
})(typeof globalThis!=='undefined'?globalThis:this);
