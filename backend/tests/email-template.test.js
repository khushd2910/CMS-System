const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");

process.env.SMTP_HOST = "smtp.test";
process.env.SMTP_USER = "sender@example.test";
process.env.SMTP_PASS = "test-password";

const sent = [];
nodemailer.createTransport = () => ({
    sendMail: async (message) => {
        sent.push(message);
        return { accepted: [message.to], rejected: [] };
    },
});

const {
    sendGrievanceCreatedEmail,
    sendGrievanceStatusEmail,
    sendPasswordResetEmail,
} = require("../utils/email");

(async () => {
    const attack = '<img src=x onerror="alert(1)">';
    await sendGrievanceCreatedEmail({
        citizenEmail: "citizen@example.test",
        citizenName: attack,
        referenceNumber: "GRV-TEST-1",
    });
    await sendGrievanceStatusEmail({
        citizenEmail: "citizen@example.test",
        citizenName: attack,
        referenceNumber: "GRV-TEST-1",
        oldStatus: "assigned",
        newStatus: "resolved",
        remarks: attack,
    });
    await sendPasswordResetEmail({
        email: "citizen@example.test",
        name: attack,
        resetUrl: "https://portal.example.test/reset-password/token",
    });

    assert.equal(sent.length, 3);

    // Statuses are shown as words, never as stored names with underscores.
    await sendGrievanceStatusEmail({
        citizenEmail: "citizen@example.test",
        citizenName: "Citizen",
        referenceNumber: "GRV-TEST-2",
        oldStatus: "under_review",
        newStatus: "in_progress",
    });
    const statusMail = sent[sent.length - 1];
    assert.ok(statusMail.text.includes("changed from under review to in progress."));
    assert.ok(!statusMail.text.includes("_") && !statusMail.html.includes("under_review") && !statusMail.html.includes("in_progress"));
    sent.pop();

    for (const message of sent) {
        assert.ok(message.html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
        assert.ok(!message.html.includes("<img"));
        assert.ok(!message.html.includes("onerror=\"alert"));
    }
    console.log("HTML escaping in grievance and password-reset emails: 3 templates passed");
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
