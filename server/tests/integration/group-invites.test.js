const crypto = require("crypto");
const request = require("supertest");
const app = require("../../src/app");
const prisma = require("../../src/config/prisma");
const { signUp, createGroup } = require("./helpers");

// Against a real database because the parts worth proving are the ones a
// mock can't: that the 20-person cap holds when two people take the last
// place at the same moment (a conditional UPDATE, not a read-then-write),
// that a double-accept is stopped by the real primary key, and that only a
// hash of the token ever reaches the table.

async function makeInvite(user, groupId) {
  const res = await request(app).post(`/api/groups/${groupId}/invites`).set(user.auth).send();
  if (res.status !== 201) throw new Error(`makeInvite failed (${res.status}): ${JSON.stringify(res.body)}`);
  return { ...res.body, token: res.body.url.split("/join/")[1] };
}

const accept = (user, token) => request(app).post("/api/invites/accept").set(user.auth).send({ token });
const preview = (token) => request(app).post("/api/invites/preview").send({ token });
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

describe("group invite links", () => {
  let alice;
  let group;

  beforeEach(async () => {
    alice = await signUp({ name: "Alice" });
    group = await createGroup(alice, { name: "Ski Trip" });
  });

  test("someone outside the group previews the link, accepts it, and is a member", async () => {
    const invite = await makeInvite(alice, group.id);
    const bob = await signUp({ name: "Bob" });

    const seen = await preview(invite.token);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ groupName: "Ski Trip", invitedBy: "Alice", memberCount: 1 });
    // A public endpoint: nobody's email, however it might be nested.
    expect(JSON.stringify(seen.body)).not.toContain("@");

    const joined = await accept(bob, invite.token);
    expect(joined.status).toBe(200);
    expect(joined.body).toEqual({ groupId: group.id, alreadyMember: false });

    const page = await request(app).get(`/api/groups/${group.id}`).set(bob.auth);
    expect(page.status).toBe(200);
    expect(page.body.members.map((m) => m.user.name).sort()).toEqual(["Alice", "Bob"]);
  });

  test("only a hash of the token is stored", async () => {
    const invite = await makeInvite(alice, group.id);

    const rows = await prisma.groupInvite.findMany({ where: { groupId: group.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(sha256(invite.token));
    expect(JSON.stringify(rows)).not.toContain(invite.token);
  });

  test("accepting again just returns the group, and uses up no second place", async () => {
    const invite = await makeInvite(alice, group.id);
    const bob = await signUp();

    await accept(bob, invite.token);
    const again = await accept(bob, invite.token);

    expect(again.body).toEqual({ groupId: group.id, alreadyMember: true });
    const row = await prisma.groupInvite.findFirst({ where: { groupId: group.id } });
    expect(row.useCount).toBe(1);
  });

  test("a double click - two accepts at once from one person - adds them once", async () => {
    const invite = await makeInvite(alice, group.id);
    const bob = await signUp();

    const results = await Promise.all([accept(bob, invite.token), accept(bob, invite.token)]);

    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.groupMember.count({ where: { groupId: group.id, userId: bob.id } })).toBe(1);
    const row = await prisma.groupInvite.findFirst({ where: { groupId: group.id } });
    expect(row.useCount).toBe(1);
  });

  test("the 21st person is turned away", async () => {
    const invite = await makeInvite(alice, group.id);
    // 19 places already taken; signing up 19 real accounts would only test
    // bcrypt's speed.
    await prisma.groupInvite.updateMany({ where: { groupId: group.id }, data: { useCount: 19 } });
    const twentieth = await signUp();
    const twentyFirst = await signUp();

    expect((await accept(twentieth, invite.token)).status).toBe(200);
    const refused = await accept(twentyFirst, invite.token);

    expect(refused.status).toBe(410);
    expect(refused.body.error).toMatch(/used by 20 people/);
    expect(await prisma.groupMember.count({ where: { groupId: group.id, userId: twentyFirst.id } })).toBe(0);
  });

  test("two people racing for the last place: exactly one gets in", async () => {
    const invite = await makeInvite(alice, group.id);
    await prisma.groupInvite.updateMany({ where: { groupId: group.id }, data: { useCount: 19 } });
    const [carol, dave] = [await signUp(), await signUp()];

    const results = await Promise.all([accept(carol, invite.token), accept(dave, invite.token)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    const row = await prisma.groupInvite.findFirst({ where: { groupId: group.id } });
    expect(row.useCount).toBe(20);
    expect(await prisma.groupMember.count({ where: { groupId: group.id } })).toBe(2); // Alice + the winner
  });

  test("an expired link no longer works", async () => {
    const invite = await makeInvite(alice, group.id);
    await prisma.groupInvite.updateMany({
      where: { groupId: group.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    expect((await preview(invite.token)).status).toBe(410);
    expect((await accept(await signUp(), invite.token)).status).toBe(410);
  });

  test("turning links off stops every one of them, and a new link works again", async () => {
    const first = await makeInvite(alice, group.id);
    const second = await makeInvite(alice, group.id);

    const off = await request(app).delete(`/api/groups/${group.id}/invites`).set(alice.auth);
    expect(off.body).toEqual({ revoked: 2 });

    expect((await preview(first.token)).body.error).toMatch(/turned off/);
    expect((await preview(second.token)).status).toBe(410);

    const fresh = await makeInvite(alice, group.id);
    expect((await accept(await signUp(), fresh.token)).status).toBe(200);
  });

  test("a finalized group won't make links or take members through old ones", async () => {
    const invite = await makeInvite(alice, group.id);
    await request(app).patch(`/api/groups/${group.id}/finalize`).set(alice.auth).send({ finalized: true });

    expect((await request(app).post(`/api/groups/${group.id}/invites`).set(alice.auth).send()).status).toBe(400);
    expect((await accept(await signUp(), invite.token)).status).toBe(409);
  });

  test("an outsider can neither make nor turn off a group's links", async () => {
    const mallory = await signUp();
    expect((await request(app).post(`/api/groups/${group.id}/invites`).set(mallory.auth).send()).status).toBe(403);
    expect((await request(app).delete(`/api/groups/${group.id}/invites`).set(mallory.auth)).status).toBe(403);
  });

  describe("the demo stays out", () => {
    async function demoVisitor() {
      const res = await request(app).post("/api/auth/demo").send();
      const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("session=")).split(";")[0];
      const user = await prisma.user.findUnique({ where: { id: res.body.user.id } });
      const sandbox = await prisma.group.findFirst({ where: { createdBy: user.id } });
      return { ...user, auth: { Cookie: cookie }, sandbox };
    }

    test("a demo account can't make a link for its sandbox", async () => {
      const demo = await demoVisitor();
      const res = await request(app).post(`/api/groups/${demo.sandbox.id}/invites`).set(demo.auth).send();
      expect(res.status).toBe(403);
      expect(await prisma.groupInvite.count()).toBe(0);
    });

    test("a demo account can't join a real group through a link", async () => {
      const invite = await makeInvite(alice, group.id);
      const demo = await demoVisitor();

      const res = await accept(demo, invite.token);

      expect(res.status).toBe(403);
      expect(await prisma.groupMember.count({ where: { groupId: group.id, userId: demo.id } })).toBe(0);
    });
  });
});
