// Who receives an announcement's in-app notification, and the delivery itself.
//
// Audience rules (kept in line with what the public feed shows, see announcement-rules.audienceFilterFor):
//   - "All Citizens"        -> every active citizen account.
//   - "Specific Department" -> the active manager accounts of that department. Citizens have no department on
//                              their account, and the feed shows department announcements only to that
//                              department's managers (and admins), so managers are the only real audience.
//
// Scheduled announcements (publication date in the future) are flagged notificationsPending when they are published.
// deliverDueAnnouncements() sends them once their day arrives; it is called by a timer in index.js. Each one is
// claimed atomically first, so two server instances never notify the same people twice.
const { User, Notification, Announcement } = require("../models");

const idOf = (value) => (value && value._id ? String(value._id) : value ? String(value) : undefined);

const recipientFilter = (announcement) => {
    if (announcement.audience === "department") {
        return { role: "manager", isActive: { $ne: false }, departmentId: idOf(announcement.departmentId) };
    }
    return { role: "citizen", isActive: { $ne: false } };
};

const countRecipients = async (announcement) => {
    if (!User || typeof User.countDocuments !== "function") return 0;
    return User.countDocuments(recipientFilter(announcement));
};

const countRecipientsForAnnouncements = async (announcements) => {
    if (!announcements.length) return [];
    // Test adapters and some compatible model wrappers expose countDocuments but not aggregation.
    if (typeof User.aggregate !== "function") return Promise.all(announcements.map((announcement) => countRecipients(announcement)));
    const departmentIds = [...new Set(announcements.filter((a) => a.audience === "department").map((a) => idOf(a.departmentId)).filter(Boolean))];
    const counts = await User.aggregate([
        { $match: { isActive: { $ne: false }, $or: [{ role: "citizen" }, ...(departmentIds.length ? [{ role: "manager", departmentId: { $in: departmentIds } }] : [])] } },
        { $group: { _id: { role: "$role", departmentId: "$departmentId" }, count: { $sum: 1 } } },
    ]);
    const byAudience = new Map(counts.map((row) => [`${row._id.role}:${idOf(row._id.departmentId) || ""}`, row.count]));
    return announcements.map((a) => a.audience === "department"
        ? (byAudience.get(`manager:${idOf(a.departmentId)}`) || 0)
        : (byAudience.get("citizen:") || 0));
};

const deliverPublishedAnnouncement = async (announcement, now = new Date()) => {
    if (!announcement || announcement.status !== "published") return 0;
    if (new Date(announcement.publishDate).getTime() > now.getTime()) return 0;
    if (!User || typeof User.find !== "function" || !Notification || typeof Notification.insertMany !== "function") return 0;
    const cursor = User.find(recipientFilter(announcement)).select("_id").lean().cursor({ batchSize: 1000 });
    let batch = [], delivered = 0;
    for await (const user of cursor) {
        batch.push({ userId: user._id, message: `New announcement: ${announcement.title}` });
        if (batch.length === 1000) {
            await Notification.insertMany(batch, { ordered: false });
            delivered += batch.length; batch = [];
        }
    }
    if (batch.length) { await Notification.insertMany(batch, { ordered: false }); delivered += batch.length; }
    return delivered;
};

// Sends the notifications of scheduled announcements whose day has come. Returns how many notifications were created.
const deliverDueAnnouncements = async (now = new Date()) => {
    let total = 0;
    for (let guard = 0; guard < 100; guard += 1) {
        const claimed = await Announcement.findOneAndUpdate(
            { notificationsPending: true, status: "published", isDeleted: { $ne: true }, publishDate: { $lte: now } },
            { $set: { notificationsPending: false } },
            { returnDocument: "after" }
        );
        if (!claimed) break;
        // An announcement that already expired before it could be sent is not announced any more.
        if (new Date(claimed.expiryDate).getTime() >= now.getTime()) total += await deliverPublishedAnnouncement(claimed, now);
    }
    return total;
};

module.exports = { recipientFilter, countRecipients, countRecipientsForAnnouncements, deliverPublishedAnnouncement, deliverDueAnnouncements };
