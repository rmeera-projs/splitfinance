process.env.JWT_SECRET = "test-secret";

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

jest.mock("../config/prisma", () => ({
  friendship: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    deleteMany: jest.fn(),
  },
  friendLink: { create: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() },
  group: { findFirst: jest.fn() },
  user: { findUnique: jest.fn() },
}));

const app = require("../app");
const prisma = require("../config/prisma");

const ME = 5;
const AUTH = { Cookie: `session=${jwt.sign({ userId: ME, tokenVersion: 0 }, process.env.JWT_SECRET)}` };
const TOKEN = crypto.randomBytes(32).toString("base64url");
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const user = (id, name) => ({ id, name, username: name.toLowerCase() });

// requireAuth and the friend-request target lookup both use user.findUnique;
// tell them apart by what they select.
function mockUsers({ meDemo = false, targetDemo = false, target = true } = {}) {
  prisma.user.findUnique.mockImplementation(({ select }) => {
    if (select.tokenVersion) return Promise.resolve({ tokenVersion: 0, isDemo: meDemo });
    return Promise.resolve(target ? { isDemo: targetDemo } : null);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUsers();
  prisma.group.findFirst.mockResolvedValue({ id: 1 });
  prisma.friendship.findUnique.mockResolvedValue(null);
  prisma.friendship.create.mockResolvedValue({});
  prisma.friendship.update.mockResolvedValue({});
});

describe("GET /api/friends", () => {
  test("splits rows into friends (by name), incoming and outgoing, as seen from me", async () => {
    prisma.friendship.findMany.mockResolvedValue([
      { id: 1, userAId: 2, userBId: ME, requestedBy: 2, acceptedAt: new Date(), userA: user(2, "Zoe"), userB: user(ME, "Me") },
      { id: 2, userAId: ME, userBId: 8, requestedBy: ME, acceptedAt: new Date(), userA: user(ME, "Me"), userB: user(8, "Amy") },
      { id: 3, userAId: 3, userBId: ME, requestedBy: 3, acceptedAt: null, userA: user(3, "Cal"), userB: user(ME, "Me") },
      { id: 4, userAId: ME, userBId: 9, requestedBy: ME, acceptedAt: null, userA: user(ME, "Me"), userB: user(9, "Dee") },
    ]);

    const res = await request(app).get("/api/friends").set(AUTH);

    expect(res.status).toBe(200);
    expect(res.body.friends.map((f) => f.user.name)).toEqual(["Amy", "Zoe"]);
    expect(res.body.incoming.map((f) => [f.friendshipId, f.user.name])).toEqual([[3, "Cal"]]);
    expect(res.body.outgoing.map((f) => [f.friendshipId, f.user.name])).toEqual([[4, "Dee"]]);
  });
});

describe("POST /api/friends/requests", () => {
  test("stores the pair smaller id first, whichever way round it was asked", async () => {
    const res = await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: "requested" });
    expect(prisma.friendship.create).toHaveBeenCalledWith({ data: { userAId: 2, userBId: ME, requestedBy: ME } });
  });

  test("asking back someone who asked you accepts their request", async () => {
    prisma.friendship.findUnique.mockResolvedValue({ id: 7, requestedBy: 2, acceptedAt: null });

    const res = await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 });

    expect(res.body).toEqual({ status: "friends" });
    expect(prisma.friendship.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { acceptedAt: expect.any(Date) } });
    expect(prisma.friendship.create).not.toHaveBeenCalled();
  });

  test("asking again, or asking a friend, changes nothing", async () => {
    prisma.friendship.findUnique.mockResolvedValueOnce({ id: 7, requestedBy: ME, acceptedAt: null });
    expect((await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 })).body.status).toBe("requested");

    prisma.friendship.findUnique.mockResolvedValueOnce({ id: 7, requestedBy: ME, acceptedAt: new Date() });
    expect((await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 })).body.status).toBe("friends");

    expect(prisma.friendship.create).not.toHaveBeenCalled();
    expect(prisma.friendship.update).not.toHaveBeenCalled();
  });

  // The other person's request landed between the read and the insert.
  test("losing the insert race to their request accepts it instead", async () => {
    prisma.friendship.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 7, requestedBy: 2, acceptedAt: null });
    prisma.friendship.create.mockRejectedValue(Object.assign(new Error("Unique"), { code: "P2002" }));

    const res = await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 });

    expect(res.body).toEqual({ status: "friends" });
    expect(prisma.friendship.update).toHaveBeenCalled();
  });

  test("only toward someone you share a group with", async () => {
    prisma.group.findFirst.mockResolvedValue(null);
    const res = await request(app).post("/api/friends/requests").set(AUTH).send({ userId: 2 });
    expect(res.status).toBe(403);
    expect(prisma.friendship.create).not.toHaveBeenCalled();
  });

  test.each([
    ["yourself", { userId: ME }, {}, 400],
    ["as a demo account", { userId: 2 }, { meDemo: true }, 403],
    ["toward a demo account", { userId: 2 }, { targetDemo: true }, 403],
    ["toward nobody", { userId: 2 }, { target: false }, 403],
  ])("refuses a request %s", async (_label, body, users, status) => {
    mockUsers(users);
    const res = await request(app).post("/api/friends/requests").set(AUTH).send(body);
    expect(res.status).toBe(status);
    expect(prisma.friendship.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/friends/requests/:id/accept", () => {
  test("the person who was asked accepts it", async () => {
    prisma.friendship.findUnique.mockResolvedValue({ id: 7, userAId: 2, userBId: ME, requestedBy: 2, acceptedAt: null });

    const res = await request(app).post("/api/friends/requests/7/accept").set(AUTH);

    expect(res.body).toEqual({ status: "friends" });
    expect(prisma.friendship.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { acceptedAt: expect.any(Date) } });
  });

  test("the person who asked can't", async () => {
    prisma.friendship.findUnique.mockResolvedValue({ id: 7, userAId: 2, userBId: ME, requestedBy: ME, acceptedAt: null });
    expect((await request(app).post("/api/friends/requests/7/accept").set(AUTH)).status).toBe(403);
  });

  test("someone else's request is a 404, the same as one that doesn't exist", async () => {
    prisma.friendship.findUnique.mockResolvedValue({ id: 7, userAId: 2, userBId: 3, requestedBy: 2, acceptedAt: null });
    expect((await request(app).post("/api/friends/requests/7/accept").set(AUTH)).status).toBe(404);
    expect((await request(app).post("/api/friends/requests/abc/accept").set(AUTH)).status).toBe(404);
  });

  test("accepting twice is fine", async () => {
    prisma.friendship.findUnique.mockResolvedValue({ id: 7, userAId: 2, userBId: ME, requestedBy: 2, acceptedAt: new Date() });
    expect((await request(app).post("/api/friends/requests/7/accept").set(AUTH)).body).toEqual({ status: "friends" });
    expect(prisma.friendship.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/friends/:id", () => {
  test("only ever deletes a row I'm in", async () => {
    prisma.friendship.deleteMany.mockResolvedValue({ count: 1 });
    expect((await request(app).delete("/api/friends/7").set(AUTH)).status).toBe(204);
    expect(prisma.friendship.deleteMany).toHaveBeenCalledWith({
      where: { id: 7, OR: [{ userAId: ME }, { userBId: ME }] },
    });
  });

  test("a row I'm not in is a 404", async () => {
    prisma.friendship.deleteMany.mockResolvedValue({ count: 0 });
    expect((await request(app).delete("/api/friends/7").set(AUTH)).status).toBe(404);
  });
});

describe("friend links", () => {
  const link = (overrides = {}) => ({
    id: 3,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60000),
    user: { id: 2, name: "Alice", username: "alice", isDemo: false },
    ...overrides,
  });

  test("making one stores only the hash, and returns a /friend/ URL", async () => {
    prisma.friendLink.create.mockImplementation(({ data }) => Promise.resolve({ id: 1, ...data }));

    const res = await request(app).post("/api/friends/links").set(AUTH).send();

    expect(res.status).toBe(201);
    const token = res.body.url.match(/\/friend\/([A-Za-z0-9_-]{43})$/)[1];
    expect(prisma.friendLink.create.mock.calls[0][0].data.tokenHash).toBe(sha256(token));
  });

  test("a demo account can't make one", async () => {
    mockUsers({ meDemo: true });
    expect((await request(app).post("/api/friends/links").set(AUTH).send()).status).toBe(403);
  });

  test("turning them off covers every link I still have", async () => {
    prisma.friendLink.updateMany.mockResolvedValue({ count: 2 });
    const res = await request(app).delete("/api/friends/links").set(AUTH);
    expect(res.body).toEqual({ revoked: 2 });
    expect(prisma.friendLink.updateMany).toHaveBeenCalledWith({
      where: { userId: ME, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  test("the preview is public and says only name and username", async () => {
    prisma.friendLink.findUnique.mockResolvedValue(link());
    const res = await request(app).post("/api/friends/links/preview").send({ token: TOKEN });
    expect(res.body).toEqual({ name: "Alice", username: "alice" });
  });

  test.each([
    ["malformed", "nope", null, 404],
    ["unknown", TOKEN, null, 404],
    ["a demo account's", TOKEN, link({ user: { id: 2, name: "D", username: "d", isDemo: true } }), 404],
    ["turned off", TOKEN, link({ revokedAt: new Date() }), 410],
    ["expired", TOKEN, link({ expiresAt: new Date(Date.now() - 1000) }), 410],
  ])("a %s link is refused", async (_label, token, row, status) => {
    prisma.friendLink.findUnique.mockResolvedValue(row);
    expect((await request(app).post("/api/friends/links/preview").send({ token })).status).toBe(status);
  });

  test("using one sends its owner a request - nobody is friends yet", async () => {
    prisma.friendLink.findUnique.mockResolvedValue(link());

    const res = await request(app).post("/api/friends/links/request").set(AUTH).send({ token: TOKEN });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ status: "requested", user: { name: "Alice", username: "alice" } });
    expect(prisma.friendship.create).toHaveBeenCalledWith({ data: { userAId: 2, userBId: ME, requestedBy: ME } });
  });

  test("your own link, or a demo account using one, is refused", async () => {
    prisma.friendLink.findUnique.mockResolvedValue(link({ user: { id: ME, name: "Me", username: "me", isDemo: false } }));
    expect((await request(app).post("/api/friends/links/request").set(AUTH).send({ token: TOKEN })).status).toBe(400);

    mockUsers({ meDemo: true });
    expect((await request(app).post("/api/friends/links/request").set(AUTH).send({ token: TOKEN })).status).toBe(403);
  });
});
