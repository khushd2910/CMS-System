const express = require("express");
const { authenticate } = require("../middleware/auth");
const { listActiveAnnouncements } = require("../controller/announcement.controller");

const router = express.Router();

// Anyone may read the live announcements. If a login token is sent it must be valid, and then a department manager
// also gets their own department's announcements. Without a token only All Citizens announcements are returned.
const optionalAuthenticate = (req, res, next) => (req.get("authorization") ? authenticate(req, res, next) : next());

router.get("/", optionalAuthenticate, listActiveAnnouncements);

module.exports = router;
