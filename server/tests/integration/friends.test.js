const request = require("supertest");
const app = require("../../src/app");
const prisma = require("../../src/config/prisma");
const { signUp, createGroup } = require("./helpers");

// Against a real database because the rules that matter live there: one row
// per pair whichever direction it was asked in (an ordered pair plus a
// unique index, held by CHECK constraints), and two people asking each other
// at the same instant ending up as friends rather than as a duplicate.

const send = (from, to) => request(app).post("/api/friends/requests").set(from.auth).send({ userId: to.id });
const list = (user) => request(app).get("/api/friends").set(user.auth);

async function makeLink(user) {
  const res = await request(app).post("/api/friends/links").set(user.auth).send();
  if (res.status !== 201) throw new Error(`makeLink failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.url.split("/friend/")[1];
}

// Puts everyone given into one group, so requests between them are allowed.
async function shareAGroup(owner, ...others) {
  return createGroup(owner, { name: "Shared", memberIdentifiers: others.map((o) => o.username) });
}

describe("friends", () => {
  let alice;
  let bob;

  beforeEach(async () => {
    alice = await signUp({ name: "Alice" });
    bob = await signUp({ name: "Bob" });
  });

  test("a request is pending until the other person accepts it", async () => {
    await shareAGroup(alice, bob);

    const sent = await send(alice, bob);
    expect(sent.status).toBe(201);
    expect(sent.body).toEqual({ status: "requested" });

    const bobsView = (await list(bob)).body;
    expect(bobsView.friends).toHaveLength(0);
    expect(bobsView.incoming).toHaveLength(1);
    expect(bobsView.incoming[0].user).toEqual({ id: alice.id, name: "Alice", username: alice.username });
    expect((await list(alice)).body.outgoing).toHaveLength(1);

    const accepted = await request(app)
      .post(`/api/friends/requests/${bobsView.incoming[0].friendshipId}/accept`)
      .set(bob.auth);
    expect(accepted.body).toEqual({ status: "friends" });

    expect((await list(alice)).body.friends.map((f) => f.user.name)).toEqual(["Bob"]);
    expect((await list(bob)).body.friends.map((f) => f.user.name)).toEqual(["Alice"]);
  });

  test("a friend's entry never carries their email", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);

    const body = JSON.stringify((await list(bob)).body);
    expect(body).not.toContain(alice.email);
    expect(body).not.toContain("@");
  });

  test("the person who asked can't accept their own request", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);
    const { friendshipId } = (await list(alice)).body.outgoing[0];

    const res = await request(app).post(`/api/friends/requests/${friendshipId}/accept`).set(alice.auth);

    expect(res.status).toBe(403);
    expect((await list(alice)).body.friends).toHaveLength(0);
  });

  test("asking someone who already asked you makes you friends", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);

    const back = await send(bob, alice);

    expect(back.body).toEqual({ status: "friends" });
    expect(await prisma.friendship.count()).toBe(1);
  });

  test("two people asking each other at the same instant become friends, once", async () => {
    await shareAGroup(alice, bob);

    const results = await Promise.all([send(alice, bob), send(bob, alice)]);

    expect(results.every((r) => r.status < 300)).toBe(true);
    const rows = await prisma.friendship.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].acceptedAt).not.toBeNull();
  });

  test("asking twice is not a second request", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);

    const again = await send(alice, bob);

    expect(again.status).toBe(200);
    expect(again.body).toEqual({ status: "requested" });
    expect(await prisma.friendship.count()).toBe(1);
  });

  test("you can only ask someone you share a group with", async () => {
    const res = await send(alice, bob);

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/share a group/);
    expect(await prisma.friendship.count()).toBe(0);
  });

  test("you can't add yourself", async () => {
    expect((await send(alice, alice)).status).toBe(400);
  });

  test("declining removes the request, and they can ask again later", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);
    const { friendshipId } = (await list(bob)).body.incoming[0];

    expect((await request(app).delete(`/api/friends/${friendshipId}`).set(bob.auth)).status).toBe(204);
    expect((await list(alice)).body.outgoing).toHaveLength(0);

    expect((await send(alice, bob)).status).toBe(201);
  });

  test("either friend can unfriend; nobody else can touch the row", async () => {
    await shareAGroup(alice, bob);
    await send(alice, bob);
    await send(bob, alice);
    const { friendshipId } = (await list(alice)).body.friends[0];

    const mallory = await signUp();
    expect((await request(app).delete(`/api/friends/${friendshipId}`).set(mallory.auth)).status).toBe(404);
    expect((await request(app).post(`/api/friends/requests/${friendshipId}/accept`).set(mallory.auth)).status).toBe(404);

    expect((await request(app).delete(`/api/friends/${friendshipId}`).set(bob.auth)).status).toBe(204);
    expect((await list(alice)).body.friends).toHaveLength(0);
  });

  test("the database refuses a reversed or outside-the-pair row, whatever the code does", async () => {
    const [low, high] = [alice.id, bob.id].sort((a, b) => a - b);
    await expect(
      prisma.friendship.create({ data: { userAId: high, userBId: low, requestedBy: high } })
    ).rejects.toThrow();
    const carol = await signUp();
    await expect(
      prisma.friendship.create({ data: { userAId: low, userBId: high, requestedBy: carol.id } })
    ).rejects.toThrow();
  });

  describe("friend links", () => {
    test("someone outside your groups opens your link, and you still accept", async () => {
      const token = await makeLink(alice);

      const preview = await request(app).post("/api/friends/links/preview").send({ token });
      expect(preview.status).toBe(200);
      expect(preview.body).toEqual({ name: "Alice", username: alice.username });

      const asked = await request(app).post("/api/friends/links/request").set(bob.auth).send({ token });
      expect(asked.status).toBe(201);
      expect(asked.body.status).toBe("requested");

      // Opening the link didn't make anyone friends - Alice has a request.
      const alicesView = (await list(alice)).body;
      expect(alicesView.friends).toHaveLength(0);
      expect(alicesView.incoming.map((r) => r.user.name)).toEqual(["Bob"]);
    });

    test("only a hash of the token is stored", async () => {
      const token = await makeLink(alice);
      const rows = await prisma.friendLink.findMany();
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    test("your own link can't be used on yourself", async () => {
      const token = await makeLink(alice);
      expect((await request(app).post("/api/friends/links/request").set(alice.auth).send({ token })).status).toBe(400);
    });

    test("turned-off and expired links stop working", async () => {
      const off = await makeLink(alice);
      await request(app).delete("/api/friends/links").set(alice.auth);
      expect((await request(app).post("/api/friends/links/preview").send({ token: off })).status).toBe(410);

      const old = await makeLink(alice);
      await prisma.friendLink.updateMany({ where: { revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const res = await request(app).post("/api/friends/links/request").set(bob.auth).send({ token: old });
      expect(res.status).toBe(410);
      expect(res.body.error).toMatch(/expired/);
    });
  });

  describe("the demo stays out", () => {
    async function demoVisitor() {
      const res = await request(app).post("/api/auth/demo").send();
      const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("session=")).split(";")[0];
      return { id: res.body.user.id, auth: { Cookie: cookie } };
    }

    test("a demo account can't make a link, use one, or befriend its sandbox co-members", async () => {
      const demo = await demoVisitor();
      const coMember = await prisma.groupMember.findFirst({
        where: { group: { createdBy: demo.id }, userId: { not: demo.id } },
      });

      expect((await request(app).post("/api/friends/links").set(demo.auth).send()).status).toBe(403);
      const token = await makeLink(alice);
      expect((await request(app).post("/api/friends/links/request").set(demo.auth).send({ token })).status).toBe(403);
      expect((await send(demo, { id: coMember.userId })).status).toBe(403);
      expect(await prisma.friendship.count()).toBe(0);
    });

    test("a real person can't befriend a demo account they share a group with", async () => {
      const demo = await demoVisitor();
      const demoUser = await prisma.user.findUnique({ where: { id: demo.id } });
      await createGroup(alice, { name: "Mixed", memberIdentifiers: [demoUser.username] });

      expect((await send(alice, demo)).status).toBe(403);
    });
  });
});
