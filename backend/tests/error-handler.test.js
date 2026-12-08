// Unit checks for middleware/error-handler.js (no database needed).
const assert = require("node:assert/strict");
const errorHandler = require("../middleware/error-handler");

const run = (error) => {
    const result = { status: null, body: null };
    const res = {
        headersSent: false,
        status(code) { result.status = code; return this; },
        json(body) { result.body = body; return this; },
    };
    const originalError = console.error;
    console.error = () => {};
    try { errorHandler(error, {}, res, () => {}); } finally { console.error = originalError; }
    return result;
};

// Every message thrown by the attachment upload filter must be a 400, never a 500.
for (const message of [
    "Only JPG, PNG, WEBP, PDF, DOC, DOCX, MP4, WEBM, and MOV attachments are allowed.",
    "An attachment file is required.",
    "The file extension does not match its declared type.",
]) {
    const { status, body } = run(new Error(message));
    assert.equal(status, 400, `"${message}" must return 400`);
    assert.equal(body.message, message);
}

assert.equal(run(Object.assign(new Error("too big"), { name: "MulterError", code: "LIMIT_FILE_SIZE" })).status, 400);
assert.equal(run(new Error("something unexpected")).status, 500, "unknown errors still return 500");

console.log("error handler: 5 checks passed");
