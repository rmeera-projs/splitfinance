import { useEffect, useState } from "react";
import api from "../api/client";
import InsightsPanel from "../components/InsightsPanel";
import BalancesPanel from "../components/BalancesPanel";
import AssistantChat from "../components/AssistantChat";

// Everything across all your groups: who owes whom, where the money went,
// and the assistant to ask about either. The home page shows only the two
// totals and links here.
export default function BalancesPage() {
  // null until loaded, and left null if the request fails - the panel then
  // shows an error rather than a misleading "all settled up".
  const [balances, setBalances] = useState(null);
  const [balancesFailed, setBalancesFailed] = useState(false);
  const [insightItems, setInsightItems] = useState([]);

  useEffect(() => {
    api
      .get("/users/me/balances")
      .then(({ data }) => setBalances(data))
      .catch(() => setBalancesFailed(true));
    api
      .get("/insights")
      .then(({ data }) => setInsightItems(data.items))
      .catch(() => {});
  }, []);

  return (
    <div className="animate-rise max-w-6xl mx-auto p-6">
      <h1 className="text-2xl font-bold mb-6">Balances &amp; spending</h1>

      {/* Same split as a group page: the figures in the main column, the
          assistant alongside them. Collapses to one column below `lg`. */}
      <div className="lg:grid lg:grid-cols-3 lg:gap-8 lg:items-start">
        <div className="lg:col-span-2 space-y-8">
          <section>
            <h2 className="font-semibold mb-3">Balances</h2>
            {balancesFailed ? (
              <p className="text-sm text-red-600">{"Couldn't load your balances - try refreshing."}</p>
            ) : (
              <BalancesPanel balances={balances} />
            )}
          </section>

          <section>
            <h2 className="font-semibold mb-3">Your spending</h2>
            <InsightsPanel items={insightItems} dimensionLabel="Group" dimension={(item) => item.groupName} />
          </section>
        </div>

        <aside className="mt-8 lg:mt-0 lg:sticky lg:top-6">
          <section>
            <h2 className="font-semibold mb-3">Ask about your balances</h2>
            <AssistantChat />
          </section>
        </aside>
      </div>
    </div>
  );
}
