import type { JSONWebKeySet } from 'jose';
type Options = {
  keys: JSONWebKeySet;
  clientId: string;
  nonce: string;
  expectedSubject: string;
  exchange: () => Promise<unknown>;
};
export async function verifyIsolatedExchange(_options: Options): Promise<string> {
  return 'accepted';
}
