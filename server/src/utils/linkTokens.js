const crypto = require("crypto");

// The tokens inside shareable links (group invites, friend links). One
// definition, so every kind of link is generated, stored and checked the
// same way:
//
// - 32 random bytes, base64url-encoded: 43 URL-safe characters, far beyond
//   guessing at any request rate.
// - Only the SHA-256 hash is stored. A link grants something real (seeing a
//   group's expenses, or asking someone to be your friend), so a leaked
//   database must not hand out working links.
// - A token that isn't the right shape can't be one of ours, so it's
//   refused before any database lookup.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function newLinkToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function hashLinkToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function isLinkTokenShape(rawToken) {
  return typeof rawToken === "string" && TOKEN_SHAPE.test(rawToken);
}

function clientUrl() {
  return process.env.CLIENT_URL || "http://localhost:5173";
}

module.exports = { newLinkToken, hashLinkToken, isLinkTokenShape, clientUrl };
