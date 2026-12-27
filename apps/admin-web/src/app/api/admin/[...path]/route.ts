import { NextRequest } from 'next/server';
import {
  auditService,
  driverAdminService,
  readJsonBody,
  ServerError,
  tripAdminService,
} from '@ekspres/database';
import { adminData, adminErrorResponse, requireAdmin } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };
type Mutation = {
  status?: number;
  // eslint-disable-next-line no-unused-vars
  run: (adminId: string, id: string, body: () => ReturnType<typeof readJsonBody>) => unknown;
};

/** Everything an administrator can change, by method and path. Each service writes its own audit. */
const mutations: Record<string, Mutation> = {
  'POST drivers': {
    status: 201,
    run: async (adminId, _id, body) =>
      driverAdminService.createDriverAccount(adminId, await body()),
  },
  'PATCH drivers/:id': {
    run: async (adminId, id, body) =>
      driverAdminService.setDriverActive(adminId, id, (await body()).isActive as boolean),
  },
  'POST drivers/:id/reset-password': {
    run: async (adminId, id, body) =>
      driverAdminService.resetDriverPassword(adminId, id, (await body()).password),
  },
  'PUT trips/:id/driver': {
    run: async (adminId, id, body) => {
      const input = await body();
      if (typeof input.driverId !== 'string') throw new ServerError(422, 'Şoför seçin.');
      return driverAdminService.assign(
        adminId,
        id,
        input.driverId,
        input.override === true,
        typeof input.reason === 'string' ? input.reason : undefined,
      );
    },
  },
  'DELETE trips/:id/driver': {
    run: (adminId, id) => driverAdminService.unassign(adminId, id),
  },
  'POST trips': {
    status: 201,
    run: async (adminId, _id, body) => tripAdminService.createTrip(adminId, await body()),
  },
  'PATCH trips/:id': {
    run: async (adminId, id, body) => tripAdminService.updateTrip(adminId, id, await body()),
  },
  'POST trips/:id/cancel': {
    run: async (adminId, id, body) => tripAdminService.cancelTrip(adminId, id, await body()),
  },
  'POST trips/:id/status': {
    run: async (adminId, id, body) => tripAdminService.setTripStatus(adminId, id, await body()),
  },
};

function requireSameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  const protocol =
    request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.replace(':', '');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const expected = `${protocol}://${host}`;
  if (!origin || origin !== expected) throw new ServerError(403, 'İstek kaynağı reddedildi.');
}

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: NextRequest, context: Context) {
  try {
    const [, { path }] = await Promise.all([requireAdmin(request), context.params]);
    if (path.length === 3 && path[0] === 'trips' && path[2] === 'driver') {
      return reply(await driverAdminService.getAssignment(path[1]!));
    }
    if (path.length === 3 && path[0] === 'trips' && path[2] === 'history') {
      return reply(await auditService.list({ tripId: path[1]! }));
    }
    return reply(await adminData(`/admin/${path.join('/')}`, request.nextUrl.searchParams));
  } catch (error) {
    return adminErrorResponse(error);
  }
}

async function mutate(request: NextRequest, context: Context) {
  try {
    requireSameOrigin(request);
    const [admin, { path }] = await Promise.all([requireAdmin(request), context.params]);
    const route = path.map((part, index) => (index === 1 ? ':id' : part)).join('/');
    const mutation = mutations[`${request.method} ${route}`];
    if (!mutation) throw new ServerError(404, 'Yönetim kaynağı bulunamadı.');
    return reply(
      await mutation.run(admin.id, path[1] ?? '', () => readJsonBody(request)),
      mutation.status,
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export { mutate as POST, mutate as PATCH, mutate as PUT, mutate as DELETE };
