import { neon } from '@neondatabase/serverless';

export interface NeonEnv {
  NEON_DATABASE_URL: string;
}

/**
 * Create a Neon database client.
 * Uses the serverless driver which works from Cloudflare Workers.
 * Returns a function that accepts SQL queries as tagged template literals.
 */
export function createNeonClient(env: NeonEnv) {
  if (!env.NEON_DATABASE_URL) {
    throw new Error('NEON_DATABASE_URL environment variable is not set');
  }

  return neon(env.NEON_DATABASE_URL);
}

/**
 * Neon query function type (for use in tools)
 */
export type NeonSql = ReturnType<typeof neon>;
