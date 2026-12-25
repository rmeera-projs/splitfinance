const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { inviteRateLimit } = require("../middleware/rateLimit");
const { previewInvite, acceptInvite } = require("../controllers/inviteController");

// The two invite endpoints that take a link's token. Both are POSTs with the
// token in the body, deliberately, so it never appears in a URL that gets
// logged (see inviteController.js). Creating and revoking links are on the
// group itself - see groupRoutes.js.
const router = express.Router();

// Public: whoever opened the link is usually not signed in yet.
router.post("/preview", inviteRateLimit, previewInvite);
router.post("/accept", inviteRateLimit, requireAuth, acceptInvite);

module.exports = router;
