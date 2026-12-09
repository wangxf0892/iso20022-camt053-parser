// ============================================================================
// Minimal date helpers used by the parser.
// ============================================================================

/** Strip time portion — returns YYYY-MM-DD from YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss. */
export function stripTime(s: string): string {
  if (!s) return ''
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : ''
}

/** Parse YYYY-MM-DD to Date (local). Returns Invalid Date on failure. */
export function parseIsoDate(s: string): Date {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return new Date(NaN)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}
