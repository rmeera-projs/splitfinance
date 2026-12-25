import { useRef } from "react";

// A row of tabs, with the keyboard behaviour people expect of them: Tab
// reaches the row once, then the arrow keys (or Home/End) move along it.
// The panels stay with the page: give each one id={`panel-${id}`},
// role="tabpanel" and aria-labelledby={`tab-${id}`}.
export default function Tabs({ label, tabs, active, onChange }) {
  const buttons = useRef({});

  function handleKeyDown(e) {
    const index = tabs.findIndex((tab) => tab.id === active);
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onChange(tabs[next].id);
    buttons.current[tabs[next].id]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={handleKeyDown} className="flex gap-6 border-b mb-6">
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttons.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${
              selected
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300"
            }`}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className="ml-1.5 rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-600">{tab.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
