// One-off repair: public tracking matches on grievance.citizenSnapshot.email. Before the fix, changing the account
// e-mail did not update it, so the NEW address could not track old grievances while the OLD one still could.
// This sets citizenSnapshot.email to the citizen's current account e-mail on every grievance where they differ.
// Run from backend/:  CONFIRM_SYNC_SNAPSHOT_EMAIL=true npm run migrate:sync-snapshot-email
// Safe to run more than once. Without the CONFIRM variable it only reports how many grievances would change.
require("dotenv").config();
const mongoose = require("mongoose");
const { User, Grievance } = require("../models");

(async () => {
    const apply = process.env.CONFIRM_SYNC_SNAPSHOT_EMAIL === "true";
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || undefined });
    let citizens = 0;
    let grievances = 0;
    for await (const user of User.find({ role: "citizen" }).select("_id email").cursor()) {
        citizens += 1;
        const email = String(user.email || "").trim().toLowerCase();
        if (!email) continue;
        const filter = { citizenId: user._id, "citizenSnapshot.email": { $ne: email } };
        if (apply) {
            grievances += (await Grievance.updateMany(filter, { $set: { "citizenSnapshot.email": email } })).modifiedCount;
        } else {
            grievances += await Grievance.countDocuments(filter);
        }
    }
    console.log(`${apply ? "Updated" : "Would update"} ${grievances} grievance(s) across ${citizens} citizen account(s).`);
    if (!apply) console.log("Set CONFIRM_SYNC_SNAPSHOT_EMAIL=true to apply.");
    await mongoose.disconnect();
})().catch((error) => { console.error(error.message); process.exit(1); });
