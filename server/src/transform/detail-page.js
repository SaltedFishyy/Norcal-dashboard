import { difficultyFromCode, SchemaError } from './difficulty.js';

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const EXPERIENCED_PPH_SOURCE = 'experiencedDeliveredPph';

function checkedDifficulty(name, code) {
  let difficulty;
  try { difficulty = difficultyFromCode(code); } catch { throw new SchemaError('\u96be\u5ea6\u540d\u79f0\u4e0e\u4ee3\u7801\u4e0d\u4e00\u81f4'); }
  if (name === undefined || code === undefined || name !== difficulty.name) throw new SchemaError('\u96be\u5ea6\u540d\u79f0\u4e0e\u4ee3\u7801\u4e0d\u4e00\u81f4');
  return difficulty;
}

export function normalizeDetailHeader(body) {
  if (!object(body) || !object(body.data)) return body;
  const data = body.data;
  if (!Object.hasOwn(data, 'roadAreaDifficultyName') && typeof data.roadAreaDifficultyCode !== 'number') return body;
  const difficulty = checkedDifficulty(data.roadAreaDifficultyName, data.roadAreaDifficultyCode);
  return { ...body, data: { ...data, roadAreaDifficulty: difficulty.name, roadAreaDifficultyCode: difficulty.code } };
}

export function normalizeDetailContent(body) {
  if (!object(body) || !Array.isArray(body.data)) return body;
  let changed = false;
  const data = body.data.map((row) => {
    if (!object(row) || (!Object.hasOwn(row, 'postalCodeDifficultyName') && !Object.hasOwn(row, 'postalCodeDifficultyCode'))) return row;
    const difficulty = checkedDifficulty(row.postalCodeDifficultyName, row.postalCodeDifficultyCode);
    if (!Object.hasOwn(row, EXPERIENCED_PPH_SOURCE)) throw new SchemaError('\u7f3a\u5c11 experiencedDeliveredPph');
    changed = true;
    return { ...row, postalCodeDifficulty: difficulty.name,
      postalCodeTag: typeof row.postalCodeTag === 'number' && Number.isFinite(row.postalCodeTag) ? String(row.postalCodeTag) : row.postalCodeTag,
      experiencedPph: row[EXPERIENCED_PPH_SOURCE], assignedRouteAreaFirstOrderMileage: null, safetyLevel: null };
  });
  return changed ? { ...body, data } : body;
}

export function normalizeCapacityContent(body) {
  if (!object(body) || !Array.isArray(body.data)) return body;
  let changed = false;
  const data = body.data.map((row) => {
    if (!object(row) || typeof row.receiptQty !== 'string' || !/^\d+(?:\.\d+)?$/.test(row.receiptQty)) return row;
    changed = true;
    return { ...row, receiptQty: Number(row.receiptQty) };
  });
  return changed ? { ...body, data } : body;
}
