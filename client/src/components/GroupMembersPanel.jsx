import { useState } from "react";
import api from "../api/client";
import InviteLinkPanel from "./InviteLinkPanel";
import MemberChip from "./MemberChip";
import { useFriends } from "../hooks/useFriends";

// Who is in a group, and the three ways to bring someone in: by email or
// username, from your friends, or with an invite link.
export default function GroupMembersPanel({ group, currentUserId, onChanged }) {
  const [identifiers, setIdentifiers] = useState("");
  const [error, setError] = useState("");
  const friends = useFriends();

  // Friends who aren't in this group yet, offered as one-click adds.
  const memberIds = new Set(group.members.map((m) => m.user.id));
  const addableFriends = friends.friends.filter((f) => !memberIds.has(f.user.id));

  // Same comma/newline-separated pattern as creating a group (DashboardPage) -
  // only emails/usernames that already belong to a registered user get
  // added, and any that don't (or that are already members) are reported
  // back and skipped.
  async function handleAddMembers(e) {
    e.preventDefault();
    setError("");
    const memberIdentifiers = identifiers
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (memberIdentifiers.length === 0) return;

    try {
      const { data } = await api.post(`/groups/${group.id}/members`, { memberIdentifiers });
      setIdentifiers("");
      if (data.unmatchedIdentifiers?.length) {
        setError(`Added, but these don't match an account so weren't added: ${data.unmatchedIdentifiers.join(", ")}`);
      }
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add member");
    }
  }

  // A friend is added the same way as a typed username - the server's
  // addMembers checks membership and finalization exactly as it does there.
  async function handleAddFriend(friend) {
    setError("");
    try {
      await api.post(`/groups/${group.id}/members`, { memberIdentifiers: [friend.username] });
      onChanged();
    } catch (err) {
      setError(err.response?.data?.error || `Couldn't add ${friend.name}`);
    }
  }

  return (
    <div className="lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
      <section className="mb-8">
        <h2 className="font-semibold mb-2">In this group</h2>
        <ul className="flex flex-wrap gap-2">
          {group.members.map((m) => (
            <MemberChip
              key={m.user.id}
              member={m.user}
              isMe={m.user.id === currentUserId}
              // Not in a demo sandbox: it's deleted after 24 hours.
              friends={group.isDemo ? null : friends}
            />
          ))}
        </ul>
      </section>

      <section className="mb-8">
        <h2 className="font-semibold mb-2">Add people</h2>
        {group.isFinalized ? (
          <p className="text-sm text-gray-500">This group is finalized. Reopen it to add members.</p>
        ) : (
          <>
            <form onSubmit={handleAddMembers} className="bg-white border rounded-xl shadow-sm p-3">
              <label htmlFor="add-members" className="block text-sm font-medium">
                Add someone who has an account
              </label>
              <div className="flex gap-2 mt-2">
                <input
                  id="add-members"
                  className="flex-1 min-w-0 border rounded px-3 py-2 text-sm"
                  placeholder="Email or username"
                  value={identifiers}
                  onChange={(e) => setIdentifiers(e.target.value)}
                />
                <button className="text-sm bg-white border px-3 py-2 rounded hover:bg-gray-100">Add</button>
              </div>
              <p className="text-xs text-gray-500 mt-1">Separate several with commas.</p>

              {!group.isDemo && addableFriends.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs text-gray-500 mb-1">Add a friend</p>
                  <div className="flex flex-wrap gap-2">
                    {addableFriends.map(({ user: friend }) => (
                      <button
                        key={friend.id}
                        type="button"
                        onClick={() => handleAddFriend(friend)}
                        className="text-sm bg-white border border-dashed rounded-full px-3 py-1 hover:bg-gray-100"
                      >
                        + {friend.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
            </form>

            {/* Not offered in a demo sandbox: it's deleted after 24 hours,
                and the server refuses links for it anyway. */}
            {!group.isDemo && <InviteLinkPanel groupId={group.id} groupName={group.name} />}
          </>
        )}
      </section>
    </div>
  );
}
