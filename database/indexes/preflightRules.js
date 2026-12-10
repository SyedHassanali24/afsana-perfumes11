// Builds a duplicate-detection aggregation using field references from a Mongo index specification.
function duplicateKeyPipeline(indexSpec, match, limit = 50) {
  const fields = Object.keys(indexSpec || {});
  if (!fields.length) throw new TypeError('A unique index must contain at least one field.');
  const groupId = Object.fromEntries(fields.map((field, index) => [`key${index}`, `$${field}`]));
  return [
    { $match: match || {} },
    { $group: { _id: groupId, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $sort: { count: -1 } },
    { $limit: limit },
  ];
}


function oauthProviderDuplicatePipeline(limit = 50) {
  return [
    { $unwind: '$oauthProviders' },
    { $match: {
      'oauthProviders.provider': { $exists: true, $type: 'string', $ne: '' },
      'oauthProviders.providerUserId': { $exists: true, $type: 'string', $ne: '' },
    } },
    { $group: {
      _id: {
        provider: '$oauthProviders.provider',
        providerUserId: '$oauthProviders.providerUserId',
      },
      userIds: { $addToSet: '$_id' },
    } },
    { $match: { $expr: { $gt: [{ $size: '$userIds' }, 1] } } },
    { $sort: { userIds: -1 } },
    { $limit: limit },
  ];
}

module.exports = { duplicateKeyPipeline, oauthProviderDuplicatePipeline };
