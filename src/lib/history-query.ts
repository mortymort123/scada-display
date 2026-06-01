export type TimeWindow = '1h' | '6h' | '24h' | '7d' | '30d';

export const WINDOW_BUCKET_SECONDS: Record<TimeWindow, number> = {
  '1h':  60,
  '6h':  60,
  '24h': 300,
  '7d':  3600,
  '30d': 14400,
};

const WINDOW_INTERVAL: Record<TimeWindow, string> = {
  '1h':  '1 hour',
  '6h':  '6 hours',
  '24h': '24 hours',
  '7d':  '7 days',
  '30d': '30 days',
};

const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

export function validateIdentifier(name: string): void {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
}

export interface HistoryQueryParams {
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  filterValue: string;
  window: TimeWindow;
}

export interface HistoryQueryResult {
  text: string;
  values: [number, string];
}

export function buildHistoryQuery(params: HistoryQueryParams): HistoryQueryResult {
  const { table, valueColumn, timeColumn, filterColumn, filterValue, window } = params;

  validateIdentifier(table);
  validateIdentifier(valueColumn);
  validateIdentifier(timeColumn);
  validateIdentifier(filterColumn);

  const bucketSeconds = WINDOW_BUCKET_SECONDS[window];
  const interval = WINDOW_INTERVAL[window];

  const text = `
    WITH history AS (
      SELECT
        to_timestamp(
          floor(extract(epoch from "${timeColumn}") / $1) * $1
        ) AS bucket,
        AVG("${valueColumn}") AS value,
        MIN("${valueColumn}") AS min_value,
        MAX("${valueColumn}") AS max_value
      FROM "${table}"
      WHERE "${filterColumn}" = $2
        AND "${timeColumn}" >= NOW() - INTERVAL '${interval}'
      GROUP BY bucket
      ORDER BY bucket ASC
    ),
    agg AS (
      SELECT
        MIN("${valueColumn}") AS min,
        MAX("${valueColumn}") AS max,
        AVG("${valueColumn}") AS avg,
        STDDEV("${valueColumn}") AS stddev
      FROM "${table}"
      WHERE "${filterColumn}" = $2
        AND "${timeColumn}" >= NOW() - INTERVAL '${interval}'
    )
    SELECT
      (SELECT json_agg(history ORDER BY bucket) FROM history) AS data,
      (SELECT row_to_json(agg) FROM agg) AS stats
  `;

  return { text, values: [bucketSeconds, filterValue] };
}
