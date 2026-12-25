const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { friendRateLimit } = require("../middleware/rateLimit");
const {
  listFriends,
  sendRequest,
  acceptRequest,
  removeFriendship,
  createFriendLink,
  revokeFriendLinks,
  previewFriendLink,
  requestViaLink,
} = require("../controllers/friendController");

const router = express.Router();

// Public, and before requireAuth: whoever opened a friend link may not have
// an account yet. Like the invite endpoints, the token goes in the body so
// it never appears in a logged URL.
router.post("/links/preview", friendRateLimit, previewFriendLink);

router.use(requireAuth);
router.get("/", listFriends);
router.post("/requests", friendRateLimit, sendRequest);
router.post("/requests/:id/accept", acceptRequest);
router.post("/links", friendRateLimit, createFriendLink);
router.delete("/links", revokeFriendLinks);
router.post("/links/request", friendRateLimit, requestViaLink);
// Last, so "/links" above isn't read as an id.
router.delete("/:id", removeFriendship);

module.exports = router;
