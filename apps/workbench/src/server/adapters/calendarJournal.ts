import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Journal, Pending } from '../../core/calendarSync/recovery.js';
import { atomicWriteFile } from './atomicWrite.js';

const snapshot = z
  .object({
    title: z.string(),
    date: z.string().optional(),
    endDate: z.string().optional(),
    time: z.string().optional(),
    endTime: z.string().optional(),
    location: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();
const record = z
  .object({
    id: z.string().min(1),
    value: snapshot.nullable(),
    etag: z.string().nullable(),
    phase: z.enum(['pending', 'done']),
  })
  .strict();
/** Single record, single writer; never connected to ScheduleStore in this phase. */
export class FileJournal implements Journal {
  constructor(private readonly file: string) {}
  async load(): Promise<Pending | null> {
    try {
      return record.parse(JSON.parse(await readFile(this.file, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  async save(value: Pending): Promise<void> {
    await atomicWriteFile(this.file, JSON.stringify(record.parse(value)));
  }
}
