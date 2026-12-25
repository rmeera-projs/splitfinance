import { useState } from "react";
import Avatar from "./Avatar";
import { useDismiss } from "../hooks/useDismiss";

// One person in a group's member list. For anyone but yourself it opens a
// small menu with where you stand with them as friends, and the one action
// that makes sense from there. Every route still ends with the other person
// accepting: "Add friend" only sends a request.
export default function MemberChip({ member, isMe, friends }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useDismiss(open, () => setOpen(false));

  const label = (
    <>
      <Avatar user={member} size="xs" />
      <span>
        <span>{isMe ? "You" : member.name}</span>
        <span className="text-gray-500"> @{member.username}</span>
      </span>
    </>
  );
  const chip = "inline-flex items-center gap-2 text-sm bg-white border rounded-full pl-1.5 pr-3 py-1";

  // Yourself, or nowhere to take it (a demo account): a plain label.
  if (isMe || !friends?.enabled) return <li className={chip}>{label}</li>;

  const status = friends.statusFor(member.id);

  async function run(action) {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong - try again");
    } finally {
      setBusy(false);
    }
  }

  const action = "w-full text-left px-3 py-2 hover:bg-gray-50 disabled:opacity-50";

  return (
    <li className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`${chip} hover:bg-gray-50`}
      >
        {label}
        {status.state === "friends" && <span className="text-emerald-600" title="Friends"> ✓</span>}
      </button>

      {open && (
        <div className="absolute left-0 mt-1 w-56 bg-white border rounded-xl shadow-lg animate-pop py-1 text-sm z-10">
          <p className="px-3 py-2 text-gray-500 border-b">
            <span className="font-medium text-gray-900">{member.name}</span> @{member.username}
          </p>
          {status.state === "none" && (
            <button disabled={busy} onClick={() => run(() => friends.sendRequest(member.id))} className={action}>
              Add friend
            </button>
          )}
          {status.state === "outgoing" && (
            <>
              <p className="px-3 py-2 text-gray-500">Friend request sent</p>
              <button disabled={busy} onClick={() => run(() => friends.remove(status.friendshipId))} className={action}>
                Cancel request
              </button>
            </>
          )}
          {status.state === "incoming" && (
            <>
              <button
                disabled={busy}
                onClick={() => run(() => friends.accept(status.friendshipId))}
                className={`${action} text-emerald-700 font-medium`}
              >
                Accept friend request
              </button>
              <button disabled={busy} onClick={() => run(() => friends.remove(status.friendshipId))} className={action}>
                Decline
              </button>
            </>
          )}
          {status.state === "friends" && <p className="px-3 py-2 text-emerald-700">You&apos;re friends</p>}
          {error && <p className="px-3 py-2 text-red-600">{error}</p>}
        </div>
      )}
    </li>
  );
}
