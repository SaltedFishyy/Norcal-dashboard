export const rowKey = (row, all) => all ? `${row.station}:${row.route_id}` : String(row.route_id);

export function mergeProfiles(results) {
  const stations = results.map(({ code, data }) => ({
    code, status: !data ? 'error' : data.empty === true ? 'empty' : 'ok',
    fetched_at: data?.fetched_at ?? null, total: data?.total ?? 0,
  }));
  const timestamps = stations.map(station => station.fetched_at).filter(Boolean);
  return {
    all: true, fetched_at: timestamps.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
    total: results.reduce((sum, { data }) => sum + (data?.total ?? 0), 0),
    rows: results.flatMap(({ data }) => data?.rows ?? []),
    empty: results.every(({ data }) => data?.empty === true), stations,
  };
}

export function profileGroups(stations, rows, sortRows, sort, filtered) {
  return stations.map(station => ({
    ...station, rows: sortRows(rows.filter(row => row.station === station.code), sort),
  })).filter(group => group.rows.length || (!filtered && (group.status === 'empty' || group.status === 'error')));
}

export function stationUpdateTitle(stations, formatUpdated) {
  return stations.filter(station => station.fetched_at)
    .map(station => `${station.code} ${formatUpdated(station.fetched_at)}`).join(' · ');
}
