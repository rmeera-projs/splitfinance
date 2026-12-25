import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import { BalanceTotals } from "../components/BalancesPanel";
import { useFriends } from "../hooks/useFriends";

// Home: where you stand overall, your groups, and making a new one. The
// per-person breakdown, spending and the assistant live on the Balances page
// (BalancesPage.jsx), so this page stays a quick glance and a way in.
export default function DashboardPage() {
  const { user } = useAuth();
  const [groups, setGroups] = useState(null);
  // null until loaded, and left null if the request fails - the totals then
  // simply don't render, rather than showing a misleading "all settled up".
  const [balances, setBalances] = useState(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [memberIdentifiers, setMemberIdentifiers] = useState("");
  // Friends picked with the chips under the form, by username - sent
  // alongside anything typed, so the server handles both the same way.
  const [pickedFriends, setPickedFriends] = useState([]);
  const { friends } = useFriends();
  const [error, setError] = useState("");

  useEffect(() => {
    fetchGroups();
    api
      .get("/users/me/balances")
      .then(({ data }) => setBalances(data))
      .catch(() => {});
  }, []);

  async function fetchGroups() {
    const { data } = await api.get("/groups");
    setGroups(data);
  }

  async function handleCreateGroup(e) {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setError("");

    // Comma or newline separated list of emails/usernames to invite. Only
    // ones that already belong to a registered user are added (see README).
    const typed = memberIdentifiers
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const identifiers = [...new Set([...typed, ...pickedFriends])];

    try {
      const { data } = await api.post("/groups", { name: newGroupName, memberIdentifiers: identifiers });
      setNewGroupName("");
      setMemberIdentifiers("");
      setPickedFriends([]);
      if (data.unmatchedIdentifiers?.length) {
        setError(
          `Group created, but these don't match an account so weren't added: ${data.unmatchedIdentifiers.join(", ")}`
        );
      }
      fetchGroups();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to create group");
    }
  }

  const settled = balances && balances.totalOwedToYou === 0 && balances.totalYouOwe === 0;

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-bold">Hi, {user?.name}</h1>

      {/* Who you owe is the thing you open a bill-splitting app to find out,
          so the totals lead - with the detail one click away. */}
      {balances && (
        <section aria-label="Your balance" className="space-y-2">
          <BalanceTotals balances={balances} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-gray-500">
              {settled ? "You're all settled up with everyone 🎉" : "Across all your groups"}
            </p>
            <Link to="/balances" className="font-medium text-emerald-700 hover:underline">
              See balances &amp; spending →
            </Link>
          </div>
        </section>
      )}

      <div className="lg:grid lg:grid-cols-3 lg:gap-8 lg:items-start space-y-8 lg:space-y-0">
        <section className="lg:col-span-2">
          <h2 className="font-semibold mb-3">Your groups</h2>
          {groups && groups.length === 0 && (
            <p className="text-gray-500 text-sm bg-white border border-dashed rounded-xl p-6 text-center">
              No groups yet — create one to start splitting.
            </p>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            {groups?.map((group) => (
              <Link
                key={group.id}
                to={`/groups/${group.id}`}
                className="block bg-white border rounded-xl p-4 hover:shadow-md hover:border-emerald-300 transition"
              >
                <p className="font-medium">
                  {group.name}
                  {group.isFinalized && (
                    <span className="ml-2 inline-block text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full align-middle">
                      Finalized
                    </span>
                  )}
                </p>
                <p className="text-sm text-gray-500">
                  {group.members.length} {group.members.length === 1 ? "member" : "members"}
                </p>
              </Link>
            ))}
          </div>
        </section>

        <section className="bg-white border rounded-xl p-4">
          <h2 className="font-semibold mb-3">New group</h2>
          <form onSubmit={handleCreateGroup} className="space-y-3">
            <input
              className="w-full border rounded px-3 py-2"
              placeholder="New group name"
              aria-label="Group name"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
            />
            <textarea
              rows={2}
              className="w-full border rounded px-3 py-2 text-sm"
              placeholder="Invite by email or username, comma separated (must already have an account)"
              aria-label="Invite by email or username"
              value={memberIdentifiers}
              onChange={(e) => setMemberIdentifiers(e.target.value)}
            />
            {friends.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">Add friends</p>
                <div className="flex flex-wrap gap-2">
                  {friends.map(({ user: friend }) => {
                    const picked = pickedFriends.includes(friend.username);
                    return (
                      <button
                        key={friend.id}
                        type="button"
                        aria-pressed={picked}
                        onClick={() =>
                          setPickedFriends((prev) =>
                            picked ? prev.filter((u) => u !== friend.username) : [...prev, friend.username]
                          )
                        }
                        className={`text-sm rounded-full px-3 py-1 border ${
                          picked ? "bg-emerald-600 border-emerald-600 text-white" : "bg-white hover:bg-gray-50"
                        }`}
                      >
                        {picked ? "✓ " : "+ "}
                        {friend.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className="w-full bg-emerald-600 text-white px-4 py-2 rounded font-medium hover:bg-emerald-700">
              Create
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
