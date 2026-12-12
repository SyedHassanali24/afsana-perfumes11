import mongoose from "mongoose";

export function getMongoDatabaseConfig(env = {}) {
  const isPreview = String(env.AFSANA_ENVIRONMENT || "").toLowerCase() === "preview";
  const dbName = isPreview
    ? String(env.MONGODB_PREVIEW_DB_NAME || "").trim()
    : String(env.MONGODB_DB_NAME || "afsana_live").trim();
  const uri = isPreview ? env.MONGODB_PREVIEW_URI : env.MONGODB_URI;

  if (isPreview) {
    if (!/^afsana_preview(?:_[a-z0-9_-]+)?$/i.test(dbName)) {
      throw new Error("Preview database blocked: configure MONGODB_PREVIEW_DB_NAME beginning with afsana_preview_.");
    }
    if (!String(uri || "").trim()) {
      throw new Error("Preview database unavailable: configure a dedicated MONGODB_PREVIEW_URI secret.");
    }
    if (String(env.MONGODB_URI || "").trim() && String(uri).trim() === String(env.MONGODB_URI).trim()) {
      throw new Error("Preview database blocked: MONGODB_PREVIEW_URI must be separate from the production MONGODB_URI.");
    }
  }

  return { uri, dbName, isPreview };
}

export async function connectMongo(env) {
  // Evaluate preview safety before reusing any connection. A Preview must never
  // silently fall back to the production database name.
  const config = getMongoDatabaseConfig(env);
  if (mongoose.connection.readyState === 1) {
    if (mongoose.connection.db?.databaseName !== config.dbName) {
      throw new Error("MongoDB connection database does not match this Worker environment.");
    }
    return mongoose.connection.db;
  }

  // Share the same in-flight connection promise used by database/connection.js.
  // This helper runs inside the MongoDB Durable Object, where socket reuse across
  // requests is supported and keeps the MongoDB client in one actor context.
  let connecting = mongoose.__afsanaConnecting;
  if (!connecting) {
    mongoose.__afsanaConnecting = mongoose.connect(config.uri, {
      dbName: config.dbName,
      serverSelectionTimeoutMS: 8000,
      // The Durable Object is the shared API actor; one socket serialized concurrent catalogue reads.
      // Keep a small, bounded pool so parallel product queries do not queue behind one connection.
      maxPoolSize: 8,
      minPoolSize: 0,
      maxIdleTimeMS: 60000,
      family: 4,
      autoIndex: false
    });
    connecting = mongoose.__afsanaConnecting;
  }

  try {
    await connecting;
  } finally {
    if (mongoose.__afsanaConnecting === connecting) mongoose.__afsanaConnecting = null;
  }

  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("MongoDB connection was not ready after connect");
  }
  if (mongoose.connection.db.databaseName !== config.dbName) {
    throw new Error("MongoDB connected to an unexpected database for this Worker environment.");
  }
  return mongoose.connection.db;
}

export async function dbHealth(env) {
  const db = await connectMongo(env);
  await db.command({ ping: 1 });
  return { connected: true, database: db.databaseName };
}
