type Input = {
  path: string;
  repoPath: string;
  expectedClientId: string;
  expectedProject: string;
  expectedEmail: string;
};
export async function readIsolatedDesktopConfig(
  _input: Input,
): Promise<{ clientId: string; clientSecret: string; email: string }> {
  throw new Error('not implemented');
}
