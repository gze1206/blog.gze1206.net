type Deps = { run: (args: readonly string[]) => Promise<string> };

export async function runIdentityCommand(args: readonly string[], deps: Deps): Promise<string> {
  const names = ['--confirm-identity', '--credentials', '--client-id', '--project', '--email'];
  if (
    args.length !== 9 ||
    args[0] !== names[0] ||
    ![1, 3, 5, 7].every((index, i) => args[index] === names[i + 1] && !!args[index + 1])
  )
    throw new Error('identity command rejected');
  return deps.run(args);
}
