type Deps = { run: (args: readonly string[]) => Promise<void> };
export async function runProvisionCommand(_args: readonly string[], _deps: Deps): Promise<void> {
  throw new Error('not implemented');
}
