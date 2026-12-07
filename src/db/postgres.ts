import { Pool } from 'pg';

let cachedPool: Pool | null = null;

export function isPostgresConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || (process.env.PGHOST && process.env.PGDATABASE && process.env.PGUSER));
}

export function getPostgresPool(): Pool | null {
  if (!isPostgresConfigured()) {
    return null;
  }
  if (!cachedPool) {
    cachedPool = process.env.DATABASE_URL
      ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
          max: 10,
          connectionTimeoutMillis: 10000,
        })
      : new Pool({
          host: process.env.PGHOST,
          port: Number(process.env.PGPORT || 5432),
          database: process.env.PGDATABASE,
          user: process.env.PGUSER,
          password: process.env.PGPASSWORD,
          ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
          max: 10,
          connectionTimeoutMillis: 10000,
        });

    cachedPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return cachedPool;
}

export async function registerEventTicketPg(params: {
  eventSlug: string;
  guestName: string;
  guestEmail: string;
  category: string;
}) {
  const pool = getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL connection is not configured');
  }
  const result = await pool.query(
    'SELECT public.register_event_ticket($1, $2, $3, $4) AS confirmation',
    [params.eventSlug, params.guestName, params.guestEmail, params.category],
  );
  return result.rows[0]?.confirmation;
}

export async function confirmTicketPaymentPg(params: {
  ticketCode: string;
  provider: string;
  providerEventId: string;
  providerReference: string;
  paidAmount: number;
  paidCurrency: string;
}) {
  const pool = getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL connection is not configured');
  }
  const result = await pool.query(
    'SELECT public.confirm_ticket_payment($1, $2, $3, $4, $5, $6) AS settlement',
    [
      params.ticketCode,
      params.provider,
      params.providerEventId,
      params.providerReference,
      params.paidAmount,
      params.paidCurrency,
    ],
  );
  return result.rows[0]?.settlement;
}
