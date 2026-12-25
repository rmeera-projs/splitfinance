import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

// Where a friend link lands: /friend/<token>. Outside ProtectedRoute (see
// App.jsx), like the group invite page, because whoever opens it may not
// have an account yet. Sending the request is a click, and it is only a
// request - the link's owner still accepts it.
export default function FriendLinkPage() {
  const { token } = useParams();
  const { user, loading: authLoading } = useAuth();

  const [owner, setOwner] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .post("/friends/links/preview", { token })
      .then(({ data }) => !cancelled && setOwner(data))
      .catch((err) => !cancelled && setError(err.response?.data?.error || "Couldn't load this friend link"));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSend() {
    setError("");
    setSending(true);
    try {
      const { data } = await api.post("/friends/links/request", { token }, { skipAuthRedirect: true });
      setResult(data.status);
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't send the request");
    } finally {
      setSending(false);
    }
  }

  const back = encodeURIComponent(`/friend/${token}`);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white p-8 rounded-xl shadow animate-rise text-center">
        <p className="text-sm font-semibold text-emerald-700 mb-4">SplitFinance</p>

        {!owner && !error && <p className="text-gray-500">Loading…</p>}

        {owner && (
          <>
            <h1 className="text-xl font-bold mb-1">Add {owner.name} as a friend</h1>
            <p className="text-gray-500 mb-6">@{owner.username}</p>
          </>
        )}

        {error && <p className="text-red-600 text-sm mb-4">{error}</p>}

        {result === "requested" && (
          <p className="text-gray-700 mb-4">
            Request sent. You&apos;ll be friends once {owner.name} accepts.
          </p>
        )}
        {result === "friends" && <p className="text-gray-700 mb-4">You and {owner.name} are friends.</p>}

        {owner && !result && !authLoading && user && (
          <button
            onClick={handleSend}
            disabled={sending}
            className="w-full bg-emerald-600 text-white rounded py-2 font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send friend request"}
          </button>
        )}

        {owner && !authLoading && !user && (
          <div className="space-y-2">
            <Link
              to={`/signup?next=${back}`}
              className="block w-full bg-emerald-600 text-white rounded py-2 font-medium hover:bg-emerald-700"
            >
              Sign up to add {owner.name}
            </Link>
            <Link to={`/login?next=${back}`} className="block w-full border rounded py-2 font-medium hover:bg-gray-50">
              I already have an account
            </Link>
          </div>
        )}

        {(result || (error && !owner)) && (
          <Link to="/" className="text-sm text-emerald-600 font-medium">
            Go to SplitFinance
          </Link>
        )}
      </div>
    </div>
  );
}
