import { formatUpdated } from './format.js';
import { tr } from './i18n.js';

export const quotationSyncResults = {
  partial_failure: '部分工作表失败', failed: '全部失败',
  completed: '完成', partial: '部分完成', rejected: '全部拒绝', unchanged: '无变化',
  fetch_failed: '读取失败', header_invalid: '表头无效', aborted_mass_removal: '删除过多已中止',
  write_role_missing: '未配置写入账号', config_invalid: '配置无效', db_failed: '数据库错误',
};
const englishResults = { partial_failure: 'Some worksheets failed', failed: 'All failed', completed: 'Completed', partial: 'Partially completed', rejected: 'All rejected', unchanged: 'Unchanged', fetch_failed: 'Read failed', header_invalid: 'Invalid header', aborted_mass_removal: 'Stopped: too many removals', write_role_missing: 'Write account not configured', config_invalid: 'Invalid configuration', db_failed: 'Database error' };
const resultLabel = code => quotationSyncResults[code] ? tr(quotationSyncResults[code], englishResults[code]) : code;
export function createQuotationSyncStatus({ document: doc, root, get }) {
  let line, enabled = false, disposed = false, busy = false;
  let paint = () => {};
  async function load() {
    if (!enabled || disposed || busy) return;
    busy = true;
    try {
      const data = await get('/api/quotation-sync/status');
      if (disposed) return;
      paint = () => {
      const success = data.status?.last_success?.finished_at, attempt = data.status?.last_attempt;
      const sheets = attempt?.sheets ?? [];
      const failures = sheets.filter(sheet => !['completed', 'partial', 'unchanged'].includes(sheet.result));
      line.textContent = tr(`报价同步 · 定时：${data.enabled ? `每 ${data.interval_minutes} 分钟` : '关闭'}`, `Quotation Sync · Schedule: ${data.enabled ? `Every ${data.interval_minutes} minutes` : 'Off'}`)
        + tr(` · 最近成功：${success ? formatUpdated(success) : '—'}`, ` · Last success: ${success ? formatUpdated(success) : '—'}`)
        + tr(` · 最近一次：${resultLabel(attempt?.result) || '—'}`, ` · Last attempt: ${resultLabel(attempt?.result) || '—'}`)
        + (sheets.length ? tr(` · 工作表：${sheets.length - failures.length}/${sheets.length}`, ` · Worksheets: ${sheets.length - failures.length}/${sheets.length}`) : '')
        + tr(` · 拒绝行数：${attempt?.rejected_count ?? 0}`, ` · Rejected rows: ${attempt?.rejected_count ?? 0}`)
        + (attempt?.counts?.undated > 0 ? tr(` · 未填生效日期：${attempt.counts.undated} 行`, ` · Missing effective date: ${attempt.counts.undated} rows`) : '')
        + (failures.length ? tr(' · 失败：', ' · Failed: ') + failures.slice(0, 3).map(sheet => `${sheet.title || sheet.sheet_id}${tr('（', ' (')}${resultLabel(sheet.result) || tr('失败', 'Failed')}${tr('）', ')')}`).join(tr('、', ', ')) + (failures.length > 3 ? tr(` 等 ${failures.length - 3} 个`, ` and ${failures.length - 3} more`) : '') : '');
      }; paint();
    } catch { if (!disposed) { paint = () => { line.textContent = tr('报价同步 · 状态获取失败', 'Quotation Sync · Failed to load status'); }; paint(); } }
    finally { busy = false; }
  }
  return {
    async start(capabilities) {
      if (capabilities.quotation_sync !== true || disposed || enabled) return;
      enabled = true; line = doc.createElement('p'); line.setAttribute('role', 'status');
      root.append(line); paint = () => { line.textContent = tr('报价同步 · 加载中…', 'Quotation Sync · Loading…'); }; paint(); await load();
    },
    load,
    paint() { if (!disposed) paint(); },
    dispose() { disposed = true; },
  };
}
