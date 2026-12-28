import { difficultyLevel, difficultyLabel } from './difficulty.js';
import { formatUpdated, PRODUCT_NAME } from './format.js';
import { tr, onLanguageChange } from './i18n.js';

const zhMapText = {
  coverageToggle: '地图覆盖率 · 缺少边界的邮编',
  coverageToggleValue: value => `覆盖率 ${value} · 缺少边界的邮编`,
  displayPanel: '显示',
  layers: '图层',
  fillOpacity: '区块深浅',
  showZipLabels: '邮编',
  showRouteLabels: '线路编号',
  pieceUnit: '件', routePickupVolume: '总单量',
  routeCount: count => `${count} 条线路`,
  filteredRouteCount: (shown, total, volume) => `显示 ${shown} / ${total} 条线路 · ${volume} 件`,
  filteredNoMatch: '当前筛选下没有匹配的线路',
  firstPrice: '首票价格', priceDetail: '价格详情',
  retainedZip: zip => `已保留 ZIP ${zip}，按 Enter 在当前范围重新查询`,
  allDsp: '全部 DSP',
  byDsp: '按 DSP', byStation: '按站点', unassignedDsp: '未分配',
  dspRouteGroup: (key, count) => `${key} · ${count} 条线路`,
  byRoute: '按线路', byDifficulty: '按难易度', byPrice: '按价格', colorMode: '地图颜色模式',
  legendPrice: '按价格（首票 0–1 lb）', legendNoPrice: '无报价', legendPriceEmpty: '该片区暂无报价',
  routePph: '线路 PPH', routeDifficulty: '线路难度', zipDifficulty: 'ZIP 难度',
  legendRoute: '颜色：线路难度',
  legendZipNote: name => `${name} 的区块显示 ZIP 难度`,
  legendClear: '清除', legendClearLabel: '清除图例筛选', legendOption: (label, count) => `${label}，${count} 条线路`,
  legendRouteCount: count => `${count} 条线路 · 颜色对应左侧列表`,
  legendRouteStates: ['选中', '当前范围', '其他'],
  legendItems: ['S 极难', 'A 难', 'B 中', 'C 易', 'D 极易', '无数据'],
  missingDetail: '暂无 ZIP 难度数据',
  detailAvailable: (count, time) => `ZIP 难度：已有 ${count} 个 ZIP · 更新于 ${formatUpdated(time)}`,
  invalidDetail: '线路详情文件无效，ZIP 难度不可用',
  title: '线路地图', station: '站点', route: '线路', routes: '线路', zip: '邮编', zipLabel: 'ZIP', dsp: 'DSP', experiencedPph: '熟手 PPH', pickupDaily: '总单量', pickupVolume: '总单量', pph: 'PPH',
  profiles: '线路档案', snapshot: 'DMS 快照，非实时数据', updated: '数据更新时间', topUpdated: '更新于',
  search: '搜索线路、DSP 或邮编', zipHint: '输入完整 5 位邮编可搜索邮编', noMatch: '未找到匹配线路',
  fit: '定位站点', clear: '清除选择', summary: '线路概览', currentZip: '当前邮编',
  zoomIn: '放大', zoomOut: '缩小',
  coverage: '地图覆盖率', missing: '缺少边界的邮编', reason: '原因', retry: '重试',
  zipCount: 'ZIP 数', mapped: count => `已上图 ${count}`,
  missingTitle: count => `缺少边界的邮编 (${count})`,
  coverageCount: (mapped, total) => `${mapped} / ${total} ZIP 已上图`,
  missingCount: (absent, unchecked) => `${absent} 无 Census ZCTA · ${unchecked} 需重新生成边界`,
  noZcta: '无 Census ZCTA', notChecked: '边界数据未覆盖（需重新生成）',
  boundaries: (dataset, vintage) => `边界来源：${dataset} (${vintage})`,
  noMissing: '没有缺少边界的邮编。', noMapped: '该线路暂无已上图边界',
  loadingStations: '正在加载站点…', loadingStation: station => `正在加载 ${station} 线路地图…`,
  loaded: station => `${station} 线路地图已加载。`, noRoutes: '暂无数据：该站点没有线路邮编。',
  noBoundaries: '暂无已上图边界，请查看缺少边界的邮编清单。', noStations: '暂无数据：没有站点快照。',
  noData: (station, code) => `${station || '所有站点'} 暂无数据 (${code})。`,
  loadError: code => code === 'postal_codes_missing' ? '无法加载线路地图：该站点缺少线路邮编数据，请联系管理员更新。' : '无法加载线路地图。',
  loadErrorTechnical: (code, station) => code === 'postal_codes_missing' ? `${code}\nnpm run dms:scrape -- --station ${station}` : code,
  networkError: '无法从本地服务器加载线路地图 (network_error)。',
  stationsError: '无法从本地服务器加载站点 (network_error)。',
  zipLoading: zip => `正在搜索邮编 ${zip}…`, zipError: code => `邮编搜索失败 (${code})。`,
  basemapError: '底图尚未安装或暂不可用，请参阅 docs/features/route-map.md（RM2 底图生成）。',
  mapLabel: '线路邮编覆盖地图',
  boundaryNote: 'ZCTA 是 USPS ZIP 区域的近似边界，不能用于具体地址的线路分配。',
  noscript: '请启用 JavaScript 以加载本地线路地图。',
  crossStation: '以下 ZIP 同时出现在多个站点：',
  statuses: {
    multi_station: '多个站点',
    covered: '有线路覆盖', covered_no_boundary: '有线路覆盖', uncovered: '当前无线路覆盖',
    no_boundary: '暂无可用边界数据', out_of_range: '不在支持范围内',
  },
  zipNotes: { out_of_range: '支持范围：CA / NV / OR' },
};

export function localizeMap(doc) {
  for (const node of doc.querySelectorAll('[data-map-text]')) node.textContent = mapText[node.dataset.mapText];
  doc.title = `${mapText.title} · ${PRODUCT_NAME}`;
  doc.getElementById('map-search').placeholder = mapText.search;
  doc.getElementById('route-map').setAttribute('aria-label', mapText.mapLabel);
  doc.getElementById('map-station').setAttribute('aria-label', mapText.station);
  doc.getElementById('map-routes').setAttribute('aria-label', mapText.route);
}

export const routeDifficultyText = value => difficultyLevel(value) ? difficultyLabel(value) : '—';

const zhWarehouseText = {
  manage: '管理仓库', legend: '仓库', markerTitle: (station, address) => `仓库：${station || address}`,
  address: 'Address', district: 'District', station: 'Station',
  close: '关闭', current: '当前片区', all: '全部仓库', add: '添加仓库', edit: '编辑', delete: '删除',
  save: '保存', cancel: '取消', unspecified: '不指定', chooseDistrict: '请选择片区',
  readonly: '当前服务未开启仓库编辑', empty: '暂无仓库', loading: '正在加载仓库…',
  loadError: '仓库信息暂时无法加载', saveError: '保存失败，请稍后重试',
  unknownDistrict: '片区不存在 / Unknown District', unknownStation: '站点不存在',
  manual: '手动输入坐标', latitude: '纬度', longitude: '经度',
  duplicate: '可能重复：', far: km => `位置距离所选片区约 ${km} km，请确认地址是否正确`,
  matched: address => `识别地址：${address}`, located: address => `已定位：${address}`,
  confirmSave: '确认保存', back: '返回修改',
  savedTo: district => `已保存到 ${district}`, view: '查看仓库',
  deleteConfirm: (station, address) => `确定删除${station ? ` ${station} 仓库` : '这个仓库'}？\n${address}`,
  invalid: fields => `请检查字段：${fields.join('、')}`,
  errors: {
    geocode_failed: '地址无法识别', geocode_ambiguous: '地址无法识别',
    geocode_unavailable: '定位服务暂时不可用', station_not_in_district: '站点不属于所选片区',
    district_not_found: '片区不存在，请重新选择',
    warehouse_changed: '仓库已被其他人修改，请重新加载后再编辑', warehouse_not_found: '仓库已不存在',
  },
};

const enMapText = {
  coverageToggle: 'Map Coverage · ZIPs Missing Boundaries',
  coverageToggleValue: value => `Coverage ${value} · ZIPs Missing Boundaries`,
  displayPanel: 'Display', layers: 'Layers', fillOpacity: 'Area Opacity', showZipLabels: 'ZIPs', showRouteLabels: 'Route Numbers',
  pieceUnit: 'pcs', routePickupVolume: 'Total Volume',
  routeCount: count => `${count} ${count === 1 ? 'route' : 'routes'}`,
  filteredRouteCount: (shown, total, volume) => `Showing ${shown} / ${total} ${total === 1 ? 'route' : 'routes'} · ${volume} pcs`,
  filteredNoMatch: 'No routes match the current filter', firstPrice: 'First Parcel Price', priceDetail: 'Price Details',
  retainedZip: zip => `ZIP ${zip} retained. Press Enter to search again in the current scope`,
  allDsp: 'All DSPs', byDsp: 'By DSP', byStation: 'By Station', unassignedDsp: 'Unassigned',
  dspRouteGroup: (key, count) => `${key} · ${count} ${count === 1 ? 'route' : 'routes'}`,
  byRoute: 'By Route', byDifficulty: 'By Difficulty', byPrice: 'By Price', colorMode: 'Map color mode',
  legendPrice: 'By Price (First Parcel 0–1 lb)', legendNoPrice: 'No Quote', legendPriceEmpty: 'No quotes available for this district',
  routePph: 'Route PPH', routeDifficulty: 'Route Difficulty', zipDifficulty: 'ZIP Difficulty',
  legendRoute: 'Color: Route Difficulty', legendZipNote: name => `${name} areas show ZIP Difficulty`,
  legendClear: 'Clear', legendClearLabel: 'Clear legend filter', legendOption: (label, count) => `${label}, ${count} ${count === 1 ? 'route' : 'routes'}`,
  legendRouteCount: count => `${count} ${count === 1 ? 'route' : 'routes'} · colors match the list`,
  legendRouteStates: ['Selected', 'Current scope', 'Other'],
  legendItems: ['S Very Hard', 'A Hard', 'B Medium', 'C Easy', 'D Very Easy', 'No data'],
  missingDetail: 'No ZIP Difficulty data available',
  detailAvailable: (count, time) => `ZIP Difficulty: ${count} ${count === 1 ? 'ZIP' : 'ZIPs'} · Updated ${formatUpdated(time)}`,
  invalidDetail: 'Invalid route detail file; ZIP Difficulty unavailable',
  title: 'Route Map', station: 'Station', route: 'Route', routes: 'Routes', zip: 'ZIP', zipLabel: 'ZIP', dsp: 'DSP', experiencedPph: 'Experienced PPH', pickupDaily: 'Total Volume', pickupVolume: 'Total Volume', pph: 'PPH',
  profiles: 'Route Profiles', snapshot: 'DMS snapshot, not real-time data', updated: 'Data updated', topUpdated: 'Updated',
  search: 'Search routes, DSPs or ZIPs', zipHint: 'Enter a complete 5-digit ZIP to search', noMatch: 'No matching routes',
  fit: 'Locate Station', clear: 'Clear selection', summary: 'Route Overview', currentZip: 'Current ZIP', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
  coverage: 'Map Coverage', missing: 'ZIPs Missing Boundaries', reason: 'Reason', retry: 'Retry',
  zipCount: 'ZIP count', mapped: count => `Mapped ${count}`, missingTitle: count => `ZIPs Missing Boundaries (${count})`,
  coverageCount: (mapped, total) => `${mapped} / ${total} ${total === 1 ? 'ZIP' : 'ZIPs'} mapped`,
  missingCount: (absent, unchecked) => `${absent} without Census ZCTA · ${unchecked} require boundary regeneration`,
  noZcta: 'No Census ZCTA', notChecked: 'Not covered by boundary data (regeneration required)',
  boundaries: (dataset, vintage) => `Boundary source: ${dataset} (${vintage})`,
  noMissing: 'No ZIPs are missing boundaries.', noMapped: 'No mapped boundaries for this route',
  loadingStations: 'Loading stations…', loadingStation: station => `Loading ${station} route map…`,
  loaded: station => `${station} route map loaded.`, noRoutes: 'No data: this station has no route ZIPs.',
  noBoundaries: 'No mapped boundaries available. See the list of ZIPs missing boundaries.', noStations: 'No data: no station snapshots.',
  noData: (station, code) => `No data for ${station || 'all stations'} (${code}).`,
  loadError: code => code === 'postal_codes_missing' ? 'Unable to load route map: this station is missing route ZIP data. Contact an administrator to update it.' : 'Unable to load route map.',
  loadErrorTechnical: (code, station) => code === 'postal_codes_missing' ? `${code}\nnpm run dms:scrape -- --station ${station}` : code,
  networkError: 'Unable to load route map from the local server (network_error).', stationsError: 'Unable to load stations from the local server (network_error).',
  zipLoading: zip => `Searching for ZIP ${zip}…`, zipError: code => `ZIP search failed (${code}).`,
  basemapError: 'Basemap is not installed or is temporarily unavailable. See docs/features/route-map.md (RM2 basemap generation).',
  mapLabel: 'Route ZIP coverage map', boundaryNote: 'ZCTAs approximate USPS ZIP areas and cannot be used to assign routes to specific addresses.',
  noscript: 'Enable JavaScript to load the local route map.', crossStation: 'The following ZIPs appear in multiple stations:',
  statuses: { multi_station: 'Multiple stations', covered: 'Covered by a route', covered_no_boundary: 'Covered by a route', uncovered: 'Not covered by a route', no_boundary: 'No boundary data available', out_of_range: 'Outside the supported area' },
  zipNotes: { out_of_range: 'Supported area: CA / NV / OR' },
};

const enWarehouseText = {
  manage: 'Manage Warehouses', legend: 'Warehouse', markerTitle: (station, address) => `Warehouse: ${station || address}`,
  address: 'Address', district: 'District', station: 'Station', close: 'Close', current: 'Current District', all: 'All Warehouses', add: 'Add Warehouse', edit: 'Edit', delete: 'Delete',
  save: 'Save', cancel: 'Cancel', unspecified: 'Unspecified', chooseDistrict: 'Select a district',
  readonly: 'Warehouse editing is not enabled on this service', empty: 'No warehouses', loading: 'Loading warehouses…',
  loadError: 'Warehouse information is temporarily unavailable', saveError: 'Save failed. Please try again later',
  unknownDistrict: 'Unknown District', unknownStation: 'Unknown Station', manual: 'Enter coordinates manually', latitude: 'Latitude', longitude: 'Longitude',
  duplicate: 'Possible duplicate: ', far: km => `Location is about ${km} km from the selected district. Please confirm the address`,
  matched: address => `Recognized address: ${address}`, located: address => `Located: ${address}`,
  confirmSave: 'Confirm Save', back: 'Back to Edit', savedTo: district => `Saved to ${district}`, view: 'View Warehouse',
  deleteConfirm: (station, address) => `Delete ${station ? `${station} warehouse` : 'this warehouse'}?\n${address}`,
  invalid: fields => `Check fields: ${fields.join(', ')}`,
  errors: { geocode_failed: 'Address could not be recognized', geocode_ambiguous: 'Address could not be recognized', geocode_unavailable: 'Location service is temporarily unavailable', station_not_in_district: 'Station is not in the selected district', district_not_found: 'District not found. Please select again', warehouse_changed: 'Warehouse was modified by someone else. Reload before editing', warehouse_not_found: 'Warehouse no longer exists' },
};

export let mapText = tr(zhMapText, enMapText);
export let warehouseText = tr(zhWarehouseText, enWarehouseText);
onLanguageChange(() => {
  mapText = tr(zhMapText, enMapText);
  warehouseText = tr(zhWarehouseText, enWarehouseText);
});
