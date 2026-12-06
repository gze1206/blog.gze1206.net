import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createApp } from './app.js';
import { ServerFileStore } from './adapters/fileStore.js';

it('GH-208 AC-1 exposes a disabled calendar status in the normal application factory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'calendar-app-'));
  try {
    const response = await createApp(new ServerFileStore(root)).request('/api/calendar/conflicts');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ conflicts: [], status: 'disabled' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
