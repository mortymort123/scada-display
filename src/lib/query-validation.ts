export function validateRawQuery(sql: string): { valid: boolean; error?: string } {
  const trimmed = sql.trim();
  if (!trimmed) return { valid: false, error: 'Query must not be empty' };

  const normalized = trimmed.toUpperCase();

  const forbidden = [
    'INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ',
    'TRUNCATE ', 'CREATE ', 'GRANT ', 'REVOKE ', 'COPY ', 'EXECUTE ',
    'PG_SLEEP', 'PG_READ_FILE', 'LO_IMPORT', 'LO_EXPORT',
  ];

  for (const kw of forbidden) {
    if (normalized.includes(kw)) {
      return { valid: false, error: `Query must not contain ${kw.trim()}` };
    }
  }

  if (!normalized.startsWith('SELECT') && !normalized.startsWith('WITH')) {
    return { valid: false, error: 'Query must start with SELECT or WITH' };
  }

  return { valid: true };
}
