// ═══ NHỜ CLAUDE ĐỌC GHI CHÚ ════════════════════════════
// Kế toán dán API key một lần; key chỉ nằm trong localStorage của trình duyệt này,
// không vào dữ liệu phiên làm việc, file Excel hay mã nguồn. Chưa có key thì app
// đọc ghi chú theo cú pháp (note-rules.js) như trước.
// Gửi đi: chữ trong file ghi chú và kỳ lương. Không gửi dữ liệu chấm công hay bảng lương.
// Kết quả chỉ được dùng sau khi kế toán xem phần chênh lệch và bấm áp dụng.

const CLAUDE_SDK_FILE='js/vendor/anthropic-sdk-1.25.0.js';
const CLAUDE_MODEL='claude-opus-5-6';
const CLAUDE_KEY_STORAGE='tinh_luong_claude_key';
let claudeBusy=false, claudePreview=null;      // claudePreview: {answer, diffs, doubts} chờ kế toán duyệt
let claudeStatus={text:'',kind:''};

function claudeKey(){ try{ return localStorage.getItem(CLAUDE_KEY_STORAGE)||''; }catch{ return ''; } }
function saveClaudeKey(){
  const v=document.getElementById('claude-key').value.trim();
  if(!v) return;
  if(!/^sk-ant-\S+$/.test(v)) return setClaudeStatus('Key Claude bắt đầu bằng sk-ant-. Hãy kiểm tra lại key vừa dán.','error');
  try{ localStorage.setItem(CLAUDE_KEY_STORAGE,v); }
  catch(e){ return setClaudeStatus('Trình duyệt không cho lưu key: '+e.message,'error'); }
  setClaudeStatus('Đã lưu key trên máy này.','saved');
}
function clearClaudeKey(){
  localStorage.removeItem(CLAUDE_KEY_STORAGE);
  setClaudeStatus('Đã xoá key khỏi máy này.');
}
function setClaudeStatus(text,kind=''){ claudeStatus={text,kind}; renderClaudePanel(); }

function loadClaudeSdk(){
  if(window.AnthropicSDK) return Promise.resolve(window.AnthropicSDK);
  return new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src=CLAUDE_SDK_FILE;
    s.onload=()=>resolve(window.AnthropicSDK);
    s.onerror=()=>{ s.remove(); reject(new Error('Không tải được thư viện Claude. Kiểm tra mạng rồi thử lại.')); };
    document.head.appendChild(s);
  });
}
function claudeErrorText(Sdk,e){
  if(!Sdk) return e.message;
  if(e instanceof Sdk.AuthenticationError) return 'Key không đúng hoặc đã bị thu hồi. Hãy dán lại key.';
  if(e instanceof Sdk.PermissionDeniedError) return 'Key này không có quyền dùng Claude Opus 5.6.';
  if(e instanceof Sdk.RateLimitError) return 'Đã chạm giới hạn sử dụng của key. Chờ vài phút rồi thử lại.';
  if(e instanceof Sdk.APIConnectionError) return 'Không kết nối được tới Claude. Kiểm tra mạng rồi thử lại.';
  if(e instanceof Sdk.APIError){
    if(e.status===402||/credit balance|billing/i.test(e.message)) return 'Tài khoản Claude của key này đã hết tiền. Cần nạp thêm.';
    if(e.status>=500) return 'Claude đang quá tải hoặc gặp sự cố. Thử lại sau ít phút.';
    return `Claude báo lỗi (${e.status??'?'}): ${e.message}`;
  }
  return e.message||String(e);
}

async function askClaude(Sdk,text,period){
  const client=new Sdk({apiKey:claudeKey(),dangerouslyAllowBrowser:true});
  const stream=client.beta.messages.stream({
    model:CLAUDE_MODEL,
    max_tokens:64000,
    betas:['server-side-fallback-2026-07-01'],
    fallbacks:'default',
    system:NoteAi.SYSTEM_PROMPT,
    output_config:{effort:'medium',format:{type:'json_schema',schema:NoteAi.ANSWER_SCHEMA}},
    messages:[{role:'user',content:NoteAi.buildUserMessage(text,period)}],
  });
  const reply=await stream.finalMessage();
  if(reply.stop_reason==='refusal') throw new Error('Claude từ chối đọc ghi chú này.');
  if(reply.stop_reason==='max_tokens') throw new Error('Ghi chú quá dài, Claude chưa đọc hết.');
  if(reply.stop_reason!=='end_turn') throw new Error('Claude trả về kết quả không đúng mẫu. Hãy thử lại.');
  try{ return JSON.parse(reply.content.filter(b=>b.type==='text').map(b=>b.text).join('')); }
  catch{ throw new Error('Claude trả về kết quả không đúng mẫu. Hãy thử lại.'); }
}

async function readNotesWithClaude(){
  if(claudeBusy) return;
  if(!claudeKey()) return setClaudeStatus('Chưa có key. App đang đọc ghi chú theo cú pháp có sẵn.');
  if(!notesText.trim()) return setClaudeStatus('Hãy tải file ghi chú trước.','error');
  if(!allEmployeesData.length||!payPeriod) return setClaudeStatus('Hãy tải file chấm công trước, để Claude biết kỳ lương.','error');
  const text=notesText, period=payPeriod, key=NoteAi.periodKey(period);
  let Sdk=null;
  claudeBusy=true; claudePreview=null;
  setClaudeStatus('⏳ Claude đang đọc ghi chú, có thể mất vài phút. Đừng đóng trang.');
  try{
    Sdk=await loadClaudeSdk();
    const answer=await askClaude(Sdk,text,period);
    if(notesText!==text||NoteAi.periodKey(payPeriod)!==key) throw new Error('Ghi chú hoặc file chấm công đã đổi trong lúc Claude đọc. Hãy bấm đọc lại.');
    claudePreview=buildClaudePreview(answer);
    claudeStatus={text:'Claude đã đọc xong. Xem phần chênh lệch rồi bấm áp dụng.',kind:'saved'};
  }catch(e){
    console.error(e);
    claudeStatus={text:'❌ '+claudeErrorText(Sdk,e)+' Bảng lương vẫn giữ nguyên.',kind:'error'};
  }finally{
    claudeBusy=false;
    renderClaudePanel();
  }
}

// Các khoản để giải thích vì sao thực nhận khác nhau: [nhãn, hàm lấy số có dấu]
const CLAUDE_PARTS=[
  ['Lương gốc',s=>s.baseSalary+s.trialPay],['Tăng ca',s=>s.totalOTEarnings],['Tiền ăn',s=>s.meals],
  ['Thưởng',s=>s.holidayBonus+s.noteBonus],['Chuyên cần',s=>s.autoBonus200k],
  ['Trừ trễ/về sớm',s=>-(s.totalLateDeduct+s.totalEarlyDeduct+s.totalLateFileDeduct)],['Phạt 3k',s=>-s.totalPenalty3k],
  ['BHXH',s=>-s.bhxh],['Trừ theo ghi chú',s=>s.noteDeduct],['Ứng/trả nợ',s=>s.advances],
];
function payTable(){
  return new Map(allEmployeesData.map(e=>[e.empName,{total:Math.round(e.stats.grossWage),parts:CLAUDE_PARTS.map(([,f])=>Math.round(f(e.stats)))}]));
}
function recalcNotes(){ matchNotesToEmployees(); renderNotesReport(); calculate(); }

// Tính thử bảng lương theo cách Claude hiểu, rồi trả mọi thứ về như cũ
function buildClaudePreview(answer){
  const current=aiNotes;
  recalcNotes();
  const before=payTable();
  try{
    aiNotes={period:NoteAi.periodKey(payPeriod),answer};
    recalcNotes();
    const after=payTable();
    const diffs=[...after].map(([name,a])=>{
      const b=before.get(name);
      return {name,before:b.total,after:a.total,parts:CLAUDE_PARTS.map(([label],i)=>({label,delta:a.parts[i]-b.parts[i]})).filter(p=>Math.abs(p.delta)>1)};
    }).filter(d=>Math.abs(d.after-d.before)>1||d.parts.length);
    const doubts=[
      ...globalRules.unparsed.map(text=>({name:'Quy tắc chung',text})),
      ...noteBlocks.flatMap(b=>b.prof.unparsed.map(text=>({name:b.emp||b.name,text}))),
      ...advanceLost.map(a=>({name:a.who||'Quy tắc chung',text:`Chưa trừ: ${a.line} (${a.why})`})),
      ...noteMatchReport.unmatched.map(m=>({name:m.noteName,text:'không tìm thấy người này trong chấm công'})),
      ...noteMatchReport.ambiguous.map(m=>({name:m.noteName,text:'trùng tên, cần chọn đúng người'})),
    ];
    return {answer,diffs,doubts,people:noteBlocks.length};
  }finally{
    aiNotes=current;
    recalcNotes();
  }
}
function applyClaudeNotes(){
  if(!claudePreview) return;
  aiNotes={period:NoteAi.periodKey(payPeriod),answer:claudePreview.answer};
  claudePreview=null;
  recalcNotes(); markDirty();
  setClaudeStatus('Đã áp dụng cách đọc của Claude.','saved');
}
function discardClaudePreview(){ claudePreview=null; setClaudeStatus('Đã bỏ kết quả của Claude. Bảng lương vẫn giữ nguyên.'); }
function dropClaudeNotes(){
  aiNotes=null; claudePreview=null;
  recalcNotes(); markDirty();
  setClaudeStatus('Đã quay lại cách đọc theo cú pháp của app.');
}
// Ghi chú hoặc kỳ lương đổi thì kết quả đang chờ duyệt không còn đúng
function resetClaudePreview(){ claudePreview=null; claudeStatus={text:'',kind:''}; renderClaudePanel(); }

function renderClaudePanel(){
  const el=document.getElementById('claude-panel'); if(!el) return;
  const has=!!claudeKey(), money=n=>(n<0?'-':'')+fmtMoney(Math.abs(n)), signed=n=>(n>0?'+':'')+money(n);
  const active=!!activeAiNotes(), stale=!!aiNotes&&!active&&!!payPeriod;
  const p=claudePreview;
  el.innerHTML=`<div style="font-size:12px;line-height:1.7">
    <div style="font-weight:600">🤖 Nhờ Claude đọc ghi chú <span style="font-weight:400;color:var(--text-muted)">(ghi chú viết sao cũng được)</span></div>
    <div style="color:${active?'var(--green)':'var(--text-muted)'}">${active?'✅ Bảng lương đang dùng cách đọc của Claude':'Bảng lương đang dùng cách đọc theo cú pháp của app'}</div>
    ${stale?'<div style="color:var(--red)">⚠️ Kỳ lương đã đổi nên kết quả Claude đọc trước đó không còn được dùng. Hãy bấm đọc lại.</div>':''}
    <div class="workspace-row" style="margin-top:6px">
      ${has?`<button class="calc-btn" type="button" id="claude-run" onclick="readNotesWithClaude()" ${claudeBusy?'disabled':''}>${active?'Đọc lại bằng Claude':'Nhờ Claude đọc'}</button>
        <span style="color:var(--green)">🔑 Đã lưu key trên máy này</span>
        <button class="exp-btn" type="button" onclick="clearClaudeKey()" ${claudeBusy?'disabled':''}>Xoá key</button>`
      :`<input type="password" id="claude-key" class="inp" style="flex:1;min-width:200px;max-width:380px" placeholder="Dán API key Claude (sk-ant-...)" aria-label="API key Claude" autocomplete="off" onkeydown="if(event.key==='Enter')saveClaudeKey()">
        <button class="exp-btn primary" type="button" onclick="saveClaudeKey()">Lưu key</button>`}
      ${active?`<button class="exp-btn" type="button" onclick="dropClaudeNotes()" ${claudeBusy?'disabled':''}>Quay lại cách đọc của app</button>`:''}
    </div>
    <div style="font-size:11px;color:var(--text-muted);margin-top:4px">${has?'Mỗi lần tải ghi chú mới hoặc bấm đọc, nội dung file ghi chú (có tên và lương) được gửi tới Claude. Dữ liệu chấm công không gửi đi.':'Chưa dán key thì app vẫn đọc ghi chú như trước. Key chỉ lưu trong trình duyệt này; ai dùng được máy này đều có thể lấy key.'}</div>
    <div class="save-status ${claudeStatus.kind}" role="status" style="margin-top:4px">${escHtml(claudeStatus.text)}</div>
    ${p?`<div style="border:1px solid var(--caramel);border-radius:8px;padding:12px 14px;margin-top:8px">
      <div style="font-weight:600">Claude đọc được ${p.people} người. ${p.diffs.length?`${p.diffs.length} người có lương khác cách đang tính:`:'Không ai có lương khác cách đang tính.'}</div>
      ${p.diffs.length?`<div class="tbl-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Nhân viên</th><th>Đang tính</th><th>Theo Claude</th><th>Khác ở</th></tr></thead><tbody>
        ${p.diffs.map(d=>`<tr><td class="c-bold">${escHtml(d.name)}</td><td>${money(d.before)}</td><td class="c-bold ${d.after<d.before?'c-red':'c-green'}">${money(d.after)}</td><td>${d.parts.map(x=>`${x.label} ${signed(x.delta)}`).join('<br>')}</td></tr>`).join('')}
      </tbody></table></div>`:''}
      ${p.doubts.length?`<div style="color:var(--red);margin-top:8px;font-weight:600">Cần xem tay (${p.doubts.length}):</div>${p.doubts.map(d=>`<div style="padding-left:12px">• <strong>${escHtml(d.name)}</strong>: ${escHtml(d.text)}</div>`).join('')}`:''}
      <div class="workspace-row" style="margin-top:10px"><button class="calc-btn" type="button" onclick="applyClaudeNotes()">Áp dụng</button><button class="exp-btn" type="button" onclick="discardClaudePreview()">Bỏ, giữ như cũ</button></div>
    </div>`:''}
  </div>`;
}
