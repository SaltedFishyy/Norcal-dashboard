import { CaptureError, SelectorError } from '../dms/portrait-page.js';
import { StationMismatchError } from '../dms/station-switch.js';

export function selectBatchRoutes(body, station) {
  if (!Array.isArray(body?.data?.records)) throw new CaptureError();
  const names = new Set(), ids = new Set();
  return body.data.records.filter(row => row?.transitStationName === station).map(row => {
    const routeName = row.roadAreaName, rawId = row.roadAreaId;
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(typeof routeName === 'string' ? routeName : '')
      || !(typeof rawId === 'number' || typeof rawId === 'string' && /^\d+$/.test(rawId))) throw new CaptureError();
    const routeId = Number(rawId);
    if (!Number.isSafeInteger(routeId) || routeId < 1 || names.has(routeName) || ids.has(routeId)) throw new CaptureError();
    names.add(routeName); ids.add(routeId);
    return { route_id: routeId, route_name: routeName, result: 'not_run', zip_count: null, detail_requests: 0,
      locate_method: null, attempts: [] };
  });
}


export function validateStationList(body, station, { pageNumber, total } = {}) {
  if (!(body?.success === true || body?.code === 200) || !Array.isArray(body?.data?.records)
    || !Number.isSafeInteger(body.data.total) || body.data.total < 0
    || total !== undefined && body.data.total !== total
    || body.data.current !== pageNumber || body.data.size !== 100) throw new CaptureError();
  if (body.data.records.some(record => record?.transitStationName !== station)) throw new StationMismatchError();
  const expected = Math.min(100, Math.max(0, body.data.total - (pageNumber - 1) * 100));
  if (body.data.records.length !== expected) throw new CaptureError();
  selectBatchRoutes(body, station);
}


export function guardRouteNameQuery({ queryName, pageNumber, station, body, total, assertStation, context }) {
  return async (...params) => {
    if (pageNumber !== 1) throw new SelectorError('L5 不可用于第 2 页以后');
    const result = await queryName(...params);
    await assertStation(context, station);
    if (!params[1]) {
      validateStationList(result, station, { pageNumber: 1, total });
      if (JSON.stringify(result.data.records) !== JSON.stringify(body.data.records)) throw new CaptureError();
    } else if (!(result.success === true || result.code === 200)
      || result.data.records.some(row => row.transitStationName !== station)) throw new StationMismatchError();
    return result;
  };
}
