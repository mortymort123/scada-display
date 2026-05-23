import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/lib/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['scada_app'],
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgres://scada_app_user:CHANGE_ME@localhost:5432/scada_display',
  },
  verbose: true,
  strict: true,
});
