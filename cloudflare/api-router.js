import { getMongoDatabaseConfig } from "./mongodb.js";

const handlerLoaders = {
  account: () => import("./api/account/index.js"),
  "agent-operations": () => import("./api/agent-operations/index.js"),
  "agent-commissions": () => import("./api/agent-commissions/index.js"),
  "employee-payroll": () => import("./api/employee-payroll/index.js"),
  "employee-attendance": () => import("./api/employee-attendance/index.js"),
  ai: () => import("./api/ai/index.js"),
  analytics: () => import("./api/analytics/index.js"),
  audit: () => import("./api/audit/index.js"),
  auth: () => import("./api/auth/index.js"),
  backup: () => import("./api/backup/index.js"),
  cart: () => import("./api/cart/index.js"),
  cms: () => import("./api/cms/index.js"),
  coupons: () => import("./api/coupons/index.js"),
  customers: () => import("./api/customers/index.js"),
  finance: () => import("./api/finance/index.js"),
  growth: () => import("./api/growth/index.js"),
  accountant: () => import("./api/accountant/index.js"),
  health: () => import("./api/health/index.js"),
  inventory: () => import("./api/inventory/index.js"),
  media: () => import("./api/media/index.js"),
  notifications: () => import("./api/notifications/index.js"),
  orders: () => import("./api/orders/index.js"),
  "email-marketing": () => import("./api/email-marketing/index.js"),
  "whatsapp-marketing": () => import("./api/whatsapp-marketing/index.js"),
  permissions: () => import("./api/permissions/index.js"),
  privilege: () => import("./api/privilege/index.js"),
  products: () => import("./api/products/index.js"),
  "purchase-orders": () => import("./api/purchase-orders/index.js"),
  returns: () => import("./api/returns/index.js"),
  reviews: () => import("./api/reviews/index.js"),
  roles: () => import("./api/roles/index.js"),
  settings: () => import("./api/settings/index.js"),
  shipping: () => import("./api/shipping/index.js"),
  staff: () => import("./api/staff/index.js"),
  storage: () => import("./api/storage/index.js"),
  suppliers: () => import("./api/suppliers/index.js"),
  taxonomy: () => import("./api/taxonomy/index.js"),
  wishlist: () => import("./api/wishlist/index.js"),
};

const handlerCache = new Map();

async function getHandler(group) {
  if (!handlerLoaders[group]) return null;
  if (!handlerCache.has(group)) {
    const mod = await handlerLoaders[group]();
    handlerCache.set(group, mod.handler || mod.default?.handler || mod.default);
  }
  return handlerCache.get(group);
}

function headersObject(headers) {
  const out = {};
  for (const [key, value] of headers.entries()) out[key.toLowerCase()] = value;
  return out;
}

function queryObject(url) {
  const out = {};
  for (const [key, value] of new URL(url).searchParams.entries()) out[key] = value;
  return out;
}

async function readRequestBody(request, maxBytes = 1_000_000) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("Request body too large");
        throw new Error("Request body too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function cloudflareEvent(request, path) {
  const headers = headersObject(request.headers);
  let body;
  if (request.method !== "GET" && request.method !== "HEAD") {
    // Read the incoming stream directly. Request.text() can hit Cloudflare's
    // FixedLengthStream framing error when the forwarded Content-Length differs
    // from the bytes delivered by the edge. Preserve the JSON/base64 payload as UTF-8.
    const videoChunkPath = /^\/api\/media\/videos\/uploads\/[a-f0-9]{24}\/chunks\/\d+$/.test(path);
    body = await readRequestBody(request, videoChunkPath ? 5700000 : 1000000);
  }
  return {
    httpMethod: request.method,
    path,
    headers,
    queryStringParameters: queryObject(request.url),
    body,
    isBase64Encoded: false,
  };
}

export function responseFromCloudflare(result) {
  const responseHeaders = new Headers(result?.headers || {});
  const multi = result?.multiValueHeaders || {};
  for (const [key, values] of Object.entries(multi)) {
    if (Array.isArray(values)) {
      responseHeaders.delete(key);
      for (const value of values) responseHeaders.append(key, String(value));
    }
  }

  let responseBody = result?.body ?? "";
  if (result?.isBase64Encoded && typeof responseBody === "string") {
    const binary = atob(responseBody);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    responseBody = bytes;
    // The decoded binary length is authoritative. Preserve a known payload
    // length for browser image downloads instead of forcing chunked transfer.
    responseHeaders.set("content-length", String(bytes.byteLength));
    responseHeaders.delete("content-encoding");
  }

  return new Response(responseBody, {
    status: result?.statusCode || 200,
    headers: responseHeaders,
  });
}

export async function onRequest(context) {
  const { request, params, env } = context;

  // Resolve the database credentials through the same fail-closed guard used by
  // the MongoDB Durable Object health path. Preview API handlers must use only
  // MONGODB_PREVIEW_URI and its isolated database, never the production fallback.
  const mongoConfig = getMongoDatabaseConfig(env);

  // Populate Node-style environment before loading function modules. In production,
  // use the local isolate limiter only when no shared Redis credentials are configured.
  process.env.MONGODB_URI = mongoConfig.uri || "";
  process.env.MONGODB_DB_NAME = mongoConfig.dbName;
  process.env.JWT_SECRET = env.JWT_SECRET || "";
  process.env.SITE_URL = env.SITE_URL || new URL(request.url).origin;
  process.env.ALLOWED_ORIGINS = env.ALLOWED_ORIGINS || new URL(request.url).origin;
  process.env.EASTWALA_EMAIL = env.EASTWALA_EMAIL || "eastwala@gmail.com";
  process.env.ADMIN_EMAIL = env.ADMIN_EMAIL || env.EASTWALA_EMAIL || env.OWNER_EMAIL || process.env.EASTWALA_EMAIL;
  process.env.OWNER_EMAIL = env.OWNER_EMAIL || process.env.OWNER_EMAIL || "";
  process.env.TURNSTILE_SECRET_KEY = env.TURNSTILE_SECRET_KEY || "";
  process.env.EMAILJS_SERVICE_ID = env.EMAILJS_SERVICE_ID || "";
  process.env.EMAILJS_TEMPLATE_ID = env.EMAILJS_TEMPLATE_ID || "";
  process.env.EMAILJS_NOTIFICATION_TEMPLATE_ID = env.EMAILJS_NOTIFICATION_TEMPLATE_ID || "";
  process.env.EMAILJS_PUBLIC_KEY = env.EMAILJS_PUBLIC_KEY || "";
  process.env.EMAILJS_PRIVATE_KEY = env.EMAILJS_PRIVATE_KEY || "";
  process.env.GMAIL_CLIENT_ID = env.GMAIL_CLIENT_ID || "";
  process.env.GMAIL_CLIENT_SECRET = env.GMAIL_CLIENT_SECRET || "";
  process.env.GMAIL_REFRESH_TOKEN = env.GMAIL_REFRESH_TOKEN || "";
  process.env.GMAIL_SENDER_EMAIL = env.GMAIL_SENDER_EMAIL || "";
  process.env.RESEND_API_KEY = env.RESEND_API_KEY || "";
  process.env.EMAIL_FROM = env.EMAIL_FROM || "";
  process.env.OPENMAIL_API_KEY = env.OPENMAIL_API_KEY || "";
  process.env.OPENMAIL_INBOX_ID = env.OPENMAIL_INBOX_ID || "94a826c9-b9b7-4f6f-a24d-7979b8981cb0";
  process.env.GOOGLE_OAUTH_CLIENT_ID = env.GOOGLE_OAUTH_CLIENT_ID || "";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = env.GOOGLE_OAUTH_CLIENT_SECRET || "";
  process.env.FACEBOOK_APP_ID = env.FACEBOOK_APP_ID || "";
  process.env.FACEBOOK_APP_SECRET = env.FACEBOOK_APP_SECRET || "";
  process.env.GEMINI_API_KEY = env.GEMINI_API_KEY || "";
  process.env.GEMINI_MODEL = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  process.env.WHATSAPP_ACCESS_TOKEN = env.WHATSAPP_ACCESS_TOKEN || "";
  process.env.WHATSAPP_PHONE_NUMBER_ID = env.WHATSAPP_PHONE_NUMBER_ID || "";
  process.env.WHATSAPP_GRAPH_API_VERSION = env.WHATSAPP_GRAPH_API_VERSION || "v27.0";
  process.env.WHATSAPP_ORDER_CONFIRMATION_ENABLED = env.WHATSAPP_ORDER_CONFIRMATION_ENABLED || "";
  process.env.WHATSAPP_ORDER_TEMPLATE_NAME = env.WHATSAPP_ORDER_TEMPLATE_NAME || "";
  process.env.WHATSAPP_ORDER_TEMPLATE_LANGUAGE = env.WHATSAPP_ORDER_TEMPLATE_LANGUAGE || "en_US";

  if (env.COOKIE_SAMESITE) process.env.COOKIE_SAMESITE = env.COOKIE_SAMESITE;
  // Pass the explicit Preview/Production policy through even when Redis credentials
  // exist: a configured but unavailable Redis must honor the environment's fallback
  // setting rather than silently defaulting to fail-closed in the API middleware.
  process.env.RATE_LIMIT_FAIL_OPEN = env.RATE_LIMIT_FAIL_OPEN || "true";

  const pathParts = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const group = pathParts[0];
  const functionPath = "/api/" + pathParts.join("/");
  const handler = await getHandler(group);

  if (!handler) {
    return Response.json({ success: false, error: { code: "NOT_FOUND", message: "Route not found." } }, { status: 404 });
  }

  const event = await cloudflareEvent(request, functionPath);
  try {
    const response = await handler(event, { ...context, site: { url: new URL(request.url).origin } });
    return responseFromCloudflare(response);
  } catch (error) {
    console.error("[afsana-cloudflare-api]", error?.message || error);
    return Response.json({ success: false, error: { code: "INTERNAL", message: "Internal server error." } }, { status: 500 });
  }
}
