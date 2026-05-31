import pg from 'pg';
import { eq } from 'drizzle-orm';
import { getDb } from './db/client';
import { dataSources } from './db/schema';
import { decrypt } from './crypto';

const { Pool } = pg;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export class DataSourceManager {
  private pools = new Map<string, InstanceType<typeof Pool>>();
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private inFlight = new Map<string, Promise<InstanceType<typeof Pool>>>();

  async getPool(dataSourceId: string): Promise<InstanceType<typeof Pool>> {
    if (this.pools.has(dataSourceId)) {
      this.resetIdle(dataSourceId);
      return this.pools.get(dataSourceId)!;
    }
    if (this.inFlight.has(dataSourceId)) {
      return this.inFlight.get(dataSourceId)!;
    }
    const p = this.loadConfig(dataSourceId)
      .then((config) => {
        const pool = this.buildPool(config);
        this.pools.set(dataSourceId, pool);
        this.resetIdle(dataSourceId);
        return pool;
      })
      .finally(() => this.inFlight.delete(dataSourceId));
    this.inFlight.set(dataSourceId, p);
    return p;
  }

  async testConnection(dataSourceId: string): Promise<void> {
    const config = await this.loadConfig(dataSourceId);
    const pool = this.buildPool(config);
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SELECT 1');
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await pool.end();
    }
  }

  async testWithConfig(config: {
    host: string;
    port: number;
    database: string;
    username: string;
    password: string;
    sslMode: 'disable' | 'require' | 'verify-full';
  }): Promise<void> {
    const pool = this.buildPool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: config.password,
      ssl:
        config.sslMode === 'disable'
          ? false
          : { rejectUnauthorized: config.sslMode === 'verify-full' },
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SELECT 1');
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await pool.end();
    }
  }

  destroyPool(dataSourceId: string): void {
    this.pools.get(dataSourceId)?.end().catch(() => {});
    this.pools.delete(dataSourceId);
    const t = this.idleTimers.get(dataSourceId);
    if (t) {
      clearTimeout(t);
      this.idleTimers.delete(dataSourceId);
    }
  }

  private async loadConfig(dataSourceId: string) {
    const db = getDb();
    const [ds] = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.id, dataSourceId))
      .limit(1);
    if (!ds) throw new Error(`data source not found: ${dataSourceId}`);
    return {
      host: ds.host,
      port: ds.port,
      database: ds.database,
      user: ds.username,
      password: decrypt(ds.passwordEnc),
      ssl:
        ds.sslMode === 'disable'
          ? false
          : { rejectUnauthorized: ds.sslMode === 'verify-full' },
    };
  }

  private buildPool(config: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    ssl: boolean | { rejectUnauthorized: boolean };
  }) {
    return new Pool({ ...config, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  }

  private resetIdle(dataSourceId: string): void {
    const t = this.idleTimers.get(dataSourceId);
    if (t) clearTimeout(t);
    const timer = setTimeout(() => this.destroyPool(dataSourceId), IDLE_TIMEOUT_MS);
    timer.unref();
    this.idleTimers.set(dataSourceId, timer);
  }
}

export const dataSourceManager = new DataSourceManager();
