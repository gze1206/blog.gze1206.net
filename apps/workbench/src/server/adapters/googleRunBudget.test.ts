import { expect, it } from 'vitest';
import { createGoogleRunBudget } from './googleRunBudget.js';

it('GH-208 AC-5 aborts in-flight requests and rejects new requests after the run deadline', async () => {
  const fetch = async (_url: string, init?: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) reject(new Error('aborted'));
      else signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
  const budget = createGoogleRunBudget(fetch);
  await expect(
    budget.run(async () => {
      await budget.fetch('https://example.test');
    }, 20),
  ).rejects.toThrow();
  await expect(budget.fetch('https://example.test')).rejects.toThrow();
});
