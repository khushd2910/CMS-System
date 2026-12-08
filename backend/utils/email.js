const nodemailer = require("nodemailer");
const { statusLabel } = require("./status-label");

let transporter;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
}[character]));

const smtpSettingsPresent = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

// Local development only: set EMAIL_DEV_CONSOLE=true (ignored when NODE_ENV=production) to print emails
// (verification codes, reset links) in the server console instead of sending them through SMTP.
const devConsoleMode = () =>
    String(process.env.EMAIL_DEV_CONSOLE || "").toLowerCase() === "true" && process.env.NODE_ENV !== "production";

const isEmailConfigured = () => smtpSettingsPresent() || devConsoleMode();

const getTransporter = () => {
    if (!smtpSettingsPresent()) {
        throw new Error("SMTP_HOST, SMTP_USER, and SMTP_PASS must be set in backend/.env.");
    }

    if (!transporter) {
        // SMTP_SERVICE is deliberately NOT passed to nodemailer: a "service" silently replaces host, port and
        // secure with its own presets. The explicit SMTP_HOST / SMTP_PORT / SMTP_SECURE values are used as written.
        transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }

    return transporter;
};

const sendEmail = async ({ to, subject, text, html }) => {
    if (!to) {
        throw new Error("Email recipient is required.");
    }

    if (!smtpSettingsPresent() && devConsoleMode()) {
        console.log(`\n[email:dev-console] To: ${to}\nSubject: ${subject}\n${text || ""}\n`);
        return { messageId: "dev-console", accepted: [to], rejected: [] };
    }

    const mail = await getTransporter().sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to,
        subject,
        text,
        html,
    });
    const recipientAccepted = mail.accepted?.some(
        (accepted) => String(accepted).toLowerCase() === to.toLowerCase()
    );
    if (!recipientAccepted) {
        throw Object.assign(new Error("SMTP server did not accept the recipient."), { code: "EMAIL_REJECTED" });
    }

    return {
        messageId: mail.messageId,
        accepted: mail.accepted,
        rejected: mail.rejected,
    };
};

const sendGrievanceStatusEmail = async ({ citizenEmail, citizenName, referenceNumber, oldStatus: rawOldStatus, newStatus: rawNewStatus, remarks }) => {
    // The stored values ("under_review") are for the database; the citizen reads "under review".
    const oldStatus = statusLabel(rawOldStatus);
    const newStatus = statusLabel(rawNewStatus);
    const subject = `Grievance ${referenceNumber} status updated`;
    const text = [
        `Hello ${citizenName || "Citizen"},`,
        "",
        `Your grievance ${referenceNumber} changed from ${oldStatus} to ${newStatus}.`,
        remarks ? `Remarks: ${remarks}` : null,
        "",
        "Grievance Management System",
    ].filter(Boolean).join("\n");

    const html = `
        <p>Hello ${escapeHtml(citizenName || "Citizen")},</p>
        <p>Your grievance <strong>${escapeHtml(referenceNumber)}</strong> changed from
        <strong>${escapeHtml(oldStatus)}</strong> to <strong>${escapeHtml(newStatus)}</strong>.</p>
        ${remarks ? `<p><strong>Remarks:</strong> ${escapeHtml(remarks)}</p>` : ""}
        <p>Grievance Management System</p>
    `;

    return sendEmail({ to: citizenEmail, subject, text, html });
};

const sendGrievanceCreatedEmail = async ({ citizenEmail, citizenName, referenceNumber }) => {
    const subject = `Grievance ${referenceNumber} received`;
    const text = [
        `Hello ${citizenName || "Citizen"},`,
        "",
        `Your grievance has been received. Your reference number is ${referenceNumber}.`,
        "You can use it to track the grievance in the portal.",
        "",
        "Grievance Management System",
    ].join("\n");
    const html = `<p>Hello ${escapeHtml(citizenName || "Citizen")},</p><p>Your grievance has been received. Your reference number is <strong>${escapeHtml(referenceNumber)}</strong>.</p><p>You can use it to track the grievance in the portal.</p><p>Grievance Management System</p>`;
    return sendEmail({ to: citizenEmail, subject, text, html });
};

const sendPasswordResetEmail = async ({ email, name, resetUrl }) => {
    const subject = "Reset your Grievance System password";
    const text = [
        `Hello ${name || "User"},`,
        "",
        "We received a request to reset your password.",
        `Reset it within 30 minutes using this link: ${resetUrl}`,
        "",
        "If you did not request this, you can ignore this email.",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "User")},</p>
        <p>We received a request to reset your password.</p>
        <p><a href="${escapeHtml(resetUrl)}">Reset my password</a></p>
        <p>This link expires in 30 minutes. If you did not request this, ignore this email.</p>
    `;

    return sendEmail({ to: email, subject, text, html });
};

const sendVerificationEmail = async ({ email, name, code }) => {
    const subject = "Your email verification code";
    const text = [
        `Hello ${name || "Citizen"},`,
        "",
        "Thank you for registering. Enter this code in the Grievance Redressal Portal to verify your email address:",
        code,
        "",
        "This code expires in 10 minutes and can only be used once.",
        "",
        "If you did not create this account, you can ignore this email.",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Citizen")},</p>
        <p>Thank you for registering. Enter this code in the Grievance Redressal Portal to verify your email address:</p>
        <p style="font-size:24px;font-weight:bold;letter-spacing:5px">${escapeHtml(code)}</p>
        <p>This code expires in 10 minutes and can only be used once.</p>
        <p>If you did not create this account, you can ignore this email.</p>
    `;

    return sendEmail({ to: email, subject, text, html });
};

const sendAdminLoginOtpEmail = async ({ email, name, code }) => {
    const subject = "Your administrator sign-in code";
    const text = [
        `Hello ${name || "Administrator"},`,
        "",
        "Enter this one-time code to finish signing in to the Grievance Redressal Portal:",
        code,
        "",
        "This code expires in 5 minutes and can only be used once.",
        "If you did not attempt to sign in, change your password and contact support.",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Administrator")},</p>
        <p>Enter this one-time code to finish signing in to the Grievance Redressal Portal:</p>
        <p style="font-size:24px;font-weight:bold;letter-spacing:5px">${escapeHtml(code)}</p>
        <p>This code expires in 5 minutes and can only be used once.</p>
        <p>If you did not attempt to sign in, change your password and contact support.</p>
    `;

    return sendEmail({ to: email, subject, text, html });
};

const sendOfficerAccountEmail = async ({ email, name, officerId, departmentName, temporaryPassword, loginUrl }) => {
    const subject = "Your Officer portal account";
    const text = [
        `Hello ${name || "Officer"},`,
        "",
        `An Officer portal account was created for ${officerId}.`,
        `Department: ${departmentName || "Not assigned"}`,
        `Temporary password: ${temporaryPassword}`,
        `Sign in at: ${loginUrl}`,
        "",
        "For security, change this temporary password after your first sign-in.",
        "If you did not expect this account, contact your administrator.",
        "",
        "Grievance Management System",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Officer")},</p>
        <p>An Officer portal account was created for <strong>${escapeHtml(officerId)}</strong>.</p>
        <p>Department: <strong>${escapeHtml(departmentName || "Not assigned")}</strong></p>
        <p><strong>Temporary password:</strong> ${escapeHtml(temporaryPassword)}</p>
        <p><a href="${escapeHtml(loginUrl)}">Sign in to the Officer portal</a></p>
        <p>Change this temporary password after your first sign-in.</p>
        <p>If you did not expect this account, contact your administrator.</p>
    `;
    return sendEmail({ to: email, subject, text, html });
};

const sendOfficerAssignmentEmail = async ({ email, name, officerId, referenceNumber, title, action, remarks }) => {
    const subject = `Grievance ${referenceNumber} ${action}`;
    const text = [
        `Hello ${name || "Officer"},`,
        "",
        `The grievance ${referenceNumber}${title ? ` — ${title}` : ""} was ${action} to officer ${officerId}.`,
        remarks ? `Remarks: ${remarks}` : null,
        "",
        "Sign in to the Officer portal to view your assigned work.",
        "",
        "Grievance Management System",
    ].filter(Boolean).join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Officer")},</p>
        <p>The grievance <strong>${escapeHtml(referenceNumber)}</strong>${title ? ` — ${escapeHtml(title)}` : ""} was ${escapeHtml(action)} to officer <strong>${escapeHtml(officerId)}</strong>.</p>
        ${remarks ? `<p><strong>Remarks:</strong> ${escapeHtml(remarks)}</p>` : ""}
        <p>Sign in to the Officer portal to view your assigned work.</p>
    `;
    return sendEmail({ to: email, subject, text, html });
};

const sendEmailChangeVerificationEmail = async ({ email, name, verifyUrl }) => {
    const subject = "Confirm your new email address";
    const text = [
        `Hello ${name || "Citizen"},`,
        "",
        "We received a request to use this email address for your Grievance Redressal Portal account.",
        `Confirm it within 60 minutes using this link: ${verifyUrl}`,
        "",
        "If you did not request this, you can ignore this email. Your account email will not change.",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Citizen")},</p>
        <p>We received a request to use this email address for your Grievance Redressal Portal account.</p>
        <p><a href="${escapeHtml(verifyUrl)}">Confirm my new email address</a></p>
        <p>This link expires in 60 minutes and can only be used once.</p>
        <p>If you did not request this, you can ignore this email. Your account email will not change.</p>
    `;

    return sendEmail({ to: email, subject, text, html });
};

// Sent to the OLD address after a change, so the real owner notices if someone else did it.
const sendEmailChangedNoticeEmail = async ({ email, name, newEmail }) => {
    const subject = "Your account email address was changed";
    const text = [
        `Hello ${name || "Citizen"},`,
        "",
        `The email address on your Grievance Redressal Portal account was changed to ${newEmail}.`,
        "If you did not do this, please reset your password and contact the helpline: 1947.",
    ].join("\n");
    const html = `
        <p>Hello ${escapeHtml(name || "Citizen")},</p>
        <p>The email address on your Grievance Redressal Portal account was changed to <strong>${escapeHtml(newEmail)}</strong>.</p>
        <p>If you did not do this, please reset your password and contact the helpline: 1947.</p>
    `;

    return sendEmail({ to: email, subject, text, html });
};

module.exports = {
    isEmailConfigured,
    sendEmail,
    sendGrievanceStatusEmail,
    sendGrievanceCreatedEmail,
    sendPasswordResetEmail,
    sendVerificationEmail,
    sendAdminLoginOtpEmail,
    sendOfficerAccountEmail,
    sendOfficerAssignmentEmail,
    sendEmailChangeVerificationEmail,
    sendEmailChangedNoticeEmail,
};
