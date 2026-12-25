import { withViewDate } from './date-view.js';
import { formatUpdated } from './format.js';
import { createQuotationSyncStatus } from './quotation-sync-status.js';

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

const notice = '数据来自 DMS 抓取，非实时';
const loginNotice = 'DMS 登录已过期，请在公用电脑打开终端执行 npm run dms:login，登录完成后重新刷新。';
const languageNotice = 'DMS 界面是英文，程序自动切换中文失败。请在公用电脑打开 DMS，把右上角语言手动切换为中文，然后重新刷新；如仍失败，请运行 npm run dms:login 重新登录。';
const languageError = reason => typeof reason === 'string' && reason.endsWith(':DmsLanguageError');
const reasons = { not_in_dms_menu: 'DMS 中无此站点', no_permission: '无权限', disabled: '已停用' };
const states = { idle: '空闲', running: '更新中', completed: '已完成', stopped: '已停止' };
const runStates = { completed: '完成', stopped: '已停止', running: '进行中', abandoned: '已放弃' };
const triggers = { schedule: '每日自动', ui: '刷新按钮', cli: '命令行', json_import: 'JSON 导入' };
const autoResults = { completed: '完成', partial: '部分完成', failed: '失败', needs_login: '需要重新登录', skipped_busy: '繁忙跳过', running: '进行中' };
const isLoginReason = reason => typeof reason === 'string' && /(^|:)NeedsLoginError$/.test(reason);
function stopReasonName(reason) {
  if (languageError(reason)) return 'DMS 界面是英文';
  if (isLoginReason(reason)) return '登录过期';
  if (/(^|:)SelectorError$/.test(reason || '')) return '页面结构异常';
  if (/(^|:)StationSwitchError$/.test(reason || '')) return '切换站点失败';
  if (['process:Exited', 'worker:Restarted'].includes(reason)) return '进程中断';
  return '未知错误';
}
let pacificFormatter;
const pacificTime = value => value ? (pacificFormatter ??= new Intl.DateTimeFormat('zh-CN', { timeZone: 'America/Los_Angeles',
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
    const el = node('time', value ? formatUpdated(value) : '暂无数据', parent);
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
  const districtName = id => districts.find(d => d.id === id)?.name_zh || id || '—';
  const scopeName = scope => scope?.type === 'district' ? districtName(scope.district) : '全部';
  const get = async url => {
    const response = await request(url);
    if (!response.ok) throw new Error('request_failed');
    return response.json();
  };
  const quotationSync = createQuotationSyncStatus({ document: doc, root: notices, get });
  let autoLine, autoBusy = false;
  const failureNames = failures => failures.slice(0, 3).map(d => `${districtName(d.district ?? d.id)}（${stopReasonName(d.stop_reason)}）`).join('、')
    + (failures.length > 3 ? ` 等 ${failures.length - 3} 个` : '');
  async function loadAutoRefresh() {
    if (!autoLine || autoBusy || disposed) return;
    autoBusy = true;
    try {
      const data = await get('/api/auto-refresh/status'); if (disposed) return;
      const last = data.last, ds = last?.districts || [];
      const failures = ds.filter(d => ['stopped', 'abandoned', 'failed'].includes(d.status));
      autoLine.textContent = !data.enabled ? '自动刷新 · 关闭'
        : `自动刷新 · 每天 ${data.time}（${data.time_zone === 'America/Los_Angeles' ? '太平洋时间' : data.time_zone}）`
          + ` · 上次：${pacificTime(last?.finished_at || last?.started_at)} ${autoResults[last?.result] || '—'}`
          + ` · 片区：成功 ${ds.filter(d => ['completed', 'skipped_empty'].includes(d.status)).length} / 共 ${ds.length}`
          + ` · 下次：${pacificTime(data.next_run_at)}`
          + (failures.length ? ` · 失败：${failureNames(failures)}` : '');
    } catch { if (!disposed) autoLine.textContent = '自动刷新 · 状态获取失败'; }
    finally { autoBusy = false; }
  }
  function dialog(title) {
    const el = node('dialog', undefined, root); el.className = 'data-dialog';
    const heading = node('div', undefined, el); heading.className = 'detail-heading';
    const h = node('h2', title, heading); h.id = `data-${title === '更新记录' ? 'runs' : 'refresh'}-title`;
    el.setAttribute('aria-labelledby', h.id);
    button('关闭', heading, () => el.close());
    const details = title === '更新记录' && actionHost && actionHost !== root ? node('section', undefined, el) : null;
    if (details) details.className = 'data-history-times';
    const content = node('div', undefined, el); content.setAttribute('aria-live', 'polite');
    let opener;
    el.addEventListener('close', () => { previewSequence++; (opener?.disabled ? progressButton : opener)?.focus(); });
    return { el, content, details, open(from) { opener = from; if (!el.open) el.showModal(); } };
  }
  const history = dialog('更新记录'), refresh = dialog('刷新数据');
  function renderFreshness() {
    const previousTimes = doc.getElementById('map-station-times')?.textContent || '';
    const detailHost = history.details || text;
    detailHost.replaceChildren();
    if (history.details) node('p', 'DMS 快照，非实时数据', detailHost);
    let details;
    if (actionHost && actionHost !== root) {
      details = node('details', undefined, detailHost); node('summary', '数据时间明细', details);
      const stationTimes = node('p', previousTimes, details); stationTimes.id = 'map-station-times';
    }
    const profileSummary = doc.getElementById('profile-data-summary');
    if (profileSummary) profileSummary.replaceChildren();
    const sourceHost = profileSummary || details || text;
    node('span', freshness?.notice || notice, sourceHost);
    node('span', ' · Last Updated：', sourceHost); time(freshness?.global?.newest_fetched_at, sourceHost);
    if (!details) { details = node('details', undefined, detailHost); node('summary', '数据时间明细', details); }
    for (const d of freshness?.districts ?? []) {
      const group = node('details', undefined, details);
      const summary = node('summary', `${districtName(d.id)} · 有数据 / 总数：${d.stations_with_data} / ${d.station_count} · 最新：`, group);
      time(d.newest_fetched_at, summary); node('span', ' · 最旧：', summary); time(d.oldest_fetched_at, summary);
      const list = node('ul', undefined, group);
      for (const s of freshness.stations.filter(s => s.district === d.id)) {
        const li = node('li', `${s.code}：`, list); time(s.fetched_at, li);
        if (s.scrape_disabled) node('span', ` · ${reasons[s.scrape_disabled] || s.scrape_disabled}`, li);
      }
    }
    const run = freshness?.source === 'json' ? null : freshness?.run;
    const auto = run?.auto_refresh, failures = auto?.failed || [];
    const autoLogin = failures.some(d => isLoginReason(d.stop_reason));
    const autoMessage = failures.length && !autoLogin
      ? `${Number(auto.day.slice(5, 7))}/${Number(auto.day.slice(8, 10))} 17:00 自动更新${failures.length === auto.district_count ? '失败' : '部分失败'}：${failureNames(failures)}。`
        + (failures.length === auto.district_count ? '' : '其余片区已更新，') + '当前显示的是各站点最近一次成功的数据。' : '';
    runMessage.textContent = run?.running ? '公用电脑正在更新数据，当前显示的是上次成功的数据'
      : autoLogin ? '' : autoMessage || (['stopped', 'abandoned'].includes(run?.last?.status)
        ? `最近一次更新失败（${formatUpdated(run.last.finished_at || run.last.started_at)}），当前显示的是上一次成功的数据` : '');
    renderLogin();
  }
  function renderLogin() {
    if (!showLoginNotice) { login.textContent = ''; return; }
    const reason = statusData?.progress?.stop_reason ?? statusData?.last_run?.stop_reason;
    const lastReason = freshness?.source !== 'json' ? freshness?.run?.last?.stop_reason : null;
    if (languageError(reason) || languageError(lastReason)) { login.textContent = languageNotice; return; }
    login.textContent = statusData?.needs_login || (freshness?.source !== 'json' && (freshness?.run?.last?.needs_login
      || freshness?.run?.auto_refresh?.failed?.some(d => isLoginReason(d.stop_reason)))) ? loginNotice : '';
  }
  async function loadFreshness() {
    if (freshBusy || disposed) return;
    freshBusy = true;
    try { freshness = await get('/api/freshness'); renderFreshness(); error.textContent = ''; }
    catch { error.textContent = '状态获取失败'; }
    finally { freshBusy = false; }
  }
  const historyButton = button('更新记录', actions, async () => {
    history.open(historyButton); history.content.replaceChildren(); node('p', '加载中…', history.content);
    try {
      const data = await get('/api/runs?limit=20'); history.content.replaceChildren();
      if (!data.runs.length) node('p', data.source === 'json' ? '暂无记录（当前为 JSON 后备模式）' : '暂无记录', history.content);
      for (const run of data.runs) {
        const item = node('section', undefined, history.content); item.className = 'data-run';
        const heading = node('p', undefined, item); heading.className = 'data-run-heading';
        const chip = node('span', runStates[run.status] || run.status, heading);
        chip.className = `data-run-chip data-run-chip-${['completed', 'running', 'stopped', 'abandoned'].includes(run.status) ? run.status : 'neutral'}`;
        const scope = node('span', scopeName(run.scope), heading); scope.className = 'data-run-scope';
        node('span', triggers[run.trigger] || run.trigger, heading);
        const dates = node('p', undefined, item); dates.className = 'data-run-muted';
        node('span', '开始：', dates); time(run.started_at, dates); node('span', ' · 结束：', dates); time(run.finished_at, dates);
        const counts = node('p', `站点：完成 ${run.counts?.completed ?? 0} · 跳过 ${run.counts?.skipped ?? 0} · 停止 ${run.counts?.stopped ?? 0} · 请求数 ${run.prod_api_requests ?? '—'}`, item);
        counts.className = 'data-run-muted';
        if (run.stop_reason) {
          const reason = node('p', `错误：${stopReasonName(run.stop_reason)}`, item);
          reason.className = 'data-run-error'; reason.title = run.stop_reason;
        }
      }
    } catch { history.content.replaceChildren(); node('p', '更新记录获取失败', history.content); }
  });
  if (actionHost && actionHost !== root) {
    const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'ui-icon map-history-icon');
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 2h14v20H5Z M8 7h8 M8 12h8 M8 17h5');
    icon.append(path); historyButton.prepend(icon);
  }
  function chooseScope() {
    previewSequence++; refresh.content.replaceChildren();
    const label = node('label', '选择范围 ', refresh.content), select = node('select', undefined, label);
    const all = node('option', '刷新全部', select); all.value = 'all'; select.value = 'all';
    for (const d of districts.filter(d => d.id !== 'unassigned')) {
      const option = node('option', d.name_zh, select); option.value = `district:${d.id}`;
    }
    const message = node('p', undefined, refresh.content);
    const next = button('下一步', refresh.content, async () => {
      next.disabled = true; const sequence = ++previewSequence;
      try {
        const scope = select.value, plan = await get(`/api/refresh/preview?scope=${encodeURIComponent(scope)}`);
        if (sequence === previewSequence && !disposed) confirmScope(scope, plan);
      } catch { if (sequence === previewSequence) message.textContent = '刷新范围获取失败'; }
      finally { next.disabled = false; }
    });
  }
  function confirmScope(scope, plan) {
    refresh.content.replaceChildren(); node('p', `本次范围：${scopeName(plan.scope)}`, refresh.content);
    for (const id of new Set(plan.stations.map(s => s.district))) {
      const stations = plan.stations.filter(s => s.district === id);
      node('p', `${districtName(id)} · 要处理的 Station（${stations.length}）：${stations.map(s => s.code).join('、')}`, refresh.content);
    }
    node('p', `要跳过的 Station（${plan.skipped.length}）`, refresh.content);
    for (const s of plan.skipped) node('p', `${districtName(s.district)} · ${s.code}：${reasons[s.reason] || s.reason}`, refresh.content);
    node('p', '正式刷新统一走 dms:scrape-stations，不要用旧的单 Station 命令。刷新期间请不要关闭公用电脑或弹出的浏览器窗口。', refresh.content);
    const message = node('p', undefined, refresh.content);
    let submitting = false;
    const start = button('确认开始', refresh.content, async () => {
      if (submitting) return;
      submitting = true; start.disabled = true; back.disabled = true;
      try {
        const response = await request('/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-NC-Refresh': '1' }, body: JSON.stringify({ scope }) });
        if (response.status === 202 || response.status === 409) {
          conflict.textContent = response.status === 409 ? '已有刷新进行中' : '';
          brief.textContent = '正在获取更新进度';
          polling = true; refresh.content.replaceChildren();
          node('p', brief.textContent, refresh.content);
          await loadStatus(); schedulePoll();
        } else message.textContent = response.status === 403 ? '无法开始刷新：请求未获授权。' : response.status === 400 ? '无法开始刷新：请求无效。' : '无法开始刷新，请检查本机服务。';
      } catch { message.textContent = '无法连接刷新服务'; }
      finally { submitting = false; start.disabled = false; back.disabled = false; }
    });
    const back = button('返回', refresh.content, chooseScope);
  }
  function renderProgress(data) {
    const p = data.progress || data.last_run || {};
    const station = `${p.station_index ?? '—'} / ${p.station_total ?? '—'}`;
    const route = `${p.route_index ?? '—'} / ${p.route_total ?? '—'}`;
    brief.textContent = `${states[data.state] || data.state} · ${districtName(p.district)} · ${p.station || '—'} · Station ${station} · Route ${route}`;
    refreshButton.disabled = data.state === 'running'; renderLogin();
    progressButton.hidden = data.state === 'idle';
    refresh.content.replaceChildren();
    if (conflict.textContent) node('p', conflict.textContent, refresh.content);
    node('p', brief.textContent, refresh.content);
    node('p', `当前阶段：${p.phase || '—'}`, refresh.content);
    node('span', '开始：', refresh.content); time(p.started_at, refresh.content);
    node('span', ' · 结束：', refresh.content); time(p.finished_at, refresh.content);
    const skipped = new Map([...(p.scope?.skipped || []), ...(freshness?.stations || []).filter(s => s.scrape_disabled).map(s => ({ code: s.code, reason: s.scrape_disabled }))].map(s => [s.code, s.reason]));
    for (const [key, name] of [['completed', '已完成'], ['skipped', '跳过'], ['failed', '失败']]) {
      const values = Array.isArray(p[key]) ? p[key] : [];
      node('p', `${name}的 Station：${values.map(s => {
        const code = typeof s === 'string' ? s : s.code;
        const reason = typeof s === 'object' ? s.reason : skipped.get(code);
        return key === 'skipped' && reason ? `${code}（${reasons[reason] || reason}）` : code;
      }).join('、') || '—'}`, refresh.content);
    }
    node('p', `最后错误：${p.stop_reason || '—'}`, refresh.content);
    if (languageError(p.stop_reason)) node('p', languageNotice, refresh.content);
    else if (data.needs_login) node('p', loginNotice, refresh.content);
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
          updated.replaceChildren(); button('数据已更新，点击重新加载', updated, reload);
        }
      } else { polling = false; cancel(pollTimer); }
    } catch { brief.textContent = '更新进度获取失败'; }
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
        autoLine = node('p', '自动刷新 · 加载中…', notices); autoLine.setAttribute('role', 'status');
        await loadAutoRefresh();
      }
      if (capabilities.refresh === true) {
        refreshButton = button('刷新数据', actions, () => {
          chooseScope(); refresh.open(refreshButton);
        });
        progressButton = button('查看更新进度', actions, () => {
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
  return { start, loadFreshness, loadStatus, dispose() { disposed = true; quotationSync.dispose(); polling = false; cancel(pollTimer); cancel(freshTimer); } };
}

if (globalThis.document?.getElementById('data-status')) {
  const status = createDataStatus({ showLoginNotice: !globalThis.document.getElementById('data-status').hasAttribute('data-hide-login-notice') }); status.start();
  globalThis.addEventListener('pagehide', () => status.dispose(), { once: true });
}
