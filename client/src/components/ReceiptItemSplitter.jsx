import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { currencySymbol, formatMoney } from "../utils/currencies";
import { centsToInputValue, parseAmountToCents } from "../utils/money";
import { computeReceiptSplit } from "../utils/receiptSplit";

// Lets the person adding an expense say who had which item on a scanned
// receipt, and shows what that makes each person owe. It only presents and
// collects: all the arithmetic is receiptSplit.js, which guarantees the
// per-person amounts add up to the receipt total exactly.
//
// Scans get things wrong, so every line can be corrected, removed or added.
// `total` is the add-expense form's own Amount field (what was typed, not
// cents) rather than a copy, so the two can never disagree.
//
// Every item starts assigned to everyone, because "shared" is right more often
// than any guess, and the person then unticks who didn't have it. Applying the
// split hands the amounts back to the add-expense form as an exact split - the
// person still reviews it there and presses Add expense themselves. `onEdit`
// says the items were touched, so the form can object to being submitted
// without them.
export default function ReceiptItemSplitter({
  receipt,
  title,
  total,
  onTotalChange,
  members,
  currentUserId,
  currency,
  onEdit,
  onApply,
  onCancel,
}) {
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const [items, setItems] = useState(() =>
    receipt.items.map((item, id) => ({
      id,
      description: item.description,
      price: centsToInputValue(item.amount),
      people: memberIds,
      // Explains a price that doesn't match the paper, until it's edited.
      discount: item.discount,
    }))
  );
  const nextId = useRef(receipt.items.length);

  const totalCents = parseAmountToCents(total);
  const badTotal = !totalCents;
  const badPrices = items.some((item) => parseAmountToCents(item.price) === null);
  const result = useMemo(
    () =>
      computeReceiptSplit(
        items.map((item) => ({ amount: parseAmountToCents(item.price) ?? 0 })),
        items.map((item) => item.people),
        memberIds,
        totalCents ?? 0
      ),
    [items, memberIds, totalCents]
  );

  const symbol = currencySymbol(currency).trim();
  const labelFor = (m) => (m.id === currentUserId ? "You" : m.name);

  function changeItems(update) {
    setItems(update);
    onEdit();
  }

  function changeItem(id, changes) {
    changeItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...changes } : item)));
  }

  function toggle(item, memberId) {
    const people = item.people.includes(memberId)
      ? item.people.filter((id) => id !== memberId)
      : [...item.people, memberId];
    changeItem(item.id, { people });
  }

  function addItem() {
    const id = nextId.current++;
    changeItems((prev) => [...prev, { id, description: "", price: "", people: memberIds, isNew: true }]);
  }

  const problem =
    (badTotal && "Enter the receipt total, like 12.34.") ||
    (badPrices && "Enter a price for every item, like 12.34.") ||
    (result.unassigned.length > 0 &&
      `${result.unassigned.length === 1 ? "One item isn't" : `${result.unassigned.length} items aren't`} assigned to anyone yet.`);

  return (
    <div
      className="bg-white border border-emerald-200 rounded-xl p-3 animate-rise space-y-3"
      data-testid="receipt-splitter"
      // This sits inside the add-expense form, which Enter would submit.
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target.tagName === "INPUT") e.preventDefault();
      }}
    >
      <div className="flex justify-between items-start gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">Split {title || "this receipt"} by item</p>
          <p className="text-xs text-gray-500">
            Fix anything the scan got wrong, then untick anyone who didn&apos;t have an item. Shared items split evenly.
          </p>
        </div>
        <button type="button" onClick={onCancel} className="text-sm text-gray-500 hover:underline">
          Cancel
        </button>
      </div>

      <ul className="space-y-3">
        {items.map((item, i) => {
          const name = item.description.trim() || `Item ${i + 1}`;
          return (
            <li key={item.id} className="text-sm">
              <div className="flex items-center gap-1.5">
                <input
                  className="flex-1 min-w-0 border rounded px-2 py-1"
                  aria-label={`Item ${i + 1} name`}
                  placeholder="Item"
                  maxLength={100}
                  autoFocus={item.isNew}
                  value={item.description}
                  onChange={(e) => changeItem(item.id, { description: e.target.value })}
                />
                <span className="text-gray-500">{symbol}</span>
                <input
                  className="w-20 border rounded px-2 py-1 text-right tabular-nums"
                  aria-label={`Item ${i + 1} price`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={item.price}
                  onChange={(e) => changeItem(item.id, { price: e.target.value, discount: null })}
                />
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={() => changeItems((prev) => prev.filter((other) => other.id !== item.id))}
                  className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-gray-100"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              {item.discount > 0 && (
                <p className="text-xs text-gray-500 mt-0.5">After {formatMoney(item.discount, currency)} off</p>
              )}
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1">
                {members.map((m) => (
                  <label key={m.id} className="flex items-center gap-1 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      aria-label={`${name} - ${labelFor(m)}`}
                      checked={item.people.includes(m.id)}
                      onChange={() => toggle(item, m.id)}
                    />
                    {labelFor(m)}
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={addItem} className="text-sm text-emerald-700 hover:underline">
        + Add an item
      </button>

      <div className="border-t pt-2 space-y-1 text-sm">
        <div className="flex justify-between text-gray-600">
          <span>Items</span>
          <span>{formatMoney(result.itemsCents, currency)}</span>
        </div>
        {!badTotal && result.extrasCents !== 0 && (
          <div className="flex justify-between text-gray-600">
            <span>{result.extrasCents > 0 ? "Tax, tip & other" : "Discounts & adjustments"}</span>
            <span>
              {result.extrasCents < 0 ? "-" : ""}
              {formatMoney(Math.abs(result.extrasCents), currency)}
            </span>
          </div>
        )}
        <label className="flex items-center justify-between gap-1.5 font-medium">
          <span className="mr-auto">Receipt total</span>
          <span className="font-normal text-gray-500">{symbol}</span>
          <input
            className="w-24 border rounded px-2 py-1 text-right tabular-nums"
            inputMode="decimal"
            value={total}
            onChange={(e) => onTotalChange(e.target.value)}
          />
        </label>
        {!badTotal && result.extrasCents !== 0 && (
          <p className="text-xs text-gray-500">
            The difference is spread in proportion to what each person ordered, not evenly.
          </p>
        )}
      </div>

      <ul className="space-y-0.5 text-sm" aria-label="Each person owes">
        {members.map((m) => (
          <li key={m.id} className="flex justify-between">
            <span>{labelFor(m)}</span>
            <span className="font-medium">{formatMoney(result.shares[m.id], currency)}</span>
          </li>
        ))}
      </ul>

      {problem && <p className="text-sm text-red-600">{problem}</p>}

      <button
        type="button"
        disabled={Boolean(problem)}
        onClick={() => onApply(result.shares)}
        className="bg-emerald-600 text-white px-3 py-1.5 rounded text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
      >
        Use this split
      </button>
    </div>
  );
}
