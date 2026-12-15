const DATE_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/**
 * Formats an ISO timestamp for display. The contract guarantees a valid ISO
 * string, but an unexpected value falls back to the raw text instead of
 * throwing in the render path.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }

  return DATE_TIME_FORMATTER.format(date);
}
