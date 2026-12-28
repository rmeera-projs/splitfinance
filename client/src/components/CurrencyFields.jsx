import { CURRENCIES, BASE_CURRENCY, convertToDollars, formatMoney, formatRate } from "../utils/currencies";
import { centsToInputValue, parseAmountToCents } from "../utils/money";

export function CurrencySelect({ value, onChange, className = "" }) {
  return (
    <select
      aria-label="Currency"
      title={CURRENCIES.find((c) => c.code === value)?.name}
      className={`border rounded bg-white ${className}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {CURRENCIES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.code}
        </option>
      ))}
    </select>
  );
}

function rateDay(date) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// What an amount in another currency comes to in Canadian dollars, which is what will
// be saved. `dollars` is null while the rate decides; typing a figure
// replaces it, because a card company's rate is never quite the market's.
//
// `rate` is { rateMicros, date }, with no date for the rate an expense was
// already saved with.
export function DollarAmount({ amount, currency, rate, loading, dollars, onDollarsChange }) {
  if (currency === BASE_CURRENCY) return null;
  if (loading) return <p className="text-sm text-gray-500">Getting today&apos;s rate…</p>;

  const cents = parseAmountToCents(amount);
  const converted = rate && cents ? convertToDollars(cents, rate.rateMicros) : null;

  if (rate && dollars === null) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
        <span aria-live="polite">
          {converted !== null && <span className="font-medium text-gray-900">{formatMoney(converted)} {BASE_CURRENCY}</span>}
          {" "}at 1 {currency} = {formatRate(rate.rateMicros)}{" "}
          {rate.date ? `(${rateDay(rate.date)})` : "(saved rate)"}
        </span>
        <button
          type="button"
          onClick={() => onDollarsChange(converted === null ? "" : centsToInputValue(converted))}
          className="text-emerald-700 hover:underline"
        >
          Change
        </button>
      </p>
    );
  }

  return (
    <div className="text-sm animate-rise">
      <label className="flex flex-wrap items-center gap-2 text-gray-600">
        <span>In Canadian dollars</span>
        <span className="text-gray-500">$</span>
        <input
          className="w-28 border rounded px-2 py-1 text-gray-900"
          inputMode="decimal"
          value={dollars ?? ""}
          onChange={(e) => onDollarsChange(e.target.value)}
        />
        {rate && (
          <button type="button" onClick={() => onDollarsChange(null)} className="text-emerald-700 hover:underline">
            Use the rate
          </button>
        )}
      </label>
      <p className="text-xs text-gray-500 mt-1">
        {rate
          ? "Use what your bank or card actually charged."
          : "Exchange rates aren't available right now. Enter what your bank or card charged."}
      </p>
    </div>
  );
}
