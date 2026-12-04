// Bộ tạo & lập tiến độ CPM theo mẫu chuẩn Alliance (tích hợp từ Tiến độ CPM Thi công)
const XLSX = require('xlsx');
const { q, tx } = require('./db');
const A = require('./analysis');

const DAY = 86400000;
const d2n = (s) => Math.floor(Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / DAY);
const n2d = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const isSun = (n) => new Date(n * DAY).getUTCDay() === 0;

function addWorkDays(startNum, dur, cal7) {
  let n = startNum;
  if (dur <= 0) return n;
  let count = 1;
  while (count < dur) {
    n++;
    if (cal7 || !isSun(n)) count++;
  }
  return n;
}

function shiftWorkDays(baseNum, lag, cal7) {
  let n = baseNum;
  if (!lag) return n;
  const step = lag > 0 ? 1 : -1;
  let left = Math.abs(Math.round(lag));
  while (left > 0) {
    n += step;
    if (cal7 || !isSun(n)) left--;
  }
  return n;
}

function nextWorkDay(n, cal7) {
  let x = n;
  while (!cal7 && isSun(x)) x++;
  return x;
}

// Tính ngày Bắt đầu / Kết thúc theo thuật toán CPM Forward-Pass (FS/SS/FF/SF + lag)
function computeDates(tasks, projectStart, cal7 = true) {
  const s0 = nextWorkDay(d2n(projectStart || A.today()), cal7);
  const byWbs = new Map();
  tasks.forEach((t) => byWbs.set(String(t.wbs).trim(), t));

  const ES = new Map();
  const EF = new Map();
  for (const t of tasks) {
    const dur = Math.max(1, Math.round(+t.dur || 1));
    ES.set(t, s0);
    EF.set(t, addWorkDays(s0, dur, cal7));
  }

  for (let pass = 0; pass < Math.min(tasks.length + 2, 40); pass++) {
    let changed = false;
    for (const t of tasks) {
      const dur = Math.max(1, Math.round(+t.dur || 1));
      let minStart = ES.get(t);
      const rawPreds = String(t.pred || '')
        .split(/[,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      for (const tok of rawPreds) {
        const m = tok.match(/^(.+?)(FS|SS|FF|SF)?([+-]\d+)?$/i);
        if (!m) continue;
        const pWbs = m[1].trim();
        const p = byWbs.get(pWbs);
        if (!p || p === t) continue;
        const type = (m[2] || 'FS').toUpperCase();
        const lag = m[3] ? +m[3] : 0;
        const pS = ES.get(p);
        const pF = EF.get(p);
        let cand = s0;
        if (type === 'FS') cand = nextWorkDay(shiftWorkDays(pF + 1, lag, cal7), cal7);
        else if (type === 'SS') cand = nextWorkDay(shiftWorkDays(pS, lag, cal7), cal7);
        else if (type === 'FF') {
          const targetF = shiftWorkDays(pF, lag, cal7);
          cand = nextWorkDay(targetF - dur + 1, cal7);
        } else if (type === 'SF') {
          const targetF = shiftWorkDays(pS, lag, cal7);
          cand = nextWorkDay(targetF - dur + 1, cal7);
        }
        if (cand > minStart) minStart = cand;
      }
      if (minStart > ES.get(t)) {
        ES.set(t, minStart);
        EF.set(t, addWorkDays(minStart, dur, cal7));
        changed = true;
      }
    }
    if (!changed) break;
  }

  let maxFinish = s0;
  const out = tasks.map((t) => {
    const s = ES.get(t);
    const f = EF.get(t);
    if (f > maxFinish) maxFinish = f;
    return {
      ...t,
      start: n2d(s),
      finish: n2d(f),
      dur: Math.max(1, f - s + 1),
    };
  });

  return {
    tasks: out,
    start: n2d(s0),
    finish: n2d(maxFinish),
    totalDays: maxFinish - s0 + 1,
  };
}

// Danh sách 4 mẫu tiến độ thi công nội thất chuẩn Alliance
const TEMPLATES = [
  {
    id: 'master_hotel',
    name: 'Master Schedule — Nội thất Khách sạn / Khối phòng (Chuẩn Alliance)',
    badge: 'Khuyên dùng',
    desc: 'Quy trình 6 giai đoạn đầy đủ: Hợp đồng → Shop & Mẫu → Đặt hàng & SX Xưởng → Chuẩn bị → Thi công cuốn chiếu nhiều khu/tầng → Defect & Bàn giao.',
    defaultZones: 2,
    defaultStagger: 14,
  },
  {
    id: 'fitout_room',
    name: 'Nội thất Khối phòng Tiêu chuẩn (Mẫu 22 công tác)',
    badge: 'Nhanh gọn',
    desc: 'Trích trực tiếp từ mẫu chuẩn của file Tiến độ CPM: Chuẩn bị → Sản xuất tại xưởng → Thi công tại công trình → Nghiệm thu & Bàn giao.',
    defaultZones: 1,
    defaultStagger: 10,
  },
  {
    id: 'office_fitout',
    name: 'Hoàn thiện Nội thất Văn phòng (Office Fit-Out)',
    badge: 'Văn phòng',
    desc: 'Trần vách thạch cao, MEP âm trần, Đá sảnh, Vách kính cách âm, Đồ gỗ Joinery Quầy/Tủ, Thảm văn phòng, Đèn DALI, Defect & Bàn giao.',
    defaultZones: 1,
    defaultStagger: 10,
  },
  {
    id: 'villa_luxury',
    name: 'Hoàn thiện Nội thất Biệt thự / Villa Cao cấp',
    badge: 'Villa',
    desc: 'Trình duyệt mẫu đá/veneer/kim loại → Nhập khẩu & Xưởng SX → Chống thấm & Ốp lát đá → Đồ gỗ liền tường cao cấp → Đồ rời, rèm, đèn & Bàn giao.',
    defaultZones: 2,
    defaultStagger: 12,
  },
];

function buildRawTemplate(templateId, opts = {}) {
  const factor = Number(opts.factor || 1);
  const zones = Math.max(1, Math.min(8, Math.round(Number(opts.zones || 1))));
  const stagger = Math.max(0, Math.round(Number(opts.stagger ?? 14) * factor));
  const siteLead = Math.max(7, Math.round(Number(opts.siteLead ?? 30) * factor));
  const D = (days) => Math.max(1, Math.round(days * factor));

  const rows = [];
  const add = (wbs, name, trade, dur, pred = '', extra = {}) => {
    rows.push({
      wbs,
      name,
      trade,
      block: extra.block || '',
      level: extra.level || '',
      unit: extra.unit || 'gói',
      qty: extra.qty ?? 100,
      unit_price: extra.unit_price ?? 0,
      weight: extra.weight ?? Math.max(1, dur),
      dur: Math.max(1, Math.round(dur)),
      pred,
      phase: extra.phase || 'mass',
      category: extra.category || 'Fit-out',
    });
  };

  if (templateId === 'fitout_room') {
    add('1.1', 'Khảo sát hiện trạng, đo đạc thực tế', 'Chuẩn bị', D(3), '', { unit: 'gói', qty: 1, phase: 'mockup' });
    add('1.2', 'Lập & duyệt bản vẽ shop drawing', 'Hồ sơ KT', D(6), '1.1FS', { unit: 'bộ', qty: 1, phase: 'mockup' });
    add('1.3', 'Duyệt mẫu vật liệu hoàn thiện', 'Hồ sơ KT', D(5), '1.2SS+2', { unit: 'bộ', qty: 1, phase: 'mockup' });
    add('1.4', 'Phê duyệt triển khai thi công', 'Hồ sơ KT', 1, '1.2FS,1.3FS', { unit: 'mốc', qty: 1, phase: 'mockup' });

    add('2.1', 'Gia công đồ gỗ rời (tủ, bàn, đầu giường)', 'Đồ gỗ', D(15), '1.4FS', { unit: 'bộ', qty: 30, category: 'Loose Fur' });
    add('2.2', 'Gia công vách ốp gỗ, cửa gỗ', 'Đồ gỗ', D(12), '2.1SS+3', { unit: 'bộ', qty: 40, category: 'Built-in Fur' });
    add('2.3', 'Vận chuyển, tập kết về công trình', 'Đồ gỗ', D(3), '2.2FS', { unit: 'chuyến', qty: 6, category: 'Built-in Fur' });

    for (let z = 1; z <= zones; z++) {
      const zp = zones > 1 ? `K${z}.` : '3.';
      const zLabel = zones > 1 ? ` — Khu ${z}` : '';
      const basePred = z === 1 ? '1.4FS' : `K${z - 1}.1SS+${stagger}`;
      add(`${zp}1`, `Thi công trần thạch cao${zLabel}`, 'Trần vách', D(8), basePred, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'm²', qty: 400 });
      add(`${zp}2`, `Sơn bả tường hoàn thiện${zLabel}`, 'Sơn bả', D(10), `${zp}1SS+${D(4)}`, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'm²', qty: 950 });
      add(`${zp}3`, `Lát sàn gỗ kỹ thuật${zLabel}`, 'Sàn', D(6), `${zp}2FF+${D(2)}`, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'm²', qty: 380 });
      add(`${zp}4`, `Lắp dựng vách ốp gỗ, cửa gỗ${zLabel}`, 'Đồ gỗ', D(6), `2.3FS,${zp}2FS`, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'bộ', qty: 40, category: 'Built-in Fur' });
      add(`${zp}5`, `Lắp đặt đồ gỗ rời${zLabel}`, 'Đồ gỗ', D(5), `${zp}3FS,${zp}4FS`, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'bộ', qty: 30, category: 'Loose Fur' });
      add(`${zp}6`, `Lắp thiết bị vệ sinh, đèn trang trí${zLabel}`, 'MEP', D(4), `${zp}5SS+${D(2)}`, { level: zones > 1 ? `Khu ${z}` : 'Tầng 3-5', unit: 'bộ', qty: 60, category: 'MEP' });
    }
    const lastInst = zones > 1 ? Array.from({ length: zones }, (_, i) => `K${i + 1}.6FS`).join(',') : '3.6FS';
    add('4.1', 'Vệ sinh công nghiệp', 'Hoàn thiện', D(2), lastInst, { unit: 'm²', qty: 500 });
    add('4.2', 'Nghiệm thu nội bộ, xử lý tồn tại (Defect)', 'QA/QC', D(3), '4.1FS', { unit: 'gói', qty: 1 });
    add('4.3', 'Nghiệm thu với Chủ đầu tư & Bàn giao', 'Bàn giao', D(2), '4.2FS', { unit: 'gói', qty: 1 });
    return rows;
  }

  if (templateId === 'office_fitout') {
    add('1.1', 'Nhận mặt bằng, khảo sát & đo đạc trắc đạc', 'Chuẩn bị', D(3), '', { phase: 'mockup' });
    add('1.2', 'Triển khai & duyệt bản vẽ Shopdrawing Fit-Out & MEP', 'Hồ sơ KT', D(10), '1.1SS+1', { phase: 'mockup' });
    add('1.3', 'Trình duyệt bảng mẫu vật liệu (Đá, Veneer, Thảm, Kính, Đèn)', 'Hồ sơ KT', D(8), '1.2SS+2', { phase: 'mockup' });
    add('2.1', 'Đặt hàng vật tư (Thảm, Đèn DALI, Phụ kiện, Kính)', 'Đặt hàng', D(18), '1.3FS', { category: 'Procurement' });
    add('2.2', 'Sản xuất Đồ gỗ Joinery (Quầy lễ tân, Vách Veneer, Tủ hồ sơ)', 'Đồ gỗ', D(20), '1.2FS,1.3FS', { category: 'Built-in Fur' });
    add('3.1', 'Thi công khung xương vách ngăn & trần thạch cao', 'Trần vách', D(12), '1.2FS', { unit: 'm²', qty: 650 });
    add('3.2', 'Thi công MEP âm trần, điều hòa VRV & PCCC', 'MEP', D(14), '3.1SS+3', { unit: 'gói', qty: 100, category: 'MEP' });
    add('3.3', 'Đóng tấm trần, bả matit & sơn lót hoàn thiện', 'Sơn bả', D(10), '3.2FS', { unit: 'm²', qty: 1200 });
    add('3.4', 'Ốp lát đá Marble sảnh lễ tân, Pantry & khu WC', 'Đá · Ốp lát', D(10), '3.1SS+5', { unit: 'm²', qty: 220 });
    add('3.5', 'Lắp đặt hệ vách kính cách âm & cửa bản lề sàn', 'Kính · Kim loại', D(9), '2.1FS,3.3SS+4', { unit: 'm²', qty: 180 });
    add('3.6', 'Lắp đặt Đồ gỗ liền tường, Quầy lễ tân & Vách tiêu âm', 'Đồ gỗ', D(10), '2.2FS,3.3FS', { unit: 'bộ', qty: 35, category: 'Built-in Fur' });
    add('3.7', 'Trải thảm văn phòng Interface & Lắp đèn trang trí', 'Hoàn thiện', D(6), '3.5FS,3.6SS+4', { unit: 'm²', qty: 520 });
    add('4.1', 'Kiểm tra nội bộ (Pre-handover) & Chỉnh sửa lỗi Defect', 'QA/QC', D(5), '3.7FS,3.4FS', { unit: 'gói', qty: 1 });
    add('4.2', 'Vệ sinh công nghiệp, Nghiệm thu & Bàn giao mặt bằng sạch', 'Bàn giao', D(3), '4.1FS', { unit: 'gói', qty: 1 });
    return rows;
  }

  if (templateId === 'villa_luxury') {
    add('1.1', 'Khảo sát hiện trạng Villa & Chốt bản vẽ Shopdrawing', 'Hồ sơ KT', D(12), '', { phase: 'mockup' });
    add('1.2', 'Trình duyệt mẫu đá Marble, Veneer, Da/Vải & Kim loại PVD', 'Hồ sơ KT', D(10), '1.1SS+3', { phase: 'mockup' });
    add('2.1', 'Đặt hàng đá tự nhiên, thiết bị vệ sinh & đèn nhập khẩu', 'Đặt hàng', D(28), '1.2FS', { category: 'Procurement' });
    add('2.2', 'Sản xuất đồ gỗ liền tường & đồ rời cao cấp tại xưởng', 'Đồ gỗ', D(32), '1.1FS,1.2FS', { category: 'Built-in Fur' });
    for (let z = 1; z <= zones; z++) {
      const zp = `V${z}.`;
      const lbl = zones > 1 ? ` — Khu/Tầng ${z}` : '';
      const startP = z === 1 ? '1.1FS' : `V${z - 1}.1SS+${stagger}`;
      add(`${zp}1`, `Thi công chống thấm, cán nền & MEP âm tường${lbl}`, 'MEP', D(10), startP, { level: `Tầng ${z}`, unit: 'm²', qty: 180 });
      add(`${zp}2`, `Thi công trần thạch cao & khung gia cố đèn chùm${lbl}`, 'Trần vách', D(10), `${zp}1SS+${D(4)}`, { level: `Tầng ${z}`, unit: 'm²', qty: 160 });
      add(`${zp}3`, `Ốp lát đá Marble sàn, tường WC & cầu thang${lbl}`, 'Đá · Ốp lát', D(14), `2.1SS+${D(14)},${zp}2SS+${D(5)}`, { level: `Tầng ${z}`, unit: 'm²', qty: 200 });
      add(`${zp}4`, `Sơn bả hoàn thiện & dán giấy tường cao cấp${lbl}`, 'Sơn bả', D(9), `${zp}2FS`, { level: `Tầng ${z}`, unit: 'm²', qty: 350 });
      add(`${zp}5`, `Lắp đặt đồ gỗ liền tường (Tủ bếp, Tủ áo, Vách ốp)${lbl}`, 'Đồ gỗ', D(12), `2.2FS,${zp}4FS,${zp}3FS`, { level: `Tầng ${z}`, unit: 'bộ', qty: 24, category: 'Built-in Fur' });
      add(`${zp}6`, `Lắp đặt kính, inox PVD, đèn trang trí, đồ rời & rèm${lbl}`, 'Hoàn thiện', D(8), `${zp}5SS+${D(5)}`, { level: `Tầng ${z}`, unit: 'gói', qty: 100, category: 'Loose Fur' });
    }
    const allEnd = Array.from({ length: zones }, (_, i) => `V${i + 1}.6FS`).join(',');
    add('4.1', 'Nghiệm thu chi tiết, xử lý Defect thẩm mỹ', 'QA/QC', D(7), allEnd);
    add('4.2', 'Vệ sinh tinh & Bàn giao chìa khóa trao tay', 'Bàn giao', D(3), '4.1FS');
    return rows;
  }

  // Default: Master Schedule chuẩn Alliance (từ boqSchedule trong file HTML)
  add('1.1', 'Thông báo trúng thầu (LOA) & Ký hợp đồng, Tạm ứng', 'Hợp đồng', D(7), '', { phase: 'mockup' });
  add('2.1', 'Triển khai & trình duyệt bản vẽ Shopdrawing Fit-Out', 'Hồ sơ KT', D(14), '1.1SS', { phase: 'mockup' });
  add('2.2', 'Triển khai & trình duyệt bản vẽ Shopdrawing Đồ gỗ (Built-in/Loose)', 'Hồ sơ KT', D(14), '2.1SS+5', { phase: 'mockup' });
  add('2.3', 'Trình & phê duyệt bảng mẫu vật liệu (Fit-Out & Đồ gỗ)', 'Hồ sơ KT', D(12), '2.1SS+3', { phase: 'mockup' });
  add('3.1', 'Đặt hàng & tập kết vật tư nội địa (Local Material)', 'Đặt hàng', D(25), '2.3SS+5', { category: 'Procurement' });
  add('3.2', 'Nhập khẩu vật tư chỉ định (Import Material)', 'Đặt hàng', D(40), '2.3SS+5', { category: 'Procurement' });
  add('3.3', 'Sản xuất đồ gỗ liền tường, cửa, vách gỗ tại nhà máy (Built-in)', 'Đồ gỗ', D(35), '2.2FS', { category: 'Built-in Fur' });
  add('3.4', 'Sản xuất đồ nội thất rời tại nhà máy (Loose Furniture)', 'Đồ gỗ', D(35), '3.3SS+5', { category: 'Loose Fur' });
  add('3.5', 'Nghiệm thu xưởng (FAT) & Vận chuyển đồ gỗ đến công trường', 'Đồ gỗ', D(12), '3.3SS+22', { category: 'Built-in Fur' });
  add('4.1', 'Thiết lập văn phòng, kho bãi & điện nước tạm', 'Chuẩn bị', D(10), `1.1FS+${Math.max(0, siteLead - 10)}`);

  const zoneEnds = [];
  for (let z = 1; z <= zones; z++) {
    const p = `5.${z}`;
    const lbl = zones > 1 ? ` — Khu ${z}` : '';
    const startPred = z === 1 ? '4.1FS' : `5.${z - 1}.1SS+${stagger}`;
    add(`${p}.1`, `Hoàn thiện trần thạch cao & MEP âm trần${lbl}`, 'Trần vách', D(16), startPred, { block: `Khu ${z}`, unit: 'm²', qty: 500 });
    add(`${p}.2`, `Hoàn thiện tường, chống thấm & sơn bả${lbl}`, 'Sơn bả', D(16), `${p}.1SS+${D(6)}`, { block: `Khu ${z}`, unit: 'm²', qty: 900 });
    add(`${p}.3`, `Hoàn thiện sàn (Ốp lát đá / Sàn gỗ / Thảm)${lbl}`, 'Đá · Ốp lát', D(12), `${p}.2SS+${D(8)}`, { block: `Khu ${z}`, unit: 'm²', qty: 450 });
    add(`${p}.4`, `Lắp đặt đèn chiếu sáng, TBVS, kính & kim loại Inox${lbl}`, 'MEP', D(10), `${p}.3SS+${D(5)}`, { block: `Khu ${z}`, unit: 'bộ', qty: 80, category: 'MEP' });
    add(`${p}.5`, `Lắp đặt cửa gỗ & đồ gỗ liền tường (Built-in / Panel)${lbl}`, 'Đồ gỗ', D(14), `${p}.3SS+${D(6)},3.5SS+${D(4)}`, { block: `Khu ${z}`, unit: 'bộ', qty: 36, category: 'Built-in Fur' });
    add(`${p}.6`, `Lắp đặt đồ nội thất rời (Loose) & Rèm cửa${lbl}`, 'Đồ gỗ', D(8), `${p}.5FS,3.4FS`, { block: `Khu ${z}`, unit: 'bộ', qty: 30, category: 'Loose Fur' });
    add(`${p}.7`, `Công tác chỉnh sửa lỗi (Defects remedy)${lbl}`, 'QA/QC', D(10), `${p}.6SS+${D(4)}`, { block: `Khu ${z}`, unit: 'gói', qty: 1 });
    add(`${p}.8`, `Vệ sinh tinh & Bàn giao khu vực${lbl}`, 'Bàn giao', D(3), `${p}.7FS,${p}.4FS`, { block: `Khu ${z}`, unit: 'gói', qty: 1 });
    zoneEnds.push(`${p}.8FS`);
  }
  add('6.1', 'Nghiệm thu tổng thể & Bàn giao đưa vào sử dụng', 'Bàn giao', D(4), zoneEnds.join(','));
  return rows;
}

// Tự động co giãn hệ số thời lượng (Binary Search giống boqFit) để khớp ngày kết thúc mục tiêu!
function generateFromTemplate(opts = {}) {
  const templateId = opts.templateId || 'master_hotel';
  const start = opts.start || A.today();
  const cal7 = opts.cal7 !== false && opts.cal7 !== '0';
  const targetEnd = opts.targetEnd ? String(opts.targetEnd).slice(0, 10) : '';
  const autoFit = Boolean(opts.autoFit && targetEnd);

  const runWithFactor = (f) => {
    const raw = buildRawTemplate(templateId, { ...opts, factor: f });
    const sim = computeDates(raw, start, cal7);
    return { ...sim, factor: Number(f.toFixed(2)) };
  };

  if (!autoFit) {
    return runWithFactor(Number(opts.factor || 1));
  }

  const targetNum = d2n(targetEnd);
  let lo = 0.25;
  let hi = 3.5;
  let best = null;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const r = runWithFactor(mid);
    if (d2n(r.finish) <= targetNum) {
      best = r;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (!best) {
    best = runWithFactor(0.25);
    best.overTarget = true;
  }
  return best;
}

// Lập tiến độ từ file BOQ Excel theo phân nhóm Master Schedule Alliance
const BOQ_CATS = [
  ['MEP', 'Lắp đặt đèn, thiết bị & MEP', /\b(den|light|lamp|thiet bi ve sinh|lavabo|bon cau|sen tam|o cam|cong tac|dieu hoa|pccc)\b/i],
  ['Đồ gỗ', 'Lắp đặt cửa gỗ & đồ gỗ liền tường (Built-in)', /\b(cua|door|tu ao|tu bep|tu ke|quay|vanity|vach go|op go|lien tuong|built|panel)\b/i],
  ['Đồ gỗ', 'Lắp đặt đồ rời & rèm (Loose Furniture)', /\b(do roi|loose|giuong|sofa|ghe|ban |nem|tham roi|rem|curtain|blind)\b/i],
  ['Kính · Kim loại', 'Lắp đặt kính, gương & kim loại Inox', /\b(kinh|guong|glass|mirror|inox|kim loai|metal|vach tam)\b/i],
  ['Trần vách', 'Hoàn thiện trần & vách thạch cao', /\b(tran|ceiling|thach cao|vach ngan|cemboard)\b/i],
  ['Sơn bả', 'Sơn bả & giấy dán tường', /\b(son|ba matit|ba bot|paint|giay dan|wallpaper)\b/i],
  ['Đá · Ốp lát', 'Hoàn thiện sàn, ốp lát đá & gạch', /\b(san|floor|lat da|lat gach|op da|op gach|tham|carpet|len chan|chong tham)\b/i],
];

function generateFromBoqBuffer(buffer, opts = {}) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');

  const grouped = new Map();
  let totalValue = 0;

  for (const sn of wb.SheetNames) {
    if (/tong hop|summary|bia|cover|huong dan/i.test(norm(sn))) continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
    let hi = -1;
    for (let i = 0; i < Math.min(12, rows.length); i++) {
      const line = rows[i].map(norm).join(' ');
      if (/(hang muc|ten|noi dung|description)/.test(line) && /(khoi luong|kl|qty|don gia|thanh tien)/.test(line)) {
        hi = i;
        break;
      }
    }
    if (hi < 0) continue;
    const hdr = rows[hi].map(norm);
    const cName = hdr.findIndex((h) => /(hang muc|ten|noi dung|description)/.test(h));
    const cUnit = hdr.findIndex((h) => /(dvt|don vi|unit)/.test(h));
    const cQty = hdr.findIndex((h) => /(khoi luong|so luong|kl|qty)/.test(h));
    const cPrice = hdr.findIndex((h) => /(don gia|price)/.test(h));
    const cAmt = hdr.findIndex((h) => /(thanh tien|amount|total)/.test(h));
    if (cName < 0) continue;

    for (let r = hi + 1; r < rows.length; r++) {
      const row = rows[r];
      const name = String(row[cName] || '').trim();
      if (!name || /^(tong|cong|total|vat|lam tron)/i.test(norm(name))) continue;
      const qty = parseFloat(String(row[cQty] || 0).replace(/,/g, '')) || 0;
      const price = parseFloat(String(row[cPrice] || 0).replace(/,/g, '')) || 0;
      const amt = parseFloat(String(row[cAmt] || 0).replace(/,/g, '')) || qty * price;
      if (!qty && !amt) continue;
      totalValue += amt;

      const textNorm = norm(name);
      let cat = ['Hoàn thiện', 'Các công tác hoàn thiện khác'];
      for (const c of BOQ_CATS) {
        if (c[2].test(textNorm)) { cat = [c[0], c[1]]; break; }
      }
      const key = `${sn}::${cat[1]}`;
      if (!grouped.has(key)) {
        grouped.set(key, { zone: sn, trade: cat[0], title: cat[1], count: 0, value: 0, unit: String(row[cUnit] || 'gói') });
      }
      const g = grouped.get(key);
      g.count++;
      g.value += amt;
    }
  }

  const factor = Number(opts.factor || 1);
  const D = (d) => Math.max(2, Math.round(d * factor));
  const tasks = [
    { wbs: '1.1', name: 'Ký hợp đồng, nhận mặt bằng & khảo sát đo đạc', trade: 'Chuẩn bị', dur: D(7), pred: '', unit: 'gói', qty: 1, unit_price: 0, weight: 5, phase: 'mockup' },
    { wbs: '2.1', name: 'Triển khai & duyệt Shopdrawing + Mẫu vật liệu', trade: 'Hồ sơ KT', dur: D(14), pred: '1.1SS+2', unit: 'bộ', qty: 1, unit_price: 0, weight: 8, phase: 'mockup' },
    { wbs: '3.1', name: 'Đặt hàng vật tư & Sản xuất xưởng theo BOQ', trade: 'Đồ gỗ', dur: D(25), pred: '2.1FS', unit: 'gói', qty: 1, unit_price: 0, weight: 15, category: 'Built-in Fur' },
  ];

  let idx = 1;
  let prevWbs = '2.1';
  for (const g of grouped.values()) {
    const wbs = `4.${idx++}`;
    const dur = D(Math.min(24, Math.max(5, Math.round(5 + g.count * 0.6))));
    const pred = g.trade === 'Đồ gỗ' ? `3.1SS+${D(12)},${prevWbs}SS+${D(4)}` : `${prevWbs}SS+${D(3)}`;
    tasks.push({
      wbs,
      name: `${g.title} — ${g.zone} (${g.count} mục BOQ)`,
      trade: g.trade,
      block: g.zone,
      unit: 'gói',
      qty: 100,
      unit_price: Math.round(g.value / 100),
      weight: Math.max(1, Math.round(g.value / 1e6) || dur),
      dur,
      pred,
      phase: 'mass',
      category: g.trade === 'Đồ gỗ' ? 'Built-in Fur' : 'Fit-out',
    });
    prevWbs = wbs;
  }

  tasks.push({ wbs: '5.1', name: 'Nghiệm thu nội bộ, chỉnh sửa lỗi Defect & Bàn giao', trade: 'Bàn giao', dur: D(7), pred: `${prevWbs}FS`, unit: 'gói', qty: 1, unit_price: 0, weight: 8 });
  const sim = computeDates(tasks, opts.start || A.today(), opts.cal7 !== false);
  return { ...sim, boqGroups: grouped.size, totalValue };
}

// Áp dụng tiến độ vừa lập vào dự án
function applyGeneratedTasks(projectId, tasks, mode = 'replace') {
  return tx(() => {
    if (mode === 'replace') {
      q.run('DELETE FROM reports WHERE project_id=?', projectId);
      q.run('DELETE FROM commitments WHERE project_id=?', projectId);
      q.run('DELETE FROM tasks WHERE project_id=?', projectId);
    }
    let sortMax = q.get('SELECT COALESCE(MAX(sort),0) m FROM tasks WHERE project_id=?', projectId)?.m || 0;
    for (const t of tasks) {
      sortMax += 10;
      const qty = Number(t.qty || 1);
      const unitPrice = Number(t.unit_price || 0);
      const weight = Number(t.weight || (qty * unitPrice > 0 ? Math.max(1, Math.round((qty * unitPrice) / 1e6)) : 1));
      q.run(
        'INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, unit_price, start, finish, pred, weight, sort, phase, category) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        projectId,
        String(t.wbs || '').trim(),
        String(t.name || '').trim(),
        t.trade || 'Hoàn thiện',
        t.block || '',
        t.level || '',
        t.unit || 'gói',
        qty,
        unitPrice,
        t.start,
        t.finish,
        t.pred || '',
        weight,
        sortMax,
        t.phase || 'mass',
        t.category || 'Fit-out'
      );
    }
    if (tasks.length) {
      const starts = tasks.map((t) => t.start).filter(Boolean).sort();
      const finishes = tasks.map((t) => t.finish).filter(Boolean).sort();
      if (starts.length && finishes.length) {
        q.run('UPDATE projects SET start=?, finish=? WHERE id=?', starts[0], finishes[finishes.length - 1], projectId);
      }
    }
    return { count: tasks.length };
  });
}

// Cập nhật hàng loạt & tự động tính lại lịch CPM cho tiến độ hiện tại
function bulkUpdateAndRecalc(projectId, user, body) {
  const { items = [], recalcCpm = false, shiftDays = 0, cal7 = true, projectStart } = body || {};
  const today = A.today();

  return tx(() => {
    // 1. Apply inline edits first
    for (const it of items) {
      if (!it.id) continue;
      const cur = q.get('SELECT * FROM tasks WHERE id=? AND project_id=?', +it.id, projectId);
      if (!cur) continue;

      let start = it.start || cur.start;
      let finish = it.finish || cur.finish;
      if (it.dur !== undefined && !it.finishChanged && start) {
        finish = n2d(addWorkDays(d2n(start), Math.max(1, Math.round(+it.dur)), cal7));
      }

      q.run(
        'UPDATE tasks SET wbs=?, name=?, trade=?, start=?, finish=?, pred=?, qty=?, unit_price=? WHERE id=? AND project_id=?',
        it.wbs ?? cur.wbs,
        it.name ?? cur.name,
        it.trade ?? cur.trade,
        start,
        finish,
        it.pred ?? cur.pred,
        it.qty !== undefined ? Number(it.qty) : cur.qty,
        it.unit_price !== undefined ? Number(it.unit_price) : cur.unit_price,
        cur.id,
        projectId
      );

      // Nếu người dùng chỉnh % hoàn thành thực tế trực tiếp -> tự tính sản lượng bổ sung vào reports hôm nay
      if (it.pct !== undefined && it.pct !== null && cur.qty > 0) {
        const targetPct = Math.max(0, Math.min(100, Number(it.pct)));
        const doneTotal = q.get('SELECT COALESCE(SUM(qty),0) s FROM reports WHERE project_id=? AND task_id=?', projectId, cur.id)?.s || 0;
        const targetQty = (targetPct / 100) * (it.qty !== undefined ? Number(it.qty) : cur.qty);
        const delta = Number((targetQty - doneTotal).toFixed(2));
        if (Math.abs(delta) >= 0.01) {
          const ex = q.get('SELECT id, qty FROM reports WHERE project_id=? AND task_id=? AND date=?', projectId, cur.id, today);
          if (ex) {
            q.run('UPDATE reports SET qty=? WHERE id=?', Math.max(0, Number((ex.qty + delta).toFixed(2))), ex.id);
          } else if (delta > 0) {
            q.run('INSERT INTO reports(project_id, task_id, date, qty, man_day, man_night, issue, user_id) VALUES (?,?,?,?,0,0,?,?)', projectId, cur.id, today, delta, 'Cập nhật tiến độ trực tiếp', user.id);
          }
        }
      }
    }

    // 2. Shift entire schedule (+/- N days) if requested
    const shift = Math.round(Number(shiftDays || 0));
    if (shift !== 0) {
      const all = q.all('SELECT id, start, finish FROM tasks WHERE project_id=?', projectId);
      for (const t of all) {
        if (!t.start || !t.finish) continue;
        q.run('UPDATE tasks SET start=?, finish=? WHERE id=?', n2d(d2n(t.start) + shift), n2d(d2n(t.finish) + shift), t.id);
      }
    }

    // 3. Auto-recalculate dates along CPM dependency links if requested
    if (recalcCpm) {
      const all = q.all('SELECT * FROM tasks WHERE project_id=? ORDER BY sort, id', projectId);
      if (all.length) {
        const p = q.get('SELECT start FROM projects WHERE id=?', projectId);
        const withDur = all.map((t) => ({
          ...t,
          dur: t.start && t.finish ? Math.max(1, d2n(t.finish) - d2n(t.start) + 1) : 1,
        }));
        const baseStart = projectStart || p?.start || withDur[0].start || today;
        const sim = computeDates(withDur, baseStart, cal7);
        for (const t of sim.tasks) {
          q.run('UPDATE tasks SET start=?, finish=? WHERE id=?', t.start, t.finish, t.id);
        }
        q.run('UPDATE projects SET start=?, finish=? WHERE id=?', sim.start, sim.finish, projectId);
      }
    }

    // Sync project start/finish bounds
    const bounds = q.get('SELECT MIN(start) s, MAX(finish) f FROM tasks WHERE project_id=?', projectId);
    if (bounds?.s && bounds?.f) {
      q.run('UPDATE projects SET start=?, finish=? WHERE id=?', bounds.s, bounds.f, projectId);
    }

    return { ok: true, start: bounds?.s, finish: bounds?.f };
  });
}

module.exports = {
  TEMPLATES,
  generateFromTemplate,
  generateFromBoqBuffer,
  applyGeneratedTasks,
  bulkUpdateAndRecalc,
};
