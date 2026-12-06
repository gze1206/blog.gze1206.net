export async function runSyntheticProvision(
  _args: readonly string[],
  _mode: 'valid' | 'mismatch' | 'uncertain' = 'valid',
): Promise<{ status: string; root: string; attempts: number }> {
  throw new Error('not implemented');
}
