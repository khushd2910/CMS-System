const { Escalation, Grievance, User, Department } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");

const listAdminEscalations = async (req, res, next) => {
    try {
        const filter = {};
        if (req.query.departmentId) filter.departmentId = req.query.departmentId;
        if (req.query.grievanceId) filter.grievanceId = req.query.grievanceId;
        const paging = getPagination(req.query);
        const [records, total] = await Promise.all([
            Escalation.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).lean(),
            Escalation.countDocuments(filter),
        ]);
        const [grievances, departments, users] = await Promise.all([
            records.length ? Grievance.find({ _id: { $in: records.map((x) => x.grievanceId) } }).select("referenceNumber title status priority").lean() : [],
            records.length ? Department.find({ _id: { $in: records.map((x) => x.departmentId) } }).select("name").lean() : [],
            records.length ? User.find({ _id: { $in: records.map((x) => x.escalatedBy) } }).select("name role").lean() : [],
        ]);
        const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));
        const grievanceMap = byId(grievances), departmentMap = byId(departments), userMap = byId(users);
        const items = records.map((record) => ({
            id: String(record._id), grievanceId: String(record.grievanceId),
            referenceNumber: grievanceMap.get(String(record.grievanceId))?.referenceNumber || "",
            title: grievanceMap.get(String(record.grievanceId))?.title || "",
            status: grievanceMap.get(String(record.grievanceId))?.status || record.statusAtEscalation,
            priority: grievanceMap.get(String(record.grievanceId))?.priority || record.priorityAtEscalation,
            department: departmentMap.get(String(record.departmentId))?.name || "Unknown department",
            remarks: record.remarks, escalatedAt: record.createdAt,
            escalatedBy: userMap.get(String(record.escalatedBy))?.name || "Former user",
        }));
        return res.json({ items, pagination: paginationMeta(paging, total) });
    } catch (error) { return next(error); }
};

module.exports = { listAdminEscalations };
