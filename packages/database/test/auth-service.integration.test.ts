import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { createDatabaseClient } from '../src/client.js';
import { authThrottle, users } from '../src/schema/users.js';
import { createAuthService } from '../src/server/auth-service.js';
import { signAccessToken } from '../src/server/auth.js';

describe('serverless authentication against PostgreSQL', () => {
  let client: ReturnType<typeof createDatabaseClient>;
  let service: ReturnType<typeof createAuthService>;
  const createdIds: string[] = [];
  const input = () => ({
    email: `auth-${randomUUID()}@example.test`,
    password: 'integration-test-only-password',
    firstName: 'Auth',
    lastName: 'Test',
  });

  beforeAll(() => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
      throw new Error('Auth integration tests require an isolated local/CI PostgreSQL database.');
    }
    client = createDatabaseClient({ url });
    service = createAuthService(() => client.db);
    vi.stubEnv('JWT_SECRET', 'integration-test-only-signing-key');
  });
  afterAll(async () => {
    if (client) {
      try {
        if (createdIds.length) await client.db.delete(users).where(inArray(users.id, createdIds));
        await client.db.delete(authThrottle);
      } finally {
        await client.close();
      }
    }
    vi.unstubAllEnvs();
  });

  it('registers only a passenger, hashes credentials and returns a safe session', async () => {
    const body = input();
    const user = await service.register({ ...body, role: 'admin', id: randomUUID() });
    createdIds.push(user.id);
    expect(user.role).toBe('passenger');
    expect(user).not.toHaveProperty('passwordHash');
    const stored = await client.db.query.users.findFirst({ where: eq(users.id, user.id) });
    expect(stored!.passwordHash).not.toBe(body.password);
    const principal = await service.login(body);
    expect(principal).toEqual({
      id: user.id,
      email: body.email,
      role: 'passenger',
      sessionVersion: 0,
    });
    const profile = await service.session(signAccessToken(principal));
    expect(profile.id).toBe(user.id);
    expect(profile).not.toHaveProperty('passwordHash');
    await expect(service.login({ ...body, password: 'incorrect' })).rejects.toMatchObject({
      status: 401,
    });
    await expect(service.login(body, 'admin')).rejects.toMatchObject({ status: 403 });
    await expect(service.login(body, 'driver')).rejects.toMatchObject({ status: 403 });
  });

  it('arbitrates simultaneous registrations with the unique email constraint', async () => {
    const body = input();
    const results = await Promise.allSettled([service.register(body), service.register(body)]);
    for (const result of results)
      if (result.status === 'fulfilled') createdIds.push(result.value.id);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(
      (result) => result.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409 });
  });

  it('preserves driver-only login and rejects deleted/malformed sessions', async () => {
    const body = input();
    const user = await service.register(body);
    createdIds.push(user.id);
    await client.db.update(users).set({ role: 'driver' }).where(eq(users.id, user.id));
    const principal = await service.login(body, 'driver');
    expect(principal.role).toBe('driver');
    const token = signAccessToken(principal);
    await client.db.delete(users).where(eq(users.id, user.id));
    await expect(service.session(token)).rejects.toMatchObject({ status: 401 });
    await expect(service.session(undefined)).rejects.toMatchObject({ status: 401 });
    await expect(service.session('malformed')).rejects.toMatchObject({ status: 401 });
    await expect(service.login(input())).rejects.toMatchObject({ status: 401 });
  });

  it('treats an e-mail as one account whatever its letter case', async () => {
    const body = input();
    const shouted = body.email.toUpperCase();
    const user = await service.register({ ...body, email: ` ${shouted} ` });
    createdIds.push(user.id);
    expect(user.email).toBe(body.email);
    expect((await service.login({ ...body, email: `${shouted} ` })).id).toBe(user.id);
    await expect(service.register({ ...body, email: shouted })).rejects.toMatchObject({
      status: 409,
    });
  });

  it('keeps older accounts that differ only in letter case apart', async () => {
    const body = input();
    const user = await service.register(body);
    const older = { ...body, email: `Older-${body.email}`, password: 'another-test-password' };
    const { passwordHash } = (await client.db.query.users.findFirst({
      where: eq(users.id, user.id),
    }))!;
    const rows = await client.db
      .insert(users)
      .values(
        [older.email, older.email.toLowerCase()].map((email) => ({
          email,
          passwordHash,
          firstName: 'Eski',
          lastName: 'Hesap',
        })),
      )
      .returning();
    createdIds.push(user.id, ...rows.map((row) => row.id));
    const login = (email: string) => service.login({ email, password: body.password });
    expect((await login(older.email)).id).toBe(rows[0]!.id);
    expect((await login(older.email.toLowerCase())).id).toBe(rows[1]!.id);
    await expect(login(older.email.toUpperCase())).rejects.toMatchObject({ status: 401 });
  });

  it('stops guessing after a few wrong passwords, only for that account and address', async () => {
    const [victim, neighbour] = [input(), input()];
    for (const body of [victim, neighbour]) createdIds.push((await service.register(body)).id);
    const guess = (address: string, password = 'wrong') =>
      service.login({ ...victim, password }, undefined, address);

    // Guesses sent at once must not slip past the limit together.
    const burst = await Promise.allSettled(Array.from({ length: 20 }, () => guess('203.0.113.7')));
    const statuses = burst.map((item) => (item as PromiseRejectedResult).reason.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(8);
    expect(statuses.filter((status) => status === 429)).toHaveLength(12);

    await expect(guess('203.0.113.7', victim.password)).rejects.toMatchObject({
      status: 429,
      code: 'TOO_MANY_ATTEMPTS',
      message: expect.stringMatching(/dakika sonra/),
    });
    await expect(guess('198.51.100.4', victim.password)).resolves.toBeDefined();
    await expect(service.login(neighbour, undefined, '203.0.113.7')).resolves.toBeDefined();

    // Neither the e-mail nor the address is stored readably, and the block ends by itself.
    const stored = JSON.stringify(await client.db.select().from(authThrottle));
    expect(stored).not.toContain(victim.email);
    expect(stored).not.toContain('203.0.113.7');
    await client.db
      .update(authThrottle)
      .set({ windowStartedAt: new Date(Date.now() - 16 * 60_000) });
    await expect(guess('203.0.113.7', victim.password)).resolves.toBeDefined();
  });

  it('starts counting again after a correct password', async () => {
    const body = input();
    createdIds.push((await service.register(body)).id);
    const address = '203.0.113.9';
    for (let round = 0; round < 3; round += 1) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await expect(
          service.login({ ...body, password: 'wrong' }, undefined, address),
        ).rejects.toMatchObject({ status: 401 });
      }
      await expect(service.login(body, undefined, address)).resolves.toBeDefined();
    }
  });

  it('changes a password, ends the other sessions and clears the temporary flag', async () => {
    const body = input();
    const user = await service.register(body);
    createdIds.push(user.id);
    await client.db
      .update(users)
      .set({ role: 'driver', mustChangePassword: true })
      .where(eq(users.id, user.id));
    const oldToken = signAccessToken(await service.login(body, 'driver'));
    expect((await service.session(oldToken)).mustChangePassword).toBe(true);

    const change = (currentPassword: string, newPassword: string) =>
      service.changePassword(user.id, { currentPassword, newPassword });
    await expect(change('wrong', 'a-brand-new-password')).rejects.toMatchObject({ status: 400 });
    await expect(change(body.password, 'short')).rejects.toMatchObject({ status: 400 });
    await expect(change(body.password, body.password)).rejects.toMatchObject({ status: 400 });
    await expect(service.session(oldToken)).resolves.toBeDefined();

    const token = signAccessToken(await change(body.password, 'a-brand-new-password'));
    expect((await service.session(token)).mustChangePassword).toBe(false);
    await expect(service.session(oldToken)).rejects.toMatchObject({ status: 401 });
    await expect(service.login(body)).rejects.toMatchObject({ status: 401 });
    await expect(
      service.login({ ...body, password: 'a-brand-new-password' }, 'driver'),
    ).resolves.toBeDefined();
  });
});
