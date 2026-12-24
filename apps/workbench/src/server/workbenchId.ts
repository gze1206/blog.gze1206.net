import { randomInt } from 'node:crypto';
import { createBulletId } from '../core/bullets/syntax.js';

/** Schedule and bullet IDs share the same ULID representation. */
export function createWorkbenchId(): string {
  return createBulletId(Date.now(), () => randomInt(32) / 32);
}
