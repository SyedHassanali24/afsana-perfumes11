// Hassan storefront visual baseline redeploy sync
import { MongoDBConnectionV2 } from "./MongoDBConnection.js";
import mongoose from "mongoose";
import { onRequest as handleApiRequest } from "./api-router.js";
import { MongoConnectionLifecycle } from "./mongo-connection-lifecycle.js";
import { connectMongo, dbHealth } from "./mongodb.js";
import { corsHeaders, securityHeaders } from "./security.js";
import { buildProductSitemapXml } from "./product-sitemap.js";
import { getEdgePageMetadata } from "./seo-html.js";
import { isCacheableMediaRequest, mediaCacheKeyUrl, makeCacheableMediaResponse } from "./media-edge-cache.js";
import { publicApiEdgeCacheKey, makeCacheablePublicApiResponse } from "./edge-api-cache.js";

const SITE_ORIGIN = "https://afsanaperfumes.store";
const WORKER_ORIGIN = "https://afsana-perfumes11.eastwala12.workers.dev";
const PRODUCT_SITEMAP_PATH = "/api/seo/products-sitemap.xml";

// Direct MongoDB access keeps production API availability independent of the
// Durable Objects Free daily duration ceiling. Connections are shared only by
// concurrent requests in this isolate and closed as soon as that request wave ends.
const directMongoLifecycle = new MongoConnectionLifecycle({
  closeConnection: () => mongoose.disconnect(),
  onCloseError: (error) => console.error("[afsana-mongodb] direct connection close failed:", error?.message || error)
});

function cors(origin) {
  return corsHeaders(origin, SITE_ORIGIN);
}
function json(data, status, headers = {}) {
  return Response.json(data, { status, headers: securityHeaders(headers) });
}

async function verifyMetaSignature(rawBody, signature, appSecret) {
  if (!appSecret || !signature || !signature.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = "sha256=" + Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

function mongoStub(env) {
  const id = env.MONGODB_CONNECTION.idFromName("afsana-mongodb");
  return env.MONGODB_CONNECTION.get(id, { locationHint: "me" });
}

async function health(env) {
  return directMongoLifecycle.run(() => dbHealth(env));
}

async function dispatchApiDirect(request, env) {
  const path = new URL(request.url).pathname.slice("/api/".length).split("/").filter(Boolean);
  return directMongoLifecycle.run(() => handleApiRequest({
    request,
    params: { path },
    env
  }));
}

function addCors(headers, origin) {
  Object.entries(securityHeaders(cors(origin))).forEach(([key, value]) => headers.set(key, value));
  return headers;
}

async function productSitemapResponse(env, ctx) {
  const cacheKey = new Request(`${SITE_ORIGIN}${PRODUCT_SITEMAP_PATH}`, { method: "GET" });
  let cache = null;

  try {
    if (typeof caches !== "undefined" && caches.default) {
      cache = caches.default;
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }
  } catch {
    // A cache miss or cache API issue must not prevent the public sitemap from being served.
  }

  const products = await directMongoLifecycle.run(async () => {
    const db = await connectMongo(env);
    return db.collection("products")
      .find(
        { status: "Active", isDeleted: false },
        { projection: { _id: 0, slug: 1, updatedAt: 1 } }
      )
      .sort({ slug: 1 })
      .limit(50000)
      .toArray();
  });
  const xml = buildProductSitemapXml(products);
  const response = new Response(xml, {
    status: 200,
    headers: securityHeaders({
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Afsana-Backend": "cloudflare-product-sitemap"
    })
  });

  try {
    if (cache) {
      const cacheWrite = cache.put(cacheKey, response.clone());
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(cacheWrite);
      else await cacheWrite;
    }
  } catch {
    // Sitemap generation remains successful even if edge caching is unavailable.
  }

  return response;
}


async function clearWorkerEdgeCaches(env) {
  if (typeof caches === "undefined" || !caches.default) {
    return { complete: false, keysConsidered: 0, deleted: 0, alreadyAbsent: 0, failed: 1, reason: "Workers Cache API is unavailable in this runtime." };
  }

  try {
    const catalog = await directMongoLifecycle.run(async () => {
      const db = await connectMongo(env);
      const [products, media] = await Promise.all([
        db.collection("products").find(
          { slug: { $type: "string" } },
          { projection: { _id: 0, slug: 1 } }
        ).toArray(),
        db.collection("media").find({}, { projection: { _id: 1 } }).toArray()
      ]);
      return {
        slugs: products.map((product) => String(product.slug || "")).filter(Boolean),
        mediaIds: media.map((item) => String(item._id || "")).filter(Boolean)
      };
    });

    const cache = caches.default;
    const keys = new Map();
    const apiPaths = [
      "/api/cms/public",
      "/api/settings/public",
      "/api/products/featured",
      "/api/products?limit=12",
      "/api/products?limit=4&sort=popular",
      ...catalog.slugs.map((slug) => "/api/products/" + encodeURIComponent(slug))
    ];
    const origins = [
      null,
      SITE_ORIGIN,
      "https://www.afsanaperfumes.store",
      WORKER_ORIGIN
    ];

    for (const path of apiPaths) {
      for (const origin of origins) {
        const request = new Request(new URL(path, SITE_ORIGIN), {
          method: "GET",
          headers: origin ? { Origin: origin } : {}
        });
        const key = publicApiEdgeCacheKey(request, SITE_ORIGIN);
        if (key) keys.set(key.url, key);
      }
    }

    const sitemapKey = new Request(`${SITE_ORIGIN}${PRODUCT_SITEMAP_PATH}`, { method: "GET" });
    keys.set(sitemapKey.url, sitemapKey);
    for (const mediaId of catalog.mediaIds) {
      const key = new Request(mediaCacheKeyUrl(SITE_ORIGIN, "/api/media/" + mediaId), { method: "GET" });
      keys.set(key.url, key);
    }

    let deleted = 0;
    let alreadyAbsent = 0;
    let failed = 0;
    const keyList = [...keys.values()];
    for (let offset = 0; offset < keyList.length; offset += 25) {
      const batch = await Promise.allSettled(keyList.slice(offset, offset + 25).map((key) => cache.delete(key)));
      for (const result of batch) {
        if (result.status === "rejected") failed += 1;
        else if (result.value) deleted += 1;
        else alreadyAbsent += 1;
      }
    }

    return {
      complete: failed === 0,
      scope: "current-cloudflare-data-center",
      keysConsidered: keys.size,
      deleted,
      alreadyAbsent,
      failed
    };
  } catch (error) {
    console.error("[afsana-cache] full edge purge failed:", error?.message || error);
    return {
      complete: false,
      scope: "current-cloudflare-data-center",
      keysConsidered: 0,
      deleted: 0,
      alreadyAbsent: 0,
      failed: 1,
      reason: "Some Worker edge cache keys could not be enumerated or cleared."
    };
  }
}

function withAnalyticsGeo(request) {
  const cf = request.cf || {};
  const headers = new Headers(request.headers);
  const values = {
    "x-afsana-geo-country": cf.country,
    "x-afsana-geo-city": cf.city,
    "x-afsana-geo-region": cf.region,
    "x-afsana-geo-continent": cf.continent,
    "x-afsana-geo-timezone": cf.timezone
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) headers.set(key, String(value).slice(0, 100));
    else headers.delete(key);
  }
  return new Request(request, { headers });
}

async function runPrivilegeRewardExpiry(env) {
  // Cron runs against the environment's configured database only. Preview
  // isolation is enforced by connectMongo(env) before the reward service runs.
  await directMongoLifecycle.run(async () => {
    await connectMongo(env);
    const rewardModule = await import("../services/purchaseRewardService.js");
    const rewardService = rewardModule.default || rewardModule;
    await rewardService.expireActiveRewards();
  });
}

async function runAvailabilityCheck(env) {
  const started = Date.now();
  let assetOk = false;
  let assetStatus = 0;
  try {
    const response = await env.ASSETS.fetch(new Request(SITE_ORIGIN + "/", { method: "HEAD" }));
    assetStatus = response.status;
    assetOk = response.status >= 200 && response.status < 400;
  } catch {
    assetOk = false;
  }

  // Keep the scheduled diagnostic on the direct MongoDB path as well, so it
  // does not consume Durable Object duration or keep the actor alive.
  await directMongoLifecycle.run(async () => {
    const db = await connectMongo(env);
    await db.command({ ping: 1 });
    const responseMs = Date.now() - started;
    await db.collection("analyticsevents").insertOne({
      event: "availability_check",
      sessionRef: "__uptime_monitor__",
      visitorRef: "__uptime_monitor__",
      meta: {
        ok: assetOk,
        assetOk,
        assetStatus: Number(assetStatus) || 0,
        databaseOk: true,
        responseMs: Math.max(0, Math.min(120000, Number(responseMs) || 0))
      },
      at: new Date()
    });
  });
}

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    // Redirect plaintext requests to the same HTTPS URL before API, webhook,
    // or asset handling. Cloudflare's edge terminates TLS for this Worker.
    if (u.protocol === "http:") {
      u.protocol = "https:";
      return Response.redirect(u.toString(), 301);
    }
    const origin = request.headers.get("Origin") || SITE_ORIGIN;
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: securityHeaders({ ...cors(origin), "Cache-Control": "no-store" }) });

    if (u.pathname === "/api/health/mongodb" && request.method === "GET") {
      try {
        return json({ success: true, service: "mongodb", ...(await health(env)) }, 200,
          { ...cors(origin), "Cache-Control": "no-store", "X-Afsana-Backend": "cloudflare-mongodb" });
      } catch (error) {
        const isPreview = String(env.AFSANA_ENVIRONMENT || "").toLowerCase() === "preview";
        const raw = [
          error?.message,
          error?.cause?.message,
          error?.code,
          error?.cause?.code,
          error?.name,
          error?.cause?.name
        ].filter(Boolean).join(" ").toLowerCase();
        let diagnostic = "UNKNOWN";
        if (/authentication failed|bad auth|auth failed|not authorized|scram/.test(raw)) diagnostic = "AUTH";
        else if (/invalid scheme|invalid connection string|uri must|invalid.*url|illegal character|percent/.test(raw)) diagnostic = "URI_FORMAT";
        else if (/enotfound|querysrv|getaddrinfo|dns|eservfail/.test(raw)) diagnostic = "DNS";
        else if (/server selection|timed out|timeout|econnrefused|econnreset|ssl|tls|whitelist|not in the ip|reachable/.test(raw)) diagnostic = "NETWORK";
        else if (/preview database blocked|dedicated mongodb_preview_uri|preview database unavailable/.test(raw)) diagnostic = "PREVIEW_CONFIG";
        if (isPreview) {
          console.error("[preview-mongodb-health]", {
            diagnostic,
            errorName: String(error?.name || error?.cause?.name || "").slice(0, 60),
            errorCode: String(error?.code || error?.cause?.code || "").slice(0, 40),
            errorSyscall: String(error?.syscall || error?.cause?.syscall || "").slice(0, 40)
          });
        }
        return json({
          success: false,
          service: "mongodb",
          connected: false,
          ...(isPreview ? {
            diagnostic,
            errorName: String(error?.name || error?.cause?.name || "").slice(0, 60),
            errorCode: String(error?.code || error?.cause?.code || "").slice(0, 40),
            errorSyscall: String(error?.syscall || error?.cause?.syscall || "").slice(0, 40)
          } : {})
        }, 503, { ...cors(origin), "Cache-Control": "no-store", "X-Afsana-Backend": "cloudflare-mongodb" });
      }
    }

    // Meta WhatsApp webhook remains on the dedicated Cloudflare route.
    if (u.pathname === "/api/whatsapp/webhook") {
      if (request.method === "GET") {
        const mode = u.searchParams.get("hub.mode");
        const token = u.searchParams.get("hub.verify_token");
        const challenge = u.searchParams.get("hub.challenge");
        if (mode === "subscribe" && env.WHATSAPP_VERIFY_TOKEN && token === env.WHATSAPP_VERIFY_TOKEN && challenge) {
          return new Response(challenge, { status: 200, headers: securityHeaders({ "Content-Type": "text/plain", "Cache-Control": "no-store" }) });
        }
        return new Response("Forbidden", { status: 403, headers: securityHeaders({ "Cache-Control": "no-store" }) });
      }
      if (request.method === "POST") {
        const rawBody = await request.text();
        const signature = request.headers.get("X-Hub-Signature-256") || "";
        if (!await verifyMetaSignature(rawBody, signature, env.META_APP_SECRET)) {
          return json({ success: false, error: "INVALID_WEBHOOK_SIGNATURE" }, 401, { "Cache-Control": "no-store" });
        }
        let payload;
        try { payload = JSON.parse(rawBody); }
        catch { return json({ success: false, error: "INVALID_JSON" }, 400, { "Cache-Control": "no-store" }); }
        try {
          await mongoStub(env).storeWhatsAppWebhook(payload);
          return json({ success: true, received: true }, 200, { "Cache-Control": "no-store" });
        } catch {
          return json({ success: false, error: "WEBHOOK_STORAGE_UNAVAILABLE" }, 503, { "Cache-Control": "no-store" });
        }
      }
      return new Response("Method Not Allowed", { status: 405, headers: securityHeaders({ Allow: "GET, POST", "Cache-Control": "no-store" }) });
    }

    if (u.pathname === PRODUCT_SITEMAP_PATH) {
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response("Method Not Allowed", {
          status: 405,
          headers: securityHeaders({ Allow: "GET, HEAD", "Cache-Control": "no-store" })
        });
      }
      try {
        const sitemap = await productSitemapResponse(env, ctx);
        return request.method === "HEAD"
          ? new Response(null, { status: sitemap.status, headers: sitemap.headers })
          : sitemap;
      } catch (error) {
        console.error("[afsana-sitemap] product sitemap unavailable:", error?.message || error);
        return new Response("Product sitemap temporarily unavailable.", {
          status: 503,
          headers: securityHeaders({
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Afsana-Backend": "cloudflare-product-sitemap"
          })
        });
      }
    }

    if (u.pathname.startsWith("/api/")) {
      try {
        // Uploaded product/editorial images are immutable by ID. Cache them at
        // the Cloudflare edge so repeat visits do not reopen a MongoDB socket.
        let mediaCache = null;
        let mediaCacheKey = null;
        let mediaCacheState = "BYPASS";
        if (isCacheableMediaRequest(request) && typeof caches !== "undefined" && caches.default) {
          try {
            mediaCache = caches.default;
            mediaCacheKey = new Request(mediaCacheKeyUrl(SITE_ORIGIN, u.pathname), { method: "GET" });
            const cachedMedia = await mediaCache.match(mediaCacheKey);
            mediaCacheState = cachedMedia ? "HIT" : "MISS";
            if (cachedMedia) {
              const cachedHeaders = new Headers(cachedMedia.headers);
              cachedHeaders.set("X-Afsana-Edge-Cache", "HIT");
              addCors(cachedHeaders, origin);
              return new Response(cachedMedia.body, {
                status: cachedMedia.status,
                statusText: cachedMedia.statusText,
                headers: securityHeaders(Object.fromEntries(cachedHeaders.entries())),
              });
            }
          } catch (cacheError) {
            mediaCache = null;
            mediaCacheKey = null;
            mediaCacheState = "BYPASS";
            console.warn("[afsana-media-cache] edge read skipped:", cacheError?.message || cacheError);
          }
        }

        let publicApiCache = null;
        let publicApiCacheKey = null;
        let publicApiCacheState = "BYPASS";
        if (!isCacheableMediaRequest(request) && request.method === "GET" && typeof caches !== "undefined" && caches.default) {
          try {
            publicApiCache = caches.default;
            publicApiCacheKey = publicApiEdgeCacheKey(request, SITE_ORIGIN);
            if (publicApiCacheKey) {
              const cachedApi = await publicApiCache.match(publicApiCacheKey);
              publicApiCacheState = cachedApi ? "HIT" : "MISS";
              if (cachedApi) {
                const cachedHeaders = new Headers(cachedApi.headers);
                cachedHeaders.set("X-Afsana-Edge-Cache", "HIT");
                cachedHeaders.set("X-Afsana-Backend", "cloudflare-mongodb-api");
                addCors(cachedHeaders, origin);
                return new Response(cachedApi.body, {
                  status: cachedApi.status,
                  statusText: cachedApi.statusText,
                  headers: securityHeaders(Object.fromEntries(cachedHeaders.entries())),
                });
              }
            } else {
              publicApiCache = null;
            }
          } catch (cacheError) {
            publicApiCache = null;
            publicApiCacheKey = null;
            publicApiCacheState = "BYPASS";
            console.warn("[afsana-api-cache] edge read skipped:", cacheError?.message || cacheError);
          }
        }

        const apiRequest = u.pathname === "/api/analytics/events" && request.method === "POST" ? withAnalyticsGeo(request) : request;
        // Run API handlers in the stateless Worker with a short-lived MongoDB
        // connection. Cloudflare supports direct MongoDB TCP sockets and this
        // avoids exhausting the Durable Objects Free daily duration allowance.
        let response = await mongoStub(env).fetch(apiRequest);
        const isCentralCacheClear = request.method === "POST" && u.pathname === "/api/storage/admin/cache/clear";
        if (isCentralCacheClear && response.ok) {
          const edgeCache = await clearWorkerEdgeCaches(env);
          try {
            const payload = await response.clone().json();
            const headers = new Headers(response.headers);
            headers.delete("content-length");
            headers.set("Content-Type", "application/json; charset=utf-8");
            response = new Response(JSON.stringify({ ...payload, edgeCache }), {
              status: response.status,
              statusText: response.statusText,
              headers
            });
          } catch (error) {
            console.error("[afsana-cache] cache-clear result could not be attached:", error?.message || error);
          }
        }
        if (mediaCache && mediaCacheKey) {
          const cacheableMedia = makeCacheableMediaResponse(response);
          if (cacheableMedia) {
            const cacheWrite = mediaCache.put(mediaCacheKey, cacheableMedia).catch((cacheError) => {
              console.warn("[afsana-media-cache] edge write skipped:", cacheError?.message || cacheError);
            });
            if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(cacheWrite);
            else await cacheWrite;
          }
        }
        if (publicApiCache && publicApiCacheKey) {
          const cacheableApi = makeCacheablePublicApiResponse(response, request);
          if (cacheableApi) {
            const cacheWrite = publicApiCache.put(publicApiCacheKey, cacheableApi).catch((cacheError) => {
              console.warn("[afsana-api-cache] edge write skipped:", cacheError?.message || cacheError);
            });
            if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(cacheWrite);
            else await cacheWrite;
          }
        }
        const headers = new Headers(response.headers);
        if (isCacheableMediaRequest(request)) headers.set("X-Afsana-Edge-Cache", mediaCacheState);
        else if (publicApiCacheKey) headers.set("X-Afsana-Edge-Cache", publicApiCacheState);
        const policy = headers.get("Cache-Control") || "";
        const vary = headers.get("Vary") || "";
        const publicCacheable = request.method === "GET"
          && response.status === 200
          && /\bpublic\b/i.test(policy)
          && !/\b(?:private|no-store)\b/i.test(policy)
          && !headers.has("Set-Cookie")
          && vary.trim() !== "*";

        // Workers Cache is enabled in wrangler.toml. Preserve cache policy only for
        // explicitly public GET routes; keep every admin/authenticated API private.
        if (publicCacheable) {
          const varyValues = new Set(vary.split(",").map((value) => value.trim()).filter(Boolean));
          varyValues.add("Origin");
          headers.set("Vary", [...varyValues].join(", "));
          headers.set("X-Afsana-Cache-Policy", "public");
        } else {
          headers.set("Cache-Control", "no-store, private");
          headers.set("X-Afsana-Cache-Policy", "private");
        }
        headers.set("X-Afsana-Backend", "cloudflare-mongodb-api");
        addCors(headers, origin);
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: securityHeaders(Object.fromEntries(headers.entries())),
        });
      } catch (error) {
        console.error("[afsana-api] request failed:", error?.message || error);
        return json({ success: false, error: { code: "INTERNAL", message: "Backend request failed." } }, 500,
          { ...cors(origin), "Cache-Control": "no-store", "X-Afsana-Backend": "cloudflare-mongodb-api" });
      }
    }

    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    const contentType = headers.get("Content-Type") || "";

    // A missing hashed Vite asset must never fall through to SPA index.html.
    // Browsers then receive a real 404 instead of a misleading HTML MIME response.
    if (u.pathname.startsWith("/assets/") && contentType.toLowerCase().includes("text/html")) {
      return new Response("Asset not found", {
        status: 404,
        headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Afsana-Backend": "cloudflare-assets" }),
      });
    }

    // Do not let browsers/CDNs keep an old index.html pointing at removed hashed chunks.
    if (contentType.toLowerCase().includes("text/html")) {
      headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
      headers.set("Pragma", "no-cache");
      headers.set("Expires", "0");
    } else if (u.pathname.startsWith("/assets/")) {
      // Vite assets are content-hashed, so they can safely stay in browser and edge caches.
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("Expires", new Date(Date.now() + 31536000000).toUTCString());
    } else if (
      /^(image|font|audio|video)\//i.test(contentType) ||
      /\.(?:ico|svg|png|jpe?g|webp|avif|woff2?|ttf|otf|webmanifest|xml|txt)$/i.test(u.pathname)
    ) {
      // Stable public files (favicon, manifest, fonts and root-level media) need an
      // explicit browser TTL. Keep this shorter than hashed assets so brand files
      // can be refreshed without waiting a full year.
      headers.set("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      headers.set("Expires", new Date(Date.now() + 604800000).toUTCString());
    }
    headers.set("X-Afsana-Backend", "cloudflare-assets");
    let response = new Response(asset.body, {
      status: asset.status,
      statusText: asset.statusText,
      headers: securityHeaders(Object.fromEntries(headers.entries()))
    });

    // Give crawlers useful route-specific metadata in the initial HTML response.
    // React can still refine it after hydration; this edge layer also supports
    // crawlers and link unfurlers that inspect the first HTML response.
    const edgeMetadata = getEdgePageMetadata(u.pathname);
    if (request.method === "GET" && edgeMetadata && asset.status === 200 && contentType.toLowerCase().includes("text/html")) {
      const escapeAttribute = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      const canonical = escapeAttribute(edgeMetadata.canonicalUrl);
      response = new HTMLRewriter()
        .on("title", {
          element(element) {
            element.setInnerContent(edgeMetadata.title);
          }
        })
        .on('meta[name="description"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.description);
          }
        })
        .on('meta[name="robots"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.robots);
          }
        })
        .on('meta[property="og:title"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.title);
          }
        })
        .on('meta[property="og:description"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.description);
          }
        })
        .on('meta[property="og:type"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.type);
          }
        })
        .on('meta[name="twitter:title"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.title);
          }
        })
        .on('meta[name="twitter:description"]', {
          element(element) {
            element.setAttribute("content", edgeMetadata.description);
          }
        })
        .on('link[rel="canonical"]', {
          element(element) {
            element.remove();
          }
        })
        .on('meta[property="og:url"]', {
          element(element) {
            element.remove();
          }
        })
        .on("head", {
          element(element) {
            element.append(
              `<link rel="canonical" href="${canonical}"><meta property="og:url" content="${canonical}">`,
              { html: true }
            );
          }
        })
        .transform(response);
    }

    return response;
  },

  async scheduled(controller, env, ctx) {
    const task = Promise.all([
      runAvailabilityCheck(env).catch((error) => {
        console.error("[afsana-availability] scheduled check failed:", error?.message || error);
      }),
      runPrivilegeRewardExpiry(env).catch((error) => {
        console.error("[afsana-privilege] scheduled expiry check failed:", error?.message || error);
      }),
    ]);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
    else await task;
  }
};
export { MongoDBConnectionV2 };
