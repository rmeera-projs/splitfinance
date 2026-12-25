import { useState } from "react";
import api from "../api/client";

// Makes a shareable "join this group" link and offers ways to send it.
//
// Sharing goes through what the device already has rather than any social
// network's SDK: on a phone, the Web Share API opens the system share sheet
// (WhatsApp, Messages, Instagram, Slack - whatever is installed); elsewhere
// it's copy-to-clipboard plus ordinary links that open each app with the
// message filled in. No API keys, no third-party script on the page, and
// nothing is sent anywhere until the person picks where to send it.
//
// The link can't be shown again later (the server keeps only a hash of it),
// so each "Create" makes a new one; "Turn off" stops all of them at once.
export default function InviteLinkPanel({ groupId, groupName }) {
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const message = `Join "${groupName}" on SplitFinance so we can split expenses:`;
  const fullMessage = invite ? `${message} ${invite.url}` : "";
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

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

  async function handleCopy() {
    setError("");
    try {
      await navigator.clipboard.writeText(invite.url);
      setNotice("Link copied");
    } catch {
      // No clipboard access (an older browser, or a page not served over
      // HTTPS): the link is in the box above, already selectable.
      setError("Couldn't copy automatically - select the link above and copy it.");
    }
  }

  async function handleShare() {
    try {
      await navigator.share({ title: `Join ${groupName} on SplitFinance`, text: message, url: invite.url });
    } catch (err) {
      // Closing the share sheet without picking anything is not an error.
      if (err?.name !== "AbortError") setError("Couldn't open sharing - copy the link instead.");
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

  const enc = encodeURIComponent;
  const destinations = invite
    ? [
        ["WhatsApp", `https://wa.me/?text=${enc(fullMessage)}`],
        // "?&body=" rather than "?body=": the form both iOS and Android
        // Messages accept.
        ["Messages", `sms:?&body=${enc(fullMessage)}`],
        ["Telegram", `https://t.me/share/url?url=${enc(invite.url)}&text=${enc(message)}`],
        ["Email", `mailto:?subject=${enc(`Join ${groupName} on SplitFinance`)}&body=${enc(fullMessage)}`],
      ]
    : [];

  return (
    <div className="mt-4 border rounded-lg bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Invite with a link</p>
        <button
          type="button"
          onClick={handleCreate}
          disabled={busy}
          className="text-sm border px-3 py-1.5 rounded hover:bg-gray-50 disabled:opacity-50"
        >
          {invite ? "New link" : "Create link"}
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-1">
        {"For friends who don't have an account yet. Anyone with the link can join and see this group's expenses, so share it only with the people you mean to."}
      </p>

      {invite && (
        <div className="mt-3 space-y-2">
          <input
            readOnly
            aria-label="Invite link"
            value={invite.url}
            onFocus={(e) => e.target.select()}
            className="w-full border rounded px-2 py-1.5 text-sm bg-gray-50"
          />
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <button
                type="button"
                onClick={handleShare}
                className="text-sm bg-emerald-600 text-white px-3 py-1.5 rounded hover:bg-emerald-700"
              >
                Share…
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="text-sm border px-3 py-1.5 rounded hover:bg-gray-50"
            >
              Copy link
            </button>
            {destinations.map(([label, href]) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm border px-3 py-1.5 rounded hover:bg-gray-50"
              >
                {label}
              </a>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            Works for 7 days, or until {invite.maxUses} people have joined with it.
          </p>
        </div>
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
