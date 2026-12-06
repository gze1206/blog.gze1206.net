type Deps = { run: (args: readonly string[]) => Promise<string> };
export async function runIdentityCommand(_args: readonly string[], _deps: Deps): Promise<string> {
  throw new Error('not implemented');
}
