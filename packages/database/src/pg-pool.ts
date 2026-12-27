import { defaults, Pool } from 'pg';

/**
 * Timestamp columns hold UTC without a zone. By default `pg` writes a Date in the zone of the
 * process, which on a machine set to Turkish time would shift every raw query parameter by 3 hours.
 */
defaults.parseInputDatesAsUTC = true;

export { Pool };
export type { PoolClient } from 'pg';
