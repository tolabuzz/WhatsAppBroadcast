import { sql } from "./db.js";

/** Idempotent schema setup, safe to run on every request (each statement is IF NOT EXISTS). */
let migrating: Promise<void> | undefined;
export function runMigrations(): Promise<void> {
  return migrating ??= migrate().catch(error => { migrating = undefined; throw error; });
}

async function migrate(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT,
      notes TEXT,
      group_ids TEXT[] NOT NULL DEFAULT '{}',
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS contacts_owner_idx ON contacts(owner_email);`;
  await sql`ALTER TABLE contacts ADD COLUMN IF NOT EXISTS custom_data JSONB NOT NULL DEFAULT '{}';`;

  await sql`
    CREATE TABLE IF NOT EXISTS custom_fields (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      key TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS custom_fields_owner_idx ON custom_fields(owner_email);`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_owner_key_idx ON custom_fields(owner_email, key);`;

  await sql`
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS groups_owner_idx ON groups(owner_email);`;

  await sql`
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS templates_owner_idx ON templates(owner_email);`;

  await sql`
    CREATE TABLE IF NOT EXISTS broadcasts (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      title TEXT NOT NULL,
      message_body TEXT NOT NULL,
      status TEXT NOT NULL,
      recipients JSONB NOT NULL,
      current_index INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      source_group_ids TEXT[]
    );
  `;
  await sql`CREATE INDEX IF NOT EXISTS broadcasts_owner_idx ON broadcasts(owner_email);`;

  await sql`
    CREATE TABLE IF NOT EXISTS accounts (
      email TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL
    );
  `;
  // Additive migration only. Existing owner_email values and data rows remain intact.
  await sql`
    DO $migration$
    BEGIN
      PERFORM pg_advisory_xact_lock(591224006);
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS name TEXT;
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS password_hash TEXT;
      CREATE TABLE IF NOT EXISTS wb_sessions (
        token_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL REFERENCES accounts(email) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS wb_sessions_expiry_idx ON wb_sessions(expires_at);
      CREATE TABLE IF NOT EXISTS wb_auth_limits (
        key TEXT NOT NULL,
        bucket BIGINT NOT NULL,
        attempts INT NOT NULL,
        PRIMARY KEY (key, bucket)
      );
      CREATE INDEX IF NOT EXISTS wb_auth_limits_bucket_idx ON wb_auth_limits(bucket);
      CREATE TABLE IF NOT EXISTS wb_activation_claims (
        code_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        claimed_at BIGINT NOT NULL
      );
      -- Reserve any legacy email even if it predates the accounts table.
      INSERT INTO accounts (email, created_at)
      SELECT owner_email, (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT
        FROM (
          SELECT owner_email FROM contacts UNION SELECT owner_email FROM groups
          UNION SELECT owner_email FROM templates UNION SELECT owner_email FROM broadcasts
          UNION SELECT owner_email FROM custom_fields
        ) AS owners
      ON CONFLICT (email) DO NOTHING;
    END;
    $migration$`;

}
