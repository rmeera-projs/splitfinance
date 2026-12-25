process.env.JWT_SECRET = "test-secret";

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

jest.mock("../config/prisma", () => {
  const prisma = {
    groupMember: { findUnique: jest.fn(), create: jest.fn() },
    group: { findUnique: jest.fn() },
    groupInvite: { create: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  // The interactive transaction runs its callback against the same mocks.
  prisma.$transaction.mockImplementation((cb) => cb(prisma));
  return prisma;
});

const app = require("../app");
const prisma = require("../config/prisma");
const { inviteProblem, INVITE_MAX_USES } = require("./inviteController");

const USER_ID = 1;
const AUTH = { Cookie: `session=${jwt.sign({ userId: USER_ID, tokenVersion: 0 }, process.env.JWT_SECRET)}` };
const TOKEN = crypto.randomBytes(32).toString("base64url");
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const DAY = 24 * 60 * 60 * 1000;

function invite(overrides = {}) {
  return {
    id: 5,
    groupId: 10,
    expiresAt: new Date(Date.now() + 3 * DAY),
    maxUses: INVITE_MAX_USES,
    useCount: 0,
    revokedAt: null,
    group: { id: 10, name: "Ski Trip", isFinalized: false, isDemo: false, _count: { members: 4 } },
    creator: { name: "Alice" },
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((cb) => cb(prisma));
  // requireAuth's lookup. isDemo is overridden by the demo tests.
  prisma.user.findUnique.mockResolvedValue({ tokenVersion: 0, isDemo: false });
});

describe("POST /api/groups/:id/invites", () => {
  beforeEach(() => {
    prisma.groupMember.findUnique.mockResolvedValue({ groupId: 10, userId: USER_ID });
    prisma.group.findUnique.mockResolvedValue({ isDemo: false, isFinalized: false });
    prisma.groupInvite.create.mockImplementation(({ data }) => Promise.resolve({ id: 1, ...data }));
  });

  test("makes a 7-day, 20-use link and stores only a hash of its token", async () => {
    const res = await request(app).post("/api/groups/10/invites").set(AUTH).send();

    expect(res.status).toBe(201);
    const token = res.body.url.match(/\/join\/([A-Za-z0-9_-]+)$/)[1];
    expect(token).toHaveLength(43);
    expect(res.body.maxUses).toBe(20);

    const { data } = prisma.groupInvite.create.mock.calls[0][0];
    expect(data.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(data)).not.toContain(token);
    expect(data.maxUses).toBe(20);
    const days = (new Date(data.expiresAt) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
  });

  test("makes a different link every time", async () => {
    const first = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    const second = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    expect(first.body.url).not.toBe(second.body.url);
  });

  test("refuses someone who isn't in the group", async () => {
    prisma.groupMember.findUnique.mockResolvedValue(null);
    const res = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    expect(res.status).toBe(403);
    expect(prisma.groupInvite.create).not.toHaveBeenCalled();
  });

  test("refuses a demo account, even in a real group", async () => {
    prisma.user.findUnique.mockResolvedValue({ tokenVersion: 0, isDemo: true });
    const res = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Demo accounts can't create invite links/);
    expect(prisma.groupInvite.create).not.toHaveBeenCalled();
  });

  test("refuses a demo group", async () => {
    prisma.group.findUnique.mockResolvedValue({ isDemo: true, isFinalized: false });
    const res = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    expect(res.status).toBe(403);
    expect(prisma.groupInvite.create).not.toHaveBeenCalled();
  });

  test("refuses a finalized group", async () => {
    prisma.group.findUnique.mockResolvedValue({ isDemo: false, isFinalized: true });
    const res = await request(app).post("/api/groups/10/invites").set(AUTH).send();
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/finalized/);
  });

  test("a group id that isn't a number is a 404, not a database error", async () => {
    const res = await request(app).post("/api/groups/abc/invites").set(AUTH).send();
    expect(res.status).toBe(404);
    expect(prisma.groupMember.findUnique).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/groups/:id/invites", () => {
  test("turns off every link the group still has", async () => {
    prisma.groupMember.findUnique.mockResolvedValue({ groupId: 10, userId: USER_ID });
    prisma.groupInvite.updateMany.mockResolvedValue({ count: 3 });

    const res = await request(app).delete("/api/groups/10/invites").set(AUTH);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ revoked: 3 });
    expect(prisma.groupInvite.updateMany).toHaveBeenCalledWith({
      where: { groupId: 10, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  test("refuses someone who isn't in the group", async () => {
    prisma.groupMember.findUnique.mockResolvedValue(null);
    const res = await request(app).delete("/api/groups/10/invites").set(AUTH);
    expect(res.status).toBe(403);
    expect(prisma.groupInvite.updateMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/invites/preview", () => {
  test("works without signing in, and says only who, what and how many", async () => {
    prisma.groupInvite.findUnique.mockResolvedValue(invite());

    const res = await request(app).post("/api/invites/preview").send({ token: TOKEN });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      groupName: "Ski Trip",
      invitedBy: "Alice",
      memberCount: 4,
      expiresAt: expect.any(String),
    });
    expect(prisma.groupInvite.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: sha256(TOKEN) } })
    );
  });

  test("a malformed token is refused without a database lookup", async () => {
    const res = await request(app).post("/api/invites/preview").send({ token: "not-a-real-token" });
    expect(res.status).toBe(404);
    expect(prisma.groupInvite.findUnique).not.toHaveBeenCalled();
  });

  test("an unknown token is a 404", async () => {
    prisma.groupInvite.findUnique.mockResolvedValue(null);
    const res = await request(app).post("/api/invites/preview").send({ token: TOKEN });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/isn't valid/);
  });

  test.each([
    ["expired", { expiresAt: new Date(Date.now() - 1000) }, /expired/],
    ["turned off", { revokedAt: new Date() }, /turned off/],
    ["used up", { useCount: 20 }, /used by 20 people/],
  ])("a link that's %s is a 410 that says so", async (_label, overrides, message) => {
    prisma.groupInvite.findUnique.mockResolvedValue(invite(overrides));
    const res = await request(app).post("/api/invites/preview").send({ token: TOKEN });
    expect(res.status).toBe(410);
    expect(res.body.error).toMatch(message);
  });

  test("a finalized group says it isn't taking members", async () => {
    prisma.groupInvite.findUnique.mockResolvedValue(
      invite({ group: { ...invite().group, isFinalized: true } })
    );
    const res = await request(app).post("/api/invites/preview").send({ token: TOKEN });
    expect(res.status).toBe(409);
  });

  test("a missing token is a 400 about the link", async () => {
    const res = await request(app).post("/api/invites/preview").send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("This link is missing its token");
  });
});

describe("POST /api/invites/accept", () => {
  beforeEach(() => {
    prisma.groupInvite.findUnique.mockResolvedValue(invite());
    prisma.groupMember.findUnique.mockResolvedValue(null);
    prisma.groupInvite.updateMany.mockResolvedValue({ count: 1 });
    prisma.groupMember.create.mockResolvedValue({});
  });

  test("needs a signed-in account", async () => {
    const res = await request(app).post("/api/invites/accept").send({ token: TOKEN });
    expect(res.status).toBe(401);
  });

  test("claims a place on the link and joins the group", async () => {
    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groupId: 10, alreadyMember: false });
    // The cap is enforced by the update's own WHERE, not a separate read.
    expect(prisma.groupInvite.updateMany).toHaveBeenCalledWith({
      where: { id: 5, revokedAt: null, expiresAt: { gt: expect.any(Date) }, useCount: { lt: 20 } },
      data: { useCount: { increment: 1 } },
    });
    expect(prisma.groupMember.create).toHaveBeenCalledWith({ data: { groupId: 10, userId: USER_ID } });
  });

  test("someone already in the group is just sent to it, using up no place", async () => {
    prisma.groupMember.findUnique.mockResolvedValue({ groupId: 10, userId: USER_ID });

    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groupId: 10, alreadyMember: true });
    expect(prisma.groupInvite.updateMany).not.toHaveBeenCalled();
  });

  test("refuses a demo account before looking the link up", async () => {
    prisma.user.findUnique.mockResolvedValue({ tokenVersion: 0, isDemo: true });

    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Demo accounts can't join groups/);
    expect(prisma.groupInvite.findUnique).not.toHaveBeenCalled();
  });

  test("an expired link is refused without claiming anything", async () => {
    prisma.groupInvite.findUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1000) }));

    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(410);
    expect(prisma.groupInvite.updateMany).not.toHaveBeenCalled();
    expect(prisma.groupMember.create).not.toHaveBeenCalled();
  });

  // The race the conditional update exists for: the link looked fine when
  // read, but someone else took its last place before this claim.
  test("losing the race for the last place is a 410, and nobody is added", async () => {
    prisma.groupInvite.updateMany.mockResolvedValue({ count: 0 });
    prisma.groupInvite.findUnique
      .mockResolvedValueOnce(invite({ useCount: 19 }))
      .mockResolvedValueOnce(invite({ useCount: 20 }));

    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(410);
    expect(res.body.error).toMatch(/used by 20 people/);
    expect(prisma.groupMember.create).not.toHaveBeenCalled();
  });

  test("a double click that loses on the primary key still lands in the group", async () => {
    prisma.groupMember.create.mockRejectedValue(Object.assign(new Error("Unique constraint"), { code: "P2002" }));

    const res = await request(app).post("/api/invites/accept").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ groupId: 10, alreadyMember: true });
  });
});

describe("inviteProblem", () => {
  test("a link turned off on purpose says so, even once it has also expired", () => {
    expect(inviteProblem({ revokedAt: new Date(), expiresAt: new Date(0), useCount: 0, maxUses: 20 })).toMatch(
      /turned off/
    );
  });

  test("a usable link has no problem", () => {
    expect(inviteProblem(invite())).toBeNull();
  });
});
