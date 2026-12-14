const { z } = require('./common');

const cacheClearBody = z.object({
  confirmPassword: z.string().min(1).max(200),
});

module.exports = { cacheClearBody };
