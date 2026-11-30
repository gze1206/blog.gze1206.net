import { describe, expect, it } from 'vitest';
import { fromGoogleEvent } from './googleConversion.js';

describe('NOR-258 Google event conversion', () => {
  it('NOR-258 AC-11: converts an all-day exclusive end and all owned fields', () => {
    expect(
      fromGoogleEvent(
        {
          summary: '여행',
          location: '서울',
          description: '메모',
          start: { date: '2024-02-28' },
          end: { date: '2024-03-01' },
        },
        'Asia/Seoul',
      ),
    ).toEqual({
      title: '여행',
      date: '2024-02-28',
      endDate: '2024-02-29',
      location: '서울',
      notes: '메모',
      exceptions: [],
      completed: [],
    });
  });
  it('NOR-258 AC-11: converts RFC3339 instants into the workspace zone', () => {
    expect(
      fromGoogleEvent(
        {
          summary: '회의',
          start: { dateTime: '2026-12-01T00:00:00Z' },
          end: { dateTime: '2026-12-01T02:00:00+00:00' },
        },
        'Asia/Seoul',
      ),
    ).toEqual({
      title: '회의',
      date: '2026-12-01',
      time: '09:00',
      endTime: '11:00',
      notes: '',
      exceptions: [],
      completed: [],
    });
  });
  it('NOR-258 AC-11: rejects values that local normalization would silently alter', () => {
    const event = {
      summary: ' meeting ',
      location: 'room',
      start: { date: '2024-01-01' },
      end: { date: '2024-01-02' },
    };
    expect(() => fromGoogleEvent(event, 'UTC')).toThrow();
    expect(() =>
      fromGoogleEvent({ ...event, summary: 'meeting', location: ' room ' }, 'UTC'),
    ).toThrow();
    expect(() =>
      fromGoogleEvent(
        {
          ...event,
          summary: 'meeting',
          start: { date: '0099-01-01' },
          end: { date: '0099-01-02' },
        },
        'UTC',
      ),
    ).toThrow();
  });
  it('NOR-258 AC-11: rejects recurring, lossy, ambiguous and invalid inputs', () => {
    const event = {
      summary: 'x',
      start: { dateTime: '2024-01-01T00:00:00Z' },
      end: { dateTime: '2024-01-01T01:00:00Z' },
    };
    expect(() =>
      fromGoogleEvent({ ...event, recurrence: ['RRULE:FREQ=DAILY'] }, 'Asia/Seoul'),
    ).toThrow();
    expect(() =>
      fromGoogleEvent({ ...event, start: { dateTime: '2024-01-01T00:00:30Z' } }, 'Asia/Seoul'),
    ).toThrow();
    expect(() =>
      fromGoogleEvent({ ...event, start: { dateTime: '2024-02-30T00:00:00Z' } }, 'Asia/Seoul'),
    ).toThrow();
    expect(() =>
      fromGoogleEvent(
        {
          ...event,
          start: { dateTime: '2024-11-03T05:30:00Z' },
          end: { dateTime: '2024-11-03T07:30:00Z' },
        },
        'America/New_York',
      ),
    ).toThrow();
    expect(() =>
      fromGoogleEvent({ ...event, start: { date: '2024-01-01' } }, 'Asia/Seoul'),
    ).toThrow();
  });
});
