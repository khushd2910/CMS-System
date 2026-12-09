// One place for the "open too long" age indicator, so the admin dashboard, the grievance list filter and the
// manager dashboard always use the same number. OVERDUE_DAYS in .env changes it (default 7).
const configured = Number.parseInt(process.env.OVERDUE_DAYS, 10);
const OVERDUE_DAYS = Number.isInteger(configured) && configured >= 1 ? configured : 7;

module.exports = { OVERDUE_DAYS };
