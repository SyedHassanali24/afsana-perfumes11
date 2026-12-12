module.exports = {
  ...require('./auth'), ...require('./catalog'), ...require('./inventory'),
  ...require('./sales'), ...require('./marketing'), ...require('./cms'), ...require('./ops'),
  ...require('./purchaseReward'), ...require('./employeeOps'), ...require('./agentCommissions'), ...require('./agentOperationsPeriod'), ...require('./employeePayroll'), ...require('./employeeAttendance'), ...require('./employeeHR'), ...require('./idempotency'),
};
