// Runs the SQL tests locally, in PGlite (Postgres compiled to WebAssembly),
// so they can be checked without touching the real database.
//
//   npm run test:db              every *_test.sql file
//   npm run test:db -- events    only files whose name contains "events"
//
// For each test file it starts an empty database, adds a stand-in for the
// parts of Supabase the migrations rely on (the auth schema, the anon /
// authenticated / service_role roles and their default grants, and the
// storage tables), applies every migration in order, loads seed.sql, then
// runs the test. Afterwards it checks that the test's rollback left every
// table exactly as it found it.
//
// The Supabase SQL editor is still the real check before a release; this is
// for catching mistakes early.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const testsDir = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(testsDir, "..", "migrations");

const SUPABASE_STANDIN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, aud text, role text);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;

  -- Storage: just the tables and helper the migrations touch.
  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text,
    owner uuid,
    metadata jsonb,
    created_at timestamptz default now(),
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
    declare _parts text[];
    begin
      select string_to_array(name, '/') into _parts;
      return _parts[1:array_length(_parts, 1) - 1];
    end
  $$;
`;

const sqlFiles = (dir, suffix) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(suffix))
    .sort();

const migrations = sqlFiles(migrationsDir, ".sql").map((f) => ({
  name: f,
  sql: readFileSync(join(migrationsDir, f), "utf8"),
}));
const seed = readFileSync(join(testsDir, "seed.sql"), "utf8");

const filter = process.argv[2];
const tests = sqlFiles(testsDir, "_test.sql").filter((f) => !filter || f.includes(filter));
if (tests.length === 0) {
  console.error(`No test files match "${filter}".`);
  process.exit(1);
}

// Row counts of every table in public, auth and storage, to compare before and after.
async function rowCounts(db) {
  const { rows } = await db.query(`
    select table_schema || '.' || table_name as name
    from information_schema.tables
    where table_schema in ('public', 'auth', 'storage') and table_type = 'BASE TABLE'
    order by 1`);
  const counts = {};
  for (const { name } of rows) {
    const r = await db.query(`select count(*)::int as n from ${name}`);
    counts[name] = r.rows[0].n;
  }
  return counts;
}

let failed = 0;
for (const testFile of tests) {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STANDIN);
    for (const m of migrations) {
      try {
        await db.exec(m.sql);
      } catch (err) {
        throw new Error(`migration ${m.name} failed: ${err.message}`);
      }
    }
    await db.exec(seed);

    const before = await rowCounts(db);
    const results = await db.exec(readFileSync(join(testsDir, testFile), "utf8"));
    const message = results
      .flatMap((r) => r.rows)
      .map((row) => row.result)
      .filter(Boolean)
      .at(-1);
    const after = await rowCounts(db);

    const changed = Object.keys(after).filter((t) => after[t] !== before[t]);
    if (changed.length > 0) {
      throw new Error(`rows left behind in ${changed.join(", ")} (missing rollback?)`);
    }
    console.log(`PASS  ${testFile}${message ? `  (${message})` : ""}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${testFile}\n      ${err.message}`);
  } finally {
    await db.close();
  }
}

console.log(`\n${tests.length - failed} of ${tests.length} test files passed.`);
process.exitCode = failed ? 1 : 0;
