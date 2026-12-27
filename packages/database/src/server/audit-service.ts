import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as schema from '../schema/index.js';
import { serverDatabase } from './database.js';
import { requireUuid } from './validation.js';

type Database = ReturnType<typeof serverDatabase>;

const LIMIT = 100;
const TRIP_ENTITIES = ['trip', 'trip_driver'];

export type AuditEntry = {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  /** The route of the trip, or the name of the driver, that was changed. */
  subject: string | null;
  departureTime: string | null;
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  reason: string | null;
  createdAt: string;
  actor: string;
};

/** What administrators changed, newest first, with names in place of ids. */
export function createAuditService(database: () => Database = serverDatabase) {
  return {
    /** Everything, or one trip with its driver assignments. */
    async list(filter: { tripId?: string } = {}): Promise<AuditEntry[]> {
      const actor = alias(schema.users, 'actor');
      const driver = alias(schema.users, 'driver');
      const rows = await database()
        .select({
          id: schema.adminAuditLog.id,
          action: schema.adminAuditLog.action,
          entity: schema.adminAuditLog.entity,
          entityId: schema.adminAuditLog.entityId,
          route: schema.routes.name,
          departureTime: schema.trips.departureTime,
          driver: sql<string | null>`${driver.firstName} || ' ' || ${driver.lastName}`,
          before: schema.adminAuditLog.before,
          after: schema.adminAuditLog.after,
          reason: schema.adminAuditLog.reason,
          createdAt: schema.adminAuditLog.createdAt,
          actor: sql<string>`${actor.firstName} || ' ' || ${actor.lastName}`,
        })
        .from(schema.adminAuditLog)
        .innerJoin(actor, eq(actor.id, schema.adminAuditLog.actorId))
        .leftJoin(
          schema.trips,
          and(
            inArray(schema.adminAuditLog.entity, TRIP_ENTITIES),
            eq(schema.trips.id, schema.adminAuditLog.entityId),
          ),
        )
        .leftJoin(schema.routes, eq(schema.routes.id, schema.trips.routeId))
        .leftJoin(
          driver,
          and(
            eq(schema.adminAuditLog.entity, 'driver'),
            eq(driver.id, schema.adminAuditLog.entityId),
          ),
        )
        .where(
          filter.tripId === undefined
            ? undefined
            : and(
                inArray(schema.adminAuditLog.entity, TRIP_ENTITIES),
                eq(schema.adminAuditLog.entityId, requireUuid(filter.tripId, 'tripId')),
              ),
        )
        .orderBy(desc(schema.adminAuditLog.createdAt))
        .limit(LIMIT);

      const driverIds = rows.flatMap(({ before, after }) =>
        [before?.driverId, after?.driverId].filter((id): id is string => Boolean(id)),
      );
      const names = new Map(
        driverIds.length
          ? (
              await database()
                .select({
                  id: schema.users.id,
                  name: sql<string>`${schema.users.firstName} || ' ' || ${schema.users.lastName}`,
                })
                .from(schema.users)
                .where(inArray(schema.users.id, driverIds))
            ).map((user) => [user.id, user.name])
          : [],
      );
      const named = (value: AuditEntry['before']) => {
        if (!value || !('driverId' in value)) return value;
        const { driverId, ...rest } = value;
        return { ...rest, driver: driverId ? (names.get(driverId) ?? driverId) : null };
      };

      return rows.map(({ route, driver: driverName, departureTime, ...row }) => ({
        ...row,
        subject: route ?? driverName,
        departureTime: departureTime?.toISOString() ?? null,
        before: named(row.before),
        after: named(row.after),
        createdAt: row.createdAt.toISOString(),
      }));
    },
  };
}

export const auditService = createAuditService();
