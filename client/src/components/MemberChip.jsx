import { useEffect, useRef, useState } from "react";

// One person in a group's member list. For anyone but yourself it opens a
// small menu with where you stand with them as friends, and the one action
// that makes sense from there. Every route still ends with the other person
// accepting: "Add friend" only sends a request.
export default function MemberChip({ member, isMe, friends }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const label = (
    <>
      <span>{isMe ? "You" : member.name}</span>
      <span className="text-gray-400"> @{member.username}</span>
    </>
  );
  const chip = "text-sm bg-white border rounded-full px-3 py-1";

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
        <div className="absolute left-0 mt-1 w-56 bg-white border rounded shadow-lg py-1 text-sm z-10">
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
