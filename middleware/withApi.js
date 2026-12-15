// Request pipeline: route -> rate limit -> CSRF guard -> DB -> authenticate -> authorize -> validate -> reauth -> handler -> safe errors
const { compile, match, stripPrefix } = require('./router');
const { toResponse, E, ApiError } = require('./errors');
const { json, lowerKeys, clientIp, parseBody } = require('./http');
const { hit } = require('./rateLimit');
const { connectDB } = require('../database/connection');
const { authenticate } = require('./auth');
const { authenticateCustomer } = require('./customerAuth');
const { cacheHeaders, invalidateForGroup } = require('./cache');
const { verifyTurnstile } = require('../services/turnstile');

const configuredOrigins = () => String(process.env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);

function allowedOrigin(origin, context, requestHost) {
  if (!origin) return false;
  const origins = new Set(configuredOrigins());
  const siteUrl = process.env.SITE_URL || context?.site?.url;
  if (siteUrl) origins.add(String(siteUrl).replace(/\/$/, ''));
  // Preview hostnames are accepted only in the isolated Preview environment;
  // production continues to use its explicit origin allowlist.
  const previewHost = String(requestHost || '').toLowerCase();
  const isUniquePreviewHost = /^[a-f0-9]{8}-afsana-perfumes11\.eastwala12\.workers\.dev$/.test(previewHost);
  const isStableAdminPreviewHost = previewHost === 'afsana-admin-pwa-verification-afsana-perfumes11.eastwala12.workers.dev';
  if (process.env.AFSANA_ENVIRONMENT === 'preview' && (isUniquePreviewHost || isStableAdminPreviewHost)) {
    origins.add(\`https://\${previewHost}\`);
  }
  return origins.has(origin);
}

function createHandler(group, routes) {
  const compiled = compile(routes);
  return async (event, context) => {
    const headers = lowerKeys(event.headers);
    const origin = headers.origin;
    const corsOrigin = allowedOrigin(origin, context, headers.host);
    const cors = corsOrigin ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, Idempotency-Key',
      'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS',
      'Vary': 'Origin',
    } : {};
    if ((event.httpMethod || 'GET').toUpperCase() === 'OPTIONS') return json(204, {}, cors);

    try {
      const req = { ...event, headers };
      const method = (event.httpMethod || 'GET').toUpperCase();
      const found = match(compiled, method, stripPrefix(event.path || '/', group));
      if (!found) throw E.notFound('Route not found.');
      const { route, params } = found;
      const ip = clientIp(headers);
      const rl = route.rateLimit || { limit: 120, windowMs: 60000 };
      if (!await hit(`${group}:${route.method}:${route.path}:${ip}`, rl.limit, rl.windowMs)) throw E.tooMany();
      if (!['GET', 'HEAD'].includes(method) && headers['x-requested-with'] !== 'afsana') throw E.forbidden('Invalid request.');
      // Parse once at the edge-facing API boundary. Turnstile must be verified before
      // database work or any authentication side effects.
      const rawBody = parseBody(req, route.maxBodyBytes || 1_000_000);
      if (route.turnstileAction) {
        const siteUrl = process.env.SITE_URL || context?.site?.url;
        let hostname = headers.host || '';
        // Validate a unique deployment hostname or this exact stable Admin branch Preview host.
        if (process.env.AFSANA_ENVIRONMENT !== 'preview') {
          try { if (siteUrl) hostname = new URL(siteUrl).hostname; } catch { /* invalid site URL will fail host validation */ }
        } else {
          const previewHostname = String(hostname || '').toLowerCase();
          const isUniquePreviewHostname = /^[a-f0-9]{8}-afsana-perfumes11\.eastwala12\.workers\.dev$/.test(previewHostname);
          const isStableAdminPreviewHostname = previewHostname === 'afsana-admin-pwa-verification-afsana-perfumes11.eastwala12.workers.dev';
          if (!isUniquePreviewHostname && !isStableAdminPreviewHostname) {
            throw new ApiError(403, 'TURNSTILE_HOST_INVALID', 'Security verification host is not allowed.');
          }
        }
        await verifyTurnstile({ token: rawBody?.turnstileToken, action: route.turnstileAction, hostname, remoteIp: ip });
      }
      // Public OAuth readiness/start routes are configuration-only and must not wait on MongoDB.
      if (!route.skipDatabase) await connectDB();
      let ctx = null; let scopes = null;
      if (route.public && route.optionalCustomer) {
        try { ctx = await authenticateCustomer(req); } catch { ctx = null; }
      }
      if (!route.public) {
        ctx = route.audience === 'customer' ? await authenticateCustomer(req) : await authenticate(req);
        if (route.audience !== 'customer' && ctx.user.mustChangePassword && !route.allowPasswordChange) throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please change your password to continue.');
        if (route.permission) {
          scopes = ctx.perms.can(route.permission[0], route.permission[1]);
          if (!scopes) throw E.forbidden();
        }
      }
      const rawQuery = event.queryStringParameters || {};
      const query = route.query ? route.query.parse(rawQuery) : rawQuery;
      const body = route.body ? route.body.parse(rawBody === undefined ? {} : rawBody) : rawBody;
      if (route.reauth) await ctx.reauth(rawBody && rawBody.confirmPassword);
      const scheduleBackground = typeof context?.ctx?.waitUntil === 'function'
        ? (task) => context.ctx.waitUntil(Promise.resolve(task))
        : undefined;
      const out = await route.handler({
        req, params, query, body, ctx, scopes, ip, scheduleBackground,
        durableStorage: context?.ctx?.storage || null,
      });
      const r = out && out.__res ? out : { status: 200, data: out || {}, headers: {} };
      const cacheable = route.cache && route.public && !route.optionalCustomer &&
        ['GET', 'HEAD'].includes(method) && r.status >= 200 && r.status < 300;
      const extra = cacheable ? cacheHeaders(route.cache, route.cacheSWR, route.cacheTags) : {};
      if (!cacheable && !['GET', 'HEAD'].includes(method) && r.status >= 200 && r.status < 300) {
        await invalidateForGroup(group, context, route.invalidateTags || []);
      }
      return json(r.status, { success: true, ...r.data }, { ...cors, ...extra, ...r.headers });
    } catch (err) {
      const r = toResponse(err);
      if (r.status >= 500) {
        // Never log request bodies, cookies, query values or customer details.
        const errorMessage = String(err && err.message || '')
          .replace(/mongodb(?:\+srv)?:\/\/[^\s"']+/gi, '[REDACTED_MONGODB_URI]')
          .replace(/(password|token|secret)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]')
          .slice(0, 240);
        console.error(JSON.stringify({
          event: 'afsana_api_server_error',
          group,
          method: (event.httpMethod || 'GET').toUpperCase(),
          stage: String(err && err.afsanaStage || '').slice(0, 100),
          errorName: String(err && err.name || 'Error').slice(0, 80),
          errorCode: String(err && (err.code || err.codeName) || '').slice(0, 80),
          errorMessage,
        }));
      }
      return json(r.status, r.body, cors);
    }
  };
}
module.exports = { createHandler };
