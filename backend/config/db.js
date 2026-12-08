const mongoose = require("mongoose");

const DEFAULT_DB_NAME = "Grievance_db";

// Database name written in MONGO_URI (mongodb://host:port/NAME?options), or "" when there is none.
const dbNameFromUri = (uri) => {
    const match = /^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/i.exec(String(uri || "").trim());
    return match ? decodeURIComponent(match[1]) : "";
};

const connectDB = async () => {
    const mongoURI = process.env.MONGO_URI;
    if (!mongoURI) {
        throw new Error("MONGO_URI is not set. Add it to backend/.env.");
    }

    // Priority: MONGO_DB_NAME (explicit; the test suites rely on it) > database in MONGO_URI > Grievance_db.
    const explicitName = (process.env.MONGO_DB_NAME || "").trim();
    const uriName = dbNameFromUri(mongoURI);
    if (explicitName && uriName && explicitName !== uriName) {
        console.warn(`[config] MONGO_DB_NAME="${explicitName}" overrides the database "${uriName}" in MONGO_URI.`);
    }
    const dbName = explicitName || (uriName ? undefined : DEFAULT_DB_NAME);

    const conn = await mongoose.connect(mongoURI, dbName ? { dbName } : {});
    console.log(`MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
};

connectDB.dbNameFromUri = dbNameFromUri;
module.exports = connectDB;
