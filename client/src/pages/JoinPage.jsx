import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

// Where an invite link lands: /join/<token>. Outside ProtectedRoute (see
// App.jsx), because the person opening it usually has no account yet.
//
// Joining is always a click, never automatic, even straight after signing
// up through the link: someone should see which group they're joining, and
// who asked them, before their name appears in it.
export default function JoinPage() {
  const { token } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .post("/invites/preview", { token })
      .then(({ data }) => !cancelled && setInvite(data))
      .catch((err) => !cancelled && setError(err.response?.data?.error || "Couldn't load this invite"));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleJoin() {
    setError("");
    setJoining(true);
    try {
      // skipAuthRedirect: a 401 here means the session ended while the page
      // was open. Bouncing to /login would lose the invite; showing the
      // log-in choice below keeps it.
      const { data } = await api.post("/invites/accept", { token }, { skipAuthRedirect: true });
      navigate(`/groups/${data.groupId}`);
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't join this group");
      setJoining(false);
    }
  }

  const back = encodeURIComponent(`/join/${token}`);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white p-8 rounded-xl shadow animate-rise text-center">
        <p className="text-sm font-semibold text-emerald-700 mb-4">SplitFinance</p>

        {!invite && !error && <p className="text-gray-500">Loading your invite…</p>}

        {invite && (
          <>
            <h1 className="text-xl font-bold mb-1">Join {invite.groupName}</h1>
            <p className="text-gray-600 mb-6">
              {invite.invitedBy} invited you to split expenses with{" "}
              {invite.memberCount === 1 ? "them" : `${invite.memberCount} people`}.
            </p>
          </>
        )}

        {error && <p className="text-red-600 text-sm mb-4">{error}</p>}

        {invite && !authLoading && user && (
          <button
            onClick={handleJoin}
            disabled={joining}
            className="w-full bg-emerald-600 text-white rounded py-2 font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            {joining ? "Joining…" : `Join as ${user.name}`}
          </button>
        )}

        {invite && !authLoading && !user && (
          <div className="space-y-2">
            <Link
              to={`/signup?next=${back}`}
              className="block w-full bg-emerald-600 text-white rounded py-2 font-medium hover:bg-emerald-700"
            >
              Sign up to join
            </Link>
            <Link
              to={`/login?next=${back}`}
              className="block w-full border rounded py-2 font-medium hover:bg-gray-50"
            >
              I already have an account
            </Link>
          </div>
        )}

        {error && !invite && (
          <Link to="/" className="text-sm text-emerald-600 font-medium">
            Go to SplitFinance
          </Link>
        )}
      </div>
    </div>
  );
}
