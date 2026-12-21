import { bangkokToday, query } from './db';
import { isIsoDate, rowsFromGrouped } from './report';

export async function loadDailyReportRows(dateParam: string | null) {
  const date = isIsoDate(dateParam) ? dateParam : await bangkokToday();
  const grouped = await query<{ unit: string; status: string; n: number }>(
    `SELECT unit, status, count(*)::int AS n
       FROM items
      WHERE report_date = $1::date
        AND status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')
      GROUP BY unit, status`,
    [date],
  );
  const rows = rowsFromGrouped(grouped, date);
  return { date, rows };
}
