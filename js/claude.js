// ═══ NHỜ CLAUDE XỬ LÝ FILE LƯƠNG ════════════════════════
// Gửi file lương + ghi chú trường hợp đặc biệt cho Claude, Claude chạy code
// sửa file rồi trả lại file kết quả để tải về.
// Trang này là web tĩnh, nên trình duyệt gọi thẳng Claude API bằng API key
// mà kế toán nhập một lần; key chỉ lưu trong localStorage của máy này.

const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.22.0/+esm';
const MODEL = 'claude-opus-5-5';
const KEY_STORAGE = 'salary_bo_no.anthropic_key';
const MAX_TURNS = 6;

const SYSTEM_PROMPT = `Bạn là trợ lý kế toán tính lương cho một tiệm bánh ở Việt Nam có 3 chi nhánh (Đống Đa, Hùng Vương, Núi Thành).
Người dùng gửi một file bảng lương (Excel hoặc CSV) và một ghi chú mô tả các trường hợp đặc biệt của tháng này
(ví dụ: tính tăng ca cho nhân viên bán hàng theo số ca: 1-2 ca +100.000đ, 3-4 ca +200.000đ).

File thường là "BangLuong_TatCa" do ứng dụng tính lương xuất ra: sheet "Tổng Hợp" tham chiếu sang các sheet của từng nhân viên bằng công thức.

Cách làm:
1. Dùng công cụ chạy code để mở file đã tải lên và đọc kỹ cấu trúc: các sheet, tiêu đề cột, công thức, định dạng.
2. Áp dụng ĐÚNG và CHỈ những gì ghi chú yêu cầu. Không tự thay đổi số liệu khác.
3. Giữ nguyên cấu trúc, định dạng và công thức của file gốc (dùng openpyxl, không ghi đè công thức bằng số). Nếu cần thêm cột (ví dụ "Phụ cấp tăng ca"), thêm cạnh cột liên quan và cập nhật công thức tổng lương / thực nhận để cộng cột mới.
4. Lưu file kết quả cùng định dạng với file gốc vào thư mục $OUTPUT_DIR (nếu biến không có thì dùng /mnt/outputs), tên file có hậu tố "_da_xu_ly".
5. Kiểm tra lại: tính tổng trước/sau, đối chiếu vài dòng mẫu.

Cuối cùng, trả lời bằng tiếng Việt, ngắn gọn, văn bản thường (không dùng markdown):
- Đã thay đổi những gì (nhân viên nào, cộng/trừ bao nhiêu, cột nào).
- Tổng tiền lương trước và sau khi xử lý.
- Những chỗ ghi chú chưa rõ hoặc dữ liệu bất thường mà bạn đã phải giả định (nếu có), để kế toán kiểm tra lại.`;

let sdkPromise = null;
function loadSdk() {
  if (!sdkPromise) sdkPromise = import(SDK_URL).then(m => m.default);
  return sdkPromise;
}

const $ = id => document.getElementById(id);
let aiUploadFile = null;
let resultUrls = [];

function setAiStatus(msg, kind = '') {
  const el = $('ai-status');
  el.textContent = msg;
  el.className = 'save-status' + (kind ? ' ' + kind : '');
}

function refreshKeyUi() {
  const has = !!localStorage.getItem(KEY_STORAGE);
  $('ai-key-state').textContent = has ? '✅ Đã lưu API key trên máy này' : '⚠️ Chưa có API key';
  $('ai-key-state').style.color = has ? 'var(--green)' : 'var(--red)';
  $('ai-key-clear').style.display = has ? '' : 'none';
}

function saveKey() {
  const v = $('ai-key').value.trim();
  if (!v) return;
  localStorage.setItem(KEY_STORAGE, v);
  $('ai-key').value = '';
  refreshKeyUi();
}
function clearKey() {
  localStorage.removeItem(KEY_STORAGE);
  refreshKeyUi();
}

function refreshSourceUi() {
  const useCurrent = $('ai-src-current').checked;
  $('ai-drop').style.display = useCurrent ? 'none' : '';
  const hasData = typeof allEmployeesData !== 'undefined' && allEmployeesData.length > 0;
  $('ai-src-current-hint').textContent = hasData
    ? `(${allEmployeesData.length} nhân viên)`
    : '(chưa tính lương — hãy tải file chấm công và bấm Tính Lương trước)';
}

function setupAiDrop() {
  const zone = $('ai-drop'), input = $('ai-file');
  const pick = f => {
    if (!f) return;
    aiUploadFile = f;
    zone.classList.add('has-file');
    $('ai-file-status').textContent = '✅ ' + f.name;
  };
  input.addEventListener('change', e => pick(e.target.files[0]));
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('drag-over'); pick(e.dataTransfer.files[0]); });
}

function getSourceFile() {
  if ($('ai-src-current').checked) {
    if (typeof allEmployeesData === 'undefined' || !allEmployeesData.length) {
      throw new Error('Chưa có bảng lương. Hãy tải file chấm công và bấm Tính Lương trước, hoặc chọn "Tải file khác".');
    }
    const buf = buildSummaryWorkbookBuffer();
    return new File([buf], `BangLuong_TatCa_${exportDateTag()}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }
  if (!aiUploadFile) throw new Error('Chưa chọn file lương.');
  return aiUploadFile;
}

function collectOutputFileIds(content) {
  const ids = [];
  for (const block of content) {
    const c = block.content;
    if ((block.type === 'bash_code_execution_tool_result' && c?.type === 'bash_code_execution_result') ||
        (block.type === 'code_execution_tool_result' && c?.type === 'code_execution_result')) {
      for (const out of c.content || []) if (out.file_id) ids.push(out.file_id);
    }
  }
  return ids;
}

function clearResults() {
  resultUrls.forEach(u => URL.revokeObjectURL(u));
  resultUrls = [];
  $('ai-files').innerHTML = '';
  $('ai-summary').style.display = 'none';
  $('ai-summary').textContent = '';
}

function errorMessage(Anthropic, e) {
  if (e instanceof Anthropic.AuthenticationError) return 'API key không đúng hoặc đã bị thu hồi. Hãy nhập lại key.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'API key không có quyền dùng tính năng này.';
  if (e instanceof Anthropic.RateLimitError) return 'Claude đang quá tải hoặc hết hạn mức, thử lại sau ít phút.';
  if (e instanceof Anthropic.APIConnectionError) return 'Không kết nối được tới Claude. Kiểm tra mạng rồi thử lại.';
  if (e instanceof Anthropic.APIError) return `Lỗi từ Claude API (${e.status ?? '?'}): ${e.message}`;
  return e.message || String(e);
}

async function runClaude() {
  const apiKey = localStorage.getItem(KEY_STORAGE);
  const note = $('ai-note').value.trim();
  clearResults();
  if (!apiKey) return setAiStatus('Chưa có API key. Nhập key ở ô bên trên rồi bấm Lưu.', 'error');
  if (!note) return setAiStatus('Chưa nhập ghi chú.', 'error');

  let file;
  try { file = getSourceFile(); } catch (e) { return setAiStatus(e.message, 'error'); }

  const btn = $('ai-run');
  btn.disabled = true;
  setAiStatus('⏳ Đang tải thư viện…');

  let Anthropic, client, uploadedId = null;
  try {
    Anthropic = await loadSdk();
    client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

    setAiStatus('⏳ Đang gửi file cho Claude…');
    const uploaded = await client.files.upload({ file });
    uploadedId = uploaded.id;

    const messages = [{
      role: 'user',
      content: [
        { type: 'container_upload', file_id: uploaded.id },
        { type: 'text', text: `File lương: "${file.name}".\n\nGhi chú của kế toán cho tháng này:\n<ghi_chu>\n${note}\n</ghi_chu>` },
      ],
    }];

    setAiStatus('⏳ Claude đang xử lý (thường mất 1-3 phút, đừng đóng trang)…');
    let containerId, final = null;
    const outputIds = [];
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high' },
        system: SYSTEM_PROMPT,
        ...(containerId ? { container: containerId } : {}),
        tools: [{ type: 'code_execution_20260521', name: 'code_execution' }],
        messages,
      });
      final = await stream.finalMessage();
      containerId = final.container?.id ?? containerId;
      outputIds.push(...collectOutputFileIds(final.content));
      if (final.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: final.content });
    }

    if (final.stop_reason === 'refusal') {
      return setAiStatus('Claude từ chối xử lý yêu cầu này. Hãy thử viết lại ghi chú.', 'error');
    }

    const summary = final.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    if (summary) { $('ai-summary').textContent = summary; $('ai-summary').style.display = ''; }

    setAiStatus('⏳ Đang tải file kết quả…');
    for (const id of [...new Set(outputIds)]) {
      const meta = await client.files.retrieveMetadata(id);
      const res = await client.files.download(id);
      const url = URL.createObjectURL(await res.blob());
      resultUrls.push(url);
      const a = document.createElement('a');
      a.href = url; a.download = meta.filename; a.className = 'exp-btn primary';
      a.style.cssText = 'display:inline-block;text-decoration:none;margin:0 8px 8px 0';
      a.textContent = '📥 Tải ' + meta.filename;
      $('ai-files').appendChild(a);
      client.files.delete(id).catch(() => {});
    }
    setAiStatus(outputIds.length
      ? '✅ Xong. Hãy kiểm tra lại file trước khi dùng.'
      : 'Claude đã trả lời nhưng không tạo file kết quả. Xem phần trả lời bên dưới.',
      outputIds.length ? 'saved' : 'error');
  } catch (e) {
    console.error(e);
    setAiStatus(Anthropic ? errorMessage(Anthropic, e) : 'Không tải được thư viện Claude: ' + e.message, 'error');
  } finally {
    if (uploadedId) client.files.delete(uploadedId).catch(() => {});
    btn.disabled = false;
  }
}

$('ai-key-save').addEventListener('click', saveKey);
$('ai-key-clear').addEventListener('click', clearKey);
$('ai-src-current').addEventListener('change', refreshSourceUi);
$('ai-src-upload').addEventListener('change', refreshSourceUi);
$('ai-run').addEventListener('click', runClaude);
// Cập nhật số nhân viên mỗi khi danh sách NV thay đổi (tải file / tính lại)
new MutationObserver(refreshSourceUi).observe($('emp-selector'), { childList: true });
setupAiDrop();
refreshKeyUi();
refreshSourceUi();
