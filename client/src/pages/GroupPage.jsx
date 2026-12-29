import { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { SlidersHorizontal } from "lucide-react";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";
import InsightsPanel from "../components/InsightsPanel";
import ReceiptItemSplitter from "../components/ReceiptItemSplitter";
import GroupMembersPanel from "../components/GroupMembersPanel";
import ExpenseFilters from "../components/ExpenseFilters";
import Tabs from "../components/Tabs";
import { CurrencySelect, DollarAmount } from "../components/CurrencyFields";
import { useExchangeRates } from "../hooks/useExchangeRates";
import Avatar from "../components/Avatar";
import ExpenseRow from "../components/ExpenseRow";
import { getSocket } from "../realtime/socket";
import { parseAmountToCents, formatCents, centsToInputValue, splitEvenly } from "../utils/money";
import { EMPTY_FILTERS, filterExpenses, hasActiveFilters } from "../utils/expenseFilters";
import {
  BASE_CURRENCY,
  allocate,
  convertToDollars,
  currencySymbol,
  formatMoney,
  isSupportedCurrency,
  resolveTotal,
} from "../utils/currencies";
import { groupByMonth } from "../utils/expenseMonths";
import { exportGroupCsvs } from "../utils/csvExport";

// Human-readable text for the "someone else changed this group" banner -
// deliberately generic (not "Alice added an expense") since the payload
// only carries an actorId, not a name; nameFor() below fills that in.
const ACTIVITY_MESSAGES = {
  "expense-added": "added an expense",
  "expense-updated": "edited an expense",
  "expense-deleted": "deleted an expense",
  "expense-category": "changed an expense's category",
  settlement: "recorded a settlement",
  finalize: "finalized this group",
  reopen: "reopened this group",
  "member-added": "added a member",
  "member-joined": "joined with an invite link",
};

export default function GroupPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [group, setGroup] = useState(null);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  // What `amount` is in. The dollar figure comes from today's rate unless
  // the person types their own (`dollars`), which changing the amount or the
  // currency throws away: it was about the old one.
  const [currency, setCurrency] = useState(BASE_CURRENCY);
  const [dollars, setDollars] = useState(null);
  const [paidBy, setPaidBy] = useState(user.id);
  const [splitType, setSplitType] = useState("equal"); // "equal" | "exact" | "percentage"
  const [splitValues, setSplitValues] = useState({}); // userId -> string (exact $ or %)
  // null means "everyone currently in the group" - the common case, and one
  // that shouldn't go stale if someone else is added to the group while
  // this form is open. Only becomes an explicit array once the user (or a
  // parsed sentence) actually excludes someone.
  const [splitMembers, setSplitMembers] = useState(null);
  const [expenseError, setExpenseError] = useState("");

  // Natural-language expense entry - parses free text into the same
  // description/amount/paidBy/split state above rather than creating the
  // expense directly, so a bad parse just means editing the pre-filled
  // form, not a wrong charge silently going through.
  const [nlText, setNlText] = useState("");
  const [nlLoading, setNlLoading] = useState(false);
  const [nlError, setNlError] = useState("");
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  // The last scan that read individual line items, while the per-item
  // splitter is open. Null once applied, cancelled, or the expense is added.
  const [scannedReceipt, setScannedReceipt] = useState(null);
  // Whether its items were changed but not applied yet.
  const [receiptEdited, setReceiptEdited] = useState(false);
  // The manual description/amount/split fields, collapsed by default. Opened
  // by the toggle, and automatically whenever something pre-fills them.
  const [manualOpen, setManualOpen] = useState(false);

  // Fixed category list from the server (see categorizationService),
  // used to populate the manual-override dropdown on each expense.
  const [categories, setCategories] = useState([]);

  const [editingId, setEditingId] = useState(null);
  const [editDescription, setEditDescription] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editCurrency, setEditCurrency] = useState(BASE_CURRENCY);
  const [editDollars, setEditDollars] = useState(null);
  // The currency and rate the expense was saved with, reused while its
  // currency stays the same so that fixing a typo can't reprice it.
  const [editSavedRate, setEditSavedRate] = useState(null);
  const [editPaidBy, setEditPaidBy] = useState(null);
  const [editSplitType, setEditSplitType] = useState("exact");
  const [editSplitValues, setEditSplitValues] = useState({});
  const [editError, setEditError] = useState("");

  // Settling up is an inline form on the balance row rather than a confirm()
  // dialog, because it now takes an amount: the field is pre-filled with the
  // full balance, so paying in full is still one click, and editing it down
  // records a partial payment. Only one row is open at a time, keyed by the
  // debt's from/to pair.
  const [settlingKey, setSettlingKey] = useState(null);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleError, setSettleError] = useState("");
  const [settleSaving, setSettleSaving] = useState(false);

  // Filters for the expense list only. Balances and insights deliberately
  // ignore them: a filter that shrank "who owes whom" would show someone
  // owing less than they really do.
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [tab, setTab] = useState("expenses"); // "expenses" | "members"

  // Set when a socket "group-activity" event arrives for this group from
  // someone else - shown as a dismissable banner naming what changed. The
  // group itself is refetched immediately (see handleActivity below), so
  // the banner is purely informational, not a prompt to act; add/edit form
  // fields are separate local state, not derived from `group`, so a
  // refetch while one is open doesn't disturb it.
  const [activityNotice, setActivityNotice] = useState(null);

  const editUsesSavedRate = editSavedRate?.currency === editCurrency;
  const exchange = useExchangeRates(
    currency !== BASE_CURRENCY || (editingId !== null && editCurrency !== BASE_CURRENCY && !editUsesSavedRate)
  );
  const rate = exchange.rateFor(currency);
  const editRate = editUsesSavedRate ? editSavedRate : exchange.rateFor(editCurrency);
  // Saving waits for these: until the rate arrives there's no dollar figure.
  const rateLoading = currency !== BASE_CURRENCY && exchange.loading;
  const editRateLoading = editCurrency !== BASE_CURRENCY && !editUsesSavedRate && exchange.loading;

  // useCallback so the effects below can depend on it honestly - as a plain
  // function declaration it'd be a new reference every render, so listing it
  // as a dependency would re-run those effects (and refetch, and rejoin the
  // socket room) on every single render.
  const fetchGroup = useCallback(async () => {
    const { data } = await api.get(`/groups/${id}`);
    setGroup(data);
  }, [id]);

  useEffect(() => {
    fetchGroup();
    api
      .get("/expenses/categories")
      .then(({ data }) => setCategories(data.categories))
      .catch(() => {});
  }, [fetchGroup]);

  // Live "someone changed this group" notice via WebSocket. Joins this
  // group's room on mount and leaves it on unmount/id change - a socket
  // only ever needs to hear about the one group currently on screen.
  useEffect(() => {
    const socket = getSocket();
    socket.connect();
    socket.emit("join-group", id);

    function handleActivity(payload) {
      if (String(payload.groupId) !== String(id)) return;
      // It was our own action from this same tab - we already have the
      // fresh data from the API response that triggered it.
      if (payload.actorId === user.id) return;
      setActivityNotice(payload);
      fetchGroup();
    }

    socket.on("group-activity", handleActivity);

    return () => {
      socket.emit("leave-group", id);
      socket.off("group-activity", handleActivity);
    };
  }, [id, user.id, fetchGroup]);

  function changeAmount(value) {
    setAmount(value);
    setDollars(null);
  }

  function changeCurrency(code) {
    setCurrency(code);
    setDollars(null);
  }

  function changeEditAmount(value) {
    setEditAmount(value);
    setEditDollars(null);
  }

  function changeEditCurrency(code) {
    setEditCurrency(code);
    setEditDollars(null);
  }

  // Puts an amount read from a sentence or a receipt into the form. With no
  // currency mentioned, whatever is already picked stays picked. Returns a
  // message instead when it's in a currency the app can't convert: filling
  // the number in anyway would turn 5000 yen into $5000.
  function fillAmount(cents, code) {
    if (code && !isSupportedCurrency(code)) {
      changeAmount("");
      changeCurrency(BASE_CURRENCY);
      return `That looks like it's in ${code}, which isn't supported yet. Enter what it came to in Canadian dollars instead.`;
    }
    changeAmount(centsToInputValue(cents));
    if (code) changeCurrency(code);
    return null;
  }

  function setSplitValue(userId, value) {
    setSplitValues((prev) => ({ ...prev, [userId]: value }));
  }

  // Resolves the "everyone" default to an actual id list at the moment
  // it's needed, rather than baking it into state - so it always reflects
  // the group's current membership until someone actually excludes a
  // member.
  function allMemberIds() {
    return group.members.map((m) => m.user.id);
  }

  function toggleSplitMember(userId) {
    setSplitMembers((prev) => {
      const current = prev === null ? allMemberIds() : prev;
      return current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId];
    });
  }

  function setEditSplitValue(userId, value) {
    setEditSplitValues((prev) => ({ ...prev, [userId]: value }));
  }

  // Builds the {userId, amountOwed} list to send to the API, based on the
  // given split type/values. Returns null (and reports via onError) if
  // invalid. Shared by both the add-expense and edit-expense forms.
  //
  // `total` and every amountOwed are integer cents, of `code` - only an exact
  // split typed in another currency isn't dollars, and handleAddExpense
  // converts it afterwards. The API compares the
  // split total against the expense total with exact equality now, so every
  // branch here has to land on the total exactly - no leftover fraction of
  // a cent is tolerated.
  function buildSplits(members, total, type, values, onError, code = BASE_CURRENCY) {
    if (type === "equal") {
      // splitEvenly hands out the remainder cent by cent, so this sums to
      // `total` by construction rather than needing a correction afterwards.
      const shares = splitEvenly(total, members.length);
      return members.map((m, i) => ({ userId: m.id, amountOwed: shares[i] }));
    }

    if (type === "exact") {
      // Each field is a typed dollar amount, so it has to be parsed rather
      // than coerced - a value like "12.345" is a mistake worth reporting,
      // not something to silently round.
      const entries = members.map((m) => ({ userId: m.id, raw: values[m.id] }));
      const invalid = entries.find((e) => e.raw && parseAmountToCents(e.raw) === null);
      if (invalid) {
        onError(`"${invalid.raw}" isn't a valid amount - use up to 2 decimal places`);
        return null;
      }

      const splits = entries
        .map((e) => ({ userId: e.userId, amountOwed: parseAmountToCents(e.raw) || 0 }))
        .filter((s) => s.amountOwed > 0);
      const sum = splits.reduce((s, x) => s + x.amountOwed, 0);
      if (sum !== total) {
        onError(`Exact amounts must add up to ${formatMoney(total, code)} (currently ${formatMoney(sum, code)})`);
        return null;
      }
      return splits;
    }

    // percentage
    const pctEntries = members
      .map((m) => ({ userId: m.id, pct: Number(values[m.id] || 0) }))
      .filter((s) => s.pct > 0);
    const pctSum = pctEntries.reduce((s, x) => s + x.pct, 0);
    if (Math.abs(pctSum - 100) > 0.01) {
      onError(`Percentages must add up to 100% (currently ${pctSum}%)`);
      return null;
    }
    const splits = pctEntries.map((s) => ({
      userId: s.userId,
      amountOwed: Math.round((total * s.pct) / 100),
    }));
    // A percentage of a cent total rarely divides evenly, so the rounding
    // above can leave the parts a cent or two off. Put the difference on the
    // first split to land on the total exactly.
    const sum = splits.reduce((s, x) => s + x.amountOwed, 0);
    splits[0].amountOwed += total - sum;
    return splits;
  }

  // Pre-fills the add-expense form from a parsed sentence - never submits
  // anything itself, so the user always reviews the result (and the
  // description auto-categorization, split math, etc.) before it's real.
  async function handleParseExpense() {
    if (!nlText.trim()) return;
    setNlError("");
    setNlLoading(true);
    try {
      const { data } = await api.post("/expenses/parse", { groupId: Number(id), text: nlText });

      if (data.description) setDescription(data.description);
      const problem = fillAmount(data.amount, data.currency);
      if (problem) setNlError(problem);
      if (data.payerId) setPaidBy(data.payerId);
      // A mentioned subset just becomes the split-member selection now -
      // "equal" (or whatever split type is already chosen) applies to
      // exactly those people. null falls back to "everyone" as usual.
      setSplitMembers(data.splitWithIds && data.splitWithIds.length > 0 ? data.splitWithIds : null);

      setManualOpen(true);
      setNlText("");
    } catch (err) {
      setNlError(err.response?.data?.error || "Couldn't understand that - try rephrasing, or fill in the form below");
    } finally {
      setNlLoading(false);
    }
  }

  // Pre-fills the same fields as the sentence parser above, from a photo of a
  // receipt. Like it, never submits anything - the user reviews the result.
  // The server never stores the image (see receiptService.js).
  async function handleReceiptSelected(e) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again after a failure still fires.
    e.target.value = "";
    if (!file) return;

    setReceiptError("");
    setReceiptLoading(true);
    try {
      const formData = new FormData();
      formData.append("receipt", file);
      const { data } = await api.post("/expenses/receipt", formData);

      if (data.merchant) setDescription(data.merchant);
      const problem = fillAmount(data.total, data.currency);
      if (problem) setReceiptError(problem);
      // Line items are best-effort - a receipt that only yielded a total
      // just pre-fills the form as before, with no splitter to open.
      // scanId so that even the same receipt scanned twice starts afresh.
      setScannedReceipt(!problem && data.items?.length > 0 ? { ...data, scanId: Date.now() } : null);
      setReceiptEdited(false);
      setManualOpen(true);
    } catch (err) {
      setScannedReceipt(null);
      setReceiptError(err.response?.data?.error || "Couldn't read that receipt - try again, or fill in the form below");
    } finally {
      setReceiptLoading(false);
    }
  }

  // Hands the per-item result to the ordinary form as an exact split, so the
  // person reviews (and can still adjust) it there and presses Add expense
  // themselves. Only people who owe something are ticked, since an exact
  // split ignores zero amounts anyway.
  // The total needs no copying: the splitter edits this form's own amount.
  function handleApplyReceiptSplit(shares) {
    setSplitType("exact");

    const owing = Object.entries(shares).filter(([, cents]) => cents > 0);
    setSplitMembers(owing.map(([userId]) => Number(userId)));
    setSplitValues(Object.fromEntries(owing.map(([userId, cents]) => [userId, centsToInputValue(cents)])));
    setScannedReceipt(null);
    setExpenseError("");
    setManualOpen(true);
  }

  async function handleAddExpense(e) {
    e.preventDefault();
    setExpenseError("");
    if (!description.trim() || !amount) return;
    if (scannedReceipt && receiptEdited) {
      setExpenseError('Press "Use this split" to use your item changes, or Cancel above them to split another way');
      return;
    }

    const { error, total, original } = resolveTotal({ amount, currency, dollars, rateMicros: rate?.rateMicros });
    if (error) {
      setExpenseError(error);
      return;
    }
    const members = group.members.map((m) => m.user).filter((m) => splitMembers === null || splitMembers.includes(m.id));
    if (members.length === 0) {
      setExpenseError("Select at least one person to split with");
      return;
    }
    // Exact amounts are typed in the currency on the receipt, so they're
    // checked against that and then shared out of the dollar total.
    const inOriginal = original && splitType === "exact";
    let splits = buildSplits(
      members,
      inOriginal ? original.amount : total,
      splitType,
      splitValues,
      setExpenseError,
      inOriginal ? currency : BASE_CURRENCY
    );
    if (!splits) return;
    if (inOriginal) {
      const shares = allocate(total, splits.map((s) => s.amountOwed));
      splits = splits.map((s, i) => ({ ...s, amountOwed: shares[i] })).filter((s) => s.amountOwed > 0);
    }

    try {
      await api.post("/expenses", {
        groupId: Number(id),
        paidBy: Number(paidBy),
        amount: total,
        ...(original && { original }),
        description,
        splits,
      });

      setDescription("");
      // The currency stays: on a trip, the next expense is usually in it too.
      changeAmount("");
      setSplitValues({});
      setSplitMembers(null);
      setScannedReceipt(null);
      fetchGroup();
    } catch (err) {
      setExpenseError(err.response?.data?.error || "Failed to add expense");
    }
  }

  function startEdit(exp) {
    setEditingId(exp.id);
    setEditDescription(exp.description);
    // Stored cents become editable dollars in the form fields, and get
    // parsed back on save.
    const foreign = Boolean(exp.originalCurrency);
    setEditAmount(centsToInputValue(foreign ? exp.originalAmount : exp.amount));
    setEditCurrency(foreign ? exp.originalCurrency : BASE_CURRENCY);
    setEditSavedRate(foreign ? { currency: exp.originalCurrency, rateMicros: exp.exchangeRateMicros } : null);
    // A dollar figure typed by hand can be a cent off what its rounded rate
    // gives back; keep the figure, so saving without changes changes nothing.
    const matchesRate = foreign && convertToDollars(exp.originalAmount, exp.exchangeRateMicros) === exp.amount;
    setEditDollars(foreign && !matchesRate ? centsToInputValue(exp.amount) : null);
    setEditPaidBy(exp.payer.id);
    // Default to "exact" and prefill with the expense's actual current
    // splits, so editing preserves the existing distribution unless the
    // user deliberately switches split type.
    setEditSplitType("exact");
    const initialValues = {};
    exp.splits.forEach((s) => {
      initialValues[s.userId] = centsToInputValue(s.amountOwed);
    });
    setEditSplitValues(initialValues);
    setEditError("");
  }

  function cancelEdit() {
    setEditingId(null);
    setEditError("");
  }

  async function handleSaveEdit(e, expenseId) {
    e.preventDefault();
    setEditError("");
    if (!editDescription.trim() || !editAmount) return;

    const { error, total, original } = resolveTotal({
      amount: editAmount,
      currency: editCurrency,
      dollars: editDollars,
      rateMicros: editRate?.rateMicros,
    });
    if (error) {
      setEditError(error);
      return;
    }
    const members = group.members.map((m) => m.user);
    const splits = buildSplits(members, total, editSplitType, editSplitValues, setEditError);
    if (!splits) return;

    try {
      await api.patch(`/expenses/${expenseId}`, {
        paidBy: Number(editPaidBy),
        amount: total,
        ...(original && { original }),
        description: editDescription,
        splits,
      });

      setEditingId(null);
      fetchGroup();
    } catch (err) {
      setEditError(err.response?.data?.error || "Failed to update expense");
    }
  }

  async function handleDeleteExpense(expenseId) {
    if (!window.confirm("Delete this expense?")) return;
    try {
      await api.delete(`/expenses/${expenseId}`);
      fetchGroup();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to delete expense");
    }
  }

  // Any group member can correct a mis-categorized expense (not just the
  // payer) and it works even on a finalized group, since it's metadata
  // rather than a financial change - see updateExpenseCategory on the server.
  async function handleCategoryChange(expenseId, category) {
    try {
      await api.patch(`/expenses/${expenseId}/category`, { category });
      fetchGroup();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to update category");
    }
  }

  const balanceKey = (b) => `${b.from}-${b.to}`;

  function openSettle(balance) {
    setSettlingKey(balanceKey(balance));
    setSettleAmount(centsToInputValue(balance.amount));
    setSettleError("");
  }

  function closeSettle() {
    setSettlingKey(null);
    setSettleError("");
  }

  // Settlements are always recorded as "the current user paid" - the API
  // takes fromUser from the auth token, not the request body, so this is
  // only ever shown for balances where the current user is the one who owes.
  //
  // The checks here mirror settlementController's, so an obvious mistake is
  // caught before a round trip - but they are a convenience, not the
  // boundary. The server re-checks against the live balance, which matters
  // because someone else may have changed the group since this page loaded.
  async function handleSettleUp(e, balance) {
    e.preventDefault();
    setSettleError("");

    const cents = parseAmountToCents(settleAmount);
    if (cents === null || cents <= 0) {
      setSettleError("Enter a valid amount, like 12.34");
      return;
    }
    if (cents > balance.amount) {
      setSettleError(`That's more than you owe - the balance is $${formatCents(balance.amount)}`);
      return;
    }

    setSettleSaving(true);
    try {
      await api.post("/settlements", { groupId: Number(id), toUser: balance.to, amount: cents });
      closeSettle();
      fetchGroup();
    } catch (err) {
      setSettleError(err.response?.data?.error || "Failed to record settlement");
    } finally {
      setSettleSaving(false);
    }
  }

  async function handleToggleFinalize() {
    const finalized = !group.isFinalized;
    const message = finalized
      ? "Finalize this group? No one will be able to add, edit, or delete expenses until it's reopened."
      : "Reopen this group so expenses can be added again?";
    if (!window.confirm(message)) return;
    try {
      await api.patch(`/groups/${id}/finalize`, { finalized });
      fetchGroup();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to update group");
    }
  }

  function nameFor(userId) {
    return group.members.find((m) => m.user.id === userId)?.user.name || "Unknown";
  }

  if (!group) return null;

  const visibleExpenses = filterExpenses(group.expenses, filters);
  const filtering = hasActiveFilters(filters);
  const visibleTotal = visibleExpenses.reduce((sum, exp) => sum + exp.amount, 0);

  return (
    <div className="animate-rise max-w-6xl mx-auto p-6">
      <Link to="/" className="text-sm text-emerald-600 hover:underline">
        &larr; Back to groups
      </Link>
      {/* Stacked on a phone: side by side, the buttons squeeze a longer group
          name into a two-line sliver. */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mt-2 mb-6">
        <h1 className="text-2xl font-bold">
          {group.name}
          {group.isFinalized && (
            <span className="ml-2 inline-block text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full align-middle">
              Finalized
            </span>
          )}
        </h1>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => exportGroupCsvs(group)}
            className="text-sm bg-white border px-3 py-1 rounded hover:bg-gray-100"
          >
            Export CSV
          </button>
          <button
            onClick={handleToggleFinalize}
            className="text-sm bg-white border px-3 py-1 rounded hover:bg-gray-100"
          >
            {group.isFinalized ? "Reopen group" : "Finalize group"}
          </button>
        </div>
      </div>

      {activityNotice && (
        <div className="animate-rise mb-6 flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded px-3 py-2">
          <span>
            {nameFor(activityNotice.actorId)} {ACTIVITY_MESSAGES[activityNotice.type] || "made a change"}.
          </span>
          <button
            onClick={() => setActivityNotice(null)}
            aria-label="Dismiss"
            className="text-amber-500 hover:text-amber-700 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      <Tabs
        label="Group sections"
        tabs={[
          { id: "expenses", label: "Expenses" },
          { id: "members", label: "Members", count: group.members.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {/* Both panels stay mounted and the other one is only hidden: an invite
          link can't be shown again once it's gone, and a half-typed expense
          shouldn't be lost to a look at who's in the group. */}
      {/* Two columns once there is room for them: the things you do (add an
          expense, read the feed) take the width, and the things you check
          (who owes whom, spending) sit alongside instead of
          pushing the feed down the page. Below `lg` it collapses back to a
          single column.

          The layout classes come off with the tab, or they would win over
          `hidden` and show it anyway. */}
      <div
        role="tabpanel"
        id="panel-expenses"
        aria-labelledby="tab-expenses"
        hidden={tab !== "expenses"}
        className={tab === "expenses" ? "flex flex-col lg:grid lg:grid-cols-3 lg:gap-8 lg:items-start" : undefined}
      >
        {/* On a wide screen this is the right-hand column, and the max-height
            keeps a long list of balances from pinning open past the bottom of
            the screen. On a phone `contents` dissolves it, so its two sections
            can sit either side of the main column: balances first (the answer
            you opened the group for), then the work, then the charts. */}
        <aside className="contents lg:block lg:order-2 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
          <section className="order-1 mb-8">
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="font-semibold">Balances</h2>
              <span className="text-xs text-gray-500">in {BASE_CURRENCY}</span>
            </div>
            {group.balances.length === 0 && (
              <p className="text-sm text-gray-500">Everyone is settled up 🎉</p>
            )}
            <ul className="space-y-2">
              {group.balances.map((b) => (
                <li key={balanceKey(b)} className="text-sm bg-white border rounded-xl shadow-sm p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <Avatar user={{ id: b.from, name: nameFor(b.from) }} />
                      <span>
                        <span className="font-medium">{nameFor(b.from)}</span> owes{" "}
                        <span className="font-medium">{nameFor(b.to)}</span> ${formatCents(b.amount)}
                      </span>
                    </span>
                    {b.from === user.id && settlingKey !== balanceKey(b) && (
                      <button
                        onClick={() => openSettle(b)}
                        className="text-xs text-emerald-600 hover:underline shrink-0"
                      >
                        Settle up
                      </button>
                    )}
                  </div>

                  {settlingKey === balanceKey(b) && (
                    <form onSubmit={(e) => handleSettleUp(e, b)} className="mt-2 space-y-2 animate-rise">
                      <label className="block text-xs text-gray-600" htmlFor={`settle-${balanceKey(b)}`}>
                        How much did you pay {nameFor(b.to)}? Less than ${formatCents(b.amount)} records a partial
                        payment.
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-gray-500">$</span>
                        <input
                          id={`settle-${balanceKey(b)}`}
                          className="w-28 border rounded px-2 py-1"
                          inputMode="decimal"
                          aria-label="Settlement amount"
                          value={settleAmount}
                          onChange={(e) => setSettleAmount(e.target.value)}
                          autoFocus
                        />
                        <button
                          type="submit"
                          disabled={settleSaving}
                          className="bg-emerald-600 text-white text-xs px-3 py-1.5 rounded font-medium hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {settleSaving ? "Recording..." : "Record payment"}
                        </button>
                        <button type="button" onClick={closeSettle} className="text-xs text-gray-500 hover:underline">
                          Cancel
                        </button>
                      </div>
                      {settleError && <p className="text-xs text-red-600">{settleError}</p>}
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="order-3 mb-8">
            <h2 className="font-semibold mb-2">Insights</h2>
            <InsightsPanel
              items={group.expenses.map((exp) => ({
                amount: exp.amount,
                category: exp.category,
                date: exp.date,
                payer: exp.payer.name,
              }))}
              dimensionLabel="Member"
              dimension={(item) => item.payer}
              dimensionValues={group.members.map((m) => m.user.name)}
              stacked
            />
          </section>
        </aside>

        <div className="order-2 mb-8 lg:order-1 lg:mb-0 lg:col-span-2">
          {group.members.length === 1 && !group.isFinalized && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2 bg-white border rounded-xl shadow-sm p-3 text-sm">
              <span>It&apos;s just you here so far.</span>
              <button
                type="button"
                onClick={() => setTab("members")}
                className="text-emerald-700 font-medium hover:underline"
              >
                Add people
              </button>
            </div>
          )}
          <section className="mb-8">
            <h2 className="font-semibold mb-2">Add expense</h2>
            {group.isFinalized ? (
              <p className="text-sm text-gray-500">
                This group is finalized. Reopen it to add expenses.
              </p>
            ) : (
            <form onSubmit={handleAddExpense} className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                <label className="block text-sm font-medium text-emerald-900">
                  Describe it in plain English
                </label>
                <div className="flex gap-2">
                  <input
                    className="flex-1 min-w-0 border rounded px-3 py-2"
                    placeholder='e.g. "Dinner $60, I paid, split with Bob and Charlie"'
                    value={nlText}
                    onChange={(e) => setNlText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleParseExpense();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleParseExpense}
                    disabled={nlLoading || !nlText.trim()}
                    className="bg-emerald-600 text-white px-4 rounded font-medium hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {nlLoading ? "Thinking…" : "Fill in form"}
                  </button>
                </div>
                {nlError && <p className="text-sm text-red-600">{nlError}</p>}

                <label className="inline-block text-sm text-emerald-800 cursor-pointer hover:underline">
                  {receiptLoading ? "Reading receipt…" : "Or scan a receipt photo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Scan a receipt"
                    disabled={receiptLoading}
                    onChange={handleReceiptSelected}
                  />
                </label>
                {receiptError && <p className="text-sm text-red-600">{receiptError}</p>}
                {scannedReceipt && (
                  <ReceiptItemSplitter
                    // A fresh scan must start a fresh assignment, not inherit the
                    // previous receipt's ticks.
                    key={scannedReceipt.scanId}
                    receipt={scannedReceipt}
                    title={description}
                    total={amount}
                    onTotalChange={changeAmount}
                    onEdit={() => setReceiptEdited(true)}
                    members={group.members.map((m) => m.user)}
                    currentUserId={user.id}
                    currency={currency}
                    onApply={handleApplyReceiptSplit}
                    onCancel={() => {
                      setScannedReceipt(null);
                      setExpenseError("");
                    }}
                  />
                )}
              </div>

              {/* The plain-English box and the receipt scanner above are one
                  input each; these fields are the long way round, and leaving
                  them permanently open pushed the expense list off the screen.
                  A parse, a scan or an applied receipt split opens them
                  automatically, so the "check it before submitting" step those
                  rely on is unchanged. */}
              <button
                type="button"
                onClick={() => setManualOpen((open) => !open)}
                aria-expanded={manualOpen}
                aria-controls="manual-expense-fields"
                className="text-sm text-emerald-700 hover:underline py-2"
              >
                {manualOpen ? "Hide these fields" : "Or enter it manually"}
              </button>

              {manualOpen && (
                <div id="manual-expense-fields" className="space-y-3 animate-rise">
                <div className="flex flex-wrap gap-2">
                  <input
                    className="w-full sm:w-auto sm:flex-1 min-w-0 border rounded px-3 py-2"
                    placeholder="Description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  <input
                    className="flex-1 sm:flex-none sm:w-28 min-w-0 border rounded px-3 py-2"
                    type="number"
                    step="0.01"
                    placeholder="Amount"
                    value={amount}
                    onChange={(e) => changeAmount(e.target.value)}
                  />
                  <CurrencySelect value={currency} onChange={changeCurrency} className="px-2 py-2" />
                </div>
                <DollarAmount
                  amount={amount}
                  currency={currency}
                  rate={rate}
                  loading={rateLoading}
                  dollars={dollars}
                  onDollarsChange={setDollars}
                />

                <div className="flex flex-wrap gap-2 items-center text-sm">
                  <label className="text-gray-600 whitespace-nowrap">Paid by</label>
                  <select
                    aria-label="Paid by"
                    className="border rounded px-2 py-1"
                    value={paidBy}
                    onChange={(e) => setPaidBy(Number(e.target.value))}
                  >
                    {group.members.map((m) => (
                      <option key={m.user.id} value={m.user.id}>
                        {m.user.id === user.id ? "You" : m.user.name}
                      </option>
                    ))}
                  </select>

                  <span className="flex gap-2 items-center sm:ml-4">
                    <label className="text-gray-600">Split</label>
                    <select
                      className="border rounded px-2 py-1"
                      value={splitType}
                      onChange={(e) => setSplitType(e.target.value)}
                    >
                      <option value="equal">Equally</option>
                      <option value="exact">By exact amount</option>
                      <option value="percentage">By percentage</option>
                    </select>
                  </span>
                </div>

                <div className="space-y-1 bg-white border rounded-xl shadow-sm p-3">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Split between</p>
                  {group.members.map((m) => {
                    const checked = splitMembers === null || splitMembers.includes(m.user.id);
                    return (
                      <label key={m.user.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={checked} onChange={() => toggleSplitMember(m.user.id)} />
                        <span className="flex-1">{m.user.id === user.id ? "You" : m.user.name}</span>
                        {splitType !== "equal" && checked && (
                          <>
                            <input
                              className="w-24 border rounded px-2 py-1"
                              type="number"
                              step="0.01"
                              placeholder={splitType === "exact" ? currencySymbol(currency).trim() : "%"}
                              value={splitValues[m.user.id] || ""}
                              onChange={(e) => setSplitValue(m.user.id, e.target.value)}
                            />
                            <span className="text-gray-400">{splitType === "exact" ? currencySymbol(currency).trim() : "%"}</span>
                          </>
                        )}
                      </label>
                    );
                  })}
                </div>

                {expenseError && <p className="text-sm text-red-600">{expenseError}</p>}

                <button
                  disabled={rateLoading}
                  className="bg-emerald-600 text-white px-4 py-2 rounded font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  Add expense
                </button>
                </div>
              )}
            </form>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="font-semibold">Activity</h2>
              {group.expenses.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFiltersOpen((open) => !open)}
                  aria-expanded={filtersOpen}
                  aria-controls="expense-filters"
                  className={`inline-flex items-center gap-1.5 text-sm border px-3 py-1 rounded ${
                    filtering
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                      : "bg-white hover:bg-gray-100"
                  }`}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  Filter
                </button>
              )}
            </div>

            {group.expenses.length > 0 && filtersOpen && (
              <ExpenseFilters
                filters={filters}
                onChange={setFilters}
                categories={categories}
                members={group.members.map((m) => m.user)}
              />
            )}

            {/* Outside the part that closes, so a list that's missing expenses
                always says why. */}
            {filtering && (
              <p className="flex items-center gap-3 text-xs text-gray-600 mb-3">
                <span aria-live="polite">
                  Showing {visibleExpenses.length} of {group.expenses.length}{" "}
                  {group.expenses.length === 1 ? "expense" : "expenses"} · ${formatCents(visibleTotal)}
                </span>
                <button
                  type="button"
                  onClick={() => setFilters(EMPTY_FILTERS)}
                  className="text-emerald-600 hover:underline"
                >
                  Clear filters
                </button>
              </p>
            )}

            {filtering && visibleExpenses.length === 0 && (
              <p className="text-sm text-gray-500">No expenses match these filters.</p>
            )}

            {groupByMonth(visibleExpenses).map((month) => (
            <div key={month.key} className="mb-5">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{month.label}</h3>
            <ul className="space-y-2">
              {month.expenses.map((exp, i) =>
                editingId === exp.id ? (
                  <li key={exp.id} className="bg-white border rounded-xl shadow-sm p-3 text-sm">
                    <form onSubmit={(e) => handleSaveEdit(e, exp.id)} className="space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <input
                          className="w-full sm:w-auto sm:flex-1 min-w-0 border rounded px-2 py-1"
                          placeholder="Description"
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                        />
                        <input
                          className="flex-1 sm:flex-none sm:w-24 min-w-0 border rounded px-2 py-1"
                          type="number"
                          step="0.01"
                          placeholder="Amount"
                          value={editAmount}
                          onChange={(e) => changeEditAmount(e.target.value)}
                        />
                        <CurrencySelect value={editCurrency} onChange={changeEditCurrency} className="px-1 py-1" />
                      </div>
                      <DollarAmount
                        amount={editAmount}
                        currency={editCurrency}
                        rate={editRate}
                        loading={editRateLoading}
                        dollars={editDollars}
                        onDollarsChange={setEditDollars}
                      />

                      <div className="flex flex-wrap gap-2 items-center text-xs">
                        <label className="text-gray-600 whitespace-nowrap">Paid by</label>
                        <select
                          className="border rounded px-2 py-1"
                          value={editPaidBy ?? ""}
                          onChange={(e) => setEditPaidBy(Number(e.target.value))}
                        >
                          {group.members.map((m) => (
                            <option key={m.user.id} value={m.user.id}>
                              {m.user.id === user.id ? "You" : m.user.name}
                            </option>
                          ))}
                        </select>

                        <span className="flex gap-2 items-center sm:ml-2">
                          <label className="text-gray-600">Split</label>
                          <select
                            className="border rounded px-2 py-1"
                            value={editSplitType}
                            onChange={(e) => setEditSplitType(e.target.value)}
                          >
                            <option value="equal">Equally</option>
                            <option value="exact">By exact amount</option>
                            <option value="percentage">By percentage</option>
                          </select>
                        </span>
                      </div>

                      {editSplitType !== "equal" && (
                        <div className="space-y-1 bg-gray-50 border rounded p-2">
                          {/* Saved splits are dollars. Turning them back into
                              the other currency and out again could move a
                              cent, so here they stay dollars. */}
                          {editSplitType === "exact" && editCurrency !== BASE_CURRENCY && (
                            <p className="text-xs text-gray-500">Each person&apos;s share, in Canadian dollars</p>
                          )}
                          {group.members.map((m) => (
                            <div key={m.user.id} className="flex items-center gap-2 text-xs">
                              <span className="flex-1">{m.user.id === user.id ? "You" : m.user.name}</span>
                              <input
                                className="w-20 border rounded px-2 py-1"
                                type="number"
                                step="0.01"
                                placeholder={editSplitType === "exact" ? "$" : "%"}
                                value={editSplitValues[m.user.id] || ""}
                                onChange={(e) => setEditSplitValue(m.user.id, e.target.value)}
                              />
                              <span className="text-gray-400">{editSplitType === "exact" ? "$" : "%"}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {editError && <p className="text-xs text-red-600">{editError}</p>}

                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={editRateLoading}
                          className="text-xs bg-emerald-600 text-white px-3 py-1 rounded font-medium hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="text-xs bg-white border px-3 py-1 rounded hover:bg-gray-100"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </li>
                ) : (
                  <ExpenseRow
                    key={exp.id}
                    index={i}
                    expense={exp}
                    members={group.members.map((m) => m.user)}
                    currentUserId={user.id}
                    isMine={exp.payer.id === user.id}
                    canEdit={exp.payer.id === user.id && !group.isFinalized}
                    categories={categories}
                    onEdit={() => startEdit(exp)}
                    onDelete={() => handleDeleteExpense(exp.id)}
                    onCategoryChange={(category) => handleCategoryChange(exp.id, category)}
                  />
                )
              )}
            </ul>
            </div>
            ))}
          </section>
        </div>
      </div>

      <div role="tabpanel" id="panel-members" aria-labelledby="tab-members" hidden={tab !== "members"}>
        <GroupMembersPanel group={group} currentUserId={user.id} onChanged={fetchGroup} />
      </div>
    </div>
  );
}
