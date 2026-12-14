const { createHandler } = require('../../../middleware/withApi');
const { E } = require('../../../middleware/errors');
const { TeamRoom, TeamMessage } = require('../../../database/models');
const { audit } = require('../../../services/audit');
const S = require('../../../validation/storage');

function assertOwner(ctx) {
  if (ctx.role?.isUnrestricted !== true) {
    throw E.forbidden('Only the account owner can manage project storage and caches.');
  }
}

function storeId(ctx) {
  return String(ctx.staff?.storeId || ctx.user?.storeId || 'main');
}

async function getStorageOverview(ctx, durableStorage) {
  assertOwner(ctx);
  const currentStore = storeId(ctx);
  const [rooms, summaries] = await Promise.all([
    TeamRoom.countDocuments({ storeId: currentStore }),
    TeamMessage.aggregate([
      { $match: { storeId: currentStore } },
      { $project: {
        attachmentCount: { $size: { $ifNull: ['$attachments', []] } },
        attachmentBytes: {
          $reduce: {
            input: { $ifNull: ['$attachments', []] },
            initialValue: 0,
            in: { $add: ['$$value', { $ifNull: ['$$this.size', 0] }] },
          },
        },
      } },
      { $group: {
        _id: null,
        messageCount: { $sum: 1 },
        attachmentCount: { $sum: '$attachmentCount' },
        attachmentBytes: { $sum: '$attachmentBytes' },
      } },
    ]),
  ]);
  let backendPublicApiEntries = null;
  if (durableStorage?.list) {
    const { PREFIX, EPOCH_KEY } = await import('../../public-api-cache.js');
    const pageSize = 1000;
    let startAfter;
    let count = 0;
    while (true) {
      const entries = await durableStorage.list({
        prefix: PREFIX,
        limit: pageSize,
        ...(startAfter ? { startAfter } : {}),
      });
      const keys = [...entries.keys()];
      count += keys.filter((key) => key !== EPOCH_KEY).length;
      if (keys.length < pageSize) break;
      const nextStartAfter = keys[keys.length - 1];
      if (nextStartAfter === startAfter) break;
      startAfter = nextStartAfter;
    }
    backendPublicApiEntries = count;
  }
  const usage = summaries[0] || {};
  return {
    teamRoomStorage: {
      rooms: Number(rooms || 0),
      messages: Number(usage.messageCount || 0),
      attachments: Number(usage.attachmentCount || 0),
      attachmentBytes: Number(usage.attachmentBytes || 0),
      perRoomLimitBytes: 3 * 1024 * 1024,
    },
    cache: {
      backendPublicApiEntries,
      backendCacheAvailable: !!durableStorage?.list,
      edgeCacheTypes: ['public API responses', 'media responses', 'product sitemap'],
    },
  };
}

const routes = [
  {
    method: 'GET',
    path: '/admin',
    permission: ['backup', 'export'],
    handler: ({ ctx, durableStorage }) => getStorageOverview(ctx, durableStorage),
  },
  {
    method: 'POST',
    path: '/admin/cache/clear',
    permission: ['backup', 'export'],
    body: S.cacheClearBody,
    reauth: true,
    handler: async ({ ctx, durableStorage }) => {
      assertOwner(ctx);
      if (!durableStorage?.list) throw E.conflict('Backend cache storage is unavailable. Nothing was reported as cleared.');
      const { clearPublicApiCache } = await import('../../public-api-cache.js');
      const publicApiEntriesDeleted = await clearPublicApiCache(durableStorage);
      await audit(ctx, {
        action: 'storage.project_cache_cleared',
        module: 'backup',
        recordId: ctx.user._id,
        newValue: { publicApiEntriesDeleted, browserApiCache: 'client mutation hook', edgeCache: 'Cloudflare Worker purge' },
      });
      return { cleared: true, publicApiEntriesDeleted };
    },
  },
];

exports.handler = createHandler('storage', routes);
