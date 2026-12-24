/** The time zone this phone or computer is set to, or null when it can't say (or says plain UTC, as a blocked one does). */
export function deviceTimeZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && zone.includes('/') && !zone.startsWith('Etc/') ? zone : null;
  } catch {
    return null;
  }
}
