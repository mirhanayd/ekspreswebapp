import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { authThrottle } from '../schema/users.js';
import type { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { utcDate } from './operations-time.js';

type Database = ReturnType<typeof serverDatabase>;

const WINDOW_SECONDS = 15 * 60;
/** Wrong passwords for one account from one address. */
const ACCOUNT_LIMIT = 8;
/** Across all accounts from one address; higher, because a mobile network shares addresses. */
const ADDRESS_LIMIT = 60;

/** The caller's IP address as the hosting platform reports it, or null when there is no proxy. */
export function clientAddress(headers: Pick<Headers, 'get'>) {
  return (
    headers.get('x-real-ip')?.trim() ||
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    null
  );
}

function hashed(kind: string, value: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured.');
  return `${kind}:${createHmac('sha256', secret).update(`${kind}|${value}`).digest('base64url')}`;
}

function unavailable(error: unknown) {
  console.error('Login throttle unavailable', (error as { code?: string }).code ?? '');
}

/**
 * Slows down password guessing. An attempt is counted before the password is checked, so guesses
 * sent at the same moment cannot slip past the limit together, and a correct password gives the
 * attempt back. Signing in must not depend on this table: when it cannot be used, the attempt
 * goes ahead uncounted.
 */
export function createLoginThrottle(database: () => Database) {
  async function count(account: string, address: string | null) {
    const keys = [account, ...(address ? [address] : [])];
    const expired = sql`${authThrottle.windowStartedAt} <= now() - make_interval(secs => ${WINDOW_SECONDS})`;
    const rows = await database()
      .insert(authThrottle)
      .values(keys.map((key) => ({ key })))
      .onConflictDoUpdate({
        target: authThrottle.key,
        set: {
          attempts: sql`CASE WHEN ${expired} THEN 1 ELSE ${authThrottle.attempts} + 1 END`,
          windowStartedAt: sql`CASE WHEN ${expired} THEN now() ELSE ${authThrottle.windowStartedAt} END`,
        },
      })
      .returning();
    return rows.find((row) => row.attempts > (row.key === address ? ADDRESS_LIMIT : ACCOUNT_LIMIT));
  }

  return {
    async attempt(email: string, clientIp?: string | null) {
      const account = hashed('account', `${email.toLowerCase()}|${clientIp ?? ''}`);
      const address = clientIp ? hashed('address', clientIp) : null;
      let blocked: Awaited<ReturnType<typeof count>>;
      try {
        blocked = await count(account, address);
      } catch (error) {
        unavailable(error);
        return { succeeded: async () => undefined };
      }
      if (blocked) {
        const endsAt = utcDate(blocked.windowStartedAt).getTime() + WINDOW_SECONDS * 1000;
        const minutes = Math.max(1, Math.ceil((endsAt - Date.now()) / 60_000));
        throw new ServerError(
          429,
          `Çok fazla hatalı deneme yapıldı. ${minutes} dakika sonra tekrar denenebilir.`,
          'TOO_MANY_ATTEMPTS',
        );
      }
      return {
        async succeeded() {
          try {
            await database()
              .delete(authThrottle)
              .where(
                sql`${eq(authThrottle.key, account)} OR ${authThrottle.windowStartedAt} < now() - interval '1 day'`,
              );
            if (address) {
              await database()
                .update(authThrottle)
                .set({ attempts: sql`greatest(${authThrottle.attempts} - 1, 0)` })
                .where(eq(authThrottle.key, address));
            }
          } catch (error) {
            unavailable(error);
          }
        },
      };
    },
  };
}
