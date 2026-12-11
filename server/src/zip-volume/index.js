export function buildVolumeIndex(rows, { today }) {
  if (!rows.length) return null;
  const reportDate = rows.reduce((latest, row) => row.report_date > latest ? row.report_date : latest, '');
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${reportDate}T00:00:00Z`)) / 86400000;
  if (!Number.isFinite(age) || age > 2) return null;
  return { reportDate, values: new Map(rows.filter(row => row.report_date === reportDate)
    .map(row => [`${row.station_code}|${row.postal_code}`, row.total_pieces])) };
}

export function zipVolume(index, station, postalCode, dmsValue) {
  const key = `${station}|${postalCode}`;
  if (index?.values.has(key)) return { zip_volume: index.values.get(key), zip_volume_source: 'daily_report', zip_volume_report_date: index.reportDate };
  if (typeof dmsValue === 'number' && Number.isFinite(dmsValue)) return { zip_volume: dmsValue, zip_volume_source: 'dms', zip_volume_report_date: null };
  return { zip_volume: null, zip_volume_source: null, zip_volume_report_date: null };
}

export function routeVolume(index, station, postalCodes, detailZips, fallbackPickupVolume) {
  const values = postalCodes.map(postal => zipVolume(index, station, postal,
    detailZips.find(zip => zip.postal_code === postal)?.pickup_volume_daily)).filter(value => value.zip_volume !== null);
  if (!values.length) return { total_volume: fallbackPickupVolume ?? null,
    total_volume_source: fallbackPickupVolume != null ? 'dms' : null, total_volume_report_date: null };
  const sources = new Set(values.map(value => value.zip_volume_source));
  return { total_volume: values.reduce((sum, value) => sum + value.zip_volume, 0),
    total_volume_source: sources.size > 1 ? 'mixed' : values[0].zip_volume_source,
    total_volume_report_date: sources.has('daily_report') ? index.reportDate : null };
}
