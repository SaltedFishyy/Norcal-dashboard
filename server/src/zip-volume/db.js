const columns = ['report_date', 'station_code', 'postal_code', 'total_pieces', 'delivered', 'exception_pieces',
  'in_delivery', 'delivery_rate', 'exception_rate', 'main_dsp', 'main_dsp_pieces', 'dsp_count', 'run_time_raw'];
const mutable = columns.slice(3);
export async function upsertZipVolumes(client, rows) {
  const counts = { inserted: 0, updated: 0, unchanged: 0 };
  try {
    await client.query('BEGIN');
    for (let start = 0; start < rows.length; start += 500) {
      const batch = rows.slice(start, start + 500);
      const params = batch.flatMap(row => columns.map(column => row[column] ?? null));
      const values = batch.map((_, i) => `(${columns.map((_, j) => `$${i * columns.length + j + 1}`).join(',')})`).join(',');
      const result = await client.query(`INSERT INTO zip_daily_volumes (${columns.join(',')}) VALUES ${values}
        ON CONFLICT (report_date, station_code, postal_code) DO UPDATE SET
        ${mutable.map(column => `${column}=EXCLUDED.${column}`).join(',')}, updated_at=now()
        WHERE (${mutable.map(column => `zip_daily_volumes.${column}`).join(',')}) IS DISTINCT FROM
          (${mutable.map(column => `EXCLUDED.${column}`).join(',')})
        RETURNING (xmax = 0) AS inserted`, params);
      for (const row of result.rows) counts[row.inserted ? 'inserted' : 'updated']++;
      counts.unchanged += batch.length - result.rowCount;
    }
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const sanitized = new Error('zip_volume_upsert_failed');
    if (typeof error.code === 'string' && /^[A-Z0-9]{5}$/.test(error.code)) sanitized.code = error.code;
    throw sanitized;
  }
}
