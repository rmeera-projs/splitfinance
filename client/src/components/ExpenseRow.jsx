import { useState } from "react";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import CategoryIcon from "./CategoryIcon";
import { useDismiss } from "../hooks/useDismiss";
import { formatMoney } from "../utils/currencies";

// The viewer's own calendar day, the same day the date filters use.
function shortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// One expense in a group's activity list. What you can do to it sits behind
// the "..." button: anyone in the group can fix the category, but only the
// payer can edit or delete it (`canEdit`).
export default function ExpenseRow({ expense, isMine, canEdit, categories, onEdit, onDelete, onCategoryChange, index = 0 }) {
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
      className={`relative flex items-center gap-3 bg-white border rounded-xl shadow-sm p-3 animate-rise transition-shadow hover:shadow-md ${
        open ? "z-10" : ""
      }`}
    >
      <CategoryIcon category={expense.category} />
      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">{expense.description}</p>
        <p className="text-xs text-gray-500">
          <span>{isMine ? "You" : expense.payer.name} paid</span>
          {date && <span> · {date}</span>}
          {expense.category && (
            <>
              {" · "}
              <span>{expense.category}</span>
            </>
          )}
        </p>
      </div>
      <div className="text-right tabular-nums shrink-0">
        <p className="font-semibold">{formatMoney(expense.amount)}</p>
        {expense.originalCurrency && (
          <p className="text-xs text-gray-500">{formatMoney(expense.originalAmount, expense.originalCurrency)}</p>
        )}
      </div>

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
    </li>
  );
}
