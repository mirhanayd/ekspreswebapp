const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Demo data and invented GPS positions must never reach a database that real passengers use. */
export function assertLocalDatabase(connectionString: string | undefined, action: string) {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const url = new URL(connectionString);
  if (!LOCAL_HOSTS.includes(url.hostname) || url.pathname.toLowerCase().includes('prod')) {
    throw new Error(`SAFETY GUARD: ${action} is allowed only for a local non-production database.`);
  }
}
