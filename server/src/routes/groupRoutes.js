const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { createGroup, listMyGroups, getGroup, setFinalized, addMembers } = require("../controllers/groupController");
const { createInvite, revokeInvites } = require("../controllers/inviteController");
const { inviteRateLimit } = require("../middleware/rateLimit");

const router = express.Router();

router.use(requireAuth);
router.post("/", createGroup);
router.get("/", listMyGroups);
router.get("/:id", getGroup);
router.patch("/:id/finalize", setFinalized);
router.post("/:id/members", addMembers);
router.post("/:id/invites", inviteRateLimit, createInvite);
router.delete("/:id/invites", revokeInvites);

module.exports = router;
