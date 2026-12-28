#!/usr/bin/env node
/**
 * Guard the canonical Postgres migration set in lib/db/migrations.
 *
 * supabase/migrations is historical. Fresh Contabo databases apply
 * lib/db/migrations with lib/db/migrate.mjs.
 */
import { readdir, readFile } from "node:fs/promises";

const dir = "lib/db/migrations";
const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();
const errors = [];

if (!files.includes("0000_app_auth.sql")) {
  errors.push("Missing first-party auth migration 0000_app_auth.sql");
}
if (!files.includes("9999_ai_credentials_encrypted.sql")) {
  errors.push("Missing encrypted credential migration 9999_ai_credentials_encrypted.sql");
}

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
}

const seen = new Set();
for (const file of files) {
  if (seen.has(file)) errors.push(`Duplicate migration filename: ${file}`);
  seen.add(file);
  const sql = stripComments(await readFile(`${dir}/${file}`, "utf8"));
  if (/repo_finisher_store_ai_secret\s*\(/i.test(sql)) {
    errors.push(`${file} still calls the retired Supabase Vault RPC repo_finisher_store_ai_secret()`);
  }
  if (/\bauth\.users\b/i.test(sql) || /\bauth\.uid\s*\(/i.test(sql)) {
    errors.push(`${file} still references Supabase auth.users/auth.uid()`);
  }
  if (/\bvault\./i.test(sql)) {
    errors.push(`${file} still references the Supabase vault schema`);
  }
}

if (errors.length) {
  console.error("Migration consistency check failed:\n");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Migration consistency check passed (${files.length} files in ${dir}).`);
