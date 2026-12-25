import { useState } from "react";
import api from "../api/client";
import ShareLinkActions from "./ShareLinkActions";

// Makes a shareable "join this group" link; ShareLinkActions offers the ways
// to send it.
//
// The link can't be shown again later (the server keeps only a hash of it),
// so each "Create" makes a new one; "Turn off" stops all of them at once.
export default function InviteLinkPanel({ groupId, groupName }) {
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleCreate() {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const { data } = await api.post(`/groups/${groupId}/invites`);
      setInvite(data);
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't create an invite link");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    if (!window.confirm("Turn off every invite link for this group? Anyone who already joined stays in.")) return;
    setError("");
    setBusy(true);
    try {
      await api.delete(`/groups/${groupId}/invites`);
      setInvite(null);
      setNotice("All invite links for this group are turned off.");
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't turn the links off");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 bg-white border rounded-xl shadow-sm p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Invite with a link</p>
        <button
          type="button"
          onClick={handleCreate}
          disabled={busy}
          className="text-sm bg-white border px-3 py-1.5 rounded hover:bg-gray-100 disabled:opacity-50"
        >
          {invite ? "New link" : "Create link"}
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-1">
        {"For friends who don't have an account yet. Anyone with the link can join and see this group's expenses, so share it only with the people you mean to."}
      </p>

      {invite && (
        <ShareLinkActions
          url={invite.url}
          label="Invite link"
          title={`Join ${groupName} on SplitFinance`}
          message={`Join "${groupName}" on SplitFinance so we can split expenses:`}
          maxUses={invite.maxUses}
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
        Turn off all invite links
      </button>
    </div>
  );
}
