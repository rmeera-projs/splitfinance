import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useFriends } from "../hooks/useFriends";
import Avatar from "../components/Avatar";
import FriendLinkPanel from "../components/FriendLinkPanel";

function Person({ user, children }) {
  return (
    <li className="animate-rise flex items-center justify-between gap-3 bg-white border rounded-xl shadow-sm px-3 py-2">
      <span className="flex items-center gap-3 min-w-0">
        <Avatar user={user} size="md" />
        <span className="min-w-0">
          <span className="font-medium">{user.name}</span>
          <span className="text-sm text-gray-500"> @{user.username}</span>
        </span>
      </span>
      <span className="flex gap-2 shrink-0">{children}</span>
    </li>
  );
}

// Friends are contacts for adding people to groups in one click (see
// friendController.js). Requests waiting on you come first, since they're
// the only thing on this page that needs doing.
export default function FriendsPage() {
  const { user } = useAuth();
  const { friends, incoming, outgoing, loaded, accept, remove } = useFriends();
  const [error, setError] = useState("");

  async function run(action) {
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong - try again");
    }
  }

  if (user?.isDemo) {
    return (
      <div className="animate-rise max-w-2xl mx-auto p-6">
        <h1 className="text-2xl font-bold mb-2">Friends</h1>
        <p className="text-gray-600">
          Demo accounts can&apos;t add friends. Sign up for a free account to add the people you split with.
        </p>
      </div>
    );
  }

  const button = "text-sm bg-white border px-3 py-1 rounded hover:bg-gray-100";

  return (
    <div className="animate-rise max-w-2xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-bold">Friends</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {incoming.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Friend requests</h2>
          <ul className="space-y-2">
            {incoming.map(({ friendshipId, user: person }) => (
              <Person key={friendshipId} user={person}>
                <button
                  onClick={() => run(() => accept(friendshipId))}
                  className="text-sm bg-emerald-600 text-white px-3 py-1 rounded hover:bg-emerald-700"
                >
                  Accept
                </button>
                <button onClick={() => run(() => remove(friendshipId))} className={button}>
                  Decline
                </button>
              </Person>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="font-semibold mb-2">Your friends</h2>
        {loaded && friends.length === 0 && (
          <p className="text-sm text-gray-500">
            No friends yet. Tap someone&apos;s name in a group you share, or send them your friend link below.
          </p>
        )}
        <ul className="space-y-2">
          {friends.map(({ friendshipId, user: person }) => (
            <Person key={friendshipId} user={person}>
              <button
                onClick={() =>
                  window.confirm(`Remove ${person.name} from your friends? You'll stay in any groups you share.`) &&
                  run(() => remove(friendshipId))
                }
                className={button}
              >
                Remove
              </button>
            </Person>
          ))}
        </ul>
      </section>

      {outgoing.length > 0 && (
        <section>
          <h2 className="font-semibold mb-2">Waiting for them to accept</h2>
          <ul className="space-y-2">
            {outgoing.map(({ friendshipId, user: person }) => (
              <Person key={friendshipId} user={person}>
                <button onClick={() => run(() => remove(friendshipId))} className={button}>
                  Cancel request
                </button>
              </Person>
            ))}
          </ul>
        </section>
      )}

      <FriendLinkPanel />
    </div>
  );
}
