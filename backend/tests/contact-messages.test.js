// Focused validation and controller checks for the public contact form and admin inbox.
// Run with: node tests/contact-messages.test.js
const assert = require("node:assert/strict");
const { ContactMessage } = require("../models");
const { contactSubmitLimiter } = require("../middleware/rate-limit");
const auditPath = require.resolve("../utils/audit");
require.cache[auditPath] = {
    id: auditPath,
    filename: auditPath,
    loaded: true,
    exports: { recordAudit: async () => {} },
};
const emailPath = require.resolve("../utils/email");
require.cache[emailPath] = {
    id: emailPath,
    filename: emailPath,
    loaded: true,
    exports: { sendContactResponseEmail: async () => {}, isEmailConfigured: () => true },
};
const controller = require("../controller/contact.controller");

const response = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
});

async function main() {
    let submitted;
    ContactMessage.create = async (values) => {
        submitted = values;
        return { _id: "65f000000000000000000001" };
    };

    const invalid = response();
    await controller.submitContactMessage(
        { body: { name: "Test", email: "not-an-email", subject: "Help", message: "Question" } },
        invalid,
        (error) => { throw error; }
    );
    assert.equal(invalid.statusCode, 400);
    assert.equal(submitted, undefined, "invalid submissions must not be stored");

    const accepted = response();
    await controller.submitContactMessage(
        { body: { name: "  Test Person ", email: "TEST@example.com", subject: " Help ", message: " Question ", mobileNumber: "" } },
        accepted,
        (error) => { throw error; }
    );
    assert.equal(accepted.statusCode, 201);
    assert.equal(submitted.name, "Test Person");
    assert.equal(submitted.email, "test@example.com");
    assert.equal(submitted.subject, "Help");
    assert.equal(submitted.message, "Question");

    const tooLong = response();
    await controller.submitContactMessage(
        { body: { name: "Test", email: "test@example.com", subject: "Help", message: "x".repeat(5001) } },
        tooLong,
        (error) => { throw error; }
    );
    assert.equal(tooLong.statusCode, 400);

    const invalidMobile = response();
    await controller.submitContactMessage(
        { body: { name: "Test", email: "test@example.com", subject: "Help", message: "Question", mobileNumber: "not a phone" } },
        invalidMobile,
        (error) => { throw error; }
    );
    assert.equal(invalidMobile.statusCode, 400);

    const doc = {
        _id: "65f000000000000000000002",
        adminResponse: "",
        save: async () => doc,
    };
    ContactMessage.findById = async () => doc;
    const noResponse = response();
    await controller.updateContactMessage(
        { params: { id: doc._id }, body: { status: "responded" } },
        noResponse,
        (error) => { throw error; }
    );
    assert.equal(noResponse.statusCode, 400, "responded messages require a response");

    const saved = response();
    await controller.updateContactMessage(
        { params: { id: doc._id }, body: { status: "responded", response: "We received your request." }, user: { _id: "65f000000000000000000003" } },
        saved,
        (error) => { throw error; }
    );
    assert.equal(saved.statusCode, 200);
    assert.equal(doc.status, "responded");
    assert.equal(doc.adminResponse, "We received your request.");

    const invalidId = response();
    await controller.getContactMessage(
        { params: { id: "invalid" } },
        invalidId,
        (error) => { throw error; }
    );
    assert.equal(invalidId.statusCode, 400);

    let allowed = 0;
    let limited;
    const limiterResponse = {
        statusCode: 200,
        headers: {},
        set(key, value) { this.headers[key] = value; return this; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
    for (let index = 0; index < 6; index += 1) {
        contactSubmitLimiter(
            { ip: "contact-message-test" },
            limiterResponse,
            () => { allowed += 1; }
        );
    }
    limited = limiterResponse;
    assert.equal(allowed, 5);
    assert.equal(limited.statusCode, 429);
    assert.ok(limited.headers["Retry-After"]);
    console.log("Contact message tests passed.");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
