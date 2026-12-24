import { isAbsolute, resolve } from 'node:path';

export interface GoogleCalendarConfig {
  readonly home: string;
  readonly clientId: string;
  readonly project: string;
  readonly subjectFile: string;
  readonly intervalMs: number;
}

export function parseGoogleCalendarEnvironment(
  env: Record<string, string | undefined>,
): GoogleCalendarConfig | null {
  const enabled = env.CALENDAR_SYNC_ENABLED ?? 'false';
  if (enabled === 'false') return null;
  if (enabled !== 'true') throw new Error('CALENDAR_SYNC_ENABLED is invalid');
  const home = env.CALENDAR_HOME ?? '';
  const clientId = env.CALENDAR_CLIENT_ID ?? '';
  const project = env.CALENDAR_PROJECT ?? '';
  const subjectFile = env.CALENDAR_SUBJECT_FILE ?? '';
  const rawInterval = env.CALENDAR_INTERVAL_MS ?? '300000';
  const intervalMs = Number(rawInterval);
  if (
    !isAbsolute(home) ||
    resolve(home) !== home ||
    !isAbsolute(subjectFile) ||
    resolve(subjectFile) !== subjectFile ||
    !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/u.test(clientId) ||
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(project) ||
    !/^[0-9]+$/u.test(rawInterval) ||
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 60_000 ||
    intervalMs > 86_400_000
  )
    throw new Error('Google calendar configuration rejected');
  return { home, clientId, project, subjectFile, intervalMs };
}
