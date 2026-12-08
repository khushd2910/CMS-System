const { spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");
require("dotenv").config();

const uri = process.env.MONGO_URI;
if (!uri) {
    console.error("MONGO_URI must be set.");
    process.exit(1);
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const destination = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, "..", "backups"), timestamp);
fs.mkdirSync(destination, { recursive: true });

const args = ["--uri", uri];
if (process.env.MONGO_DB_NAME) args.push("--db", process.env.MONGO_DB_NAME);
args.push("--out", destination);

const result = spawnSync("mongodump", args, { stdio: "inherit" });
if (result.error) {
    console.error("mongodump is required and must be available on PATH.");
    process.exit(1);
}
if (result.status !== 0) process.exit(result.status || 1);
console.log(`MongoDB backup created at ${destination}`);
