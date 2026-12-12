const mongoose = require('mongoose');
const { E } = require('../middleware/errors');

const id = (value) => String(value || '');
const objectId = (value) => new mongoose.Types.ObjectId(String(value));

function scopedAgent(ctx, requested, module, action) {
  const scopes = ctx.perms.can(module, action) || [];
  if (scopes.some((scope) => scope.kind === 'all')) {
    return requested ? objectId(requested) : null;
  }
  const ownStaffId = ctx.staff && ctx.staff._id;
  if (!ownStaffId) {
    throw E.forbidden('This account must be linked to an employee profile to use assigned employee records.');
  }
  return ownStaffId;
}

module.exports = { scopedAgent };
