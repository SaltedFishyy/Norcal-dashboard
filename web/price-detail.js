import { element } from './dom.js';
import { formatPrice, formatUpdated, formatValue } from './format.js';
import { tr, onLanguageChange } from './i18n.js';

const text = () => ({
  title: name => `${formatValue(name)} · ${tr('价格详情', 'Price Details')}`, close: tr('关闭', 'Close'), loading: tr('加载中…', 'Loading…'),
  empty: tr('该线路暂无报价', 'No quotes for this route'), missing: tr('该线路不在当前 DMS 数据中', 'This route is not in the current DMS data'), unavailable: tr('报价数据暂不可用', 'Quote data is currently unavailable'),
  network: tr('无法连接本地服务器 (server_unreachable)。', 'Cannot connect to the local server (server_unreachable).'), error: code => tr(`无法加载价格详情 (${code})。`, `Unable to load price details (${code}).`),
  zip: tr('适用 ZIP', 'ZIPs'), fleet: 'Fleet', effective: tr('生效日期 Effective Date', 'Effective Date'), end: tr('结束日期', 'End Date'),
  permanent: tr('长期有效', 'No end date'), undated: tr('未注明', 'Not specified'), remarks: tr('备注', 'Notes'), weight: tr('重量段', 'Weight Range'),
  first: tr('首票 / First Parcel', 'First Parcel'), additional: tr('续票 / Additional', 'Additional Parcel'), retry: tr('重试', 'Retry'),
  unquoted: zips => tr(`无当前报价的 ZIP：${zips.join(', ')}`, `ZIPs without a current quote: ${zips.join(', ')}`),
  extra: zips => tr(`报价中有、DMS 当前不在此线路的 ZIP：${zips.join(', ')}`, `Quoted ZIPs not currently on this route in DMS: ${zips.join(', ')}`),
  upcoming: item => tr(`下次生效：${item.effective_from}（${item.postal_codes.length} 个 ZIP）`, `Next effective: ${item.effective_from} (${item.postal_codes.length} ${item.postal_codes.length === 1 ? 'ZIP' : 'ZIPs'})`),
  updated: value => tr(`报价更新于 ${formatUpdated(value)}`, `Quotes updated ${formatUpdated(value)}`),
});
const codes = new Set(['invalid_route_id', 'internal_error', 'not_found', 'method_not_allowed']);
let sequence = 0, trigger, dialog, content, title, station, paint = null, currentRow;
onLanguageChange(() => {
  if (!dialog?.open) return;
  const top = dialog.scrollTop, left = dialog.scrollLeft, close = dialog.querySelector('button');
  title.textContent = text().title(currentRow.route_name);
  close.textContent = text().close; close.setAttribute('aria-label', tr('关闭价格详情', 'Close price details'));
  paint?.();
  dialog.scrollTop = top; dialog.scrollLeft = left;
});
function initialize() {
  if (dialog?.ownerDocument === document) return;
  dialog = element('dialog'); dialog.id = 'price-detail';
  dialog.setAttribute('aria-labelledby', 'price-detail-title');
  title = element('h2'); title.id = 'price-detail-title';
  station = element('p', '', 'detail-note');
  content = element('div'); content.setAttribute('aria-live', 'polite');
  const heading = element('div', undefined, 'detail-heading'), close = element('button', text().close);
  close.type = 'button'; close.setAttribute('aria-label', tr('关闭价格详情', 'Close price details'));
  heading.append(title, close); dialog.append(heading, station, content); document.body.append(dialog);
  const dismiss = () => { sequence++; dialog.close(); };
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
  });
  dialog.addEventListener('close', () => { sequence++; paint = null; trigger?.focus(); trigger = undefined; });
}
function render(data, highlightZip, scrollToTarget = true) {
  const labels = text();
  content.replaceChildren();
  let target;
  if (!data.groups.length) content.append(element('p', labels.empty, 'detail-status'));
  for (const group of data.groups) {
    const section = element('section', undefined, 'price-group');
    if (highlightZip !== undefined && group.postal_codes.includes(highlightZip)) {
      section.className += ' price-group-highlight'; target ??= section;
    }
    const info = element('dl', undefined, 'metrics detail-metrics');
    for (const [label, value] of [
      [labels.zip, group.postal_codes.join(', ')], [labels.fleet, group.fleet_name],
      [labels.effective, group.effective_from === null ? labels.undated : group.effective_from], [labels.end, group.end_date ?? labels.permanent],
      ...(group.remarks == null ? [] : [[labels.remarks, group.remarks]]),
    ]) {
      const item = element('div'); item.append(element('dt', label), element('dd', formatValue(value))); info.append(item);
    }
    const scroll = element('div', undefined, 'price-table-scroll'); scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', `${labels.title(data.route_name)} · ${group.postal_codes.join(', ')}`);
    const table = element('table'), head = element('thead'), header = element('tr'), body = element('tbody');
    for (const label of [labels.weight, labels.first, labels.additional]) {
      const th = element('th', label); th.setAttribute('scope', 'col'); header.append(th);
    }
    head.append(header);
    for (const band of data.weight_bands) {
      const row = element('tr'), th = element('th', tr(band.label_zh, band.label_en || band.label_zh)); th.setAttribute('scope', 'row');
      row.append(th, element('td', formatPrice(group.first[band.code]), 'numeric'), element('td', formatPrice(group.additional[band.code]), 'numeric'));
      body.append(row);
    }
    table.append(head, body); scroll.append(table); section.append(info, scroll); content.append(section);
  }
  for (const [values, label] of [[data.unquoted_postal_codes, labels.unquoted], [data.extra_quoted_postal_codes, labels.extra]]) {
    if (values?.length) content.append(element('p', label(values), 'detail-note'));
  }
  for (const item of data.upcoming || []) content.append(element('p', labels.upcoming(item), 'detail-note'));
  if (data.updated_at) content.append(element('p', labels.updated(data.updated_at), 'detail-note'));
  if (scrollToTarget) target?.scrollIntoView({ block: 'center' });
}

export async function openPriceDetail(row, source = document.activeElement, options = {}) {
  initialize(); trigger = source; currentRow = row;
  const labels = text(), close = dialog.querySelector('button');
  close.textContent = labels.close; close.setAttribute('aria-label', tr('关闭价格详情', 'Close price details'));
  const current = ++sequence;
  title.textContent = labels.title(row.route_name); station.textContent = formatValue(row.station);
  paint = () => content.replaceChildren(element('p', text().loading, 'detail-status')); paint();
  content.setAttribute('aria-busy', 'true');
  if (!dialog.open) dialog.showModal();
  const error = message => {
    paint = () => {
    const retry = element('button', text().retry); retry.type = 'button';
    retry.addEventListener('click', () => openPriceDetail(row, source, options));
    content.replaceChildren(element('p', message(), 'detail-status'), retry);
    }; paint();
  };
  try {
    const response = await fetch(`/api/route-quotations?route_id=${encodeURIComponent(row.route_id)}`, { cache: 'no-store' });
    const data = await response.json();
    if (current !== sequence) return;
    if (response.status === 200 && Array.isArray(data?.groups) && Array.isArray(data?.weight_bands)) {
      paint = () => render(data, options.highlightZip, false);
      render(data, options.highlightZip);
    }
    else if (response.status === 404) error(() => text().missing);
    else if (response.status === 503) error(() => text().unavailable);
    else error(() => text().error(codes.has(data?.error) ? data.error : 'internal_error'));
  } catch {
    if (current === sequence) error(() => text().network);
  } finally {
    if (current === sequence) content.setAttribute('aria-busy', 'false');
  }
}
