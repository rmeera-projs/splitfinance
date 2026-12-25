const { z } = require("zod");
const prisma = require("../config/prisma");
const { ApiError } = require("../middleware/errorHandler");
const { logSecurityEvent } = require("../services/securityLog");
const { groupUserSelect } = require("../utils/publicUser");
const fields = require("../utils/validators");
const { newLinkToken, hashLinkToken, isLinkTokenShape, clientUrl } = require("../utils/linkTokens");

// Friends are contacts: people you can add to a group in one click instead
// of typing their username. They never touch money - balances, settle-up
// and debt simplification are all per group (see balanceService.js), and
// none of them read this table.
//
// Every friendship takes both people's say-so. There are two ways to ask:
// from someone's name in a group you share, or by opening their personal
// friend link. Either way it only sends a request, and nobody is anyone's
// friend until the other person accepts. Asking someone who has already
// asked you counts as accepting, since both of you have now said yes.
//
// What a friend can see about you is exactly what a fellow group member can
// (groupUserSelect: name and username), never your email.
const FRIEND_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const requestSchema = z.object({ userId: fields.id("User") });
const tokenSchema = z.object({ token: fields.linkToken() });

const DEMO_NO_FRIENDS = "Demo accounts can't add friends. Sign up for a free account to keep in touch with people.";
const LINK_NOT_FOUND = "This friend link isn't valid. Check you copied all of it, or ask for a new one.";

// Stored smaller id first, so either direction finds the same row - the
// migration's CHECK constraint holds the database to it as well.
function pairKey(a, b) {
  return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a };
}

function otherUser(friendship, me) {
  return friendship.userAId === me ? friendship.userB : friendship.userA;
}

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new ApiError(404, "Friend request not found");
  return id;
}

// The one place a request is made, whichever way it was asked for.
async function requestFriendship(fromId, toId) {
  const key = pairKey(fromId, toId);
  const existing = await prisma.friendship.findUnique({ where: { userAId_userBId: key } });

  if (existing?.acceptedAt) return { status: "friends" };
  if (existing && existing.requestedBy === fromId) return { status: "requested" };
  if (existing) {
    // They asked first. Asking back is the same as accepting.
    await prisma.friendship.update({ where: { id: existing.id }, data: { acceptedAt: new Date() } });
    return { status: "friends" };
  }

  try {
    await prisma.friendship.create({ data: { ...key, requestedBy: fromId } });
    return { status: "requested", created: true };
  } catch (err) {
    // The other person asked at the same instant and their row won the
    // unique index. Going round again finds it and accepts it.
    if (err.code === "P2002") return requestFriendship(fromId, toId);
    throw err;
  }
}

// GET /api/friends - everyone you're connected to, split three ways.
async function listFriends(req, res, next) {
  try {
    const me = req.userId;
    const rows = await prisma.friendship.findMany({
      where: { OR: [{ userAId: me }, { userBId: me }] },
      include: { userA: { select: groupUserSelect }, userB: { select: groupUserSelect } },
      orderBy: { createdAt: "desc" },
    });

    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const row of rows) {
      const entry = { friendshipId: row.id, user: otherUser(row, me) };
      if (row.acceptedAt) friends.push({ ...entry, since: row.acceptedAt });
      else if (row.requestedBy === me) outgoing.push({ ...entry, sentAt: row.createdAt });
      else incoming.push({ ...entry, sentAt: row.createdAt });
    }
    friends.sort((a, b) => a.user.name.localeCompare(b.user.name));

    res.json({ friends, incoming, outgoing });
  } catch (err) {
    next(err);
  }
}

// POST /api/friends/requests - from a name in a group's member list.
//
// Only toward someone you share a group with. User ids are sequential, so
// without this anyone could send a request to every account in turn, and
// learn from the answers which ids exist. A stranger outside your groups
// can still be added - through their friend link, which they chose to give
// out.
async function sendRequest(req, res, next) {
  try {
    const { userId } = requestSchema.parse(req.body);
    if (req.isDemo) throw new ApiError(403, DEMO_NO_FRIENDS);
    if (userId === req.userId) throw new ApiError(400, "You can't add yourself as a friend");

    const shared = await prisma.group.findFirst({
      where: { AND: [{ members: { some: { userId: req.userId } } }, { members: { some: { userId } } }] },
      select: { id: true },
    });
    if (!shared) throw new ApiError(403, "You can only send a friend request to someone you share a group with");

    const target = await prisma.user.findUnique({ where: { id: userId }, select: { isDemo: true } });
    if (!target || target.isDemo) throw new ApiError(403, "Demo accounts can't be added as friends");

    const result = await requestFriendship(req.userId, userId);
    if (result.created) logSecurityEvent("friend.request_sent", { userId: req.userId, toUserId: userId, via: "group" });
    res.status(result.created ? 201 : 200).json({ status: result.status });
  } catch (err) {
    next(err);
  }
}

// POST /api/friends/requests/:id/accept - only the person who was asked.
async function acceptRequest(req, res, next) {
  try {
    const id = parseId(req.params.id);
    const row = await prisma.friendship.findUnique({ where: { id } });
    // Someone else's request looks exactly like one that doesn't exist.
    if (!row || (row.userAId !== req.userId && row.userBId !== req.userId)) {
      throw new ApiError(404, "Friend request not found");
    }
    if (row.acceptedAt) return res.json({ status: "friends" });
    if (row.requestedBy === req.userId) {
      throw new ApiError(403, "You sent this request - it's waiting for the other person to accept");
    }

    await prisma.friendship.update({ where: { id }, data: { acceptedAt: new Date() } });
    res.json({ status: "friends" });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/friends/:id - declining a request, cancelling your own, and
// unfriending are all the same thing: the row goes, and either of you can
// ask again later. The other person isn't told.
async function removeFriendship(req, res, next) {
  try {
    const id = parseId(req.params.id);
    const { count } = await prisma.friendship.deleteMany({
      where: { id, OR: [{ userAId: req.userId }, { userBId: req.userId }] },
    });
    if (count === 0) throw new ApiError(404, "Friend request not found");
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

// POST /api/friends/links - your personal "add me" link. A new one each
// time, since only its hash is kept and it can't be shown again.
async function createFriendLink(req, res, next) {
  try {
    if (req.isDemo) throw new ApiError(403, DEMO_NO_FRIENDS);

    const rawToken = newLinkToken();
    const link = await prisma.friendLink.create({
      data: {
        userId: req.userId,
        tokenHash: hashLinkToken(rawToken),
        expiresAt: new Date(Date.now() + FRIEND_LINK_TTL_MS),
      },
    });

    logSecurityEvent("friend.link_created", { userId: req.userId, linkId: link.id });
    res.status(201).json({ url: `${clientUrl()}/friend/${rawToken}`, expiresAt: link.expiresAt });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/friends/links - turns off every friend link you've made.
async function revokeFriendLinks(req, res, next) {
  try {
    const { count } = await prisma.friendLink.updateMany({
      where: { userId: req.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    logSecurityEvent("friend.links_revoked", { userId: req.userId, count });
    res.json({ revoked: count });
  } catch (err) {
    next(err);
  }
}

async function findUsableLink(rawToken) {
  if (!isLinkTokenShape(rawToken)) throw new ApiError(404, LINK_NOT_FOUND);
  const link = await prisma.friendLink.findUnique({
    where: { tokenHash: hashLinkToken(rawToken) },
    include: { user: { select: { ...groupUserSelect, isDemo: true } } },
  });
  if (!link || link.user.isDemo) throw new ApiError(404, LINK_NOT_FOUND);
  if (link.revokedAt) throw new ApiError(410, "This friend link has been turned off. Ask for a new one.");
  if (link.expiresAt <= new Date()) throw new ApiError(410, "This friend link has expired. Ask for a new one.");
  return link;
}

// POST /api/friends/links/preview - public, so someone without an account
// yet can see whose link it is before signing up. Name and username only.
async function previewFriendLink(req, res, next) {
  try {
    const { token } = tokenSchema.parse(req.body);
    const link = await findUsableLink(token);
    res.json({ name: link.user.name, username: link.user.username });
  } catch (err) {
    next(err);
  }
}

// POST /api/friends/links/request - signed in. Sends the link's owner a
// request; they still have to accept it.
async function requestViaLink(req, res, next) {
  try {
    const { token } = tokenSchema.parse(req.body);
    if (req.isDemo) throw new ApiError(403, DEMO_NO_FRIENDS);

    const link = await findUsableLink(token);
    if (link.user.id === req.userId) throw new ApiError(400, "This is your own friend link");

    const result = await requestFriendship(req.userId, link.user.id);
    if (result.created) {
      logSecurityEvent("friend.request_sent", { userId: req.userId, toUserId: link.user.id, via: "link", linkId: link.id });
    }
    res.status(result.created ? 201 : 200).json({
      status: result.status,
      user: { name: link.user.name, username: link.user.username },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listFriends,
  sendRequest,
  acceptRequest,
  removeFriendship,
  createFriendLink,
  revokeFriendLinks,
  previewFriendLink,
  requestViaLink,
  FRIEND_LINK_TTL_MS,
};
