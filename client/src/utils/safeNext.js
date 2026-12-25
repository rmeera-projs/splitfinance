// Where to send someone after they log in or sign up, taken from a `next`
// query parameter (an invite link sends people to /login?next=/join/...).
//
// Only a path on this site is accepted. Anything else is an open redirect:
// a link to our real login page that, after a genuine sign-in, quietly
// forwards to a look-alike site asking for the password "again". The checks
// are the ones that catch the usual tricks:
//
// - must start with exactly one "/": "//evil.example" is a link to another
//   host, not a path;
// - no backslash anywhere: browsers treat "/\evil.example" like "//";
// - and the browser's own URL parser has to agree it stays on this origin,
//   which covers anything the two rules above don't anticipate.
export function safeNextPath(raw, fallback = "/") {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return fallback;
  }
  try {
    const base = window.location.origin;
    const url = new URL(raw, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

// The query string to carry `next` on to the other auth page, so following
// "Sign up" from the login page (or the reverse) doesn't drop the invite.
export function nextQuery(raw) {
  const next = safeNextPath(raw, null);
  return next ? `?next=${encodeURIComponent(next)}` : "";
}
