const { ContactMessage } = require("../models");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { recordAudit } = require("../utils/audit");
const { sendContactResponseEmail, isEmailConfigured } = require("../utils/email");

const CONTACT_STATUSES = ["new", "in_review", "responded", "closed"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const clean = (value) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";

const submitContactMessage = async (req, res, next) => {
    try {
        const { name, email, subject, message, mobileNumber } = req.body || {};
        const values = {
            name: clean(name),
            email: clean(email).toLowerCase(),
            subject: clean(subject),
            message: clean(message),
            mobileNumber: clean(mobileNumber),
        };
        const mobileIsValid = !values.mobileNumber || /^\+?[0-9][0-9 ()-]{6,18}$/.test(values.mobileNumber);
        if (
            !values.name || values.name.length > 100 ||
            !EMAIL_PATTERN.test(values.email) || values.email.length > 254 ||
            !values.subject || values.subject.length > 150 ||
            !values.message || values.message.length > 5000 ||
            !mobileIsValid
        ) {
            return res.status(400).json({ message: "Please provide valid contact details and a message within the field limits." });
        }

        const item = await ContactMessage.create(values);
        return res.status(201).json({ message: "Your message has been received.", id: item._id });
    } catch (error) {
        return next(error);
    }
};

const listContactMessages = async (req, res, next) => {
    try {
        const filter = {};
        const status = typeof req.query.status === "string" ? req.query.status : "";
        if (status) {
            if (!CONTACT_STATUSES.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
            filter.status = status;
        }

        const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.$or = ["name", "email", "subject"].map((key) => ({
                [key]: { $regex: escaped, $options: "i" },
            }));
        }

        const pagination = getPagination(req.query);
        const [items, total] = await Promise.all([
            ContactMessage.find(filter)
                .select("-message -adminResponse")
                .sort({ createdAt: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit)
                .lean(),
            ContactMessage.countDocuments(filter),
        ]);
        return res.json({ items, pagination: paginationMeta(pagination, total) });
    } catch (error) {
        return next(error);
    }
};

const getContactMessage = async (req, res, next) => {
    try {
        if (!OBJECT_ID_PATTERN.test(req.params.id)) return res.status(400).json({ message: "Invalid message ID." });
        const item = await ContactMessage.findById(req.params.id).lean();
        if (!item) return res.status(404).json({ message: "Message not found." });
        return res.json({ item });
    } catch (error) {
        return next(error);
    }
};

const updateContactMessage = async (req, res, next) => {
    try {
        const status = req.body?.status;
        if (!CONTACT_STATUSES.includes(status)) return res.status(400).json({ message: "Invalid contact message status." });
        if (!OBJECT_ID_PATTERN.test(req.params.id)) return res.status(400).json({ message: "Invalid message ID." });

        const item = await ContactMessage.findById(req.params.id);
        if (!item) return res.status(404).json({ message: "Message not found." });
        const previousStatus = item.status;
        const previousResponse = item.adminResponse || "";
        if (req.body.response !== undefined) {
            if (typeof req.body.response !== "string" || req.body.response.length > 5000) {
                return res.status(400).json({ message: "Response must be text of 5000 characters or fewer." });
            }
            item.adminResponse = clean(req.body.response);
        }
        if (status === "responded" && !item.adminResponse) {
            return res.status(400).json({ message: "Add a response before marking this message as responded." });
        }

        const shouldSendResponse = status === "responded" && (previousStatus !== "responded" || previousResponse !== item.adminResponse);
        if (shouldSendResponse) {
            if (!isEmailConfigured()) return res.status(503).json({ message: "Email service is unavailable. The response was not sent." });
            try {
                await sendContactResponseEmail({ email: item.email, name: item.name, subject: item.subject, response: item.adminResponse });
            } catch (error) {
                console.error(`Contact response email failed (${error.code || "SMTP_ERROR"}).`);
                return res.status(503).json({ message: "Could not email the response. The message was not marked as responded." });
            }
        }

        item.status = status;
        await item.save();
        await recordAudit(req, {
            event: "contact_message_updated",
            targetType: "ContactMessage",
            targetId: item._id,
            details: `Updated contact message status to ${status}`,
        });
        return res.json({ item });
    } catch (error) {
        return next(error);
    }
};

module.exports = { submitContactMessage, listContactMessages, getContactMessage, updateContactMessage };
