// A person as a coloured circle with their initials. The colour comes from
// their id, so the same person is the same colour on every page.
//
// Decorative everywhere it's used - the name is always written next to it -
// so it's hidden from screen readers rather than read out as "JL".
const COLORS = [
  "bg-sky-100 text-sky-800",
  "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-800",
  "bg-rose-100 text-rose-800",
  "bg-teal-100 text-teal-800",
  "bg-orange-100 text-orange-800",
  "bg-indigo-100 text-indigo-800",
  "bg-lime-100 text-lime-800",
];

const SIZES = {
  xs: "w-5 h-5 text-[9px]",
  sm: "w-7 h-7 text-xs",
  md: "w-9 h-9 text-sm",
};

function initials(name = "") {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  // Array.from, not word[0]: that would cut an emoji in half.
  return picked.map((word) => Array.from(word)[0].toUpperCase()).join("");
}

export default function Avatar({ user, size = "sm", className = "" }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 rounded-full font-semibold select-none ${
        SIZES[size]
      } ${COLORS[(user?.id ?? 0) % COLORS.length]} ${className}`}
    >
      {initials(user?.name)}
    </span>
  );
}

// Overlapping avatars for a group, with "+3" once there are too many to show.
export function AvatarStack({ users, max = 4 }) {
  const shown = users.length > max ? users.slice(0, max - 1) : users;
  const hidden = users.length - shown.length;
  return (
    <span aria-hidden="true" className="flex -space-x-1">
      {shown.map((user) => (
        <Avatar key={user.id} user={user} className="ring-2 ring-white" />
      ))}
      {hidden > 0 && (
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold ring-2 ring-white">
          +{hidden}
        </span>
      )}
    </span>
  );
}
