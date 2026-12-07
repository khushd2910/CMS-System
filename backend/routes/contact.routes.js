const express = require("express");
const { submitContactMessage } = require("../controller/contact.controller");
const { contactSubmitLimiter } = require("../middleware/rate-limit");

const router = express.Router();

router.post("/", contactSubmitLimiter, submitContactMessage);

module.exports = router;
