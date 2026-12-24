import { expect, it } from 'vitest';
import { assertBulletId } from '../core/bullets/syntax.js';
import { SCHEDULE_ID_PATTERN } from '../core/schedule/event.js';
import { createWorkbenchId } from './workbenchId.js';

it('GH-208 AC-4 generates distinct valid identifiers for schedules and bullets', () => {
  const ids = Array.from({ length: 256 }, () => createWorkbenchId());
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) {
    expect(id).toMatch(SCHEDULE_ID_PATTERN);
    expect(() => assertBulletId(id)).not.toThrow();
  }
});
