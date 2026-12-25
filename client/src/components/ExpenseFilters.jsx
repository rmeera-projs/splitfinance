// The search box and filters for a group's expense list. The page owns the
// filter values, so closing this doesn't quietly drop them.
export default function ExpenseFilters({ filters, onChange, categories, members }) {
  const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value });
  const field = "border rounded px-2 py-1.5 w-full bg-white";
  const label = "block text-xs text-gray-600 space-y-1";

  return (
    <div
      id="expense-filters"
      role="search"
      className="animate-rise bg-white border rounded-xl shadow-sm p-3 mb-3 space-y-3 text-sm"
    >
      <input
        className={field}
        placeholder="Search expenses"
        aria-label="Search expenses"
        value={filters.text}
        onChange={set("text")}
        autoFocus
      />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className={label}>
          <span>Category</span>
          <select
            className={`${field} text-sm`}
            aria-label="Filter by category"
            value={filters.category}
            onChange={set("category")}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>Paid by</span>
          <select
            className={`${field} text-sm`}
            aria-label="Filter by payer"
            value={filters.payerId}
            onChange={set("payerId")}
          >
            <option value="">Anyone</option>
            {members.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>From</span>
          <input
            type="date"
            className={`${field} text-sm min-w-0`}
            aria-label="From date"
            value={filters.from}
            onChange={set("from")}
          />
        </label>
        <label className={label}>
          <span>To</span>
          <input
            type="date"
            className={`${field} text-sm min-w-0`}
            aria-label="To date"
            value={filters.to}
            onChange={set("to")}
          />
        </label>
      </div>
    </div>
  );
}
