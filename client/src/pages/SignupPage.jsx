import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { safeNextPath, nextQuery } from "../utils/safeNext";

const INVITE_HINT = "Create a free account to accept your invite.";
const FRIEND_HINT = "Create a free account to send your friend request.";

export default function SignupPage() {
  const { signup, demoLogin } = useAuth();
  const navigate = useNavigate();
  // Where to go afterwards - an invite link sends people here with
  // ?next=/join/..., and only a path on this site is ever followed (see
  // utils/safeNext.js for why).
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  // Arriving from a group invite or a friend link. The demo is hidden
  // then: a demo account can use neither.
  const fromFriendLink = next.startsWith("/friend/");
  const fromInvite = next.startsWith("/join/") || fromFriendLink;
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await signup(name, username, email, password);
      navigate(next);
    } catch (err) {
      setError(err.response?.data?.error || "Signup failed");
    }
  }

  // Skips the form entirely - the server creates a fresh, already-seeded
  // sandbox account and logs it in on the spot (see AuthContext.demoLogin).
  async function handleDemo() {
    setError("");
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate("/");
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't start the demo - try again in a moment");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-full max-w-sm bg-white p-8 rounded-xl shadow animate-rise">
        <h1 className="text-2xl font-bold mb-6 text-center">Create your account</h1>
        {fromInvite && (
          <p className="text-sm text-center text-gray-600 -mt-3 mb-5">
            {fromFriendLink ? FRIEND_HINT : INVITE_HINT}
          </p>
        )}
        <div className="space-y-4">
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Username (letters, numbers, underscores)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input
            className="w-full border rounded px-3 py-2"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="w-full border rounded px-3 py-2"
            type="password"
            placeholder="Password (min 8 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-red-600 text-sm">{error}</p>}
          <button
            onClick={handleSubmit}
            className="w-full bg-emerald-600 text-white rounded py-2 font-medium hover:bg-emerald-700"
          >
            Sign up
          </button>
        </div>
        {!fromInvite && (
          <>
            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-xs text-gray-400 uppercase">or</span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>
            <button
              onClick={handleDemo}
              disabled={demoLoading}
              className="w-full border border-emerald-600 text-emerald-700 rounded py-2 font-medium hover:bg-emerald-50 disabled:opacity-50"
            >
              {demoLoading ? "Setting up your demo…" : "Try the demo - no signup required"}
            </button>
          </>
        )}
        <p className="text-sm text-center mt-4">
          Already have an account?{" "}
          <Link to={`/login${nextQuery(next)}`} className="text-emerald-600 font-medium">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
