const { createHandler } = require('../../../middleware/withApi');
const { res } = require('../../../middleware/http');
const S = require('../../../validation/employeeOps');
const T = require('../../../services/employeeOpsService');
const P = require('../../../services/agentOperationsPeriodService');
const V = require('../../../validation/agentOperationsPeriods');

const routes = [
  { method: 'GET', path: '/catalog', permission: ['agentInventory', 'view'], handler: () => T.listProductCatalog() },
  { method: 'GET', path: '/stock', permission: ['agentInventory', 'view'], query: S.query, handler: ({ ctx, query }) => T.listStock(ctx, query) },
  { method: 'GET', path: '/stock/movements', permission: ['agentInventory', 'view'], query: S.query, handler: ({ ctx, query }) => T.listStockMovements(ctx, query) },
  { method: 'POST', path: '/stock/reconcile', permission: ['agentInventory', 'manageStock'], body: S.stockReconcileBody, reauth: true, handler: ({ ctx, body }) => T.reconcileStock(ctx, body) },
  { method: 'POST', path: '/stock-requests', permission: ['agentInventory', 'create'], body: S.stockRequestBody,
    handler: async ({ ctx, body }) => res(201, await T.requestStock(ctx, body)) },
  { method: 'GET', path: '/stock-requests', permission: ['agentInventory', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.listStockRequests(ctx, query) },
  { method: 'PATCH', path: '/stock-requests/:id/review', permission: ['agentInventory', 'approve'], body: S.stockReviewBody, reauth: true,
    handler: ({ ctx, params, body }) => T.reviewStockRequest(ctx, params.id, body) },

  { method: 'POST', path: '/sales', permission: ['agentSales', 'create'], body: S.saleBody,
    handler: async ({ ctx, body, req }) => res(201, await T.createSale(ctx, body, req.headers['idempotency-key'])) },
  { method: 'GET', path: '/sales', permission: ['agentSales', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.listSales(ctx, query) },
  { method: 'GET', path: '/reports/monthly', permission: ['agentSales', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.monthlyReport(ctx, query) },

  { method: 'GET', path: '/directory', permission: ['stockTransfers', 'view'], handler: ({ ctx }) => T.listTransferRecipients(ctx) },
  { method: 'POST', path: '/transfers', permission: ['stockTransfers', 'create'], body: S.transferBody,
    handler: async ({ ctx, body, req }) => res(201, await T.createTransfer(ctx, body, req.headers['idempotency-key'])) },
  { method: 'GET', path: '/transfers', permission: ['stockTransfers', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.listTransfers(ctx, query) },
  { method: 'PATCH', path: '/transfers/:id/decision', permission: ['stockTransfers', 'approve'], body: S.transferDecisionBody, reauth: true,
    handler: ({ ctx, params, body }) => T.decideTransfer(ctx, params.id, body) },
  { method: 'PATCH', path: '/transfers/:id/receive', permission: ['stockTransfers', 'receive'], body: S.transferDecisionBody, reauth: true,
    handler: ({ ctx, params, body }) => T.decideTransfer(ctx, params.id, body) },

  { method: 'GET', path: '/franchises', permission: ['franchises', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.listFranchises(ctx, query) },
  { method: 'POST', path: '/franchises', permission: ['franchises', 'create'], body: S.franchiseBody,
    handler: async ({ ctx, body }) => res(201, await T.createFranchise(ctx, body)) },
  { method: 'GET', path: '/franchise-supplies', permission: ['franchiseSupplies', 'view'], query: S.query,
    handler: ({ ctx, query }) => T.listFranchiseSupplies(ctx, query) },
  { method: 'POST', path: '/franchise-supplies', permission: ['franchiseSupplies', 'create'], body: S.franchiseSupplyBody,
    handler: async ({ ctx, body, req }) => res(201, await T.createFranchiseSupply(ctx, body, req.headers['idempotency-key'])) },
  { method: 'POST', path: '/franchise-supplies/:id/payments', permission: ['franchiseSupplies', 'edit'], body: S.paymentBody, reauth: true,
    handler: ({ ctx, params, body, req }) => T.addFranchisePayment(ctx, params.id, body, req.headers['idempotency-key']) },

  // Room reads and messages are authorized by active staff membership inside the service.
  { method: 'GET', path: '/team/rooms', handler: ({ ctx }) => T.listTeamRooms(ctx) },
  { method: 'GET', path: '/team/contacts', handler: ({ ctx }) => T.listTeamContacts(ctx) },
  { method: 'POST', path: '/team/direct', body: S.teamDirectBody,
    handler: async ({ ctx, body }) => res(201, await T.createTeamDirectRoom(ctx, body)) },
  { method: 'GET', path: '/team/directory', permission: ['teamRoom', 'create'], handler: ({ ctx }) => T.listTeamDirectory(ctx) },
  { method: 'POST', path: '/team/rooms', permission: ['teamRoom', 'create'], body: S.teamRoomBody,
    handler: async ({ ctx, body }) => res(201, await T.createTeamRoom(ctx, body)) },
  { method: 'POST', path: '/team/rooms/:id/members', permission: ['teamRoom', 'create'], body: S.teamRoomMembersBody,
    handler: async ({ ctx, params, body }) => T.addTeamRoomMembers(ctx, params.id, body) },
  { method: 'POST', path: '/team/rooms/:id/clear', permission: ['teamRoom', 'delete'], body: S.teamRoomClearBody, reauth: true,
    handler: ({ ctx, params }) => T.clearTeamRoomMessages(ctx, params.id) },
  { method: 'GET', path: '/team/rooms/:id/messages', rateLimit: { limit: 1200, windowMs: 60000 }, query: S.teamMessagesQuery,
    handler: ({ ctx, params, query }) => T.listTeamMessages(ctx, params.id, query) },
  { method: 'POST', path: '/team/rooms/:id/messages', body: S.teamMessageBody, maxBodyBytes: 5700000,
    handler: async ({ ctx, params, body }) => res(201, await T.postTeamMessage(ctx, params.id, body)) },
  { method: 'GET', path: '/team/messages/:id/info',
    handler: ({ ctx, params }) => T.getTeamMessageInfo(ctx, params.id) },
  { method: 'GET', path: '/team/messages/:id/attachments/:attachmentId',
    handler: ({ ctx, params }) => T.getTeamMessageAttachment(ctx, params.id, params.attachmentId) },
  { method: 'POST', path: '/team/messages/:id/reactions', body: S.teamReactionBody,
    handler: ({ ctx, params, body }) => T.toggleTeamMessageReaction(ctx, params.id, body) },
  { method: 'POST', path: '/team/messages/:id/votes', body: S.teamPollVoteBody,
    handler: ({ ctx, params, body }) => T.voteTeamPoll(ctx, params.id, body) },
  { method: 'PATCH', path: '/team/messages/:id',
    body: S.teamMessageUpdateBody, handler: ({ ctx, params, body }) => T.updateTeamMessage(ctx, params.id, body) },
  { method: 'DELETE', path: '/team/messages/:id',
    body: S.teamMessageDeleteBody, handler: ({ ctx, params, body }) => T.deleteTeamMessage(ctx, params.id, body) },
  { method: 'PATCH', path: '/team/messages/:id/pin', permission: ['teamRoom', 'edit'], body: S.pinBody,
    handler: ({ ctx, params, body }) => T.pinTeamMessage(ctx, params.id, body) },

  { method: 'GET', path: '/periods', permission: ['businessPeriods', 'view'],
    handler: ({ ctx }) => P.listClosedPeriods(ctx) },
  { method: 'POST', path: '/periods/:period/close', permission: ['businessPeriods', 'approve'], body: V.closePeriodBody, reauth: true,
    handler: ({ ctx, params, body }) => P.closePeriod(ctx, params.period, body) },
];
exports.handler = createHandler('agent-operations', routes);
