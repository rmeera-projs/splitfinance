const rateLimit = require("express-rate-limit");
const { logRateLimitExceeded, logAiRequest } = require("../services/securityLog");

// Replaces express-rate-limit's default "send the configured message"
// handler with one that records the event first. A limiter tripping is the
// clearest signal this app produces that something abnormal is happening,
// and previously it was invisible - the caller got a 429 and nothing was
// written down. Behaviour is otherwise unchanged: same status, same body.
function limitHandler(limiterName) {
  return (req, res, next, options) => {
    logRateLimitExceeded(limiterName, req.ip, req.userId);
    res.status(options.statusCode).json(options.message);
  };
}

// Applied to signup/login/forgot-password - the three endpoints where an
// attacker gains something from many rapid guesses (credential stuffing on
// login, account enumeration via signup's "already exists" response or
// forgot-password's timing/behavior). 10 requests per 15 minutes per IP is
// generous enough for a real user who mistypes a password a few times, but
// too slow to usefully brute-force anything.
//
// Skipped entirely under Jest (NODE_ENV=test, set automatically by the
// jest CLI) - the shared in-memory store would otherwise carry a count
// across every test in the same run, tripping the limit on tests that
// deliberately hit these routes many times with no relation to a real
// client's request rate.
// Overridable so the end-to-end stack (docker-compose.e2e.yml) can raise it
// - that suite legitimately signs up a dozen fresh accounts per run from one
// address, which is exactly the pattern this limit exists to stop. Left
// alone everywhere else, so production keeps the 10.
const AUTH_LIMIT = Number(process.env.AUTH_RATE_LIMIT_MAX) || 10;

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: AUTH_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many attempts - please try again later." },
  handler: limitHandler("auth"),
});

// Applied to every endpoint that calls out to Cohere (expense creation/
// editing's auto-categorization, and natural-language expense parsing) -
// unlike the auth endpoints above, these sit behind requireAuth, but
// signup itself is public and free, so a per-IP limit alone wouldn't stop
// someone from registering a handful of accounts and hammering these from
// one machine anyway. Three limiters stack on these routes (see
// expenseRoutes.js): per-IP and per-user short-window limits catch a
// single source or account being obviously abusive, and a per-user daily
// ceiling catches slower, spread-out abuse that stays under the
// short-window limits but still adds up to real Cohere quota/cost over a
// day. All three use the same in-memory store convention as authRateLimit
// (fine for this app's single-instance deployment - see
// terraform/main.tf), and are skipped the same way under Jest.
const aiRateLimitPerIp = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many AI-powered requests from this network - please try again later." },
  handler: limitHandler("ai-per-ip"),
});

const aiRateLimitPerUser = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // These routes always run after requireAuth (see expenseRoutes.js), so
  // req.userId is set by the time this runs.
  keyGenerator: (req) => String(req.userId),
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many AI-powered requests - please try again later." },
  handler: limitHandler("ai-per-user"),
});

const aiRateLimitDaily = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Daily limit for AI-powered requests reached - please try again tomorrow." },
  handler: limitHandler("ai-daily"),
});

// Runs last, after all three limiters, so it only records requests that
// actually reached Cohere - a 429 is already reported by limitHandler above
// and counting it here too would double-count the same attempt.
function logAiUsage(req, res, next) {
  logAiRequest(req.userId, req.ip, req.originalUrl);
  next();
}

const aiRateLimit = [aiRateLimitPerIp, aiRateLimitPerUser, aiRateLimitDaily, logAiUsage];

// The assistant (assistantService.js) sits behind aiRateLimit like the
// other Cohere-calling routes, plus this one extra per-user limiter on top.
// It exists because one HTTP request here can drive several Cohere calls
// (the tool-calling loop, capped at MAX_TOOL_ROUNDS) rather than exactly
// one - aiRateLimitPerUser's count of *requests* understates the actual
// Cohere load a chatty user can generate, so this counts conversations at a
// tighter window instead.
const assistantRateLimitPerUser = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.userId),
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many assistant questions - please try again later." },
  handler: limitHandler("assistant-per-user"),
});

const assistantRateLimit = [...aiRateLimit, assistantRateLimitPerUser];

// The invite-link endpoints (see inviteController.js). Not what stops
// someone guessing a link - a 256-bit token is out of reach at any rate -
// but the preview is public and costs a database lookup per call, so one
// address can't hammer it, or mint links in a loop. 30 per 15 minutes is
// far more than a person opening and accepting a few invites needs.
// Skipped under Jest like the others.
const inviteRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.INVITE_RATE_LIMIT_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many invite requests - please try again later." },
  handler: limitHandler("invite"),
});

// Sending friend requests and making or opening friend links. A request is
// something another person has to look at, so this is what keeps one
// address from flooding people with them. Same numbers as the invite links.
const friendRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.FRIEND_RATE_LIMIT_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: "Too many friend requests - please try again later." },
  handler: limitHandler("friend"),
});

module.exports = { authRateLimit, aiRateLimit, assistantRateLimit, inviteRateLimit, friendRateLimit };
