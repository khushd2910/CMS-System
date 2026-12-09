// One-off migration: old notifications may contain raw status names ("under_review", "in_progress").
// This rewrites them to readable words ("under review", "in progress") IN THE DATABASE, so the frontend no longer
// needs to patch message text with a regex (utils/statusText.js). Only those two exact words are changed.
// Run from backend/:  CONFIRM_MIGRATE_NOTIFICATIONS=true npm run migrate:notification-status-text
require("dotenv").config();
const mongoose = require("mongoose");

(async () => {
    if (process.env.CONFIRM_MIGRATE_NOTIFICATIONS !== "true") {
        console.log("Set CONFIRM_MIGRATE_NOTIFICATIONS=true to run this migration.");
        process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || undefined });
    const collection = mongoose.connection.collection("notifications");
    let changed = 0;
    for (const [raw, readable] of [["under_review", "under review"], ["in_progress", "in progress"]]) {
        const cursor = collection.find({ message: { $regex: `\\b${raw}\\b` } });
        for await (const doc of cursor) {
            const message = doc.message.replace(new RegExp(`\\b${raw}\\b`, "g"), readable);
            await collection.updateOne({ _id: doc._id }, { $set: { message } });
            changed += 1;
        }
    }
    console.log(`Rewrote ${changed} notification message(s).`);
    await mongoose.disconnect();
})().catch((error) => { console.error(error.message); process.exit(1); });
