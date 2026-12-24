import { expect, it } from 'vitest';
import { parseGoogleCalendarEnvironment } from './googleCalendarConfig.js';

it('GH-208 AC-1 keeps Google sync disabled by default', () => {
  expect(parseGoogleCalendarEnvironment({})).toBeNull();
  expect(parseGoogleCalendarEnvironment({ CALENDAR_SYNC_ENABLED: 'false' })).toBeNull();
});
it('GH-208 AC-2 rejects incomplete or malformed enabled configuration', () => {
  expect(() => parseGoogleCalendarEnvironment({ CALENDAR_SYNC_ENABLED: 'true' })).toThrow();
  expect(() => parseGoogleCalendarEnvironment({ CALENDAR_SYNC_ENABLED: 'perhaps' })).toThrow();
  const valid = {
    CALENDAR_SYNC_ENABLED: 'true',
    CALENDAR_HOME: '/private/calendar',
    CALENDAR_CLIENT_ID: '123-abc.apps.googleusercontent.com',
    CALENDAR_PROJECT: 'test-project',
    CALENDAR_SUBJECT_FILE: '/private/subject',
  };
  expect(parseGoogleCalendarEnvironment(valid)).toMatchObject({
    home: '/private/calendar',
    project: 'test-project',
    intervalMs: 300000,
  });
  expect(() => parseGoogleCalendarEnvironment({ ...valid, CALENDAR_HOME: 'relative' })).toThrow();
  expect(() => parseGoogleCalendarEnvironment({ ...valid, CALENDAR_INTERVAL_MS: '0' })).toThrow();
});
