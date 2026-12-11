const fields = {
  '报表日期': 'report_date', '运行时间(PT)': 'run_time_raw', '签出中心': 'station_code',
  '邮编': 'postal_code', '总票数': 'total_pieces', '已妥投': 'delivered',
  '异常件': 'exception_pieces', '妥投中': 'in_delivery', '妥投率': 'delivery_rate',
  '异常率': 'exception_rate', '主要DSP': 'main_dsp', '主要DSP票数': 'main_dsp_pieces', 'DSP数': 'dsp_count',
};
const required = ['report_date', 'station_code', 'postal_code', 'total_pieces'];
const integers = new Set(['total_pieces', 'delivered', 'exception_pieces', 'in_delivery', 'main_dsp_pieces', 'dsp_count']);
const rates = new Set(['delivery_rate', 'exception_rate']);
const empty = value => value == null || (typeof value === 'string' && value.trim() === '');
function number(value, integer) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !(integer ? /^\d+$/ : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/).test(value))) return null;
  const n = Number(value);
  return integer ? Number.isSafeInteger(n) && n >= 0 ? n : null : Number.isFinite(n) ? n : null;
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function parseZipVolumeSheet(values) {
  const columns = new Map();
  (Array.isArray(values?.[0]) ? values[0] : []).forEach((v, i) => {
    const field = typeof v === 'string' ? fields[v.trim()] : undefined;
    if (field && !columns.has(field)) columns.set(field, i);
  });
  const rows = [], rejected = [], warnings = [];
  const counts = { blank: 0, accepted: 0, rejected: 0, duplicate: 0, warnings: 0 };
  if (required.some(field => !columns.has(field))) return { result: 'header_invalid', rows, rejected, warnings, counts };
  const groups = new Map();
  for (let i = 1; i < values.length; i++) {
    const raw = Array.isArray(values[i]) ? values[i] : [];
    if (raw.every(empty)) { counts.blank++; continue; }
    const get = field => raw[columns.get(field)];
    const row = {};
    let reason = null;
    for (const field of Object.values(fields)) {
      const value = get(field);
      let parsed = empty(value) ? null : integers.has(field) ? number(value, true) : rates.has(field) ? number(value, false)
        : typeof value === 'string' ? value : null;
      if (field === 'report_date' && !validDate(parsed)) parsed = null;
      if (field === 'station_code' && !/^[A-Z]{3}\d{2}$/.test(parsed ?? '')) parsed = null;
      if (field === 'postal_code' && !/^\d{5}$/.test(parsed ?? '')) parsed = null;
      if (required.includes(field) && parsed === null) reason ??= `${field}_invalid`;
      else if (!required.includes(field) && !empty(value) && parsed === null) warnings.push({ sheetRow: i + 1, column: field });
      row[field] = parsed;
    }
    if (reason) { rejected.push({ sheetRow: i + 1, reason }); continue; }
    const key = JSON.stringify([row.report_date, row.station_code, row.postal_code]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, sheetRow: i + 1 });
  }
  for (const group of groups.values()) {
    if (group.some(item => JSON.stringify(item.row) !== JSON.stringify(group[0].row))) {
      rejected.push(...group.map(item => ({ sheetRow: item.sheetRow, reason: 'duplicate_conflict' })));
    } else { rows.push(group[0].row); counts.duplicate += group.length - 1; }
  }
  counts.accepted = rows.length; counts.rejected = rejected.length; counts.warnings = warnings.length;
  return { result: 'ok', rows, rejected, warnings, counts };
}
