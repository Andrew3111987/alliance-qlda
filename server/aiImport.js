// Nhập số liệu thông minh bằng AI (Gemini / Claude + Bộ phân tích Excel/DOCX/Text nội bộ dự phòng)
const zlib = require('zlib');
const XLSX = require('xlsx');
const { q, tx } = require('./db');
const A = require('./analysis');

function ensureSettingsTable() {
  q.run('CREATE TABLE IF NOT EXISTS app_settings (k TEXT PRIMARY KEY, v TEXT)');
}

function getAiConfig() {
  const envClaude = (process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || '').trim();
  const envGemini = (process.env.GEMINI_API_KEY || '').trim();
  const envModel = (process.env.AI_MODEL || process.env.GEMINI_MODEL || process.env.CLAUDE_MODEL || '').trim();
  let dbKey = '';
  let dbProvider = '';
  let dbModel = '';
  try {
    ensureSettingsTable();
    dbKey = String(q.get("SELECT v FROM app_settings WHERE k='ai_api_key'")?.v || q.get("SELECT v FROM app_settings WHERE k='gemini_api_key'")?.v || '').trim();
    dbProvider = String(q.get("SELECT v FROM app_settings WHERE k='ai_provider'")?.v || '').trim();
    dbModel = String(q.get("SELECT v FROM app_settings WHERE k='ai_model'")?.v || '').trim();
  } catch {}

  if (dbKey) {
    const provider = dbProvider || (dbKey.startsWith('sk-ant-') ? 'claude' : 'gemini');
    const model = dbModel || envModel || (provider === 'claude' ? 'claude-sonnet-4-20250514' : 'gemini-3.5-flash');
    return { apiKey: dbKey, provider, model, source: 'db' };
  }
  if (envClaude) return { apiKey: envClaude, provider: 'claude', model: envModel || 'claude-sonnet-4-20250514', source: 'env' };
  if (envGemini) return { apiKey: envGemini, provider: 'gemini', model: envModel || 'gemini-3.5-flash', source: 'env' };
  return { apiKey: '', provider: 'none', model: '', source: 'none' };
}

function getGeminiKey() {
  return getAiConfig().apiKey;
}

function setAiKey(key, provider, model) {
  ensureSettingsTable();
  const clean = String(key || '').trim();
  const cleanModel = String(model || '').trim();
  if (!clean && key !== undefined && key !== null) {
    q.run("DELETE FROM app_settings WHERE k IN ('ai_api_key','ai_provider','ai_model','gemini_api_key')");
  } else {
    const existing = getAiConfig();
    const finalKey = clean || existing.apiKey;
    if (!finalKey) return;
    const detected =
      provider === 'claude' || provider === 'gemini'
        ? provider
        : finalKey.startsWith('sk-ant-')
        ? 'claude'
        : 'gemini';
    const finalModel =
      cleanModel ||
      (detected === 'claude' ? 'claude-sonnet-4-20250514' : 'gemini-3.5-flash');
    q.run(
      "INSERT INTO app_settings(k, v) VALUES ('ai_api_key', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
      finalKey
    );
    q.run(
      "INSERT INTO app_settings(k, v) VALUES ('ai_provider', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
      detected
    );
    q.run(
      "INSERT INTO app_settings(k, v) VALUES ('ai_model', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
      finalModel
    );
  }
}

function setGeminiKey(key) {
  setAiKey(key);
}

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v).trim().replace(/\s+/g, '');
  // Handle Vietnamese number formatting e.g. 1.250.000 or 1,250,000.5
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  const cleaned = s.replace(/,/g, '').replace(/[^\d.-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function isoDate(v, fallback) {
  if (!v) return fallback || null;
  if (typeof v === 'number' && v > 25000 && v < 80000) {
    // Excel serial date
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return `${y}-${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
  }
  return fallback || null;
}

function excelToTextTables(buffer, filename) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const parts = [];
  const rawSheets = [];
  for (const name of wb.SheetNames.slice(0, 12)) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    const nonEmpty = rows.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
    if (!nonEmpty.length) continue;
    rawSheets.push({ name, rows: nonEmpty });
    const slice = nonEmpty.slice(0, 180);
    const lines = slice.map((r) =>
      r
        .slice(0, 22)
        .map((c) => String(c ?? '').replace(/[\r\n\t]+/g, ' ').trim())
        .join(' | ')
    );
    parts.push(`=== FILE: ${filename} | SHEET: ${name} (${nonEmpty.length} dòng) ===\n${lines.join('\n')}`);
  }
  return { text: parts.join('\n\n'), rawSheets };
}

function getProjectContext(projectId) {
  const proj = q.get('SELECT id, code, name, start, finish, contract_value FROM projects WHERE id=?', projectId);
  const tasks = q.all(
    'SELECT wbs, name, trade, unit, qty, unit_price, start, finish FROM tasks WHERE project_id=? ORDER BY sort, id LIMIT 80',
    projectId
  );
  const mats = q.all(
    'SELECT boq, name, type, supplier, unit, qty, ordered, delivered FROM materials WHERE project_id=? ORDER BY id LIMIT 50',
    projectId
  );
  const subs = q.all(
    'SELECT code, kind, title, status FROM rfis WHERE project_id=? ORDER BY id LIMIT 40',
    projectId
  );
  return { proj, tasks, mats, subs };
}

function buildSystemPrompt(ctx, instruction) {
  const today = A.today();
  return `Bạn là Trợ lý Kỹ sư Quản lý Dự án Thi công Nội thất (AI Quantity Surveyor & Planner) của Công ty Alliance.
Hôm nay là ngày: ${today}.
Dự án hiện tại: ${ctx.proj?.code || ''} - ${ctx.proj?.name || ''} (Khởi công: ${ctx.proj?.start || today}, Kết thúc: ${ctx.proj?.finish || today}).

NHIỆM VỤ:
Đọc kỹ tất cả tài liệu đầu vào (file Excel/CSV, PDF, ảnh chụp bảng biểu, hoặc tin nhắn báo cáo) cùng yêu cầu người dùng.
1. Tự động trích xuất số liệu sạch, chuẩn hóa tên, đơn vị, ngày tháng (YYYY-MM-DD), số tiền (VNĐ - số nguyên, không dấu phẩy).
2. TỰ ĐỘNG TÍNH TOÁN & BỔ SUNG THÔNG TIN còn thiếu:
   - Nếu có Khối lượng & Đơn giá -> tính Thành tiền; nếu có Thành tiền & Khối lượng mà thiếu Đơn giá -> tự tính unit_price = Thành tiền / Khối lượng.
   - Nếu là báo cáo ngày có % hoàn thành -> ghi trường pct (0-100) hoặc tự tính khối lượng qty từ danh mục công tác hiện có.
   - Tự phân loại bộ môn chuẩn: "Trần vách", "Sơn bả", "Đá · Ốp lát", "Đồ gỗ", "Kính · Kim loại", "MEP", "Hoàn thiện".
   - Tự phát hiện điểm bất thường, chậm tiến độ, trễ giao hàng, thiếu đơn giá/ngày và liệt kê vào "warnings".
   - Ghi rõ từng bước tính toán đã thực hiện vào mảng "calculations".
   - Nếu dữ liệu khớp với công tác (WBS/tên) đã có trong dự án, giữ nguyên đúng mã WBS để hệ thống cập nhật thay vì tạo trùng.

DANH MỤC CÔNG TÁC HIỆN CÓ CỦA DỰ ÁN (để đối chiếu WBS/tên):
${ctx.tasks.map((t) => `- [${t.wbs || ''}] ${t.name} (${t.unit || ''}, KL:${t.qty}, ĐG:${t.unit_price})`).join('\n') || '(Chưa có công tác)'}

YÊU CẦU BỔ SUNG TỪ NGƯỜI DÙNG:
${instruction || 'Hãy trích xuất toàn bộ số liệu liên quan, tự động tính toán và bổ sung đầy đủ vào các phân hệ phù hợp của dự án.'}

CHỈ TRẢ VỀ DUY NHẤT 1 OBJECT JSON HỢP LỆ (không markdown, không giải thích ngoài JSON) theo đúng cấu trúc:
{
  "summary": "Tóm tắt ngắn gọn tiếng Việt kết quả đọc & tính toán",
  "calculations": ["Mô tả phép tính 1 AI đã thực hiện...", "Mô tả phép tính 2..."],
  "warnings": ["Cảnh báo chậm trễ / thiếu dữ liệu nếu có..."],
  "tasks": [
    { "wbs": "1.1", "name": "Tên hạng mục", "trade": "Đồ gỗ", "block": "Tháp A", "level": "Tầng 5", "unit": "m2", "qty": 100, "unit_price": 450000, "start": "${today}", "finish": "${today}", "pred": "", "category": "Fit-out" }
  ],
  "submittals": [
    { "kind": "shopdrawing|sample|mockup|rfi", "code": "SD-001", "title": "Tiêu đề hồ sơ", "trade": "Đồ gỗ", "area": "Tầng 5", "boq": "", "plan_date": "${today}", "due": "${today}", "status": "open|closed", "result": "A|B|C|", "descr": "" }
  ],
  "materials": [
    { "type": "factory|purchase", "boq": "BOQ-01", "name": "Tên vật tư / đồ gỗ", "trade": "Đồ gỗ", "area": "Tầng 5", "unit": "bộ", "qty": 10, "supplier": "NCC / Xưởng", "po": "PO-01", "need_date": "${today}", "ordered": 10, "produced": 5, "delivered": 0, "installed": 0, "fat": "|pass|fail", "note": "" }
  ],
  "reports": [
    { "date": "${today}", "wbs": "1.1", "task_name": "Tên công việc", "qty": 25, "pct": null, "man_day": 8, "man_night": 0, "issue": "" }
  ],
  "manpower": [
    { "date": "${today}", "team": "Tổ mộc Alliance", "trade": "Đồ gỗ", "party": "contractor|sub", "workers": 12, "night": 0, "ot_workers": 0, "ot_hours": 0, "note": "" }
  ],
  "defects": [
    { "code": "DEF-01", "title": "Mô tả ngắn lỗi", "cat": "A|B|C", "trade": "Hoàn thiện", "location": "Tầng 5", "due": "${today}", "status": "open", "descr": "" }
  ],
  "vos": [
    { "pmi": "PMI-01", "descr": "Nội dung phát sinh", "type": "V", "category": "Fit-out", "rough": 0, "submitted": 0, "qs_approved": 0, "client_approved": 0, "status": "N", "note": "" }
  ],
  "payments": [
    { "no": 1, "label": "Đợt 1", "period_to": "${today}", "claimed": 0, "approved": 0, "paid": 0, "status": "submitted", "note": "" }
  ]
}
Mảng nào không có dữ liệu thì để mảng rỗng [].`;
}

async function callGemini(apiKey, systemPrompt, textBundle, binaryFiles, modelName) {
  const parts = [{ text: systemPrompt }];
  if (textBundle.trim()) {
    parts.push({ text: `DỮ LIỆU ĐẦU VÀO:\n${textBundle.slice(0, 90000)}` });
  }
  for (const f of binaryFiles) {
    parts.push({
      inline_data: {
        mime_type: f.mimetype,
        data: f.buffer.toString('base64'),
      },
    });
  }

  const requested = modelName || 'gemini-3.5-flash';
  const candidates = requested === 'gemini-2.5-flash' ? [requested] : [requested, 'gemini-2.5-flash'];
  let lastErr = '';

  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 22000);
    let resp;
    try {
      resp = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });
    } finally {
      clearTimeout(timer);
    }

    if ([404, 429, 500, 503].includes(resp.status) && model !== candidates[candidates.length - 1]) {
      lastErr = await resp.text();
      continue;
    }
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API (${model}) lỗi (${resp.status}): ${errText.slice(0, 260)}`);
    }

    const json = await resp.json();
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    if (!raw) throw new Error('Gemini không trả về nội dung phân tích');
    const parsed = extractJsonObject(raw);
    parsed._usedModel = model;
    return parsed;
  }

  throw new Error(`Không tìm thấy model Gemini: ${lastErr.slice(0, 200)}`);
}

function extractJsonObject(raw) {
  const s = String(raw || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first >= 0 && last > first) {
    return JSON.parse(candidate.slice(first, last + 1));
  }
  return JSON.parse(candidate);
}

async function callClaude(apiKey, systemPrompt, textBundle, binaryFiles, modelName) {
  const content = [];
  for (const f of binaryFiles) {
    if (f.mimetype === 'application/pdf') {
      content.push({
        type: 'document',
        source: {
          type: 'base64',
          media_type: 'application/pdf',
          data: f.buffer.toString('base64'),
        },
      });
    } else if (f.mimetype.startsWith('image/')) {
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: f.mimetype,
          data: f.buffer.toString('base64'),
        },
      });
    }
  }
  content.push({
    type: 'text',
    text: textBundle.trim()
      ? `DỮ LIỆU ĐẦU VÀO:\n${textBundle.slice(0, 90000)}\n\nHãy trả về duy nhất 1 object JSON hợp lệ theo đúng schema đã yêu cầu.`
      : 'Hãy đọc kỹ tài liệu/hình ảnh đính kèm, trích xuất, tính toán và trả về duy nhất 1 object JSON hợp lệ theo đúng schema đã yêu cầu.',
  });

  const model = modelName || process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514';
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      temperature: 0.1,
      system: systemPrompt,
      messages: [{ role: 'user', content }],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Claude API lỗi (${resp.status}): ${errText.slice(0, 260)}`);
  }

  const json = await resp.json();
  const raw = (json?.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
  if (!raw) throw new Error('Claude AI không trả về nội dung phân tích');
  return extractJsonObject(raw);
}

// Bộ phân tích thông minh nội bộ (chạy ngay không cần API Key cho file Excel/CSV & văn bản báo cáo)
function fallbackSmartAnalyze(rawSheets, rawText, ctx) {
  const today = A.today();
  const result = {
    mode: 'local_smart',
    summary: '',
    calculations: [],
    warnings: [],
    tasks: [],
    submittals: [],
    materials: [],
    reports: [],
    manpower: [],
    defects: [],
    vos: [],
    payments: [],
  };

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .trim();

  // 1. Parse Excel/CSV sheets intelligently by header matching
  for (const sheet of rawSheets) {
    const rows = sheet.rows;
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(12, rows.length); i++) {
      const joined = rows[i].map(norm).join(' ');
      if (/(ten|hang muc|noi dung|description|item|vat tu|ho so|to doi|pmi)/.test(joined)) {
        hdrIdx = i;
        break;
      }
    }
    if (hdrIdx < 0) continue;

    const hdrs = rows[hdrIdx].map(norm);
    const findCol = (re) => hdrs.findIndex((h) => re.test(h));

    const cName = findCol(/(ten|hang muc|noi dung|cong viec|description|item name|vat tu|san pham|tieu de)/);
    const cWbs = findCol(/^(wbs|stt|ma|code|boq|id)/);
    const cUnit = findCol(/(dvt|don vi|unit)/);
    const cQty = findCol(/(khoi luong|so luong|kl|qty|quantity)/);
    const cPrice = findCol(/(don gia|unit price|price|gia)/);
    const cTotal = findCol(/(thanh tien|gia tri|amount|total|submitted|de xuat)/);
    const cStart = findCol(/(bat dau|start|ngay trinh|po date)/);
    const cEnd = findCol(/(ket thuc|finish|han|due|giao hang|eta|need)/);
    const cSupplier = findCol(/(ncc|nha cung cap|nha thau|ntp|supplier|vendor|xuong)/);
    const cTrade = findCol(/(bo mon|nhom|trade|category|hang muc chinh)/);
    const cDelivered = findCol(/(da giao|giao hang|delivered|thuc te)/);
    const cProduced = findCol(/(san xuat|produced|gia cong)/);
    const cWorkers = findCol(/(quan so|nhan luc|cong nhan|workers|so nguoi)/);
    const cIssue = findCol(/(ghi chu|note|vuong mac|issue|ly do|tinh trang)/);
    const cPmi = findCol(/(pmi|si|vo)/);

    const sheetNorm = norm(sheet.name);
    const isVO = /(vo|phat sinh|variation)/.test(sheetNorm) || cPmi >= 0;
    const isMaterial = /(don hang|order|giao hang|delivery|material|vat tu|procurement|production|nha may|nm|po)/.test(sheetNorm) || cSupplier >= 0 || cDelivered >= 0;
    const isManpower = /(nhan luc|manpower|cham cong|quan so)/.test(sheetNorm) || cWorkers >= 0;
    const isSubmittal = /(shop|mau|sample|submittal|trinh duyet|rfi|dmvl)/.test(sheetNorm);

    for (let r = hdrIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      const nameVal = cName >= 0 ? String(row[cName] || '').trim() : '';
      if (!nameVal || /^(tong|total|cong|vd:)/i.test(norm(nameVal))) continue;

      const qtyVal = cQty >= 0 ? num(row[cQty]) : 0;
      let priceVal = cPrice >= 0 ? num(row[cPrice]) : 0;
      const totalVal = cTotal >= 0 ? num(row[cTotal]) : 0;
      if (!priceVal && totalVal > 0 && qtyVal > 0) {
        priceVal = Math.round(totalVal / qtyVal);
      }

      if (isVO) {
        result.vos.push({
          pmi: cPmi >= 0 ? String(row[cPmi] || '').trim() : `VO-${result.vos.length + 1}`,
          descr: nameVal,
          type: 'V',
          category: cTrade >= 0 ? String(row[cTrade] || 'Fit-out').trim() : 'Fit-out',
          rough: totalVal || Math.round(qtyVal * priceVal),
          submitted: totalVal || Math.round(qtyVal * priceVal),
          qs_approved: 0,
          client_approved: 0,
          status: 'N',
          note: cIssue >= 0 ? String(row[cIssue] || '').trim() : '',
        });
      } else if (isManpower) {
        result.manpower.push({
          date: cStart >= 0 ? isoDate(row[cStart], today) : today,
          team: nameVal,
          trade: cTrade >= 0 ? String(row[cTrade] || 'Hoàn thiện').trim() : 'Hoàn thiện',
          party: 'contractor',
          workers: cWorkers >= 0 ? Math.round(num(row[cWorkers])) : Math.round(qtyVal),
          night: 0,
          ot_workers: 0,
          ot_hours: 0,
          note: cIssue >= 0 ? String(row[cIssue] || '').trim() : '',
        });
      } else if (isSubmittal) {
        result.submittals.push({
          kind: /(mau|sample|dmvl|vat lieu)/.test(sheetNorm + ' ' + norm(nameVal)) ? 'sample' : 'shopdrawing',
          code: cWbs >= 0 && row[cWbs] ? String(row[cWbs]).trim() : `SUB-${result.submittals.length + 1}`,
          title: nameVal,
          trade: cTrade >= 0 ? String(row[cTrade] || 'Hoàn thiện').trim() : 'Hoàn thiện',
          area: '',
          boq: '',
          plan_date: cStart >= 0 ? isoDate(row[cStart], today) : today,
          due: cEnd >= 0 ? isoDate(row[cEnd], today) : today,
          status: 'open',
          result: '',
          descr: cIssue >= 0 ? String(row[cIssue] || '').trim() : '',
        });
      } else if (isMaterial) {
        const deliv = cDelivered >= 0 ? num(row[cDelivered]) : 0;
        const prod = cProduced >= 0 ? num(row[cProduced]) : deliv;
        result.materials.push({
          type: /(xuong|nm|nha may|go|joinery|production)/.test(sheetNorm + ' ' + norm(nameVal)) ? 'factory' : 'purchase',
          boq: cWbs >= 0 ? String(row[cWbs] || '').trim() : '',
          name: nameVal,
          trade: cTrade >= 0 ? String(row[cTrade] || 'Đồ gỗ').trim() : 'Đồ gỗ',
          area: '',
          unit: cUnit >= 0 ? String(row[cUnit] || 'bộ').trim() : 'bộ',
          qty: qtyVal || deliv || 1,
          supplier: cSupplier >= 0 ? String(row[cSupplier] || 'Xưởng / NCC').trim() : 'Xưởng / NCC',
          po: '',
          need_date: cEnd >= 0 ? isoDate(row[cEnd], today) : today,
          ordered: qtyVal || 1,
          produced: prod,
          delivered: deliv,
          installed: 0,
          fat: '',
          note: cIssue >= 0 ? String(row[cIssue] || '').trim() : '',
        });
      } else {
        result.tasks.push({
          wbs: cWbs >= 0 && row[cWbs] ? String(row[cWbs]).trim() : `AI.${result.tasks.length + 1}`,
          name: nameVal,
          trade: cTrade >= 0 ? String(row[cTrade] || 'Hoàn thiện').trim() : 'Hoàn thiện',
          block: '',
          level: '',
          unit: cUnit >= 0 ? String(row[cUnit] || 'm2').trim() : 'm2',
          qty: qtyVal || 1,
          unit_price: priceVal,
          start: cStart >= 0 ? isoDate(row[cStart], ctx.proj?.start || today) : ctx.proj?.start || today,
          finish: cEnd >= 0 ? isoDate(row[cEnd], ctx.proj?.finish || today) : ctx.proj?.finish || today,
          pred: '',
          category: 'Fit-out',
        });
      }
    }
  }

  // 2. Parse pasted Zalo/text report lines
  if (rawText && rawText.trim()) {
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const mWorker = line.match(/(.+?)\s*[:\-]?\s*(\d+)\s*(người|nguoi|công nhân|cong nhan|thợ|tho)/i);
      if (mWorker) {
        result.manpower.push({
          date: today,
          team: mWorker[1].replace(/^[-•*]\s*/, '').trim().slice(0, 60) || 'Tổ thi công',
          trade: 'Hoàn thiện',
          party: 'contractor',
          workers: +mWorker[2],
          night: 0,
          ot_workers: 0,
          ot_hours: 0,
          note: line,
        });
      }
      const mDefect = line.match(/(lỗi|loi|hỏng|nứt|lệch|thiếu|defect|sửa lại)(.+)/i);
      if (mDefect && !mWorker) {
        result.defects.push({
          code: `AI-DEF-${result.defects.length + 1}`,
          title: line.replace(/^[-•*]\s*/, '').slice(0, 120),
          cat: /(an toàn|rơi|rò rỉ|nghiêm trọng|khẩn)/i.test(line) ? 'A' : 'B',
          trade: 'Hoàn thiện',
          location: 'Hiện trường',
          due: today,
          status: 'open',
          descr: line,
        });
      }
    }
  }

  // 3. Auto-calculations summary
  const totalTaskVal = result.tasks.reduce((a, t) => a + (t.qty || 0) * (t.unit_price || 0), 0);
  const totalVoVal = result.vos.reduce((a, v) => a + (v.submitted || v.rough || 0), 0);
  const totalWorkers = result.manpower.reduce((a, m) => a + (m.workers || 0) + (m.night || 0), 0);
  const lateMats = result.materials.filter((m) => m.need_date && m.need_date < today && (m.delivered || 0) < (m.qty || 0));

  if (result.tasks.length) {
    result.calculations.push(
      `Tự động tính giá trị BOQ cho ${result.tasks.length} hạng mục tiến độ: tổng ${(totalTaskVal / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu VNĐ.`
    );
  }
  if (result.materials.length) {
    const sumOrd = result.materials.reduce((a, m) => a + (m.qty || 0), 0);
    const sumDel = result.materials.reduce((a, m) => a + (m.delivered || 0), 0);
    const rate = sumOrd ? Math.round((sumDel / sumOrd) * 100) : 0;
    result.calculations.push(
      `Tổng hợp ${result.materials.length} đơn hàng vật tư/xưởng: tỷ lệ đã giao công trường đạt ${rate}% (${sumDel}/${sumOrd}).`
    );
  }
  if (result.vos.length) {
    result.calculations.push(
      `Tổng hợp ${result.vos.length} mục phát sinh (VO): tổng giá trị đề xuất ${(totalVoVal / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu VNĐ.`
    );
  }
  if (result.manpower.length) {
    result.calculations.push(`Tổng hợp quân số từ ${result.manpower.length} tổ đội: ${totalWorkers} nhân sự.`);
  }
  if (lateMats.length) {
    result.warnings.push(`Phát hiện ${lateMats.length} đơn hàng vật tư/xưởng đã quá hạn giao hàng nhưng chưa đủ số lượng!`);
  }

  const totalItems =
    result.tasks.length +
    result.submittals.length +
    result.materials.length +
    result.reports.length +
    result.manpower.length +
    result.defects.length +
    result.vos.length +
    result.payments.length;

  result.summary = totalItems
    ? `Chế độ Phân tích Thông minh Nội bộ đã bóc tách và tính toán ${totalItems} bản ghi dữ liệu sẵn sàng bổ sung vào dự án.`
    : 'Chưa nhận diện được bảng số liệu chuẩn ở chế độ nội bộ. Hãy gắn Gemini API Key (miễn phí tại aistudio.google.com) để AI đọc hiểu sâu PDF, ảnh chụp và file Excel tự do!';

  if (!getGeminiKey()) {
    result.warnings.push(
      'Đang chạy chế độ Phân tích Nội bộ (chưa cấu hình Gemini API Key). Nhập Gemini API Key miễn phí để AI đọc được PDF, ảnh chụp bảng biểu và văn bản Zalo phức tạp.'
    );
  }

  return result;
}

async function analyzeWithAi(projectId, files, rawText, instruction) {
  const ctx = getProjectContext(projectId);
  const cfg = getAiConfig();

  const textParts = [];
  const rawSheets = [];
  const binaryFiles = [];

  if (rawText && rawText.trim()) {
    textParts.push(`=== VĂN BẢN / TIN NHẮN NGƯỜI DÙNG DÁN ===\n${rawText.trim()}`);
  }

  for (const f of files || []) {
    const ext = (f.originalname.split('.').pop() || '').toLowerCase();
    if (['xlsx', 'xlsm', 'xls', 'csv'].includes(ext)) {
      const parsed = excelToTextTables(f.buffer, f.originalname);
      if (parsed.text) textParts.push(parsed.text);
      rawSheets.push(...parsed.rawSheets);
    } else if (['txt', 'md', 'json'].includes(ext)) {
      textParts.push(`=== FILE: ${f.originalname} ===\n${f.buffer.toString('utf8').slice(0, 30000)}`);
    } else if (['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      const mimeMap = {
        pdf: 'application/pdf',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
      };
      binaryFiles.push({
        originalname: f.originalname,
        mimetype: f.mimetype || mimeMap[ext] || 'application/octet-stream',
        buffer: f.buffer,
      });
    }
  }

  if (cfg.apiKey) {
    const prompt = buildSystemPrompt(ctx, instruction);
    const aiRes =
      cfg.provider === 'claude'
        ? await callClaude(cfg.apiKey, prompt, textParts.join('\n\n'), binaryFiles, cfg.model)
        : await callGemini(cfg.apiKey, prompt, textParts.join('\n\n'), binaryFiles, cfg.model);
    return {
      mode: cfg.provider,
      model: aiRes._usedModel || cfg.model,
      summary: aiRes.summary || `${cfg.provider === 'claude' ? 'Claude AI' : 'Gemini AI'} đã hoàn tất phân tích & tính toán dữ liệu.`,
      calculations: Array.isArray(aiRes.calculations) ? aiRes.calculations : [],
      warnings: Array.isArray(aiRes.warnings) ? aiRes.warnings : [],
      tasks: Array.isArray(aiRes.tasks) ? aiRes.tasks : [],
      submittals: Array.isArray(aiRes.submittals) ? aiRes.submittals : [],
      materials: Array.isArray(aiRes.materials) ? aiRes.materials : [],
      reports: Array.isArray(aiRes.reports) ? aiRes.reports : [],
      manpower: Array.isArray(aiRes.manpower) ? aiRes.manpower : [],
      defects: Array.isArray(aiRes.defects) ? aiRes.defects : [],
      vos: Array.isArray(aiRes.vos) ? aiRes.vos : [],
      payments: Array.isArray(aiRes.payments) ? aiRes.payments : [],
    };
  }

  if (binaryFiles.length && !rawSheets.length && !rawText?.trim()) {
    throw new Error(
      'Để AI đọc trực tiếp file PDF hoặc Ảnh chụp bảng biểu, vui lòng bấm "🔑 Cấu hình AI API Key" để nhập API Key của Claude (sk-ant-...) hoặc Gemini (AIza...)!'
    );
  }

  return fallbackSmartAnalyze(rawSheets, rawText, ctx);
}

// Bổ sung số liệu đã kiểm duyệt vào dự án (Upsert an toàn trong 1 transaction)
function applyAiData(projectId, user, payload) {
  const today = A.today();
  const proj = q.get('SELECT start, finish FROM projects WHERE id=?', projectId);
  const stats = {
    tasks: { insert: 0, update: 0 },
    submittals: { insert: 0, update: 0 },
    materials: { insert: 0, update: 0 },
    reports: { insert: 0, update: 0 },
    manpower: { insert: 0, update: 0 },
    defects: { insert: 0, update: 0 },
    vos: { insert: 0, update: 0 },
    payments: { insert: 0, update: 0 },
  };

  tx(() => {
    // 1. Tasks (Tiến độ & BOQ)
    let sortMax = q.get('SELECT COALESCE(MAX(sort),0) m FROM tasks WHERE project_id=?', projectId)?.m || 0;
    for (const t of payload.tasks || []) {
      if (!t.name) continue;
      const wbs = String(t.wbs || '').trim();
      const qty = num(t.qty);
      const unitPrice = num(t.unit_price);
      const weight = qty > 0 && unitPrice > 0 ? Math.max(1, Math.round((qty * unitPrice) / 1e6)) : 1;
      const start = isoDate(t.start, proj?.start || today);
      const finish = isoDate(t.finish, proj?.finish || today);

      const ex = wbs
        ? q.get('SELECT id FROM tasks WHERE project_id=? AND wbs=?', projectId, wbs)
        : q.get('SELECT id FROM tasks WHERE project_id=? AND lower(name)=lower(?)', projectId, String(t.name).trim());

      if (ex) {
        q.run(
          'UPDATE tasks SET name=?, trade=COALESCE(NULLIF(?,\'\'),trade), block=COALESCE(NULLIF(?,\'\'),block), level=COALESCE(NULLIF(?,\'\'),level), unit=COALESCE(NULLIF(?,\'\'),unit), qty=CASE WHEN ?>0 THEN ? ELSE qty END, unit_price=CASE WHEN ?>0 THEN ? ELSE unit_price END, start=COALESCE(?,start), finish=COALESCE(?,finish), weight=?, category=COALESCE(NULLIF(?,\'\'),category) WHERE id=?',
          String(t.name).trim(),
          t.trade || '',
          t.block || '',
          t.level || '',
          t.unit || '',
          qty,
          qty,
          unitPrice,
          unitPrice,
          start,
          finish,
          weight,
          t.category || '',
          ex.id
        );
        stats.tasks.update++;
      } else {
        sortMax += 10;
        q.run(
          'INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, unit_price, start, finish, pred, weight, sort, category) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          projectId,
          wbs || `AI.${sortMax / 10}`,
          String(t.name).trim(),
          t.trade || 'Hoàn thiện',
          t.block || '',
          t.level || '',
          t.unit || '',
          qty,
          unitPrice,
          start,
          finish,
          t.pred || '',
          weight,
          sortMax,
          t.category || 'Fit-out'
        );
        stats.tasks.insert++;
      }
    }

    // 2. Submittals (Shopdrawing / Mẫu / Mockup / RFI)
    for (const s of payload.submittals || []) {
      if (!s.title) continue;
      const code = String(s.code || '').trim();
      const kind = ['shopdrawing', 'sample', 'mockup', 'rfi'].includes(s.kind) ? s.kind : 'shopdrawing';
      const resVal = String(s.result || '').trim().toUpperCase();
      const stVal = (s.status === 'closed' || s.status === 'answered' || ['A', 'B', 'C'].includes(resVal)) ? 'answered' : 'open';
      const ex = code
        ? q.get('SELECT id FROM rfis WHERE project_id=? AND code=?', projectId, code)
        : q.get('SELECT id FROM rfis WHERE project_id=? AND kind=? AND lower(title)=lower(?)', projectId, kind, String(s.title).trim());
      if (ex) {
        q.run(
          'UPDATE rfis SET title=?, trade=COALESCE(NULLIF(?,\'\'),trade), area=COALESCE(NULLIF(?,\'\'),area), plan_date=COALESCE(?,plan_date), due=COALESCE(?,due), status=?, result=COALESCE(NULLIF(?,\'\'),result), descr=COALESCE(NULLIF(?,\'\'),descr) WHERE id=?',
          String(s.title).trim(),
          s.trade || '',
          s.area || '',
          isoDate(s.plan_date, null),
          isoDate(s.due, null),
          stVal,
          resVal,
          s.descr || '',
          ex.id
        );
        stats.submittals.update++;
      } else {
        q.run(
          'INSERT INTO rfis(project_id, kind, code, title, trade, area, boq, plan_date, due, status, result, descr, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
          projectId,
          kind,
          code || `${kind === 'sample' ? 'SMP' : 'SD'}-AI-${Date.now().toString().slice(-3)}`,
          String(s.title).trim(),
          s.trade || 'Hoàn thiện',
          s.area || '',
          s.boq || '',
          isoDate(s.plan_date, today),
          isoDate(s.due, today),
          stVal,
          resVal,
          s.descr || '',
          user.id
        );
        stats.submittals.insert++;
      }
    }

    // 3. Materials / Factory Orders
    for (const m of payload.materials || []) {
      if (!m.name) continue;
      const type = m.type === 'factory' ? 'factory' : 'purchase';
      const boq = String(m.boq || '').trim();
      const ex = boq
        ? q.get('SELECT id FROM materials WHERE project_id=? AND boq=? AND lower(name)=lower(?)', projectId, boq, String(m.name).trim())
        : q.get('SELECT id FROM materials WHERE project_id=? AND lower(name)=lower(?)', projectId, String(m.name).trim());
      const qty = num(m.qty);
      const ord = num(m.ordered) || qty;
      const prod = num(m.produced);
      const del = num(m.delivered);
      const inst = num(m.installed);

      if (ex) {
        q.run(
          'UPDATE materials SET qty=CASE WHEN ?>0 THEN ? ELSE qty END, ordered=CASE WHEN ?>0 THEN ? ELSE ordered END, produced=CASE WHEN ?>0 THEN ? ELSE produced END, delivered=CASE WHEN ?>0 THEN ? ELSE delivered END, installed=CASE WHEN ?>0 THEN ? ELSE installed END, supplier=COALESCE(NULLIF(?,\'\'),supplier), po=COALESCE(NULLIF(?,\'\'),po), need_date=COALESCE(?,need_date), note=COALESCE(NULLIF(?,\'\'),note) WHERE id=?',
          qty, qty, ord, ord, prod, prod, del, del, inst, inst,
          m.supplier || '',
          m.po || '',
          isoDate(m.need_date, null),
          m.note || '',
          ex.id
        );
        stats.materials.update++;
      } else {
        q.run(
          'INSERT INTO materials(project_id, type, boq, name, trade, area, unit, qty, supplier, po, need_date, ordered, produced, delivered, installed, fat, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          projectId,
          type,
          boq,
          String(m.name).trim(),
          m.trade || 'Đồ gỗ',
          m.area || '',
          m.unit || 'bộ',
          qty || 1,
          m.supplier || '',
          m.po || '',
          isoDate(m.need_date, today),
          ord,
          prod,
          del,
          inst,
          m.fat || '',
          m.note || ''
        );
        stats.materials.insert++;
      }
    }

    // 4. Daily Reports (Tự khớp task theo WBS/tên & tự tính qty từ pct nếu có)
    for (const r of payload.reports || []) {
      const date = isoDate(r.date, today);
      let task = r.wbs
        ? q.get('SELECT id, qty FROM tasks WHERE project_id=? AND wbs=?', projectId, String(r.wbs).trim())
        : null;
      if (!task && r.task_name) {
        task = q.get(
          'SELECT id, qty FROM tasks WHERE project_id=? AND lower(name) LIKE lower(?) LIMIT 1',
          projectId,
          `%${String(r.task_name).trim().slice(0, 30)}%`
        );
      }
      if (!task) continue;
      let qty = num(r.qty);
      if (!qty && r.pct !== null && r.pct !== undefined && task.qty > 0) {
        const doneBefore =
          q.get('SELECT COALESCE(SUM(qty),0) s FROM reports WHERE project_id=? AND task_id=? AND date<>?', projectId, task.id, date)?.s || 0;
        const target = (Math.min(100, Math.max(0, num(r.pct))) / 100) * task.qty;
        qty = Math.max(0, Number((target - doneBefore).toFixed(2)));
      }
      const ex = q.get('SELECT id FROM reports WHERE project_id=? AND task_id=? AND date=?', projectId, task.id, date);
      if (ex) {
        q.run('UPDATE reports SET qty=?, man_day=?, man_night=?, issue=? WHERE id=?', qty, Math.round(num(r.man_day)), Math.round(num(r.man_night)), r.issue || '', ex.id);
        stats.reports.update++;
      } else {
        q.run(
          'INSERT INTO reports(project_id, task_id, date, qty, man_day, man_night, issue, user_id) VALUES (?,?,?,?,?,?,?,?)',
          projectId,
          task.id,
          date,
          qty,
          Math.round(num(r.man_day)),
          Math.round(num(r.man_night)),
          r.issue || '',
          user.id
        );
        stats.reports.insert++;
      }
    }

    // 5. Manpower
    for (const mp of payload.manpower || []) {
      if (!mp.team) continue;
      const date = isoDate(mp.date, today);
      const ex = q.get('SELECT id FROM manpower WHERE project_id=? AND date=? AND lower(team)=lower(?)', projectId, date, String(mp.team).trim());
      if (ex) {
        q.run('UPDATE manpower SET workers=?, night=?, ot_workers=?, ot_hours=?, note=? WHERE id=?', Math.round(num(mp.workers)), Math.round(num(mp.night)), Math.round(num(mp.ot_workers)), num(mp.ot_hours), mp.note || '', ex.id);
        stats.manpower.update++;
      } else {
        q.run(
          'INSERT INTO manpower(project_id, date, team, trade, party, workers, night, ot_workers, ot_hours, note, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          projectId,
          date,
          String(mp.team).trim(),
          mp.trade || 'Hoàn thiện',
          mp.party === 'sub' ? 'sub' : 'contractor',
          Math.round(num(mp.workers)),
          Math.round(num(mp.night)),
          Math.round(num(mp.ot_workers)),
          num(mp.ot_hours),
          mp.note || '',
          user.id
        );
        stats.manpower.insert++;
      }
    }

    // 6. Defects / Punch List
    for (const d of payload.defects || []) {
      if (!d.title) continue;
      const code = String(d.code || '').trim() || `AI-PL-${Date.now().toString().slice(-4)}`;
      const ex = q.get('SELECT id FROM defects WHERE project_id=? AND code=?', projectId, code);
      if (ex) {
        q.run('UPDATE defects SET title=?, cat=?, trade=?, location=?, descr=? WHERE id=?', String(d.title).trim(), ['A', 'B', 'C'].includes(d.cat) ? d.cat : 'B', d.trade || 'Hoàn thiện', d.location || '', d.descr || '', ex.id);
        stats.defects.update++;
      } else {
        q.run(
          'INSERT INTO defects(project_id, code, title, descr, cat, trade, location, status, raised_party, due, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          projectId,
          code,
          String(d.title).trim(),
          d.descr || '',
          ['A', 'B', 'C'].includes(d.cat) ? d.cat : 'B',
          d.trade || 'Hoàn thiện',
          d.location || '',
          'open',
          user.party || 'contractor',
          isoDate(d.due, today),
          user.id
        );
        stats.defects.insert++;
      }
    }

    // 7. VOs (Phát sinh)
    for (const v of payload.vos || []) {
      if (!v.descr) continue;
      const pmi = String(v.pmi || '').trim();
      const ex = pmi
        ? q.get('SELECT id FROM vos WHERE project_id=? AND pmi=?', projectId, pmi)
        : null;
      if (ex) {
        q.run('UPDATE vos SET descr=?, rough=?, submitted=?, qs_approved=?, client_approved=?, note=? WHERE id=?', String(v.descr).trim(), num(v.rough), num(v.submitted), num(v.qs_approved), num(v.client_approved), v.note || '', ex.id);
        stats.vos.update++;
      } else {
        q.run(
          'INSERT INTO vos(project_id, pmi, descr, type, category, rough, submitted, qs_approved, client_approved, status, note, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,999)',
          projectId,
          pmi,
          String(v.descr).trim(),
          v.type || 'V',
          v.category || 'Fit-out',
          num(v.rough),
          num(v.submitted),
          num(v.qs_approved),
          num(v.client_approved),
          v.status || 'N',
          v.note || ''
        );
        stats.vos.insert++;
      }
    }

    // 8. Payments (IPC)
    for (const pay of payload.payments || []) {
      const no = Math.round(num(pay.no));
      if (!no) continue;
      const ex = q.get('SELECT id FROM payments WHERE project_id=? AND no=?', projectId, no);
      if (ex) {
        q.run('UPDATE payments SET label=COALESCE(NULLIF(?,\'\'),label), period_to=COALESCE(?,period_to), claimed=?, approved=?, paid=?, status=?, note=? WHERE id=?', pay.label || '', isoDate(pay.period_to, null), num(pay.claimed), num(pay.approved), num(pay.paid), pay.status || 'submitted', pay.note || '', ex.id);
        stats.payments.update++;
      } else {
        q.run(
          'INSERT INTO payments(project_id, no, label, period_to, claimed, approved, paid, status, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
          projectId,
          no,
          pay.label || `Đợt ${no}`,
          isoDate(pay.period_to, today),
          num(pay.claimed),
          num(pay.approved),
          num(pay.paid),
          pay.status || 'submitted',
          pay.note || '',
          user.id
        );
        stats.payments.insert++;
      }
    }
  });

  return { ok: true, stats };
}

// ---------- Đọc file Word (.docx) thuần Node (không cần cài thư viện ngoài) ----------
function extractDocxText(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) return '';
  const xmlParts = [];
  let off = 0;
  // Quét Central Directory (EOCD) để đọc chính xác ngay cả khi local header có data descriptor
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const cdSize = buf.readUInt32LE(eocd + 12);
    const cdOff = buf.readUInt32LE(eocd + 16);
    off = cdOff;
    const end = Math.min(buf.length, cdOff + cdSize);
    while (off + 46 <= end && buf.readUInt32LE(off) === 0x02014b50) {
      const compMethod = buf.readUInt16LE(off + 10);
      const compSize = buf.readUInt32LE(off + 20);
      const nameLen = buf.readUInt16LE(off + 28);
      const extraLen = buf.readUInt16LE(off + 30);
      const commentLen = buf.readUInt16LE(off + 32);
      const localOff = buf.readUInt32LE(off + 42);
      const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
      off += 46 + nameLen + extraLen + commentLen;
      if (!/^word\/(document|header\d*)\.xml$/i.test(name)) continue;
      if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) continue;
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = buf.slice(dataStart, dataStart + compSize);
      try {
        const rawXml = compMethod === 0 ? slice : compMethod === 8 ? zlib.inflateRawSync(slice) : null;
        if (rawXml) xmlParts.push(rawXml.toString('utf8'));
      } catch {}
    }
  }
  if (!xmlParts.length) return '';
  return xmlParts
    .map((xml) =>
      xml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<\/w:tc>/g, ' | ')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<w:tab[^>]*\/>/g, '\t')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    )
    .join('\n\n');
}

function parseVnDateText(s) {
  if (!s) return null;
  const m1 = String(s).match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m1) return isoDate(m1[0], null);
  const m2 = String(s).match(/ng[aà]y\s*(\d{1,2})\s*th[aá]ng\s*(\d{1,2})\s*n[aă]m\s*(\d{4})/i);
  if (m2) return `${m2[3]}-${String(+m2[2]).padStart(2, '0')}-${String(+m2[1]).padStart(2, '0')}`;
  return null;
}

function parseMoneyFromClause(raw, unitHint = '') {
  const s = String(raw || '').trim();
  if (!s) return 0;
  let val = num(s);
  if (!val) return 0;
  const u = (unitHint || s).toLowerCase();
  if (/t[yỷ]/.test(u) && val < 1e6) val = Math.round(val * 1e9);
  else if (/tri[eệ]u/.test(u) && val < 1e6) val = Math.round(val * 1e6);
  return Math.round(val);
}

function fallbackParseContract(text) {
  const t = String(text || '');
  const cleanLine = (v) => String(v || '').replace(/^[:\-–\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const firstMatch = (re) => {
    const m = t.match(re);
    return m ? cleanLine(m[1]) : '';
  };

  let code =
    firstMatch(/\b(DA\d{4,7}[A-Z0-9-]*)\b/i) ||
    firstMatch(/(?:m[aã]\s*d[uự]\s*[aá]n|project\s*code)\s*[:\-]?\s*([A-Z0-9._\/-]{3,32})/i) ||
    firstMatch(/(?:h[oợ]p\s*[dđ][oồ]ng\s*s[oố]|s[oố]\s*h[oợ]p\s*[dđ][oồ]ng|contract\s*no\.?)\s*[:\-]?\s*([A-Z0-9._\/-]{3,36})/i);
  if (code) code = code.replace(/[.,;]+$/, '');

  const name =
    firstMatch(/(?:t[eê]n\s*d[uự]\s*[aá]n|d[uự]\s*[aá]n|c[oô]ng\s*tr[iì]nh|project(?:\s*name)?)\s*[:\-]\s*([^\n\r]{4,180})/i);
  const pkg =
    firstMatch(/(?:g[oó]i\s*th[aầ]u|h[aạ]ng\s*m[uụ]c\s*thi\s*c[oô]ng|ph[aạ]m\s*vi\s*h[oợ]p\s*[dđ][oồ]ng|package)\s*[:\-]\s*([^\n\r]{4,180})/i);
  const client =
    firstMatch(/(?:ch[uủ]\s*[dđ][aầ]u\s*t[uư]|b[eê]n\s*(?:a|giao\s*th[aầ]u)|employer|client)\s*[:\-]?\s*(?:b[eê]n\s*giao\s*th[aầ]u\s*[:\-]?\s*)?([^\n\r]{4,160})/i);
  const location =
    firstMatch(/(?:[dđ][iị]a\s*[dđ]i[eể]m(?:\s*(?:thi\s*c[oô]ng|c[oô]ng\s*tr[iì]nh|d[uự]\s*[aá]n))?|location|site\s*address)\s*[:\-]\s*([^\n\r]{4,160})/i);

  const startStr = firstMatch(/(?:ng[aà]y\s*kh[oở]i\s*c[oô]ng|ng[aà]y\s*b[aắ]t\s*[dđ][aầ]u|commencement\s*date)\s*[:\-]?\s*([^\n\r]{6,50})/i);
  const finishStr = firstMatch(/(?:ng[aà]y\s*ho[aà]n\s*th[aà]nh|ng[aà]y\s*b[aà]n\s*giao|completion\s*date)\s*[:\-]?\s*([^\n\r]{6,50})/i);
  const durM = t.match(/(?:th[oờ]i\s*gian\s*(?:thi\s*c[oô]ng|th[uự]c\s*hi[eệ]n)|duration|ti[eế]n\s*[dđ][oộ])\s*[:\-]?\s*(\d{1,4})\s*(ng[aà]y|th[aá]ng|days?|months?)/i);

  let start = parseVnDateText(startStr);
  let finish = parseVnDateText(finishStr);
  if (start && !finish && durM) {
    const dVal = +durM[1];
    const days = /th[aá]ng|month/i.test(durM[2]) ? dVal * 30 : dVal;
    finish = A.n2d(A.d2n(start) + Math.max(1, days));
  }

  // Giá trị trước VAT & gồm VAT
  let valNoVat = 0;
  let valVat = 0;
  const mNoVat = t.match(/(?:tr[uư][oớ]c\s*(?:thu[eế]\s*)?vat|ch[uư]a\s*(?:bao\s*g[oồ]m\s*)?vat|excl(?:uding)?\.?\s*vat)[^\d]{0,40}([\d.,]+)\s*(t[yỷ]|tri[eệ]u|vn[dđ]|[dđ][oồ]ng)?/i)
    || t.match(/([\d.,]+)\s*(t[yỷ]|tri[eệ]u|vn[dđ]|[dđ][oồ]ng)?[^\n\r]{0,30}(?:ch[uư]a\s*(?:bao\s*g[oồ]m\s*)?vat|tr[uư][oớ]c\s*vat)/i);
  if (mNoVat) valNoVat = parseMoneyFromClause(mNoVat[1], mNoVat[2]);

  const mVat = t.match(/(?:[dđ][aã]\s*(?:bao\s*)?g[oồ]m\s*(?:thu[eế]\s*)?vat|sau\s*(?:thu[eế]\s*)?vat|g[oồ]m\s*vat|incl(?:uding)?\.?\s*vat)[^\d]{0,40}([\d.,]+)\s*(t[yỷ]|tri[eệ]u|vn[dđ]|[dđ][oồ]ng)?/i)
    || t.match(/([\d.,]+)\s*(t[yỷ]|tri[eệ]u|vn[dđ]|[dđ][oồ]ng)?[^\n\r]{0,30}(?:[dđ][aã]\s*bao\s*g[oồ]m\s*vat|g[oồ]m\s*vat)/i);
  if (mVat) valVat = parseMoneyFromClause(mVat[1], mVat[2]);

  if (!valNoVat && !valVat) {
    const mGen = t.match(/(?:gi[aá]\s*tr[iị]\s*h[oợ]p\s*[dđ][oồ]ng|t[oổ]ng\s*gi[aá]\s*tr[iị]|contract\s*(?:price|sum|value))[^\d]{0,50}([\d.,]+)\s*(t[yỷ]|tri[eệ]u|vn[dđ]|[dđ][oồ]ng)?/i);
    if (mGen) valNoVat = parseMoneyFromClause(mGen[1], mGen[2]);
  }
  const vatRateM = t.match(/vat\s*(\d{1,2})\s*%/i) || t.match(/thu[eế]\s*(?:gtgt|vat)[^\d]{0,15}(\d{1,2})\s*%/i);
  const vatRate = vatRateM ? +vatRateM[1] / 100 : 0.08;
  const calcs = [];
  if (valNoVat && !valVat) {
    valVat = Math.round(valNoVat * (1 + vatRate));
    calcs.push(`Tự tính Giá trị HĐ gồm VAT (${Math.round(vatRate * 100)}%): ${valVat.toLocaleString('vi-VN')} đ`);
  } else if (valVat && !valNoVat) {
    valNoVat = Math.round(valVat / (1 + vatRate));
    calcs.push(`Tự tính Giá trị HĐ trước VAT (${Math.round(vatRate * 100)}%): ${valNoVat.toLocaleString('vi-VN')} đ`);
  }

  const advM = t.match(/(?:t[aạ]m\s*[uứ]ng|advance\s*payment)[^\d]{0,35}(\d+(?:[.,]\d+)?)\s*%/i);
  const retM = t.match(/(?:gi[uữ]\s*l[aạ]i|b[aả]o\s*h[aà]nh|retention)[^\d]{0,35}(\d+(?:[.,]\d+)?)\s*%/i);
  const payM = t.match(/(?:thanh\s*to[aá]n\s*trong\s*v[oò]ng|th[oờ]i\s*h[aạ]n\s*thanh\s*to[aá]n|within)\s*(\d{1,3})\s*(?:ng[aà]y|days?)/i);

  const levelMatches = [...new Set((t.match(/\b(?:L\d{1,2}|T[aầ]ng\s*\d{1,2}|B\d)\b/gi) || []).map((x) => x.replace(/\s+/g, ' ').trim()))].slice(0, 12);
  const blockRaw = (t.match(/(?:Th[aá]p\s*[A-Z0-9]+|Khu\s*(?:Public|Lobby|Villa|Podium|Spa|Nhà hàng|Ballroom|Bếp|Khách sạn)|Zone\s*\d+)/gi) || []).map((x) => x.trim());
  const blockSeen = new Set();
  const blockMatches = blockRaw.filter((x) => { const k = x.toLowerCase(); if (blockSeen.has(k)) return false; blockSeen.add(k); return true; }).slice(0, 10);

  return {
    mode: 'local_contract',
    summary: 'Đã đọc & trích xuất thông tin hợp đồng bằng bộ phân tích nội bộ (gắn Gemini/Claude AI Key để đọc chính xác hơn cả PDF scan & ảnh chụp).',
    calculations: calcs,
    warnings: !name && !valNoVat ? ['Không đọc được nhiều văn bản — nếu file là PDF scan/ảnh chụp, hãy cấu hình Gemini hoặc Claude API Key trong mục ✦ Nhập số liệu AI.'] : [],
    project: {
      code,
      name,
      package: pkg,
      client,
      location,
      start: start || '',
      finish: finish || '',
      contract_value: valNoVat || '',
      contract_vat: valVat || '',
      budget: '',
      advance_pct: advM ? parseFloat(advM[1].replace(',', '.')) : '',
      retention_pct: retM ? parseFloat(retM[1].replace(',', '.')) : '',
      pay_days: payM ? +payM[1] : '',
      blocks: blockMatches.join(', '),
      levels: levelMatches.join(', '),
      sow: [pkg, durM ? `Thời gian thi công: ${durM[1]} ${durM[2]}` : ''].filter(Boolean).join(' · '),
    },
  };
}

async function parseContractInfo(files = [], rawText = '') {
  const cfg = getAiConfig();
  const textParts = [];
  const binaryFiles = [];

  if (rawText && String(rawText).trim()) {
    textParts.push(`=== VĂN BẢN HỢP ĐỒNG DÁN TRỰC TIẾP ===\n${String(rawText).trim()}`);
  }

  for (const f of files || []) {
    const ext = String(f.originalname || '').toLowerCase();
    if (/\.(xlsx|xlsm|xls|csv)$/i.test(ext)) {
      const { text } = excelToTextTables(f.buffer, f.originalname);
      if (text) textParts.push(text);
    } else if (/\.docx$/i.test(ext)) {
      const txt = extractDocxText(f.buffer);
      if (txt) textParts.push(`=== FILE WORD: ${f.originalname} ===\n${txt}`);
    } else if (/\.(txt|md|json)$/i.test(ext)) {
      textParts.push(`=== FILE: ${f.originalname} ===\n${f.buffer.toString('utf8')}`);
    } else if (/\.pdf$/i.test(ext) || /\.(png|jpe?g|webp|gif)$/i.test(ext)) {
      const mime = /\.pdf$/i.test(ext)
        ? 'application/pdf'
        : /\.png$/i.test(ext)
        ? 'image/png'
        : /\.webp$/i.test(ext)
        ? 'image/webp'
        : 'image/jpeg';
      binaryFiles.push({ originalname: f.originalname, mimetype: mime, buffer: f.buffer });
    }
  }

  const textBundle = textParts.join('\n\n');
  if (!textBundle.trim() && !binaryFiles.length) {
    throw new Error('Vui lòng chọn file Hợp đồng (PDF, Word .docx, Excel, Ảnh chụp) hoặc dán nội dung hợp đồng!');
  }

  const today = A.today();
  const contractPrompt = `Bạn là Chuyên viên Hợp đồng & Quản lý Dự án Thi công Nội thất (Contract Administrator / QS) của Công ty Alliance.
Hôm nay là: ${today}.

NHIỆM VỤ:
Đọc kỹ tài liệu Hợp đồng / Thư trúng thầu (LOA) / Phụ lục hợp đồng đầu vào và trích xuất CHÍNH XÁC toàn bộ thông tin dự án để tự động điền vào biểu mẫu tạo dự án mới.

QUY TẮC TRÍCH XUẤT & TÍNH TOÁN:
1. Số tiền (contract_value, contract_vat, budget) PHẢI là số nguyên VNĐ (VD: 35000000000 cho 35 tỷ đồng). Nếu hợp đồng chỉ ghi giá trước VAT hoặc chỉ ghi giá sau VAT, hãy tự tính giá còn lại theo thuế suất VAT ghi trong hợp đồng (mặc định 8% hoặc 10% theo văn bản) và ghi chú vào mảng "calculations".
2. Ngày tháng (start, finish) PHẢI theo định dạng "YYYY-MM-DD". Nếu hợp đồng chỉ ghi ngày khởi công + số ngày thi công (VD: 120 ngày), hãy tự cộng để ra ngày hoàn thành "finish".
3. Tỷ lệ phần trăm (advance_pct, retention_pct) là số thực (VD: 20 cho 20%, 5 cho 5%). Hạn thanh toán (pay_days) là số ngày nguyên (VD: 30).
4. "code": ưu tiên mã dự án nội bộ (VD: DA26041, DA25328) hoặc số hợp đồng rút gọn (VD: QNSV.HD.73).
5. "blocks" và "levels": liệt kê các khu vực/tháp và các tầng thi công tìm thấy trong phạm vi công việc, cách nhau dấu phẩy.
6. "sow": tóm tắt gọn phạm vi công việc (Fit-out / Built-in / Loose FF&E), số hợp đồng đầy đủ, và các mốc điều kiện thanh toán chính (3-6 dòng rõ ràng).
7. Trường nào KHÔNG có trong hợp đồng thì để chuỗi rỗng "" hoặc null (KHÔNG tự bịa đặt).

CHỈ TRẢ VỀ DUY NHẤT 1 OBJECT JSON HỢP LỆ theo đúng cấu trúc:
{
  "summary": "Tóm tắt 1-2 câu về hợp đồng vừa đọc",
  "calculations": ["Các phép tính tự động đã thực hiện (nếu có)..."],
  "warnings": ["Các thông tin còn thiếu hoặc cần kiểm tra lại (nếu có)..."],
  "project": {
    "code": "",
    "name": "",
    "package": "",
    "client": "",
    "location": "",
    "start": "",
    "finish": "",
    "contract_value": 0,
    "contract_vat": 0,
    "budget": 0,
    "advance_pct": null,
    "retention_pct": null,
    "pay_days": null,
    "blocks": "",
    "levels": "",
    "sow": ""
  }
}`;

  let parsed = null;
  if (cfg.apiKey) {
    try {
      if (cfg.provider === 'claude') {
        parsed = await callClaude(cfg.apiKey, contractPrompt, textBundle, binaryFiles, cfg.model);
        parsed.mode = 'claude';
        parsed.model = cfg.model;
      } else {
        parsed = await callGemini(cfg.apiKey, contractPrompt, textBundle, binaryFiles, cfg.model);
        parsed.mode = 'gemini';
        parsed.model = parsed._usedModel || cfg.model;
      }
    } catch (aiErr) {
      if (!textBundle.trim()) throw aiErr;
      parsed = fallbackParseContract(textBundle);
      parsed.warnings = [...(parsed.warnings || []), `AI tạm thời không phản hồi (${aiErr.message}) — đã tự động trích xuất bằng bộ đọc nội bộ.`];
    }
  } else {
    if (!textBundle.trim() && binaryFiles.length) {
      throw new Error('File PDF / Ảnh chụp hợp đồng cần cấu hình Gemini hoặc Claude API Key (trong mục ✦ Nhập số liệu AI) để AI đọc trực tiếp. Hoặc bạn có thể tải file Word (.docx) / Excel hoặc dán văn bản hợp đồng!');
    }
    parsed = fallbackParseContract(textBundle);
  }

  // Chuẩn hoá kiểu dữ liệu trả về cho form
  const pr = parsed.project || {};
  const cleanNum = (v) => {
    const n = num(v);
    return n > 0 ? Math.round(n) : '';
  };
  const cleanFloat = (v) => {
    if (v === null || v === undefined || v === '') return '';
    const n = parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : '';
  };

  let cv = cleanNum(pr.contract_value);
  let cvat = cleanNum(pr.contract_vat);
  const calcs = Array.isArray(parsed.calculations) ? [...parsed.calculations] : [];
  if (cv && !cvat) {
    cvat = Math.round(cv * 1.08);
    calcs.push(`Tự bổ sung giá trị gồm VAT 8%: ${cvat.toLocaleString('vi-VN')} đ`);
  } else if (cvat && !cv) {
    cv = Math.round(cvat / 1.08);
    calcs.push(`Tự bổ sung giá trị trước VAT 8%: ${cv.toLocaleString('vi-VN')} đ`);
  }

  return {
    ok: true,
    mode: parsed.mode || 'local_contract',
    model: parsed.model || '',
    summary: parsed.summary || 'Đã trích xuất thông tin dự án từ hợp đồng.',
    calculations: calcs,
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
    project: {
      code: String(pr.code || '').trim(),
      name: String(pr.name || '').trim(),
      package: String(pr.package || '').trim(),
      client: String(pr.client || '').trim(),
      location: String(pr.location || '').trim(),
      start: isoDate(pr.start, '') || '',
      finish: isoDate(pr.finish, '') || '',
      contract_value: cv,
      contract_vat: cvat,
      budget: cleanNum(pr.budget),
      advance_pct: cleanFloat(pr.advance_pct),
      retention_pct: cleanFloat(pr.retention_pct),
      pay_days: cleanNum(pr.pay_days),
      blocks: String(pr.blocks || '').trim(),
      levels: String(pr.levels || '').trim(),
      sow: String(pr.sow || '').trim(),
    },
  };
}

module.exports = {
  getAiConfig,
  getGeminiKey,
  setAiKey,
  setGeminiKey,
  analyzeWithAi,
  applyAiData,
  parseContractInfo,
  extractDocxText,
};
