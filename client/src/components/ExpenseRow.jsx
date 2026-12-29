import { useId, useState } from "react";
import { ChevronDown, Ellipsis, Pencil, Trash2 } from "lucide-react";
import Avatar from "./Avatar";
import CategoryIcon from "./CategoryIcon";
import { useDismiss } from "../hooks/useDismiss";
import { formatMoney } from "../utils/currencies";

// The viewer's own calendar day, the same day the date filters use.
function shortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Who an expense was split between, and each person's share. Shares are what
// balances count (Canadian dollars), whatever currency it was paid in.
function Shares({ expense, members, currentUserId }) {
  const shares = expense.splits.filter((s) => s.amountOwed > 0);
  return (
    <>
      <p className="text-xs text-gray-500 mb-2">
        Split between {shares.length} {shares.length === 1 ? "person" : "people"}
      </p>
      <ul aria-label={`How ${expense.description} is split`} className="space-y-1.5 text-sm">
        {shares.map((share) => {
          const person = members.find((m) => m.id === share.userId);
          return (
            <li key={share.userId} className="flex items-center gap-2">
              <Avatar user={person ?? { id: share.userId, name: "?" }} size="xs" />
              <span className="min-w-0 break-words">
                {share.userId === currentUserId ? "You" : person?.name ?? "Former member"}
              </span>
              {share.userId === expense.payer.id && <span className="text-xs text-gray-500">paid</span>}
              <span className="ml-auto font-medium tabular-nums">{formatMoney(share.amountOwed)}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// One expense in a group's activity list. Clicking it shows how it's split. What you can do to it sits behind
// the "..." button: anyone in the group can fix the category, but only the
// payer can edit or delete it (`canEdit`).
export default function ExpenseRow({
  expense,
  members,
  currentUserId,
  isMine,
  canEdit,
  categories,
  onEdit,
  onDelete,
  onCategoryChange,
  index = 0,
}) {
  const [expanded, setExpanded] = useState(false);
  const sharesId = useId();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  const date = shortDate(expense.date);
  const canCategorize = Boolean(expense.category) && categories.length > 0;
  const choose = (action) => {
    setOpen(false);
    action();
  };

  return (
    <li
      // Rows arrive one after another, capped so a long list isn't slow.
      style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
      // Raised while its menu is open, which would otherwise sit under the
      // rows after it.
      className={`relative bg-white border rounded-xl shadow-sm animate-rise transition-shadow hover:shadow-md ${
        open ? "z-10" : ""
      }`}
    >
      <div className="flex items-center gap-1 pr-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={sharesId}
          title={expanded ? "Hide the split" : "See how it's split"}
          className="flex flex-1 min-w-0 items-center gap-3 p-3 pr-1 text-left rounded-xl"
        >
          <CategoryIcon category={expense.category} />
          <span className="min-w-0 flex-1">
            <span className="block font-medium break-words">{expense.description}</span>
            <span className="block text-xs text-gray-500">
              <span>{isMine ? "You" : expense.payer.name} paid</span>
              {date && <span> · {date}</span>}
              {expense.category && (
                <>
                  {" · "}
                  <span>{expense.category}</span>
                </>
              )}
            </span>
          </span>
          <span className="text-right tabular-nums shrink-0">
            <span className="block font-semibold">{formatMoney(expense.amount)}</span>
            {expense.originalCurrency && (
              <span className="block text-xs text-gray-500">{formatMoney(expense.originalAmount, expense.originalCurrency)}</span>
            )}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`shrink-0 text-gray-400 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>

        {(canCategorize || canEdit) && (
          <div className="relative shrink-0" ref={ref}>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={`Options for ${expense.description}`}
              className="flex p-1.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100"
            >
              <Ellipsis size={18} aria-hidden="true" />
            </button>

            {open && (
              <div className="absolute right-0 mt-1 w-52 bg-white border rounded-xl shadow-lg py-1 text-sm origin-top-right animate-pop">
                {canCategorize && (
                  <label className="block px-3 py-2">
                    <span className="block text-xs text-gray-500 mb-1">Category</span>
                    <select
                      value={expense.category}
                      onChange={(e) => choose(() => onCategoryChange(e.target.value))}
                      title="Change category"
                      className="w-full border rounded px-2 py-1 bg-white"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => choose(onEdit)}
                      className="flex items-center gap-2 w-full text-left px-3 py-2 hover:bg-gray-50"
                    >
                      <Pencil size={14} aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => choose(onDelete)}
                      className="flex items-center gap-2 w-full text-left px-3 py-2 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      Delete
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div id={sharesId} hidden={!expanded} className="border-t px-3 py-3 animate-rise">
        {expanded && <Shares expense={expense} members={members} currentUserId={currentUserId} />}
      </div>
    </li>
  );
}
