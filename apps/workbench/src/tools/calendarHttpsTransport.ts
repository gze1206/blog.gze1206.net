export function createTestGoogleHttpsTransport(_options: {
  clientId: string;
  allowedSubjects: readonly string[];
  timeoutMs: number;
  maxBytes: number;
}) {
  return {
    token: async (_body: string): Promise<unknown> => {
      throw new Error('not implemented');
    },
    insert: async (): Promise<unknown> => {
      throw new Error('not implemented');
    },
  };
}
