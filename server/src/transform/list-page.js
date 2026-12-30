export function normalizeListPage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) return body;
  const data = { ...body.data };
  if (!Object.hasOwn(data, 'records') && Array.isArray(data.list)) data.records = data.list;
  if (Array.isArray(data.list)) delete data.list;
  for (const key of ['total', 'current', 'size']) {
    const value = data[key];
    if (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))) data[key] = Number(value);
  }
  return { ...body, data };
}
