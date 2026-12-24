import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { ServerScheduleStore } from './scheduleStore.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const fixture = fileURLToPath(new URL('./scheduleFence.fixture.mjs', import.meta.url));
const event = { id: ID, ...validateEventInput({ title: 'original', date: '2026-12-01' }) };

it('NOR-258 AC-22: active and stale workspace locks fail closed until exclusive recovery', async () => {
  const root = await rootFixture();
  let writer: ReturnType<typeof launch> | undefined;
  try {
    writer = launch(root, 'writer');
    await writer.waitFor('LOCKED');
    const lock = path.join(root, '.workbench.lock');
    const original = await readFile(lock, 'utf8');
    const retry = new ServerScheduleStore(root);
    await expect(
      retry.runExclusive((tx) => tx.write({ ...event, title: 'forbidden' })),
    ).rejects.toThrow();
    expect(await readFile(lock, 'utf8')).toBe(original);
    expect(writer.child.exitCode).toBeNull();
    const stopped = once(writer.child, 'exit');
    writer.child.kill('SIGKILL');
    await stopped;
    await expect(
      retry.runExclusive((tx) => tx.write({ ...event, title: 'still forbidden' })),
    ).rejects.toThrow();
    expect(await readFile(lock, 'utf8')).toBe(original);
    // This synthetic fixture is the only owner, the child exit was observed, and no other writer runs.
    await unlink(lock);
    await retry.runExclusive((tx) => tx.write({ ...event, title: 'recovered' }));
    expect(await retry.read(ID)).toMatchObject({ title: 'recovered' });
  } finally {
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

function launch(root: string, mode: string) {
  const child = spawn(process.execPath, ['--import', 'tsx', fixture, root, mode]);
  let output = '';
  child.stdout.on('data', (data: Buffer) => {
    output += data.toString();
  });
  const waitFor = async (value: string) => {
    if (output.includes(value)) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`timeout waiting for ${value}: ${output}`));
      }, 5000);
      const onData = () => {
        if (output.includes(value)) {
          cleanup();
          resolve();
        }
      };
      const onExit = () => {
        cleanup();
        reject(new Error(`child exited: ${output}`));
      };
      const cleanup = () => {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        child.off('exit', onExit);
      };
      child.stdout.on('data', onData);
      child.on('exit', onExit);
      onData();
    });
  };
  return { child, waitFor, output: () => output };
}

async function rootFixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'schedule-fence-'));
  await mkdir(path.join(root, 'schedule'));
  await writeFile(path.join(root, 'schedule', `${ID}.md`), serializeEvent(event));
  return root;
}

function kill(child: ChildProcessWithoutNullStreams | undefined) {
  if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

async function waitUntilStopped(child: ChildProcessWithoutNullStreams): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const state = execFileSync('ps', ['-o', 'state=', '-p', String(child.pid)], {
      encoding: 'utf8',
    }).trim();
    if (state.startsWith('T')) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('migration process did not stop');
}

it('NOR-258 AC-22: migration first prevents current Markdown writer from entering', async () => {
  const root = await rootFixture();
  let migration: ReturnType<typeof launch> | undefined;
  let writer: ReturnType<typeof launch> | undefined;
  try {
    migration = launch(root, 'migration');
    await migration.waitFor('SNAPSHOT');
    await waitUntilStopped(migration.child);
    writer = launch(root, 'writer');
    await writer.waitFor('START');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const enteredBeforeCommit = writer.output().includes('LOCKED');
    const migrationExit = once(migration.child, 'exit');
    migration.child.kill('SIGCONT');
    await migrationExit;
    if (enteredBeforeCommit) writer.child.stdin.write('continue');
    await writer.waitFor(enteredBeforeCommit ? 'WRITTEN' : 'REJECTED');
    expect(enteredBeforeCommit).toBe(false);
    expect(await new UnifiedScheduleStore(root).read(ID)).toEqual(event);
    expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(
      serializeEvent(event),
    );
  } finally {
    kill(migration?.child);
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

it('NOR-258 AC-22: writer first completes before the migration snapshot', async () => {
  const root = await rootFixture();
  let migration: ReturnType<typeof launch> | undefined;
  let writer: ReturnType<typeof launch> | undefined;
  try {
    writer = launch(root, 'writer');
    await writer.waitFor('LOCKED');
    migration = launch(root, 'migration');
    await migration.waitFor('START');
    await new Promise((resolve) => setTimeout(resolve, 250));
    writer.child.stdin.write('continue');
    await writer.waitFor('WRITTEN');
    await migration.waitFor('SNAPSHOT');
    await waitUntilStopped(migration.child);
    const exited = once(migration.child, 'exit');
    migration.child.kill('SIGCONT');
    await exited;
    expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({ title: 'writer-change' });
    expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toContain(
      'writer-change',
    );
  } finally {
    kill(migration?.child);
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

it('NOR-258 AC-22: writer deletion completes before the migration snapshot', async () => {
  const root = await rootFixture();
  let migration: ReturnType<typeof launch> | undefined;
  let writer: ReturnType<typeof launch> | undefined;
  try {
    writer = launch(root, 'writer-delete');
    await writer.waitFor('LOCKED');
    migration = launch(root, 'migration');
    await migration.waitFor('START');
    await new Promise((resolve) => setTimeout(resolve, 250));
    writer.child.stdin.write('continue');
    await writer.waitFor('WRITTEN');
    await migration.waitFor('SNAPSHOT');
    await waitUntilStopped(migration.child);
    const exited = once(migration.child, 'exit');
    migration.child.kill('SIGCONT');
    await exited;
    expect(await new UnifiedScheduleStore(root).read(ID)).toBeNull();
    await expect(readFile(path.join(root, 'schedule', `${ID}.md`))).rejects.toThrow();
  } finally {
    kill(migration?.child);
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

it('NOR-258 AC-22: killed migration releases the schedule lock and retry captures the writer', async () => {
  const root = await rootFixture();
  let migration: ReturnType<typeof launch> | undefined;
  let writer: ReturnType<typeof launch> | undefined;
  try {
    migration = launch(root, 'migration');
    await migration.waitFor('SNAPSHOT');
    await waitUntilStopped(migration.child);
    const exited = once(migration.child, 'exit');
    migration.child.kill('SIGKILL');
    await exited;
    writer = launch(root, 'writer');
    await writer.waitFor('LOCKED');
    writer.child.stdin.write('continue');
    await writer.waitFor('WRITTEN');
    expect(await new UnifiedScheduleStore(root).migrate()).toBe(1);
    expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({ title: 'writer-change' });
  } finally {
    kill(migration?.child);
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

it('NOR-258 AC-22: killed writer releases the SQLite lock but leaves the legacy workspace lock', async () => {
  const root = await rootFixture();
  let writer: ReturnType<typeof launch> | undefined;
  try {
    writer = launch(root, 'writer');
    await writer.waitFor('LOCKED');
    const exited = once(writer.child, 'exit');
    writer.child.kill('SIGKILL');
    await exited;
    expect(await new UnifiedScheduleStore(root).migrate()).toBe(1);
    expect(await new UnifiedScheduleStore(root).read(ID)).toEqual(event);
    expect(await readFile(path.join(root, '.workbench.lock'), 'utf8')).not.toBe('');
  } finally {
    kill(writer?.child);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);
