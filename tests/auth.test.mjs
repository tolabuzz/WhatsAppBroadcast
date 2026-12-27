import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const dir = mkdtempSync(join(tmpdir(), "wb-auth-tests-"));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, "package.json"), '{"type":"module"}');
for (const file of ["auth", "http"]) {
  writeFileSync(join(dir, file + ".js"), stripTypeScriptTypes(readFileSync(new URL("../server/" + file + ".ts", import.meta.url), "utf8"), { mode: "transform" }));
}
writeFileSync(join(dir, "db.js"), `
export const queries=[];
export async function sql(strings,...values){
  const text=strings.join("?");
  queries.push({text,values});
  if(text.includes("SELECT s.email"))return {rows:values[0]===globalThis.testHash?[{email:"test@example.invalid"}]:[]};
  return {rows:[]};
}
`);
const code = "a".repeat(40);
process.env.WB_ACTIVATION_CODE_HASH = createHash("sha256").update(code).digest("hex");
const auth = await import(pathToFileURL(join(dir, "auth.js")));
const http = await import(pathToFileURL(join(dir, "http.js")));
const db = await import(pathToFileURL(join(dir, "db.js")));

test("password hashing is salted, verifies correct passwords and rejects others", async () => {
  const password = "test-password-123";
  const a = await auth.hashPassword(password);
  const b = await auth.hashPassword(password);
  assert.notEqual(a, b);
  assert.ok(!a.includes(password));
  assert.equal(await auth.verifyPassword(password, a), true);
  assert.equal(await auth.verifyPassword(password + "x", a), false);
  assert.equal(await auth.verifyPassword(password, null), false);
  assert.equal(auth.validPassword("short"), true);
  assert.equal(auth.validPassword(""), false);
  assert.equal(auth.validPassword("x".repeat(129)), false);
});

test("legacy activation accepts only the precise high-entropy code", () => {
  assert.equal(auth.validActivationCode(code), true);
  assert.equal(auth.validActivationCode("b".repeat(40)), false);
  assert.equal(auth.validActivationCode(""), false);
});

test("email header alone cannot authenticate", async () => {
  await assert.rejects(() => http.getOwnerEmail({headers:{"x-account-email":"test@example.invalid"}}), {status:401});
  const token = "c".repeat(64);
  globalThis.testHash = auth.digest(token);
  assert.equal(await http.getOwnerEmail({headers:{cookie:"__Host-wb_session=" + token,"x-account-email":"unrelated@example.invalid"}}), "test@example.invalid");
});

test("new sessions use secure HttpOnly cookies and store only hashed tokens", async () => {
  const response = { headers:{}, setHeader(name, value) { this.headers[name] = value; } };
  await auth.createSession({headers:{}}, response, "test@example.invalid");
  const cookie=response.headers["Set-Cookie"];
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  const token=cookie.match(/__Host-wb_session=([0-9a-f]{64})/)[1];
  assert.equal(db.queries.at(-1).values[0], auth.digest(token));
  assert.notEqual(db.queries.at(-1).values[0], token);
  await auth.destroySession({headers:{cookie}}, response);
  assert.match(response.headers["Set-Cookie"], /Max-Age=0/);
  assert.equal(db.queries.at(-1).values[0], auth.digest(token));
});

test("protected data endpoints all await verified identity", () => {
  for (const file of ["broadcasts/[id]","broadcasts/index","contacts/[id]","contacts/import","contacts/index","custom-fields/[id]","custom-fields/index","groups/[id]","groups/index","templates/[id]","templates/index"]) {
    const src=readFileSync(new URL("../api/"+file+".ts", import.meta.url),"utf8");
    assert.match(src,/await getOwnerEmail\(req\)/);
    assert.doesNotMatch(src,/x-account-email/);
  }
});

test("migration is additive and activation changes credentials only", () => {
  const migration=readFileSync(new URL("../server/migrate.ts", import.meta.url),"utf8");
  assert.doesNotMatch(migration,/\b(DROP|TRUNCATE|DELETE FROM|UPDATE)\b/i);
  for(const table of ["contacts","groups","templates","broadcasts","custom_fields"]) assert.ok(migration.includes("SELECT owner_email FROM "+table));
  const route=readFileSync(new URL("../api/account/init.ts", import.meta.url),"utf8");
  assert.match(route,/ON CONFLICT \(code_hash\) DO NOTHING/);
  assert.match(route,/UPDATE accounts SET password_hash/);
  assert.doesNotMatch(route,/UPDATE (contacts|groups|templates|broadcasts|custom_fields)/);
});
