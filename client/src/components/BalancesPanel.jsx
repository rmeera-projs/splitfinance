import { Link } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import Avatar from "./Avatar";
import { BASE_CURRENCY } from "../utils/currencies";
import { formatCents } from "../utils/money";

// What the user owes, and is owed, per person across all their groups.
//
// Amounts arrive signed from the user's point of view (positive: they owe
// you; negative: you owe them), already netted across groups by the server
// (see balanceService.summarizeUserBalances). This component only presents
// them; it does no arithmetic of its own beyond taking an absolute value, so
// it can't disagree with the group pages.
//
// Each person keeps a per-group breakdown with links, because settling still
// happens one group at a time - the net figure says where you stand, the
// breakdown says where to go to clear it.

function describe(amount) {
  if (amount > 0) return { text: `owes you $${formatCents(amount)}`, tone: "text-emerald-700" };
  if (amount < 0) return { text: `you owe $${formatCents(-amount)}`, tone: "text-red-700" };
  return { text: "even", tone: "text-gray-500" };
}

// The two headline figures, on their own: the home page shows just these,
// the Balances page shows them above the per-person breakdown.
// A zero is grey: a red "$0.00" reads as a problem when it's the opposite.
function Total({ label, amount, tone, tint, icon: Icon }) {
  return (
    <div className="flex items-center justify-between gap-2 bg-white border rounded-xl shadow-sm p-4 animate-rise">
      <div className="min-w-0">
        <p className="text-sm text-gray-500">{label}</p>
        <p className={`text-2xl font-semibold tabular-nums ${amount === 0 ? "text-gray-400" : tone}`}>
          ${formatCents(amount)}{" "}
          <span className="text-xs font-normal text-gray-500">{BASE_CURRENCY}</span>
        </p>
      </div>
      <span
        aria-hidden="true"
        className={`hidden sm:flex p-2 rounded-full ${amount === 0 ? "bg-gray-100 text-gray-400" : tint}`}
      >
        <Icon size={20} />
      </span>
    </div>
  );
}

export function BalanceTotals({ balances }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Total
        label="You're owed"
        amount={balances.totalOwedToYou}
        tone="text-emerald-700"
        tint="bg-emerald-100 text-emerald-700"
        icon={ArrowDownLeft}
      />
      <Total
        label="You owe"
        amount={balances.totalYouOwe}
        tone="text-red-700"
        tint="bg-red-100 text-red-700"
        icon={ArrowUpRight}
      />
    </div>
  );
}

export default function BalancesPanel({ balances }) {
  if (!balances) return null;

  const { people } = balances;

  if (people.length === 0) {
    return <p className="text-sm text-gray-500">{"You're all settled up with everyone 🎉"}</p>;
  }

  return (
    <div className="space-y-3">
      <BalanceTotals balances={balances} />

      <ul className="space-y-2">
        {people.map((person) => {
          const net = describe(person.net);
          return (
            <li key={person.user.id} className="flex gap-3 bg-white border rounded-xl shadow-sm p-3 animate-rise">
              <Avatar user={person.user} size="md" />
              <div className="min-w-0">
              <p className="text-sm">
                <span className="font-medium">{person.user.name}</span>{" "}
                <span className={net.tone}>
                  {person.net === 0 ? "— you're even overall" : `— ${net.text}`}
                </span>
              </p>

              {/* A single group needs no breakdown: the line above already
                  says everything, and repeating it is just noise. */}
              {(person.groups.length > 1 || person.net === 0) && (
                <ul className="mt-1 space-y-0.5">
                  {person.groups.map((group) => {
                    const g = describe(group.amount);
                    return (
                      <li key={group.id} className="text-xs text-gray-600">
                        in{" "}
                        <Link to={`/groups/${group.id}`} className="text-emerald-600 hover:underline">
                          {group.name}
                        </Link>
                        : <span className={g.tone}>{g.text}</span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {person.groups.length === 1 && person.net !== 0 && (
                <p className="mt-1 text-xs text-gray-600">
                  in{" "}
                  <Link to={`/groups/${person.groups[0].id}`} className="text-emerald-600 hover:underline">
                    {person.groups[0].name}
                  </Link>
                </p>
              )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
