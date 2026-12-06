type Deps = { run: (args: readonly string[]) => Promise<number> };
export async function runReadOnlyCommand(_args: readonly string[], _deps: Deps): Promise<number> {
  throw new Error('not implemented');
}
