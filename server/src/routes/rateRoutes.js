const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { listRates } = require("../controllers/rateController");

const router = express.Router();

router.use(requireAuth);
router.get("/", listRates);

module.exports = router;
