import type { JSONWebKeySet } from 'jose';
type Input = {
  keys: JSONWebKeySet;
  clientId: string;
  nonce: string;
  expectedEmail: string;
  response: unknown;
};
export async function verifyTestIdentity(_input: Input): Promise<string> {
  throw new Error('not implemented');
}
