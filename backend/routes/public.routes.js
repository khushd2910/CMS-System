const express = require("express");
const { getPublicStats } = require("../controller/public.controller");
const { publicStatsLimiter } = require("../middleware/rate-limit");

// Open to everyone (landing page). Read-only counts, rate limited per visitor.
const router = express.Router();
router.get("/stats", publicStatsLimiter, getPublicStats);

module.exports = router;
