const { spawnSync } = require("child_process");
require("dotenv").config();

const backupPath = process.argv[2];
if (!backupPath) {
    console.error("Usage: npm run restore -- <backup-directory>");
    process.exit(1);
}
if (process.env.CONFIRM_RESTORE !== "true") {
    console.error("Set CONFIRM_RESTORE=true after explicitly selecting the backup directory.");
    process.exit(1);
}
if (!process.env.MONGO_URI) {
    console.error("MONGO_URI must be set.");
    process.exit(1);
}

const args = ["--uri", process.env.MONGO_URI, "--drop"];
if (process.env.MONGO_DB_NAME) args.push("--db", process.env.MONGO_DB_NAME);
args.push("--dir", backupPath);

const result = spawnSync("mongorestore", args, { stdio: "inherit" });
if (result.error) {
    console.error("mongorestore is required and must be available on PATH.");
    process.exit(1);
}
if (result.status !== 0) process.exit(result.status || 1);
console.log("MongoDB restore completed.");
