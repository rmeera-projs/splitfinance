import { useState } from "react";

// The ways to send someone a link: the phone's share sheet where there is
// one, copy-to-clipboard, and ordinary links that open WhatsApp, Messages,
// Telegram or email with the message filled in. Shared by group invites
// (InviteLinkPanel) and friend links (FriendLinkPanel).
//
// Deliberately no social network's SDK: the Web Share API reaches every
// messaging app the person has installed, and the fallbacks are plain URLs,
// so there are no API keys, no third-party script on the page, and nothing
// is sent anywhere until the person picks where to send it.
export default function ShareLinkActions({ url, title, message, maxUses, label = "Link to share" }) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fullMessage = `${message} ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function handleCopy() {
    setError("");
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied");
    } catch {
      // No clipboard access (an older browser, or a page not served over
      // HTTPS): the link is in the box above, already selectable.
      setError("Couldn't copy automatically - select the link above and copy it.");
    }
  }

  async function handleShare() {
    try {
      await navigator.share({ title, text: message, url });
    } catch (err) {
      // Closing the share sheet without picking anything is not an error.
      if (err?.name !== "AbortError") setError("Couldn't open sharing - copy the link instead.");
    }
  }

  const enc = encodeURIComponent;
  const destinations = [
    ["WhatsApp", `https://wa.me/?text=${enc(fullMessage)}`],
    // "?&body=" rather than "?body=": the form both iOS and Android Messages
    // accept.
    ["Messages", `sms:?&body=${enc(fullMessage)}`],
    ["Telegram", `https://t.me/share/url?url=${enc(url)}&text=${enc(message)}`],
    ["Email", `mailto:?subject=${enc(title)}&body=${enc(fullMessage)}`],
  ];

  return (
    <div className="mt-3 space-y-2">
      <input
        readOnly
        aria-label={label}
        value={url}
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
        <button type="button" onClick={handleCopy} className="text-sm bg-white border px-3 py-1.5 rounded hover:bg-gray-100">
          Copy link
        </button>
        {destinations.map(([label, href]) => (
          <a
            key={label}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm bg-white border px-3 py-1.5 rounded hover:bg-gray-100"
          >
            {label}
          </a>
        ))}
      </div>
      <p className="text-xs text-gray-500">
        {maxUses ? `Works for 7 days, or until ${maxUses} people have joined with it.` : "Works for 7 days."}
      </p>
      {notice && <p className="text-sm text-emerald-700">{notice}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
