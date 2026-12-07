// The citizen dashboard buckets must add up: pending + inProgress + resolved + rejected === total.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const models = require("../models");
const { STATUSES } = require("../utils/grievance-rules");

const chain = (rows) => { const q = { populate: () => q, sort: () => q, limit: () => Promise.resolve(rows) }; return q; };
const { getCitizenDashboard } = require("../controller/grievance.controller");

const run = async (counts) => {
    models.Grievance.aggregate = async () => Object.entries(counts).map(([_id, count]) => ({ _id, count }));
    models.Grievance.find = () => chain([]);
    models.Notification.find = () => chain([]);
    models.Notification.countDocuments = async () => 0;
    let body;
    await getCitizenDashboard({ user: { _id: "507f1f77bcf86cd799439011" } }, { json: (payload) => { body = payload; } }, (error) => { throw error; });
    return body.stats;
};

(async () => {
    const counts = { submitted: 2, under_review: 1, assigned: 1, in_progress: 3, resolved: 2, closed: 1, rejected: 4 };
    const stats = await run(counts);
    assert.deepEqual(stats, { total: 14, pending: 4, inProgress: 3, resolved: 3, rejected: 4 });
    assert.equal(stats.pending + stats.inProgress + stats.resolved + stats.rejected, stats.total);

    // Every possible status lands in exactly one bucket, so the totals add up whatever the mix.
    for (const status of STATUSES) {
        const one = await run({ [status]: 5 });
        assert.equal(one.pending + one.inProgress + one.resolved + one.rejected, one.total, `${status} is counted`);
        assert.equal(one.total, 5);
    }
    console.log("citizen dashboard totals: 10 checks passed");
})().catch((error) => { console.error(error); process.exit(1); });
