const crypto = require("crypto");
const { z } = require("zod");
const prisma = require("../config/prisma");
const { ApiError } = require("../middleware/errorHandler");
const { emitGroupActivity } = require("../services/realtimeService");
const { logSecurityEvent } = require("../services/securityLog");
const fields = require("../utils/validators");

// Shareable "join this group" links. Whoever joins sees every expense and
// balance in the group, so a link is a real grant of access, and it is
// treated like the app's other emailed tokens:
//
// - Only a SHA-256 hash is stored (see GroupInvite in schema.prisma), so a
//   leaked database does not hand out working links.
// - The token travels in a POST body, never in an API URL. Request paths
//   end up in the security log on 403s, 500s and rejected sessions (see
//   errorHandler.js and requireAuth), and a token in the path would end up
//   there with them.
// - Links expire, cap how many people can use them, and any member can
//   turn all of a group's links off at once.
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_MAX_USES = 20;

// 32 random bytes, base64url-encoded: always 43 characters from this set.
// Anything else can't be one of ours, so it's refused before the lookup.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

const tokenSchema = z.object({ token: fields.linkToken() });

function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function clientUrl() {
  return process.env.CLIENT_URL || "http://localhost:5173";
}

const ASK_FOR_A_NEW_ONE = "Ask someone in the group for a new one.";
const NOT_FOUND = "This invite link isn't valid. Check you copied all of it, or ask someone in the group for a new one.";
const DEMO_CANT_INVITE = "Demo accounts can't create invite links. Sign up for a free account to invite people.";
const DEMO_CANT_JOIN = "Demo accounts can't join groups. Sign up for a free account to accept this invite.";

// Why a link can no longer be used, or null if it still can. Checked in
// the order a person would want to hear about it: a link someone turned off
// on purpose says so, even if it has also since expired.
function inviteProblem(invite, now = new Date()) {
  if (invite.revokedAt) return `This invite link has been turned off. ${ASK_FOR_A_NEW_ONE}`;
  if (invite.expiresAt <= now) return `This invite link has expired. ${ASK_FOR_A_NEW_ONE}`;
  if (invite.useCount >= invite.maxUses) {
    return `This invite link has already been used by ${invite.maxUses} people. ${ASK_FOR_A_NEW_ONE}`;
  }
  return null;
}

async function assertMember(groupId, userId) {
  if (!Number.isInteger(groupId)) throw new ApiError(404, "Group not found");
  const membership = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
  });
  if (!membership) throw new ApiError(403, "You are not a member of this group");
}

// Looks a raw token up, or throws the 404 a stranger guessing at links
// should get. A malformed token gets the same answer as an unknown one.
async function findInvite(rawToken) {
  if (!TOKEN_SHAPE.test(rawToken)) throw new ApiError(404, NOT_FOUND);
  const invite = await prisma.groupInvite.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: {
      group: { select: { id: true, name: true, isFinalized: true, isDemo: true, _count: { select: { members: true } } } },
      creator: { select: { name: true } },
    },
  });
  if (!invite) throw new ApiError(404, NOT_FOUND);
  return invite;
}

// Throws if the link can't be used to join right now, for whatever reason.
function assertJoinable(invite) {
  const problem = inviteProblem(invite);
  if (problem) throw new ApiError(410, problem);
  if (invite.group.isFinalized) {
    throw new ApiError(409, "This group is finalized and isn't taking new members right now.");
  }
}

// POST /api/groups/:id/invites - any member can make a link, the same as
// any member can add people by username (see addMembers). Each call makes a
// new link rather than handing back an existing one: only the hash is kept,
// so an earlier link can't be shown again.
async function createInvite(req, res, next) {
  try {
    const groupId = Number(req.params.id);
    await assertMember(groupId, req.userId);

    // A demo group is deleted after 24 hours along with every expense in
    // it, so a real person invited into one would lose their data. And a
    // demo account sitting in a real group is something the cleanup skips
    // forever (see cleanupExpiredDemoAccounts). Keeping links out of the
    // demo entirely avoids both.
    const group = await prisma.group.findUnique({
      where: { id: groupId },
      select: { isDemo: true, isFinalized: true },
    });
    if (req.isDemo || group.isDemo) throw new ApiError(403, DEMO_CANT_INVITE);
    if (group.isFinalized) {
      throw new ApiError(400, "This group is finalized - reopen it to invite people");
    }

    const rawToken = crypto.randomBytes(32).toString("base64url");
    const invite = await prisma.groupInvite.create({
      data: {
        groupId,
        createdBy: req.userId,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        maxUses: INVITE_MAX_USES,
      },
    });

    logSecurityEvent("group.invite_created", { userId: req.userId, groupId, inviteId: invite.id });
    res.status(201).json({
      url: `${clientUrl()}/join/${rawToken}`,
      expiresAt: invite.expiresAt,
      maxUses: invite.maxUses,
    });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/groups/:id/invites - turns off every link the group still
// has. There is no per-link control because nobody can see an individual
// link again after it was made (only its hash is kept); "turn them all off"
// is the one thing that is always possible and always what's needed when a
// link has ended up somewhere it shouldn't.
async function revokeInvites(req, res, next) {
  try {
    const groupId = Number(req.params.id);
    await assertMember(groupId, req.userId);

    const { count } = await prisma.groupInvite.updateMany({
      where: { groupId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    logSecurityEvent("group.invites_revoked", { userId: req.userId, groupId, count });
    res.json({ revoked: count });
  } catch (err) {
    next(err);
  }
}

// POST /api/invites/preview - public, since the person opening the link
// usually isn't signed in yet. Says only what someone deciding whether to
// join needs: the group's name, who invited them, and how many people are
// in it. Never anyone's email, and nothing about the expenses.
async function previewInvite(req, res, next) {
  try {
    const { token } = tokenSchema.parse(req.body);
    const invite = await findInvite(token);
    assertJoinable(invite);

    res.json({
      groupName: invite.group.name,
      invitedBy: invite.creator.name,
      memberCount: invite.group._count.members,
      expiresAt: invite.expiresAt,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/invites/accept - signed in. Joining twice is not an error: the
// second click, or the link opened again later, just takes you to the
// group, and doesn't use up one of the link's places.
async function acceptInvite(req, res, next) {
  try {
    const { token } = tokenSchema.parse(req.body);
    if (req.isDemo) throw new ApiError(403, DEMO_CANT_JOIN);

    const invite = await findInvite(token);
    const groupId = invite.group.id;

    const existing = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: req.userId } },
    });
    if (existing) return res.json({ groupId, alreadyMember: true });

    assertJoinable(invite);
    if (invite.group.isDemo) throw new ApiError(403, DEMO_CANT_JOIN);

    try {
      await prisma.$transaction(async (tx) => {
        // Claims a place with a conditional update rather than checking
        // useCount and then writing it: two people accepting at the same
        // moment can't both take the last place, and a link revoked or
        // expiring between the check above and here is caught too.
        const claimed = await tx.groupInvite.updateMany({
          where: {
            id: invite.id,
            revokedAt: null,
            expiresAt: { gt: new Date() },
            useCount: { lt: invite.maxUses },
          },
          data: { useCount: { increment: 1 } },
        });
        if (claimed.count === 0) {
          const fresh = await tx.groupInvite.findUnique({ where: { id: invite.id } });
          throw new ApiError(410, inviteProblem(fresh) || `This invite link can't be used. ${ASK_FOR_A_NEW_ONE}`);
        }
        await tx.groupMember.create({ data: { groupId, userId: req.userId } });
      });
    } catch (err) {
      // The same person accepting twice at once (a double click): the
      // second insert loses the race on the primary key. The transaction
      // rolled back its claimed place, so this costs the link nothing.
      if (err.code === "P2002") return res.json({ groupId, alreadyMember: true });
      throw err;
    }

    logSecurityEvent("group.invite_accepted", { userId: req.userId, groupId, inviteId: invite.id });
    emitGroupActivity(groupId, { type: "member-joined", actorId: req.userId });
    res.json({ groupId, alreadyMember: false });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createInvite,
  revokeInvites,
  previewInvite,
  acceptInvite,
  inviteProblem,
  hashToken,
  INVITE_TTL_MS,
  INVITE_MAX_USES,
};
