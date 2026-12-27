import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import { users } from '../schema/users.js';
import { serverDatabase } from './database.js';
import { ServerError } from './errors.js';
import { verifyAccessToken, type UserRole } from './auth.js';
import { createLoginThrottle } from './login-throttle.js';

type Database = ReturnType<typeof serverDatabase>;
type LoginInput = { email: string; password: string };
type RegistrationInput = LoginInput & { firstName: string; lastName: string };

/** bcrypt ignores everything after 72 bytes, so a longer password would promise too much. */
const MAX_PASSWORD_BYTES = 72;
const MIN_PASSWORD_LENGTH: Record<UserRole, number> = { passenger: 8, driver: 12, admin: 12 };

export function validateAuthInput(body: unknown, registration: true): RegistrationInput;
export function validateAuthInput(body: unknown, registration?: false): LoginInput;
export function validateAuthInput(
  body: unknown,
  registration = false,
): LoginInput | RegistrationInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ServerError(400, 'Giriş bilgileri geçersiz.');
  }
  const value = body as Record<string, unknown>;
  const email = typeof value.email === 'string' ? value.email.trim() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ServerError(400, 'Geçerli bir e-posta adresi gerekli.');
  }
  if (
    typeof value.password !== 'string' ||
    !value.password.length ||
    value.password.length > 4096
  ) {
    throw new ServerError(400, 'E-posta veya şifre geçersiz.');
  }
  const input = { email, password: value.password };
  if (!registration) return input;
  if (!acceptablePassword(input.password, 'passenger')) {
    throw new ServerError(400, passwordRule('passenger'));
  }
  if (
    typeof value.firstName !== 'string' ||
    value.firstName.trim().length < 2 ||
    value.firstName.length > 100 ||
    typeof value.lastName !== 'string' ||
    value.lastName.trim().length < 2 ||
    value.lastName.length > 100
  ) {
    throw new ServerError(400, 'Ad ve soyad geçersiz.');
  }
  return {
    ...input,
    email: email.toLowerCase(),
    firstName: value.firstName.trim(),
    lastName: value.lastName.trim(),
  };
}

function acceptablePassword(value: unknown, role: UserRole): value is string {
  return (
    typeof value === 'string' &&
    value.length >= MIN_PASSWORD_LENGTH[role] &&
    Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES
  );
}

function passwordRule(role: UserRole) {
  return `Şifre en az ${MIN_PASSWORD_LENGTH[role]}, en çok ${MAX_PASSWORD_BYTES} karakter olmalı.`;
}

/** Older accounts may hold the same address in another letter case, which no constraint sees. */
export async function assertEmailFree(database: Database, email: string) {
  const [taken] = await database
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  if (taken) throw new ServerError(409, 'Bu e-posta zaten kullanımda.');
}

let unknownUserHash: Promise<string> | undefined;
/** Checked when no account matches, so the answer takes as long as for a wrong password. */
function hashForNobody() {
  unknownUserHash ??= bcrypt.hash(randomUUID(), 10);
  return unknownUserHash;
}

const publicColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  role: users.role,
  isActive: users.isActive,
  mustChangePassword: users.mustChangePassword,
  sessionsValidAfter: users.sessionsValidAfter,
  sessionVersion: users.sessionVersion,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

/** Injectable DB keeps these services usable from Node handlers and isolated integration tests. */
export function createAuthService(database: () => Database = serverDatabase) {
  const throttle = createLoginThrottle(database);

  /**
   * Letter case does not matter, except between older accounts that differ in nothing else: those
   * need the exact spelling.
   */
  async function findByEmail(email: string) {
    const matches = await database()
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`);
    return (
      matches.find((user) => user.email === email) ??
      (matches.length === 1 ? matches[0] : undefined)
    );
  }

  return {
    async login(body: unknown, requiredRole?: UserRole, clientIp?: string | null) {
      const input = validateAuthInput(body);
      const attempt = await throttle.attempt(input.email, clientIp);
      const user = await findByEmail(input.email);
      const matches = await bcrypt.compare(
        input.password,
        user?.passwordHash ?? (await hashForNobody()),
      );
      if (!user || !matches) throw new ServerError(401, 'Giriş bilgileri doğrulanamadı.');
      await attempt.succeeded();
      if (!user.isActive) throw new ServerError(403, 'Bu hesap devre dışı.');
      if (requiredRole && user.role !== requiredRole) {
        throw new ServerError(403, 'Bu hesap uygulamaya yetkili değil.');
      }
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        sessionVersion: user.sessionVersion,
      };
    },

    async register(body: unknown) {
      const input = validateAuthInput(body, true);
      await assertEmailFree(database(), input.email);
      const passwordHash = await bcrypt.hash(input.password, 10);
      // The unique email constraint, not the check above, arbitrates concurrent requests.
      const [user] = await database()
        .insert(users)
        .values({
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          role: 'passenger',
        })
        .onConflictDoNothing({ target: users.email })
        .returning(publicColumns);
      if (!user) throw new ServerError(409, 'Bu e-posta zaten kullanımda.');
      return user;
    },

    /** Replaces the password and ends every other session; sign a new token from the result. */
    async changePassword(userId: string, body: unknown) {
      const { currentPassword, newPassword } = (body ?? {}) as Record<string, unknown>;
      const user = await database().query.users.findFirst({ where: eq(users.id, userId) });
      if (!user?.isActive) throw new ServerError(401, 'Oturum açmanız gerekiyor.');
      if (
        typeof currentPassword !== 'string' ||
        !(await bcrypt.compare(currentPassword, user.passwordHash))
      ) {
        throw new ServerError(400, 'Mevcut şifre yanlış.');
      }
      if (!acceptablePassword(newPassword, user.role)) {
        throw new ServerError(400, passwordRule(user.role));
      }
      if (newPassword === currentPassword) {
        throw new ServerError(400, 'Yeni şifre mevcut şifreden farklı olmalı.');
      }
      const [updated] = await database()
        .update(users)
        .set({
          passwordHash: await bcrypt.hash(newPassword, 12),
          mustChangePassword: false,
          sessionVersion: sql`${users.sessionVersion} + 1`,
          updatedAt: new Date(),
        })
        // Matching the old hash refuses a change that raced an administrator's reset.
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .returning({
          id: users.id,
          email: users.email,
          role: users.role,
          sessionVersion: users.sessionVersion,
        });
      if (!updated)
        throw new ServerError(409, 'Şifre bu sırada değiştirildi. Yeniden giriş gerekli.');
      return updated;
    },

    async session(token: string | undefined) {
      const principal = token ? verifyAccessToken(token) : null;
      if (!principal) throw new ServerError(401, 'Oturum açmanız gerekiyor.');
      const [user] = await database()
        .select(publicColumns)
        .from(users)
        .where(eq(users.id, principal.sub))
        .limit(1);
      if (!user || !user.isActive) throw new ServerError(401, 'Oturum açmanız gerekiyor.');
      if (user.sessionVersion !== principal.sessionVersion)
        throw new ServerError(401, 'Oturum süresi doldu.');
      if (
        user.sessionsValidAfter &&
        principal.iat < Math.floor(user.sessionsValidAfter.getTime() / 1000)
      )
        throw new ServerError(401, 'Oturum süresi doldu.');
      return user;
    },
  };
}

export const authService = createAuthService();
