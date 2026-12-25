import { useState } from "react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import ShareLinkActions from "./ShareLinkActions";

// Your personal "add me as a friend" link, for people you don't share a
// group with yet. Opening it only sends you a request: you still accept
// each one, so a link that ends up somewhere unexpected can't add anyone.
export default function FriendLinkPanel() {
  const { user } = useAuth();
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleCreate() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const { data } = await api.post("/friends/links");
      setLink(data);
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't create a friend link");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    if (!window.confirm("Turn off every friend link you've shared? Friends you already have stay.")) return;
    setError("");
    setBusy(true);
    try {
      await api.delete("/friends/links");
      setLink(null);
      setNotice("Your friend links are turned off.");
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't turn the links off");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white border rounded-xl shadow-sm p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Your friend link</h2>
        <button
          type="button"
          onClick={handleCreate}
          disabled={busy}
          className="text-sm bg-white border px-3 py-1.5 rounded hover:bg-gray-100 disabled:opacity-50"
        >
          {link ? "New link" : "Create link"}
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-1">
        Send this to someone you want to add. Opening it sends you a friend request, which you accept here.
      </p>

      {link && (
        <ShareLinkActions
          url={link.url}
          label="Friend link"
          title="Add me on SplitFinance"
          message={`Add me as a friend on SplitFinance (I'm ${user?.name}):`}
        />
      )}

      {notice && <p className="text-sm text-emerald-700 mt-2">{notice}</p>}
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}

      <button
        type="button"
        onClick={handleRevoke}
        disabled={busy}
        className="text-xs text-gray-500 underline mt-2 hover:text-gray-700 disabled:opacity-50"
      >
        Turn off my friend links
      </button>
    </div>
  );
}
