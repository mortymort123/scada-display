-- Run as a Postgres superuser, once.
-- Edit the role password before running, or substitute via psql -v.

CREATE DATABASE scada_display
    ENCODING 'UTF8'
    LC_COLLATE 'en_US.UTF-8'
    LC_CTYPE 'en_US.UTF-8'
    TEMPLATE template0;

\c scada_display

CREATE ROLE scada_app_user WITH LOGIN PASSWORD 'CHANGE_ME';
CREATE SCHEMA scada_app AUTHORIZATION scada_app_user;
GRANT USAGE, CREATE ON SCHEMA scada_app TO scada_app_user;
ALTER ROLE scada_app_user SET search_path = scada_app, public;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
