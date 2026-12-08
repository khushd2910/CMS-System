const errorHandler = (error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error.name === "ValidationError") {
        return res.status(400).json({
            message: "Request validation failed.",
            errors: Object.values(error.errors).map((item) => item.message),
        });
    }

    if (error.code === 11000) {
        const fields = Object.keys(error.keyPattern || {}).join(", ");
        return res.status(409).json({
            message: fields
                ? `A record with the same ${fields} already exists. If you just submitted this, refresh the page to see it.`
                : "This record already exists. Refresh the page and try again.",
            code: "DUPLICATE",
        });
    }

    if (error.name === "CastError") {
        return res.status(400).json({ message: `Invalid ${error.path}.` });
    }

    if (error.name === "MulterError") {
        return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE"
            ? "Attachment exceeds the 10 MB limit."
            : "Attachment upload failed." });
    }

    if (error.code === "MALWARE_FOUND") {
        return res.status(400).json({ message: error.message });
    }
    if (error.code === "MALWARE_SCANNER_UNAVAILABLE") {
        return res.status(503).json({ message: error.message, code: error.code });
    }

    if (error.message && [
        "Only JPG, PNG, WEBP, PDF, DOC, DOCX, MP4, WEBM, and MOV attachments are allowed.",
        "An attachment file is required.",
        "The file extension does not match its declared type.",
    ].includes(error.message)) {
        return res.status(400).json({ message: error.message });
    }

    if (error.http_code) {
        console.error("[storage] Cloudinary rejected the request:", error.message);
        return res.status(502).json({ message: "External storage service is unavailable." });
    }

    console.error(error);
    return res.status(500).json({ message: "An unexpected server error occurred." });
};

module.exports = errorHandler;
