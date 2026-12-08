const express = require("express");
const { getPublicStats, trackGrievance } = require("../controller/public.controller");
const { publicStatsLimiter, publicTrackLimiter } = require("../middleware/rate-limit");

// Open to everyone (landing page). Read-only counts, rate limited per visitor.
const router = express.Router();
router.get("/stats", publicStatsLimiter, getPublicStats);
router.post("/track", publicTrackLimiter, trackGrievance);

module.exports = router;
