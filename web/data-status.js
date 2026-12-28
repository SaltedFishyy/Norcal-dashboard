import { withViewDate } from './date-view.js';
import { formatUpdated } from './format.js';
import { createQuotationSyncStatus } from './quotation-sync-status.js';
import { tr, getLanguage, onLanguageChange } from './i18n.js';
import { districtLabel } from './station-preference.js';

const brand = ['West Region', ' Ops Dashboard'];
function renderBrand(doc) {
  for (const host of doc.querySelectorAll?.('.console-brand') || []) {
    const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'ui-icon');
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'm3 5 6-3 6 3 6-3v17l-6 3-6-3-6 3Z M9 2v17 M15 5v17'); icon.append(path);
    const label = doc.createElement('span'), region = doc.createElement('span'), suffix = doc.createElement('span');
    region.className = 'console-brand-region'; region.textContent = brand[0]; suffix.textContent = brand[1];
    label.append(region, suffix); host.replaceChildren(icon, label);
  }
}

const notice = () => tr('数据来自 DMS 抓取，非实时', 'Data is captured from DMS and is not live');
const loginNotice = () => tr('DMS 登录已过期，请在公用电脑打开终端执行 npm run dms:login，登录完成后重新刷新。', 'DMS login has expired. Open a terminal on the shared computer and run npm run dms:login. After logging in, refresh again.');
const languageNotice = () => tr('DMS 界面是英文，程序自动切换中文失败。请在公用电脑打开 DMS，把右上角语言手动切换为中文，然后重新刷新；如仍失败，请运行 npm run dms:login 重新登录。', 'The DMS interface is in English and automatic switching to Chinese failed. Open DMS on the shared computer, manually switch the language to Chinese in the upper right, and refresh again. If it still fails, run npm run dms:login to log in again.');
const languageError = reason => typeof reason === 'string' && reason.endsWith(':DmsLanguageError');
const reasons = () => ({ not_in_dms_menu: tr('DMS 中无此站点', 'Station not in DMS'), no_permission: tr('无权限', 'No permission'), disabled: tr('已停用', 'Disabled') });
const states = () => ({ idle: tr('空闲', 'Idle'), running: tr('更新中', 'Updating'), completed: tr('已完成', 'Completed'), stopped: tr('已停止', 'Stopped') });
const runStates = () => ({ completed: tr('完成', 'Completed'), stopped: tr('已停止', 'Stopped'), running: tr('进行中', 'In progress'), abandoned: tr('已放弃', 'Abandoned') });
const triggers = () => ({ schedule: tr('每日自动', 'Daily automatic'), ui: tr('刷新按钮', 'Refresh button'), cli: tr('命令行', 'Command line'), json_import: tr('JSON 导入', 'JSON import') });
const autoResults = () => ({ completed: tr('完成', 'Completed'), partial: tr('部分完成', 'Partially completed'), failed: tr('失败', 'Failed'), needs_login: tr('需要重新登录', 'Login required'), skipped_busy: tr('繁忙跳过', 'Skipped (busy)'), running: tr('进行中', 'In progress') });
const isLoginReason = reason => typeof reason === 'string' && /(^|:)NeedsLoginError$/.test(reason);
function stopReasonName(reason) {
  if (languageError(reason)) return tr('DMS 界面是英文', 'DMS interface is in English');
  if (isLoginReason(reason)) return tr('登录过期', 'Login expired');
  if (/(^|:)SelectorError$/.test(reason || '')) return tr('页面结构异常', 'Unexpected page structure');
  if (/(^|:)StationSwitchError$/.test(reason || '')) return tr('切换站点失败', 'Station switch failed');
  if (['process:Exited', 'worker:Restarted'].includes(reason)) return tr('进程中断', 'Process interrupted');
  return tr('未知错误', reason || 'Unknown error');
}
const pacificFormatters = {};
const pacificTime = value => value ? (pacificFormatters[getLanguage()] ??= new Intl.DateTimeFormat(tr('zh-CN', 'en-US'), { timeZone: 'America/Los_Angeles',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).format(new Date(value)) : '—';

export function createDataStatus({ document: doc = globalThis.document, fetch: request = globalThis.fetch,
  setTimeout: later = globalThis.setTimeout, clearTimeout: cancel = globalThis.clearTimeout, showLoginNotice = true,
  reload = () => {
    if (new URLSearchParams(globalThis.location.search).has('date')) globalThis.location.assign(withViewDate(globalThis.location.href, null));
    else globalThis.location.reload();
  } } = {}) {
  renderBrand(doc);
  const root = doc.getElementById('data-status');
  const node = (tag, text, parent) => {
    const el = doc.createElement(tag);
    if (text !== undefined) el.textContent = String(text);
    parent?.append(el); return el;
  };
  const button = (text, parent, action) => {
    const el = node('button', text, parent); el.type = 'button';
    el.addEventListener('click', action); return el;
  };
  const time = (value, parent) => {
    const el = node('time', value ? formatUpdated(value) : tr('暂无数据', 'No data'), parent);
    if (value) el.title = value; return el;
  };
  const text = node('div', undefined, root), actionHost = doc.getElementById('map-data-actions');
  const actions = node('div', undefined, actionHost && actionHost !== root ? actionHost : root);
  text.className = 'data-status-details';
  actions.className = 'data-status-actions';
  const notices = actionHost && actionHost !== root && !showLoginNotice ? node('div', undefined, root) : root;
  if (notices !== root) notices.className = 'map-status-notices';
  const runMessage = node('p', undefined, notices), brief = node('p', undefined, notices);
  const login = node('p', undefined, notices), error = node('p', undefined, notices);
  if (notices !== root) error.className = 'map-status-error';
  const conflict = node('p', undefined, notices);
  const updated = node('div', undefined, notices);
  for (const el of [runMessage, brief, login, error]) el.setAttribute('role', 'status');
  let districts = [], freshness, refreshButton, progressButton, statusData, pollTimer, freshTimer, disposed = false;
  let polling = false, statusBusy = false, freshBusy = false, completedKey, previewSequence = 0;
  const districtName = id => { const district = districts.find(d => d.id === id); return district ? districtLabel(district) : id || '—'; };
  const scopeName = scope => scope?.type === 'district' ? districtName(scope.district) : tr('全部', 'All');
  const get = async url => {
    const response = await request(url);
    if (!response.ok) throw new Error('request_failed');
    return response.json();
  };
  const quotationSync = createQuotationSyncStatus({ document: doc, root: notices, get });
  let autoLine, autoBusy = false, paintAuto = () => {}, paintHistory = () => {}, paintRefresh = () => {};
  let paintError = () => {}, paintBrief = () => {}, hasConflict = false;
  const failureNames = failures => failures.slice(0, 3).map(d => `${districtName(d.district ?? d.id)}${tr('（', ' (')}${stopReasonName(d.stop_reason)}${tr('）', ')')}`).join(tr('、', ', '))
    + (failures.length > 3 ? tr(` 等 ${failures.length - 3} 个`, ` and ${failures.length - 3} more`) : '');
  async function loadAutoRefresh() {
    if (!autoLine || autoBusy || disposed) return;
    autoBusy = true;
    try {
      const data = await get('/api/auto-refresh/status'); if (disposed) return;
      paintAuto = () => {
      const last = data.last, ds = last?.districts || [];
      const failures = ds.filter(d => ['stopped', 'abandoned', 'failed'].includes(d.status));
      autoLine.textContent = !data.enabled ? tr('自动刷新 · 关闭', 'Auto Refresh · Off')
        : tr(`自动刷新 · 每天 ${data.time}`, `Auto Refresh · Daily ${data.time}`) + `${tr('（', ' (')}${data.time_zone === 'America/Los_Angeles' ? tr('太平洋时间', 'Pacific Time') : data.time_zone}${tr('）', ')')}`
          + tr(' · 上次：', ' · Last: ') + `${pacificTime(last?.finished_at || last?.started_at)} ${autoResults()[last?.result] || last?.result || '—'}`
          + tr(` · 片区：成功 ${ds.filter(d => ['completed', 'skipped_empty'].includes(d.status)).length} / 共 ${ds.length}`, ` · Districts: ${ds.filter(d => ['completed', 'skipped_empty'].includes(d.status)).length} succeeded / ${ds.length} total`)
          + tr(' · 下次：', ' · Next: ') + pacificTime(data.next_run_at)
          + (failures.length ? tr(' · 失败：', ' · Failed: ') + failureNames(failures) : '');
      }; paintAuto();
    } catch { if (!disposed) { paintAuto = () => { autoLine.textContent = tr('自动刷新 · 状态获取失败', 'Auto Refresh · Failed to load status'); }; paintAuto(); } }
    finally { autoBusy = false; }
  }
  function dialog(key) {
    const el = node('dialog', undefined, root); el.className = 'data-dialog';
    const heading = node('div', undefined, el); heading.className = 'detail-heading';
    const h = node('h2', key === 'runs' ? tr('更新记录', 'Update History') : tr('刷新数据', 'Refresh Data'), heading); h.id = `data-${key}-title`;
    el.setAttribute('aria-labelledby', h.id);
    const close = button(tr('关闭', 'Close'), heading, () => el.close());
    const details = key === 'runs' && actionHost && actionHost !== root ? node('section', undefined, el) : null;
    if (details) details.className = 'data-history-times';
    const content = node('div', undefined, el); content.setAttribute('aria-live', 'polite');
    let opener;
    el.addEventListener('close', () => { previewSequence++; (opener?.disabled ? progressButton : opener)?.focus(); });
    return { el, content, details, h, close, open(from) { opener = from; if (!el.open) el.showModal(); } };
  }
  const history = dialog('runs'), refresh = dialog('refresh');
  function renderFreshness() {
    const previousTimes = doc.getElementById('map-station-times')?.textContent || '';
    const detailHost = history.details || text;
    const openDetails = [...(detailHost.querySelectorAll?.('details') || [])].map(d => d.open);
    const summaries = [...(detailHost.querySelectorAll?.('summary') || [])];
    const focusedSummary = summaries.indexOf(doc.activeElement);
    detailHost.replaceChildren();
    if (history.details) node('p', tr('DMS 快照，非实时数据', 'DMS snapshot, not live data'), detailHost);
    let details;
    if (actionHost && actionHost !== root) {
      details = node('details', undefined, detailHost); node('summary', tr('数据时间明细', 'Data Times'), details);
      const stationTimes = node('p', previousTimes, details); stationTimes.id = 'map-station-times';
    }
    const profileSummary = doc.getElementById('profile-data-summary');
    if (profileSummary) profileSummary.replaceChildren();
    const sourceHost = profileSummary || details || text;
    node('span', getLanguage() === 'en' ? notice() : freshness?.notice || notice(), sourceHost);
    node('span', tr(' · Last Updated：', ' · Last Updated: '), sourceHost); time(freshness?.global?.newest_fetched_at, sourceHost);
    if (!details) { details = node('details', undefined, detailHost); node('summary', tr('数据时间明细', 'Data Times'), details); }
    for (const d of freshness?.districts ?? []) {
      const group = node('details', undefined, details);
      const summary = node('summary', `${districtName(d.id)} · ${tr('有数据 / 总数：', 'With data / total: ')}${d.stations_with_data} / ${d.station_count}${tr(' · 最新：', ' · Latest: ')}`, group);
      time(d.newest_fetched_at, summary); node('span', tr(' · 最旧：', ' · Oldest: '), summary); time(d.oldest_fetched_at, summary);
      const list = node('ul', undefined, group);
      for (const s of freshness.stations.filter(s => s.district === d.id)) {
        const li = node('li', `${s.code}${tr('：', ': ')}`, list); time(s.fetched_at, li);
        if (s.scrape_disabled) node('span', ` · ${reasons()[s.scrape_disabled] || s.scrape_disabled}`, li);
      }
    }
    [...(detailHost.querySelectorAll?.('details') || [])].forEach((d, i) => { d.open = !!openDetails[i]; });
    if (focusedSummary >= 0) detailHost.querySelectorAll('summary')[focusedSummary]?.focus();
    const run = freshness?.source === 'json' ? null : freshness?.run;
    const auto = run?.auto_refresh, failures = auto?.failed || [];
    const autoLogin = failures.some(d => isLoginReason(d.stop_reason));
    const autoMessage = failures.length && !autoLogin
      ? tr(`${Number(auto.day.slice(5, 7))}/${Number(auto.day.slice(8, 10))} 17:00 自动更新${failures.length === auto.district_count ? '失败' : '部分失败'}：${failureNames(failures)}。` + (failures.length === auto.district_count ? '' : '其余片区已更新，') + '当前显示的是各站点最近一次成功的数据。', `${Number(auto.day.slice(5, 7))}/${Number(auto.day.slice(8, 10))} 17:00 automatic update ${failures.length === auto.district_count ? 'failed' : 'partially failed'}: ${failureNames(failures)}. ${failures.length === auto.district_count ? '' : 'Other districts were updated. '}Showing the most recent successful data for each station.`) : '';
    runMessage.textContent = run?.running ? tr('公用电脑正在更新数据，当前显示的是上次成功的数据', 'The shared computer is updating the data. Showing the last successful data.')
      : autoLogin ? '' : autoMessage || (['stopped', 'abandoned'].includes(run?.last?.status)
        ? tr(`最近一次更新失败（${formatUpdated(run.last.finished_at || run.last.started_at)}），当前显示的是上一次成功的数据`, `The last update failed (${formatUpdated(run.last.finished_at || run.last.started_at)}). Showing the last successful data.`) : '');
    renderLogin();
  }
  function renderLogin() {
    if (!showLoginNotice) { login.textContent = ''; return; }
    const reason = statusData?.progress?.stop_reason ?? statusData?.last_run?.stop_reason;
    const lastReason = freshness?.source !== 'json' ? freshness?.run?.last?.stop_reason : null;
    if (languageError(reason) || languageError(lastReason)) { login.textContent = languageNotice(); return; }
    login.textContent = statusData?.needs_login || (freshness?.source !== 'json' && (freshness?.run?.last?.needs_login
      || freshness?.run?.auto_refresh?.failed?.some(d => isLoginReason(d.stop_reason)))) ? loginNotice() : '';
  }
  async function loadFreshness() {
    if (freshBusy || disposed) return;
    freshBusy = true;
    try { freshness = await get('/api/freshness'); renderFreshness(); paintError = () => { error.textContent = ''; }; paintError(); }
    catch { paintError = () => { error.textContent = tr('状态获取失败', 'Failed to load status'); }; paintError(); }
    finally { freshBusy = false; }
  }
  const historyButton = button(tr('更新记录', 'Update History'), actions, async () => {
    history.open(historyButton); paintHistory = () => { history.content.replaceChildren(); node('p', tr('加载中…', 'Loading…'), history.content); }; paintHistory();
    try {
      const data = await get('/api/runs?limit=20'); paintHistory = () => { history.content.replaceChildren();
      if (!data.runs.length) node('p', data.source === 'json' ? tr('暂无记录（当前为 JSON 后备模式）', 'No records (JSON fallback mode)') : tr('暂无记录', 'No records'), history.content);
      for (const run of data.runs) {
        const item = node('section', undefined, history.content); item.className = 'data-run';
        const heading = node('p', undefined, item); heading.className = 'data-run-heading';
        const chip = node('span', runStates()[run.status] || run.status, heading);
        chip.className = `data-run-chip data-run-chip-${['completed', 'running', 'stopped', 'abandoned'].includes(run.status) ? run.status : 'neutral'}`;
        const scope = node('span', scopeName(run.scope), heading); scope.className = 'data-run-scope';
        node('span', triggers()[run.trigger] || run.trigger, heading);
        const dates = node('p', undefined, item); dates.className = 'data-run-muted';
        node('span', tr('开始：', 'Start: '), dates); time(run.started_at, dates); node('span', tr(' · 结束：', ' · End: '), dates); time(run.finished_at, dates);
        const counts = node('p', tr(`站点：完成 ${run.counts?.completed ?? 0} · 跳过 ${run.counts?.skipped ?? 0} · 停止 ${run.counts?.stopped ?? 0} · 请求数 ${run.prod_api_requests ?? '—'}`, `Stations: completed ${run.counts?.completed ?? 0} · skipped ${run.counts?.skipped ?? 0} · stopped ${run.counts?.stopped ?? 0} · requests ${run.prod_api_requests ?? '—'}`), item);
        counts.className = 'data-run-muted';
        if (run.stop_reason) {
          const reason = node('p', `${tr('错误：', 'Error: ')}${stopReasonName(run.stop_reason)}`, item);
          reason.className = 'data-run-error'; reason.title = run.stop_reason;
        }
      }
      }; paintHistory();
    } catch { paintHistory = () => { history.content.replaceChildren(); node('p', tr('更新记录获取失败', 'Failed to load update history'), history.content); }; paintHistory(); }
  });
  if (actionHost && actionHost !== root) {
    historyButton.title = tr('更新记录', 'Update History');
    const label = node('span', tr('更新记录', 'Update History')); label.className = 'history-label';
    historyButton.replaceChildren(label);
    const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'ui-icon map-history-icon');
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 2h14v20H5Z M8 7h8 M8 12h8 M8 17h5');
    icon.append(path); historyButton.prepend(icon);
  }
  function chooseScope() {
    previewSequence++; refresh.content.replaceChildren();
    const label = node('label', tr('选择范围 ', 'Select scope '), refresh.content), select = node('select', undefined, label);
    const all = node('option', tr('刷新全部', 'Refresh all'), select); all.value = 'all'; select.value = 'all';
    for (const d of districts.filter(d => d.id !== 'unassigned')) {
      const option = node('option', districtLabel(d), select); option.value = `district:${d.id}`;
    }
    const message = node('p', undefined, refresh.content); let failed = false;
    const next = button(tr('下一步', 'Next'), refresh.content, async () => {
      next.disabled = true; const sequence = ++previewSequence;
      try {
        const scope = select.value, plan = await get(`/api/refresh/preview?scope=${encodeURIComponent(scope)}`);
        if (sequence === previewSequence && !disposed) confirmScope(scope, plan);
      } catch { if (sequence === previewSequence) { failed = true; paintRefresh(); } }
      finally { next.disabled = false; }
    });
    paintRefresh = () => {
      const value = select.value;
      label.firstChild ? label.firstChild.textContent = tr('选择范围 ', 'Select scope ') : null;
      all.textContent = tr('刷新全部', 'Refresh all');
      [...(select.children || [])].slice(1).forEach((option, i) => { option.textContent = districtLabel(districts.filter(d => d.id !== 'unassigned')[i]); });
      select.value = value; next.textContent = tr('下一步', 'Next');
      message.textContent = failed ? tr('刷新范围获取失败', 'Failed to load refresh scope') : '';
    };
  }
  function confirmScope(scope, plan) {
    refresh.content.replaceChildren(); const description = node('div', undefined, refresh.content);
    const paintDescription = () => { description.replaceChildren(); node('p', `${tr('本次范围：', 'Scope: ')}${scopeName(plan.scope)}`, description);
    for (const id of new Set(plan.stations.map(s => s.district))) {
      const stations = plan.stations.filter(s => s.district === id);
      node('p', tr(`${districtName(id)} · 要处理的 Station（${stations.length}）：${stations.map(s => s.code).join('、')}`, `${districtName(id)} · Stations to process (${stations.length}): ${stations.map(s => s.code).join(', ')}`), description);
    }
    node('p', tr(`要跳过的 Station（${plan.skipped.length}）`, `Stations to skip (${plan.skipped.length})`), description);
    for (const s of plan.skipped) node('p', `${districtName(s.district)} · ${s.code}${tr('：', ': ')}${reasons()[s.reason] || s.reason}`, description);
    node('p', tr('正式刷新统一走 dms:scrape-stations，不要用旧的单 Station 命令。刷新期间请不要关闭公用电脑或弹出的浏览器窗口。', 'Refreshes use dms:scrape-stations; do not use the old single-station command. During refresh, do not close the shared computer or the browser window that opens.'), description); };
    paintDescription();
    const message = node('p', undefined, refresh.content);
    let submitting = false, messageCode;
    const start = button(tr('确认开始', 'Confirm and start'), refresh.content, async () => {
      if (submitting) return;
      submitting = true; start.disabled = true; back.disabled = true;
      try {
        const response = await request('/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-NC-Refresh': '1' }, body: JSON.stringify({ scope }) });
        if (response.status === 202 || response.status === 409) {
          hasConflict = response.status === 409;
          conflict.textContent = hasConflict ? tr('已有刷新进行中', 'A refresh is already in progress') : '';
          paintBrief = () => { brief.textContent = tr('正在获取更新进度', 'Loading update progress'); }; paintBrief();
          polling = true; refresh.content.replaceChildren();
          paintRefresh = () => { refresh.content.replaceChildren(); node('p', brief.textContent, refresh.content); }; paintRefresh();
          await loadStatus(); schedulePoll();
        } else { messageCode = response.status; paintRefresh(); }
      } catch { messageCode = 'network'; paintRefresh(); }
      finally { submitting = false; start.disabled = false; back.disabled = false; }
    });
    const back = button(tr('返回', 'Back'), refresh.content, chooseScope);
    paintRefresh = () => {
      paintDescription(); start.textContent = tr('确认开始', 'Confirm and start'); back.textContent = tr('返回', 'Back');
      message.textContent = messageCode === 403 ? tr('无法开始刷新：请求未获授权。', 'Cannot start refresh: request unauthorized.') : messageCode === 400 ? tr('无法开始刷新：请求无效。', 'Cannot start refresh: invalid request.') : messageCode === 'network' ? tr('无法连接刷新服务', 'Cannot connect to the refresh service') : messageCode ? tr('无法开始刷新，请检查本机服务。', 'Cannot start refresh. Check the local service.') : '';
    };
  }
  function renderProgress(data, preserveBrief = false) {
    const p = data.progress || data.last_run || {};
    const station = `${p.station_index ?? '—'} / ${p.station_total ?? '—'}`;
    const route = `${p.route_index ?? '—'} / ${p.route_total ?? '—'}`;
    if (!preserveBrief) paintBrief = () => { brief.textContent = `${states()[data.state] || data.state} · ${districtName(p.district)} · ${p.station || '—'} · Station ${station} · Route ${route}`; };
    paintBrief();
    refreshButton.disabled = data.state === 'running'; renderLogin();
    progressButton.hidden = data.state === 'idle';
    refresh.content.replaceChildren();
    if (hasConflict) node('p', conflict.textContent, refresh.content);
    node('p', brief.textContent, refresh.content);
    node('p', `${tr('当前阶段：', 'Current phase: ')}${p.phase || '—'}`, refresh.content);
    node('span', tr('开始：', 'Start: '), refresh.content); time(p.started_at, refresh.content);
    node('span', tr(' · 结束：', ' · End: '), refresh.content); time(p.finished_at, refresh.content);
    const skipped = new Map([...(p.scope?.skipped || []), ...(freshness?.stations || []).filter(s => s.scrape_disabled).map(s => ({ code: s.code, reason: s.scrape_disabled }))].map(s => [s.code, s.reason]));
    for (const [key, name] of [['completed', tr('已完成', 'Completed')], ['skipped', tr('跳过', 'Skipped')], ['failed', tr('失败', 'Failed')]]) {
      const values = Array.isArray(p[key]) ? p[key] : [];
      const codes = values.map(s => {
        const code = typeof s === 'string' ? s : s.code;
        const reason = typeof s === 'object' ? s.reason : skipped.get(code);
        return key === 'skipped' && reason ? `${code}${tr('（', ' (')}${reasons()[reason] || reason}${tr('）', ')')}` : code;
      }).join(tr('、', ', ')) || '—';
      node('p', tr(`${name}的 Station：${codes}`, `${name} stations: ${codes}`), refresh.content);
    }
    node('p', `${tr('最后错误：', 'Last error: ')}${p.stop_reason || '—'}`, refresh.content);
    if (languageError(p.stop_reason)) node('p', languageNotice(), refresh.content);
    else if (data.needs_login) node('p', loginNotice(), refresh.content);
    paintRefresh = () => renderProgress(data, true);
  }
  function schedulePoll() {
    cancel(pollTimer);
    if (polling && !disposed) pollTimer = later(async () => { await loadStatus(); schedulePoll(); }, 2000);
  }
  async function loadStatus() {
    if (statusBusy || disposed) return;
    statusBusy = true;
    try {
      const data = await get('/api/refresh/status'); if (disposed) return;
      const wasRunning = statusData?.state === 'running', wasPolling = polling;
      statusData = data; renderProgress(data);
      if (data.state === 'running') { polling = true; if (!wasRunning) refresh.open(refreshButton); }
      else if (['completed', 'stopped'].includes(data.state)) {
        const key = `${data.progress?.run_id || data.last_run?.id || ''}:${data.progress?.finished_at || data.last_run?.finished_at || ''}:${data.state}`;
        polling = false; cancel(pollTimer);
        if (wasPolling && completedKey !== key) {
          completedKey = key; await loadFreshness();
          updated.replaceChildren(); button(tr('数据已更新，点击重新加载', 'Data updated. Click to reload'), updated, reload);
        }
      } else { polling = false; cancel(pollTimer); }
    } catch { paintBrief = () => { brief.textContent = tr('更新进度获取失败', 'Failed to load update progress'); }; paintBrief(); }
    finally { statusBusy = false; }
  }
  async function start() {
    renderFreshness();
    await Promise.all([
      loadFreshness(),
      (async () => { try { districts = (await get('/api/districts')).districts; renderFreshness(); } catch { districts = []; } })(),
    ]);
    try {
      const capabilities = await get('/api/capabilities');
      await quotationSync.start(capabilities);
      if (capabilities.auto_refresh === true) {
        autoLine = node('p', tr('自动刷新 · 加载中…', 'Auto Refresh · Loading…'), notices); autoLine.setAttribute('role', 'status'); paintAuto = () => { autoLine.textContent = tr('自动刷新 · 加载中…', 'Auto Refresh · Loading…'); };
        await loadAutoRefresh();
      }
      if (capabilities.refresh === true) {
        refreshButton = button(tr('刷新数据', 'Refresh Data'), actions, () => {
          chooseScope(); refresh.open(refreshButton);
        });
        progressButton = button(tr('查看更新进度', 'View update progress'), actions, () => {
          if (statusData) renderProgress(statusData);
          refresh.open(progressButton);
        });
        progressButton.hidden = true;
        await loadStatus(); schedulePoll();
      }
    } catch { /* A failed capability check must never grant refresh controls. */ }
    const scheduleFresh = () => {
      if (!disposed) freshTimer = later(async () => { await Promise.all([loadFreshness(), quotationSync.load(), loadAutoRefresh()]); scheduleFresh(); }, 60000);
    };
    scheduleFresh();
  }
  const unsubscribe = onLanguageChange(() => {
    history.h.textContent = tr('更新记录', 'Update History');
    refresh.h.textContent = tr('刷新数据', 'Refresh Data');
    history.close.textContent = refresh.close.textContent = tr('关闭', 'Close');
    const historyLabel = historyButton.querySelector?.('.history-label');
    if (historyLabel) { historyLabel.textContent = tr('更新记录', 'Update History'); historyButton.title = historyLabel.textContent; }
    else historyButton.textContent = tr('更新记录', 'Update History');
    if (refreshButton) refreshButton.textContent = tr('刷新数据', 'Refresh Data');
    if (progressButton) progressButton.textContent = tr('查看更新进度', 'View update progress');
    const updatedButton = updated.querySelector?.('button');
    if (updatedButton) updatedButton.textContent = tr('数据已更新，点击重新加载', 'Data updated. Click to reload');
    renderFreshness(); paintHistory(); paintAuto(); quotationSync.paint(); paintError(); paintBrief();
    conflict.textContent = hasConflict ? tr('已有刷新进行中', 'A refresh is already in progress') : '';
    paintRefresh();
  });
  return { start, loadFreshness, loadStatus, dispose() { disposed = true; unsubscribe(); quotationSync.dispose(); polling = false; cancel(pollTimer); cancel(freshTimer); } };
}

if (globalThis.document?.getElementById('data-status')) {
  const status = createDataStatus({ showLoginNotice: !globalThis.document.getElementById('data-status').hasAttribute('data-hide-login-notice') }); status.start();
  globalThis.addEventListener('pagehide', () => status.dispose(), { once: true });
}
