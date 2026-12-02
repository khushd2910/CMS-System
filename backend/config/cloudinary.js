const cloudinary = require("cloudinary").v2;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Attachment uploads fail (HTTP 500/502) without these three values, so say so at startup instead of on the first upload.
const missing = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"].filter(
    (name) => !process.env[name] || /^(your-|replace-)/.test(process.env[name])
);
if (missing.length) {
    console.warn(`[storage] ${missing.join(", ")} not set in backend/.env. Attachment uploads will fail until they are.`);
}

module.exports = cloudinary;
