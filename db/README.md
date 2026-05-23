# Database setup

The application connects as `scada_app_user` to the `scada_display` database
and uses the `scada_app` schema for all of its tables.

## First-time setup (Phase 1)

As a Postgres superuser, run:

    psql -U postgres -f db/init.sql

Before running, either:

- Edit the literal `CHANGE_ME` password in `init.sql`, **or**
- Replace it with a variable substitution:

      psql -U postgres -v app_password="'strong-password'" -f db/init.sql
      -- and change the SQL to: CREATE ROLE scada_app_user WITH LOGIN PASSWORD :app_password;

After the script completes:

1. Put the same password into `.env` as `DATABASE_URL=postgres://scada_app_user:<password>@host:5432/scada_display`
2. Run `pnpm migrate` to create the tables.
3. Set `ADMIN_PASSWORD` in `.env` (>= 12 chars) for first boot.
4. Start the app: `pnpm dev` (development) or `pm2 start ecosystem.config.cjs` (production).

## Deploy (Phase 1)

After `init.sql` has been run once and `.env` is populated:

    git pull
    pnpm install --frozen-lockfile
    pnpm build
    pnpm migrate
    pm2 startOrReload ecosystem.config.cjs
    pm2 logs scada-display --lines 50

Health check:

    curl -fsS http://localhost:3000/api/health | jq .

## What this does _not_ create

- The `scada_reader` read-only role used by the process-data queries arrives in Phase 5.
- The process-data database (`PROCESS_DATABASE_URL`) is a separate Postgres
  database that you point the app at when Phase 5 ships. Not needed in Phase 1.
