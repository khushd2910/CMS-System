// Integration checks for authenticated attachment delivery, malware scanning, and concurrent upload limits.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.MONGO_DB_NAME = process.env.MONGO_DB_NAME || "cms_attachment_test";
process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";
process.env.NODE_ENV = "test";
if (!/test/i.test(process.env.MONGO_DB_NAME)) {
    console.error(`Refusing to run: MONGO_DB_NAME "${process.env.MONGO_DB_NAME}" does not contain "test".`);
    process.exit(1);
}

const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const net = require("node:net");
const connectDB = require("../config/db");
const { app } = require("../index");
const { User, Grievance, Attachment } = require("../models");
const { getSecret } = require("../middleware/auth");
const cloudinary = require("../config/cloudinary");

const ownerToken = (user) => jwt.sign(
    { userId: user._id.toString(), role: user.role, tv: user.tokenVersion || 0 },
    getSecret(),
    { expiresIn: "30m" }
);

const makeUpload = async (base, grievanceId, token) => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01])], { type: "image/jpeg" }), "evidence.jpg");
    const response = await fetch(`${base}/api/grievances/${grievanceId}/attachments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
};

const startScanner = async () => {
    const server = net.createServer((socket) => {
        socket.on("end", () => socket.end("stream: OK\0"));
        socket.resume();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    process.env.CLAMAV_HOST = "127.0.0.1";
    process.env.CLAMAV_PORT = String(server.address().port);
    return server;
};

(async () => {
    const originalFetch = global.fetch;
    const originalUploadStream = cloudinary.uploader.upload_stream;
    const originalDestroy = cloudinary.uploader.destroy;
    const originalCloudinaryConfig = cloudinary.config();
    const originalScannerHost = process.env.CLAMAV_HOST;
    const originalScannerPort = process.env.CLAMAV_PORT;
    let server;
    let scanner;
    const objects = new Map();
    const destroyed = [];
    let objectNumber = 0;
    let upstreamSource = "";

    try {
        cloudinary.config({ cloud_name: "test-cloud", api_key: "test-key", api_secret: "test-secret" });
        cloudinary.uploader.upload_stream = (options, callback) => ({
            end(buffer) {
                const publicId = `test/${++objectNumber}`;
                objects.set(publicId, Buffer.from(buffer));
                callback(null, { public_id: publicId, resource_type: "image", secure_url: "https://res.cloudinary.com/test-cloud/file.jpg" });
            },
        });
        cloudinary.uploader.destroy = async (publicId) => {
            destroyed.push(publicId);
            objects.delete(publicId);
            return { result: "ok" };
        };

        await connectDB();
        await mongoose.connection.dropDatabase();
        await Promise.all([User.init(), Grievance.init(), Attachment.init()]);
        const passwordHash = await bcrypt.hash("Passw0rd1!", 4);
        const owner = await User.create({ name: "Owner", email: "owner@t.in", role: "citizen", password: passwordHash });
        const other = await User.create({ name: "Other", email: "other@t.in", role: "citizen", password: passwordHash });
        const grievance = await Grievance.create({
            referenceNumber: "GRV-ATTACH-001",
            title: "Test grievance",
            description: "Testing attachment security controls.",
            category: "Roads",
            citizenId: owner._id,
            status: "submitted",
        });
        server = app.listen(0);
        const base = `http://127.0.0.1:${server.address().port}`;
        const token = ownerToken(owner);
        const otherToken = ownerToken(other);

        delete process.env.CLAMAV_HOST;
        const unavailable = await makeUpload(base, grievance._id, token);
        assert.equal(unavailable.status, 503, "uploads fail closed when no malware scanner is configured");
        assert.equal(objects.size, 0, "an unscanned file never reaches Cloudinary");

        scanner = await startScanner();
        const uploads = await Promise.all(
            Array.from({ length: 6 }, () => makeUpload(base, grievance._id, token))
        );
        assert.equal(uploads.filter((result) => result.status === 201).length, 5);
        assert.equal(uploads.filter((result) => result.status === 400).length, 1);
        assert.equal(await Attachment.countDocuments({ grievanceId: grievance._id }), 5);
        assert.equal(destroyed.length, 1, "the overflow upload is removed from Cloudinary");
        const saved = await Attachment.find({ grievanceId: grievance._id }).select("+slot").lean();
        assert.deepEqual(saved.map((item) => item.slot).sort(), [0, 1, 2, 3, 4]);

        const listing = await fetch(`${base}/api/grievances/${grievance._id}/attachments`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        const listed = await listing.json();
        assert.equal(listing.status, 200);
        assert.equal(listed.attachments.length, 5);
        assert.ok(listed.attachments.every((item) => item.fileUrl.startsWith("/api/attachments/")));
        assert.ok(listed.attachments.every((item) => !item.fileUrl.includes("cloudinary.com")));

        const attachmentId = listed.attachments[0]._id;
        assert.equal((await fetch(`${base}/api/attachments/${attachmentId}/file`)).status, 401);
        const denied = await fetch(`${base}/api/attachments/${attachmentId}/file`, {
            headers: { Authorization: `Bearer ${otherToken}` },
        });
        assert.equal(denied.status, 403);

        const originalStoredFetch = global.fetch;
        global.fetch = async (url, options) => {
            if (String(url).startsWith("https://res.cloudinary.com/")) {
                upstreamSource = String(url);
                const publicId = [...objects.keys()][0];
                const buffer = objects.get(publicId);
                return {
                    ok: true,
                    // A real web stream, like fetch() gives: fresh downloads are piped, stale ones are buffered.
                    body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(buffer)); controller.close(); } }),
                    headers: { get: () => String(buffer.length) },
                    arrayBuffer: async () => buffer,
                };
            }
            return originalStoredFetch(url, options);
        };
        try {
            const downloaded = await fetch(`${base}/api/attachments/${attachmentId}/file`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            assert.equal(downloaded.status, 200);
            assert.equal(downloaded.headers.get("cache-control"), "private, no-store");
            assert.match(upstreamSource, /authenticated/);
            assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), objects.get([...objects.keys()][0]));

            // A file whose last scan is old (or missing) is scanned again before it is delivered, then stamped.
            await Attachment.updateOne({ _id: attachmentId }, { $unset: { scannedAt: "" } });
            const rescanned = await fetch(`${base}/api/attachments/${attachmentId}/file`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            assert.equal(rescanned.status, 200);
            assert.deepEqual(Buffer.from(await rescanned.arrayBuffer()), objects.get([...objects.keys()][0]));
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.ok((await Attachment.findById(attachmentId).lean()).scannedAt, "a successful re-scan is remembered");
        } finally {
            global.fetch = originalStoredFetch;
        }

        console.log("Attachment authorization, scanner fail-closed, private proxy, streamed and re-scanned downloads, and concurrent quota: 12 checks passed");
    } finally {
        global.fetch = originalFetch;
        cloudinary.uploader.upload_stream = originalUploadStream;
        cloudinary.uploader.destroy = originalDestroy;
        cloudinary.config(originalCloudinaryConfig);
        if (originalScannerHost === undefined) delete process.env.CLAMAV_HOST;
        else process.env.CLAMAV_HOST = originalScannerHost;
        if (originalScannerPort === undefined) delete process.env.CLAMAV_PORT;
        else process.env.CLAMAV_PORT = originalScannerPort;
        if (scanner) await new Promise((resolve) => scanner.close(resolve));
        if (server) await new Promise((resolve) => server.close(resolve));
        await mongoose.disconnect();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
