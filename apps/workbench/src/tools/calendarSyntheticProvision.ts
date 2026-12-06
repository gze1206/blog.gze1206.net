import { get } from 'node:http';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { generate } from 'oidc-token-hash';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { createTestSession } from './calendarTestSession.js';

/** Synthetic-only process: no real credentials, Google transport, or configurable calendar. */
export async function runSyntheticProvision(
  args: readonly string[],
  mode: 'valid' | 'mismatch' | 'scope' | 'uncertain' = 'valid',
): Promise<{ status: string; root: string; attempts: number }> {
  if (
    args.length !== 1 ||
    args[0] !== '--synthetic-provision' ||
    !['valid', 'mismatch', 'scope', 'uncertain'].includes(mode)
  )
    throw new Error('synthetic provision opt-in required');
  const repo = await realpath(resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'));
  const parent = await realpath(tmpdir());
  const rel = relative(repo, parent);
  if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
    throw new Error('private directory required');
  const root = await mkdtemp(join(parent, 'synthetic-provision-'));
  const subjectFile = join(root, 'subject.txt');
  await writeFile(subjectFile, 'Verified subject: 123456789\n', { mode: 0o600, flag: 'wx' });
  const subject = await readPinnedSubject(subjectFile, repo);
  const evidence = await createSmokeEvidence(root);
  const pair = await generateKeyPair('RS256', { extractable: true });
  const key = { ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' };
  let nonce = '';
  let attempts = 0;
  try {
    await createTestSession({
      clientId: '123-fixture.apps.googleusercontent.com',
      expectedSubject: subject,
      timeoutMs: 2000,
      beforeInsert: () => evidence.beginCalendar(),
      afterInsert: (id) => evidence.confirmCalendar(id),
      openBrowser: async (value) => {
        const auth = new URL(value);
        nonce = auth.searchParams.get('nonce') ?? '';
        const target = new URL(auth.searchParams.get('redirect_uri') ?? '');
        target.searchParams.set('state', auth.searchParams.get('state') ?? '');
        target.searchParams.set('code', 'fixture-code');
        await new Promise<void>((resolvePromise, reject) =>
          get(target, (response) => {
            response.resume();
            response.on('end', resolvePromise);
          }).on('error', reject),
        );
      },
      fetch: async (input, init) => {
        const url = String(input);
        if (init?.redirect !== 'error') throw new Error('synthetic request rejected');
        if (url === 'https://oauth2.googleapis.com/token') {
          const idToken = await new SignJWT({ nonce, at_hash: generate('fixture-token', 'RS256') })
            .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
            .setIssuer('https://accounts.google.com')
            .setAudience('123-fixture.apps.googleusercontent.com')
            .setSubject(mode === 'mismatch' ? '987654321' : subject)
            .setIssuedAt()
            .setExpirationTime('2m')
            .sign(pair.privateKey);
          return Response.json({
            id_token: idToken,
            access_token: 'fixture-token',
            token_type: 'Bearer',
            scope:
              mode === 'scope'
                ? 'openid https://www.googleapis.com/auth/calendar'
                : 'openid https://www.googleapis.com/auth/calendar.app.created',
          });
        }
        if (url === 'https://www.googleapis.com/oauth2/v3/certs')
          return Response.json({ keys: [key] });
        if (url === 'https://www.googleapis.com/calendar/v3/calendars') {
          attempts++;
          if (mode === 'uncertain') throw new Error('synthetic response lost');
          return Response.json({ id: 'fixture-calendar' });
        }
        throw new Error('synthetic request rejected');
      },
    });
  } catch {
    /* Evidence determines whether creation was attempted or is uncertain. */
  }
  return { status: evidence.snapshot().status, root, attempts };
}
