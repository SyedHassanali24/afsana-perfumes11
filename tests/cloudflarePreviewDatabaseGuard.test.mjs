import test from "node:test";
import assert from "node:assert/strict";
import { getMongoDatabaseConfig } from "../cloudflare/mongodb.js";

test("Preview accepts only an explicitly named staging database", () => {
  const config = getMongoDatabaseConfig({
    AFSANA_ENVIRONMENT: "preview",
    MONGODB_PREVIEW_URI: "mongodb+srv://staging.example.invalid/test",
    MONGODB_PREVIEW_DB_NAME: "afsana_preview_employee_ops",
  });
  assert.equal(config.dbName, "afsana_preview_employee_ops");
  assert.equal(config.isPreview, true);
});

test("Preview refuses the production database name", () => {
  assert.throws(
    () => getMongoDatabaseConfig({
      AFSANA_ENVIRONMENT: "preview",
      MONGODB_PREVIEW_URI: "mongodb+srv://cluster.example.invalid",
      MONGODB_PREVIEW_DB_NAME: "afsana_live",
    }),
    /Preview database blocked/i,
  );
});

test("Preview refuses to fall back to the default production database", () => {
  assert.throws(
    () => getMongoDatabaseConfig({
      AFSANA_ENVIRONMENT: "preview",
      MONGODB_URI: "mongodb+srv://cluster.example.invalid",
    }),
    /Preview database blocked/i,
  );
});

test("Preview requires an explicit staging MongoDB URI", () => {
  assert.throws(
    () => getMongoDatabaseConfig({
      AFSANA_ENVIRONMENT: "preview",
      MONGODB_PREVIEW_DB_NAME: "afsana_preview_employee_ops",
      MONGODB_URI: "mongodb+srv://production.example.invalid",
    }),
    /dedicated MONGODB_PREVIEW_URI/i,
  );
});

test("Production keeps the configured live database default", () => {
  const config = getMongoDatabaseConfig({ MONGODB_URI: "mongodb+srv://live.example.invalid" });
  assert.equal(config.dbName, "afsana_live");
  assert.equal(config.isPreview, false);
});

test("Preview refuses a staging secret that is identical to the production URI", () => {
  const uri = "mongodb+srv://shared.example.invalid";
  assert.throws(
    () => getMongoDatabaseConfig({
      AFSANA_ENVIRONMENT: "preview",
      MONGODB_PREVIEW_DB_NAME: "afsana_preview_employee_ops",
      MONGODB_PREVIEW_URI: uri,
      MONGODB_URI: uri,
    }),
    /must be separate from the production MONGODB_URI/i,
  );
});
