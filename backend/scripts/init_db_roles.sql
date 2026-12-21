-- Run once as PostgreSQL superuser (e.g., postgres) to provision local roles and databases.
-- Simulation only — replace passwords in your local environment before non-dev use.

-- 1. Create owner/migration role (runs Alembic migrations)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledger_owner') THEN
        CREATE ROLE ledger_owner LOGIN PASSWORD 'change_me_owner_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
END
$$;

-- 2. Create restricted application runtime role (least privilege)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledger_app') THEN
        CREATE ROLE ledger_app LOGIN PASSWORD 'change_me_app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
END
$$;

-- 3. Create main and test databases owned by ledger_owner
SELECT 'CREATE DATABASE ledger_db OWNER ledger_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ledger_db')\gexec

SELECT 'CREATE DATABASE ledger_test_db OWNER ledger_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ledger_test_db')\gexec

-- 4. Lock down default PUBLIC schema access and grant minimal CONNECT/USAGE
\connect ledger_db
REVOKE ALL ON DATABASE ledger_db FROM PUBLIC;
GRANT CONNECT ON DATABASE ledger_db TO ledger_owner, ledger_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO ledger_owner;
GRANT USAGE ON SCHEMA public TO ledger_app;

\connect ledger_test_db
REVOKE ALL ON DATABASE ledger_test_db FROM PUBLIC;
GRANT CONNECT ON DATABASE ledger_test_db TO ledger_owner, ledger_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO ledger_owner;
GRANT USAGE ON SCHEMA public TO ledger_app;
