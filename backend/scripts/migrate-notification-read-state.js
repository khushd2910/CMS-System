// One-off migration: Notification.isRead was removed. Unread = no readAt.
//   - notifications that were isRead:true but have no readAt get readAt = createdAt
//   - the old isRead field is then removed from every document
// Run from backend/:  CONFIRM_MIGRATE_NOTIFICATIONS=true npm run migrate:notification-read-state
require("dotenv").config();
const mongoose = require("mongoose");

(async () => {
    if (process.env.CONFIRM_MIGRATE_NOTIFICATIONS !== "true") {
        console.log("Set CONFIRM_MIGRATE_NOTIFICATIONS=true to run this migration.");
        process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || undefined });
    const collection = mongoose.connection.collection("notifications");
    const a = await collection.updateMany({ isRead: true, readAt: { $in: [null] } }, [{ $set: { readAt: "$createdAt" } }]);
    const b = await collection.updateMany({ isRead: { $exists: true } }, { $unset: { isRead: "" } });
    await collection.dropIndex("userId_1_isRead_1").catch(() => {});
    console.log(`readAt filled on ${a.modifiedCount}, isRead removed from ${b.modifiedCount}`);
    await mongoose.disconnect();
})().catch((error) => { console.error(error.message); process.exit(1); });
