const { z } = require('./common');

const closePeriodBody = z.object({
  note: z.string().trim().max(500).optional(),
  confirmPassword: z.string().min(1).max(128),
});

module.exports = { closePeriodBody };
