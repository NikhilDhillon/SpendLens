"use client";

import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CarFront,
  ChartColumn,
  Check,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  HeartPulse,
  House,
  Landmark,
  LogOut,
  MessageCircleMore,
  Monitor,
  Moon,
  Plane,
  Plus,
  Receipt,
  ReceiptText,
  RefreshCw,
  Repeat,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  Sun,
  Unlink,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  type Ref,
  createContext,
  FormEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { findMerchantBrand } from "@/app/merchant-logos";
import {
  PlaidLinkButton,
  PlaidReconnectButton,
} from "@/app/plaid-link-button";
import {
  categoryColors,
  suggestedQuestions,
} from "@/lib/demo-data";
import {
  answerFinancialQuestion,
  calculateMonthlySummary,
  categoryBreakdown,
  formatCurrency,
  normalizeSpendingCategory,
  totalNetWorth,
  transactionsForMonth,
} from "@/lib/finance";
import {
  budgetStatus,
  findFixedExpenses,
  MAX_FIXED_EXPENSES,
  newFixedExpenses,
  togglePaid,
  type Budget,
  type BudgetStatus,
  type FixedExpense,
} from "@/lib/budget";
import { ASK_ENABLED } from "@/lib/features";
import {
  pastPayers,
  toTransaction,
  type PaidForMe,
} from "@/lib/paid-for-me";
import {
  inMonth,
  inMonthOfYear,
  LAST_START_DAY,
  monthLabel,
  monthName,
  monthOf,
  monthRange,
  monthShortName,
  ordinal,
} from "@/lib/months";
import {
  coveredAmount,
  ownAmount,
  toSplit,
  type SplitChoice,
} from "@/lib/splits";
import {
  latestStatement,
  suggestClosingDay,
  type CardDates,
  type Statement,
} from "@/lib/statements";
import type { Account, AccountType, Transaction } from "@/lib/types";

type View = "overview" | "transactions" | "accounts" | "ask" | "settings";
type Theme = "light" | "dark" | "system";

type NavItem = {
  id: View;
  label: string;
  short: string;
  icon: typeof ChartColumn;
};

const navItems: NavItem[] = [
  { id: "overview", label: "Overview", short: "Overview", icon: ChartColumn },
  {
    id: "transactions",
    label: "Transactions",
    short: "Spending",
    icon: ReceiptText,
  },
  { id: "accounts", label: "Accounts", short: "Accounts", icon: Landmark },
  ...(ASK_ENABLED
    ? [
        {
          id: "ask",
          label: "Ask SpendLens",
          short: "Ask",
          icon: Sparkles,
        } satisfies NavItem,
      ]
    : []),
];

const categoryOptions = Object.keys(categoryColors).filter(
  (category) => category !== "Income" && category !== "Transfer",
);
const THEME_KEY = "spendlens-theme";

const accountTypeLabels: Record<AccountType, string> = {
  chequing: "Chequing",
  savings: "Savings",
  credit: "Credit card",
  loan: "Loan",
};

/** False while SpendLens runs on simulated Sandbox data. */
const RealBanksContext = createContext(false);

type FinancialData = {
  user: { displayName: string; aiEnabled: boolean };
  accounts: Account[];
  transactions: Transaction[];
  budget: Budget | null;
  connections: Array<{ id: string }>;
};

type SyncReport = {
  synced: number;
  historyPending: boolean;
  failed: Array<{ institution: string; needsReconnect: boolean }>;
};

async function fetchFinancialData() {
  const response = await fetch("/api/finance");
  if (response.status === 401) window.location.replace("/sign-in");
  if (!response.ok) throw new Error("Unable to load saved financial data");
  return (await response.json()) as FinancialData;
}

async function requestSync(onlyStale: boolean) {
  const response = await fetch("/api/plaid/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ onlyStale }),
  });
  const payload = (await response.json()) as SyncReport & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Unable to sync accounts");
  return payload;
}

/** Explains which banks could not be updated, or null when all were. */
function syncProblem({ failed }: SyncReport) {
  const signIn = failed.filter((item) => item.needsReconnect);
  if (signIn.length > 0) {
    return `${signIn[0].institution} needs you to sign in again`;
  }
  if (failed.length > 0) return `Couldn't update ${failed[0].institution}`;
  return null;
}

/** The category a transaction is filtered by, with unknown ones as Misc. */
function filterCategory({ category }: Transaction) {
  return normalizeSpendingCategory(category) ?? category;
}

/** Newest month with activity, or undefined when there is none. */
function latestMonth(transactions: Transaction[], startDay: number) {
  return transactions
    .map(({ date }) => monthOf(date, startDay))
    .sort()
    .at(-1);
}

/* ---------- small display helpers (presentation only) ---------- */

/** Today on this device, as YYYY-MM-DD. */
function localDate() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

function dayHeading(date: string) {
  return new Intl.DateTimeFormat("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** Category key used for the pastel palette in globals.css. */
function categoryKey(category: string) {
  if (category === "Income" || category === "Transfer") return category;
  return normalizeSpendingCategory(category) ?? "Misc";
}

const categoryIcons: Record<string, LucideIcon> = {
  Housing: House,
  Groceries: ShoppingBasket,
  Shopping: ShoppingBag,
  Dining: UtensilsCrossed,
  Transport: CarFront,
  Utilities: Zap,
  Subscriptions: Repeat,
  Health: HeartPulse,
  Travel: Plane,
  Income: Wallet,
  Transfer: ArrowLeftRight,
  Misc: Receipt,
};

function CategoryIcon({ category, size }: { category: string; size: number }) {
  const Icon = categoryIcons[categoryKey(category)] ?? Receipt;
  return <Icon size={size} strokeWidth={2.1} />;
}

// A real brand logo when we have one for the merchant, otherwise the category's icon.
function MerchantLogo({
  transaction,
  large = false,
}: {
  transaction: Transaction;
  large?: boolean;
}) {
  const brand = findMerchantBrand(transaction.merchant);
  const size = large ? "merchant-logo merchant-logo-lg" : "merchant-logo";

  if (brand) {
    return (
      <span
        className={`${size} is-brand`}
        style={{ backgroundColor: brand.color }}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG */}
        <img src={`/merchant-logos/${brand.slug}.svg`} alt="" draggable={false} />
      </span>
    );
  }

  const key = categoryKey(transaction.category);
  return (
    <span className={`${size} is-category`} data-cat={key} aria-hidden="true">
      <CategoryIcon category={key} size={large ? 28 : 20} />
    </span>
  );
}

function splitCurrency(amount: number) {
  const formatted = formatCurrency(amount);
  const dot = formatted.lastIndexOf(".");
  return dot === -1
    ? { whole: formatted, cents: "" }
    : { whole: formatted.slice(0, dot), cents: formatted.slice(dot) };
}

function Money({ amount, className }: { amount: number; className?: string }) {
  const { whole, cents } = splitCurrency(amount);
  return (
    <span className={`money ${className ?? ""}`}>
      {whole}
      <span className="money-cents">{cents}</span>
    </span>
  );
}

function downloadCsv(
  transactions: Transaction[],
  accounts: Account[],
  month: string,
  startDay: number,
) {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const header = [
    "Date",
    "Merchant",
    "Statement",
    "Category",
    "Account",
    "Amount",
    "Status",
    "Your share",
  ];
  const rows = transactions.map((transaction) => {
    const account = accounts.find((item) => item.id === transaction.accountId);
    return [
      transaction.date,
      escape(transaction.merchant),
      escape(transaction.description),
      escape(transaction.category),
      escape(
        transaction.paidBy
          ? `Paid by ${transaction.paidBy}`
          : account
            ? `${account.name} ${account.mask}`
            : "",
      ),
      transaction.amount.toFixed(2),
      transaction.status,
      ownAmount(transaction).toFixed(2),
    ].join(",");
  });
  const blob = new Blob([[header.join(","), ...rows].join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const { start, end } = monthRange(month, startDay);
  link.download =
    startDay === 1
      ? `spendlens-${month}.csv`
      : `spendlens-${start}-to-${end}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function readStoredTheme(): Theme {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

/* ---------- app ---------- */

type SpendLensAppProps = {
  initialDisplayName?: string;
  realBanks: boolean;
  /** YYYY-MM-DD */
  today: string;
  initialMonthStartDay: number;
  email: string;
};

export function SpendLensApp({ realBanks, ...props }: SpendLensAppProps) {
  return (
    <RealBanksContext value={realBanks}>
      <SpendLensShell {...props} />
    </RealBanksContext>
  );
}

function SpendLensShell({
  initialDisplayName = "",
  today: initialToday,
  initialMonthStartDay,
  email,
}: Omit<SpendLensAppProps, "realBanks">) {
  const [view, setView] = useState<View>("overview");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  /** Once someone picks a month, new data must not move them off it. */
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  /** Starts as the server's date, then follows this device's. */
  const [today, setToday] = useState(initialToday);
  const [startDay, setStartDay] = useState(initialMonthStartDay);
  const [savingStartDay, setSavingStartDay] = useState(false);
  const month = useMemo(
    () =>
      pickedMonth ??
      latestMonth(transactions, startDay) ??
      monthOf(today, startDay),
    [pickedMonth, transactions, startDay, today],
  );
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  /** Shown after signing in, until a bank is connected or this is skipped. */
  const [onboarding, setOnboarding] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [accountFilter, setAccountFilter] = useState("All accounts");
  const [splitOnly, setSplitOnly] = useState(false);
  const [selectedOverviewCategory, setSelectedOverviewCategory] = useState<
    string | null
  >(null);
  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null);
  const [showConnect, setShowConnect] = useState(false);
  const [pendingDisconnect, setPendingDisconnect] = useState<Account | null>(
    null,
  );
  const [budget, setBudget] = useState<Budget | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const [editingCard, setEditingCard] = useState<Account | null>(null);
  /** An expense someone else paid that is being changed, or a new one. */
  const [editingPaidForMe, setEditingPaidForMe] = useState<
    Transaction | "new" | null
  >(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const [displayName, setDisplayName] = useState(
    initialDisplayName.split(" ")[0],
  );
  const [fullName, setFullName] = useState(initialDisplayName);
  /** Null until the saved setting has loaded. */
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [savingAi, setSavingAi] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      if (theme === "system") window.localStorage.removeItem(THEME_KEY);
      else window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage can be unavailable in private windows; the theme still applies.
    }
  }, [theme]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const applyFinancialData = useCallback((payload: FinancialData) => {
    setDisplayName(payload.user.displayName.split(" ")[0]);
    setFullName(payload.user.displayName);
    setToday(localDate());
    setAccounts(payload.accounts);
    setTransactions(payload.transactions);
    setBudget(payload.budget);
    setSelectedTransaction(
      (current) =>
        current &&
        (payload.transactions.find(({ id }) => id === current.id) ?? current),
    );
  }, []);

  const refreshFinancialData = useCallback(async () => {
    applyFinancialData(await fetchFinancialData());
  }, [applyFinancialData]);

  /** A new bank's older transactions arrive over the following minutes. */
  const followHistory = useCallback(async () => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 10_000));
      try {
        const report = await requestSync(false);
        await refreshFinancialData();
        if (!report.historyPending) return;
      } catch {
        // Try again on the next round; "Sync all" is always there too.
      }
    }
  }, [refreshFinancialData]);

  const loadFinancialData = useCallback(
    () =>
      fetchFinancialData()
        .then((payload) => {
          applyFinancialData(payload);
          setAiEnabled(payload.user.aiEnabled);
          setOnboarding(payload.connections.length === 0);
          setLoadState("ready");
          // Bring connected banks up to date in the background.
          return requestSync(true)
            .then(async (report) => {
              if (report.synced > 0 || report.failed.length > 0) {
                await refreshFinancialData();
              }
              const problem = syncProblem(report);
              if (problem) showToast(problem);
              if (report.historyPending) void followHistory();
            })
            .catch(() => {
              // What was last saved is still shown, with its sync time.
            });
        })
        .catch(() => {
          setLoadState("failed");
        }),
    [
      applyFinancialData,
      followHistory,
      refreshFinancialData,
      showToast,
    ],
  );

  useEffect(() => {
    void loadFinancialData();
  }, [loadFinancialData]);

  async function signOut() {
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/sign-in");
    } catch {
      showToast("Couldn't sign you out. Try again.");
    }
  }

  async function saveAiEnabled(next: boolean) {
    if (savingAi) return;
    setSavingAi(true);
    setAiEnabled(next);
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ aiEnabled: next }),
      });
      if (!response.ok) throw new Error("Unable to save settings");
      showToast(next ? "AI insights enabled" : "AI insights disabled");
    } catch {
      setAiEnabled(!next);
      showToast(
        `Couldn't save that. AI insights are still ${next ? "off" : "on"}.`,
      );
    } finally {
      setSavingAi(false);
    }
  }

  async function saveStartDay(next: number) {
    if (savingStartDay || next === startDay) return;
    const previousPick = pickedMonth;
    setSavingStartDay(true);
    setStartDay(next);
    // The same name now covers other dates, so go back to the newest month.
    setPickedMonth(null);
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ monthStartDay: next }),
      });
      if (!response.ok) throw new Error();
      showToast(`Months now start on the ${ordinal(next)}`);
    } catch {
      setStartDay(startDay);
      setPickedMonth(previousPick);
      showToast(
        `Couldn't save that. Months still start on the ${ordinal(startDay)}.`,
      );
    } finally {
      setSavingStartDay(false);
    }
  }

  async function saveBudget(
    next: Budget | null,
    message = next ? "Budget saved" : "Budget removed",
  ) {
    try {
      const response = await fetch("/api/budget", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ budget: next }),
      });
      if (!response.ok) throw new Error();
    } catch {
      showToast("Couldn't save your budget. Try again.");
      return;
    }
    setBudget(next);
    setEditingBudget(false);
    showToast(message);
  }

  async function toggleExpensePaid(index: number) {
    if (!budget) return;
    const next = togglePaid(budget, index, month);
    const { name, paidMonths } = next.fixedExpenses[index];
    await saveBudget(
      next,
      paidMonths?.includes(month)
        ? `${name} marked as paid`
        : `${name} is no longer marked as paid`,
    );
  }

  async function saveCardDates(card: Account, dates: CardDates | null) {
    try {
      const response = await fetch("/api/accounts/card-dates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountId: card.id, dates }),
      });
      if (!response.ok) throw new Error();
    } catch {
      showToast("Couldn't save those dates. Try again.");
      return;
    }
    setAccounts((current) =>
      current.map((account) =>
        account.id === card.id
          ? { ...account, cardDates: dates ?? undefined }
          : account,
      ),
    );
    setEditingCard(null);
    showToast(dates ? `${card.name} dates saved` : `${card.name} dates removed`);
  }

  async function syncAccounts() {
    if (syncing) return;
    setSyncing(true);
    showToast("Syncing connected accounts…");
    try {
      const report = await requestSync(false);
      await refreshFinancialData();
      showToast(syncProblem(report) ?? "All accounts are up to date");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function disconnectAccount(account: Account) {
    try {
      const response = await fetch("/api/plaid/disconnect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountId: account.id }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to disconnect account");
      }
      await refreshFinancialData();
      showToast(`${account.institution} disconnected`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Disconnect failed");
    } finally {
      setPendingDisconnect(null);
    }
  }

  const summary = useMemo(
    () => calculateMonthlySummary(transactions, month, startDay),
    [transactions, month, startDay],
  );
  const categories = useMemo(
    () => categoryBreakdown(transactions, month, startDay),
    [transactions, month, startDay],
  );
  const foundExpenses = useMemo(
    () => findFixedExpenses(transactions, today),
    [transactions, today],
  );
  /** Months with activity, newest first. The month on screen is always included. */
  const monthOptions = useMemo(
    () =>
      [
        ...new Set([
          month,
          ...transactions.map(({ date }) => monthOf(date, startDay)),
        ]),
      ]
        .sort()
        .reverse(),
    [transactions, month, startDay],
  );
  const monthTransactions = transactionsForMonth(transactions, month, startDay);
  /** Only categories with activity this month, plus one already picked. */
  const usedCategories = Object.keys(categoryColors).filter(
    (category) =>
      category === categoryFilter ||
      monthTransactions.some(
        (transaction) => filterCategory(transaction) === category,
      ),
  );
  const visibleTransactions = monthTransactions.filter(
    (transaction) => {
      const matchesSearch =
        !searchTerm ||
        transaction.merchant.toLowerCase().includes(searchTerm.toLowerCase()) ||
        transaction.description
          .toLowerCase()
          .includes(searchTerm.toLowerCase()) ||
        transaction.paidBy?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory =
        categoryFilter === "All categories" ||
        filterCategory(transaction) === categoryFilter;
      const matchesAccount =
        accountFilter === "All accounts" ||
        transaction.accountId === accountFilter;
      const matchesSplit = !splitOnly || coveredAmount(transaction) > 0;
      return matchesSearch && matchesCategory && matchesAccount && matchesSplit;
    },
  );

  function openTransaction(transaction: Transaction) {
    if (transaction.paidBy) setEditingPaidForMe(transaction);
    else setSelectedTransaction(transaction);
  }

  function navigate(nextView: View) {
    setView(nextView);
    window.scrollTo({ top: 0 });
  }

  function showCategoryTransactions(category: string) {
    const updateCategory = () => {
      flushSync(() => {
        setSelectedOverviewCategory((current) =>
          current === category ? null : category,
        );
      });
    };

    if (document.startViewTransition) {
      document.startViewTransition(updateCategory);
      return;
    }

    updateCategory();
  }

  async function updateCategory(transactionId: string, category: string) {
    const change = (transaction: Transaction): Transaction =>
      transaction.id === transactionId
        ? {
            ...transaction,
            category,
            excluded: category === "Transfer",
            countedFrom: undefined,
          }
        : transaction;
    setTransactions((current) => current.map(change));
    setSelectedTransaction((current) => current && change(current));

    const changed = transactions.find(({ id }) => id === transactionId);
    try {
      const response = await fetch("/api/transactions/category", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transactionId, category }),
      });
      if (!response.ok) throw new Error();
      showToast(`Category updated to ${category}`);
    } catch {
      if (changed) {
        const undo = (transaction: Transaction) =>
          transaction.id === transactionId ? changed : transaction;
        setTransactions((current) => current.map(undo));
        setSelectedTransaction((current) => current && undo(current));
      }
      showToast("Couldn't save that. Try again.");
      return;
    }
    if (changed?.transfer || category === "Transfer") {
      // The same transfer in other months may count, or stop counting, too.
      await refreshFinancialData().catch(() => {});
    }
  }

  async function saveSplit(transaction: Transaction, choice: SplitChoice) {
    const change = (item: Transaction): Transaction =>
      item.id === transaction.id
        ? { ...item, split: toSplit(item.amount, choice) }
        : item;
    const undo = (item: Transaction) =>
      item.id === transaction.id ? transaction : item;
    setTransactions((current) => current.map(change));
    setSelectedTransaction((current) => current && change(current));
    try {
      const response = await fetch("/api/transactions/split", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transactionId: transaction.id, ...choice }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setTransactions((current) => current.map(undo));
      setSelectedTransaction((current) => current && undo(current));
      showToast("Couldn't save that split. Try again.");
      return;
    }
    const changed = change(transaction);
    showToast(
      coveredAmount(changed) > 0
        ? `Your share is ${formatCurrency(-ownAmount(changed))}`
        : "Counted as all yours",
    );
    if (transaction.split?.always || changed.split?.always) {
      // The merchant's other payments may be split, or stop being split, too.
      await refreshFinancialData().catch(() => {});
    }
  }

  async function savePaidForMe(
    expense: Omit<PaidForMe, "id">,
    id: string | undefined,
  ) {
    try {
      const response = await fetch("/api/transactions/paid-for-me", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, ...expense }),
      });
      if (!response.ok) throw new Error();
      const saved = (await response.json()) as { id: string };
      setTransactions((current) => [
        ...current.filter((item) => item.id !== saved.id),
        toTransaction({ ...expense, id: saved.id }),
      ]);
    } catch {
      showToast("Couldn't save that expense. Try again.");
      return;
    }
    setEditingPaidForMe(null);
    // It won't be on screen when it belongs to another month.
    const savedMonth = monthOf(expense.date, startDay);
    showToast(
      savedMonth === month
        ? id
          ? "Expense updated"
          : "Expense added"
        : `Saved ${inMonth(savedMonth, startDay)}`,
    );
  }

  async function deletePaidForMe(id: string) {
    try {
      const response = await fetch("/api/transactions/paid-for-me", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) throw new Error();
    } catch {
      showToast("Couldn't delete that expense. Try again.");
      return;
    }
    setTransactions((current) => current.filter((item) => item.id !== id));
    setEditingPaidForMe(null);
    showToast("Expense deleted");
  }

  async function connectDemoInstitution(institution: DemoInstitution) {
    try {
      const response = await fetch("/api/plaid/demo-connect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ institution }),
      });
      if (!response.ok) throw new Error();
      await refreshFinancialData();
      finishConnecting("Test accounts added");
    } catch {
      showToast("Couldn't add those test accounts. Try again.");
    }
  }

  async function bankConnected(historyPending: boolean) {
    try {
      await refreshFinancialData();
    } catch {
      // The bank is saved. Its accounts appear on the next load or sync.
    }
    finishConnecting(
      historyPending
        ? "Connected. Older transactions will appear over the next few minutes."
        : "Bank connected",
    );
    if (historyPending) void followHistory();
  }

  function finishConnecting(message: string) {
    setShowConnect(false);
    setOnboarding(false);
    showToast(message);
  }

  const toastMessage = toast && (
    <div className="toast" role="status">
      <span className="toast-check">
        <Check size={14} strokeWidth={3} />
      </span>
      {toast}
    </div>
  );

  if (onboarding) {
    return (
      <>
        <Onboarding
          displayName={displayName}
          email={email}
          onConnect={connectDemoInstitution}
          onPlaidConnected={(historyPending) =>
            void bankConnected(historyPending)
          }
          onError={showToast}
          onSkip={() => setOnboarding(false)}
          onSignOut={() => void signOut()}
        />
        {toastMessage}
      </>
    );
  }

  return (
    <div className="app-frame">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <TopNav
        activeView={view}
        onNavigate={navigate}
        month={month}
        startDay={startDay}
        monthOptions={monthOptions}
        onMonthChange={setPickedMonth}
        onConnect={() => setShowConnect(true)}
        email={email}
        onSignOut={() => void signOut()}
        displayName={displayName}
        fullName={fullName}
      />

      <main className="main-shell" id="main-content">
        <div className="page-content">
          {loadState === "loading" && view !== "settings" && (
            <LoadingView view={view} displayName={displayName} />
          )}
          {loadState === "failed" && view !== "settings" && (
            <section className="empty-hero card" role="alert">
              <h1>Your accounts didn&apos;t load</h1>
              <p>Nothing has been lost. Check your connection and try again.</p>
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => {
                  setLoadState("loading");
                  void loadFinancialData();
                }}
              >
                <RefreshCw size={18} /> Try again
              </button>
            </section>
          )}
          {loadState === "ready" && view === "overview" && (
            <Overview
              month={month}
              startDay={startDay}
              summary={summary}
              categories={categories}
              accounts={accounts}
              transactions={transactions}
              selectedCategory={selectedOverviewCategory}
              onConnect={() => setShowConnect(true)}
              onCategorySelect={showCategoryTransactions}
              onSelectTransaction={openTransaction}
              today={today}
              onEditCard={setEditingCard}
              budget={budget}
              foundExpenses={foundExpenses}
              onEditBudget={() => setEditingBudget(true)}
              onTogglePaid={toggleExpensePaid}
              displayName={displayName}
            />
          )}
          {loadState === "ready" && view === "transactions" && (
            <TransactionsView
              month={month}
              startDay={startDay}
              transactions={visibleTransactions}
              categories={usedCategories}
              monthIsEmpty={monthTransactions.length === 0}
              accounts={accounts}
              onConnect={() => setShowConnect(true)}
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              categoryFilter={categoryFilter}
              accountFilter={accountFilter}
              onCategoryFilter={setCategoryFilter}
              onAccountFilter={setAccountFilter}
              hasSplits={
                splitOnly ||
                monthTransactions.some((item) => coveredAmount(item) > 0)
              }
              splitOnly={splitOnly}
              onSplitOnly={setSplitOnly}
              onSelectTransaction={openTransaction}
              onAddExpense={() => setEditingPaidForMe("new")}
              onExport={() => {
                downloadCsv(visibleTransactions, accounts, month, startDay);
                showToast(
                  `Exported ${visibleTransactions.length} transactions`,
                );
              }}
            />
          )}
          {loadState === "ready" && view === "accounts" && (
            <AccountsView
              accounts={accounts}
              syncing={syncing}
              onConnect={() => setShowConnect(true)}
              onSync={() => void syncAccounts()}
              onDisconnect={setPendingDisconnect}
              onReconnected={() => void syncAccounts()}
              onError={showToast}
            />
          )}
          {ASK_ENABLED && loadState === "ready" && view === "ask" && (
            <AskView
              month={month}
              startDay={startDay}
              transactions={transactions}
              aiEnabled={aiEnabled}
              onToast={showToast}
            />
          )}
          {view === "settings" && (
            <SettingsView
              accountCount={accounts.length}
              institutionCount={
                new Set(accounts.map((account) => account.institution)).size
              }
              theme={theme}
              onThemeChange={setTheme}
              startDay={startDay}
              savingStartDay={savingStartDay}
              onStartDayChange={(next) => void saveStartDay(next)}
              aiEnabled={aiEnabled}
              onAiEnabledChange={(next) => void saveAiEnabled(next)}
              onManage={() => navigate("accounts")}
              onConnect={() => setShowConnect(true)}
              onToast={showToast}
              email={email}
              onSignOut={() => void signOut()}
            />
          )}
        </div>
      </main>

      <TabBar activeView={view} onNavigate={navigate} />

      {showConnect && (
        <ConnectModal
          onClose={() => setShowConnect(false)}
          onConnect={connectDemoInstitution}
          onPlaidConnected={(historyPending) =>
            void bankConnected(historyPending)
          }
          onError={showToast}
        />
      )}
      {editingBudget && (
        <BudgetDialog
          budget={budget}
          found={foundExpenses}
          lastMonth={summary.previousSpending}
          onClose={() => setEditingBudget(false)}
          onSave={saveBudget}
        />
      )}
      {editingCard && (
        <CardDatesDialog
          card={editingCard}
          suggestedClose={suggestClosingDay(editingCard, transactions, today)}
          onClose={() => setEditingCard(null)}
          onSave={(dates) => saveCardDates(editingCard, dates)}
        />
      )}
      {editingPaidForMe && (
        <PaidForMeDialog
          expense={editingPaidForMe === "new" ? undefined : editingPaidForMe}
          today={today}
          people={pastPayers(transactions)}
          onClose={() => setEditingPaidForMe(null)}
          onSave={savePaidForMe}
          onDelete={deletePaidForMe}
        />
      )}
      {pendingDisconnect && (
        <DisconnectDialog
          account={pendingDisconnect}
          onCancel={() => setPendingDisconnect(null)}
          onConfirm={() => disconnectAccount(pendingDisconnect)}
        />
      )}
      {selectedTransaction && (
        <TransactionDrawer
          transaction={selectedTransaction}
          account={accounts.find(
            (account) => account.id === selectedTransaction.accountId,
          )}
          onClose={() => setSelectedTransaction(null)}
          transactions={transactions}
          onUpdateCategory={(id, category) => void updateCategory(id, category)}
          onSplit={(choice) => saveSplit(selectedTransaction, choice)}
        />
      )}
      {toastMessage}
    </div>
  );
}

/* ---------- navigation ---------- */

function MonthPicker({
  month,
  startDay,
  options,
  onChange,
}: {
  month: string;
  startDay: number;
  /** Selectable months as YYYY-MM, newest first. */
  options: string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(month.slice(0, 4));
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);

  const index = options.indexOf(month);
  const older = options[index + 1];
  const newer = index > 0 ? options[index - 1] : undefined;
  const years = [...new Set(options.map((option) => option.slice(0, 4)))];
  const yearIndex = years.indexOf(year);
  const olderYear = years[yearIndex + 1];
  const newerYear = yearIndex > 0 ? years[yearIndex - 1] : undefined;

  useEffect(() => {
    if (!open) return;
    selectedRef.current?.focus();
    function onPointer(event: PointerEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function step(value: string | undefined) {
    if (!value) return;
    setOpen(false);
    onChange(value);
  }

  return (
    <div
      className="month-picker"
      ref={pickerRef}
      onBlur={(event) => {
        // Tabbing out closes it; a null target is a click, handled above.
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setOpen(false);
        }
      }}
    >
      <div className="month-stepper" role="group" aria-label="Reporting month">
        <button
          type="button"
          aria-label={older ? `Show ${monthLabel(older, startDay)}` : "No earlier month"}
          disabled={!older}
          onClick={() => step(older)}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          type="button"
          className="month-trigger"
          ref={triggerRef}
          title="Choose a month"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setYear(month.slice(0, 4));
            setOpen(!open);
          }}
        >
          <span aria-live="polite">
            <span className="month-long">{monthName(month, startDay)}</span>
            <span className="month-short">
              {monthShortName(month, startDay)}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-label={newer ? `Show ${monthLabel(newer, startDay)}` : "No later month"}
          disabled={!newer}
          onClick={() => step(newer)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      {open && (
        <div className="month-popover" role="dialog" aria-label="Choose a month">
          <div className="month-popover-head">
            <button
              type="button"
              aria-label={olderYear ? `Show ${olderYear}` : "No earlier year"}
              disabled={!olderYear}
              onClick={() => olderYear && setYear(olderYear)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong aria-live="polite">{year}</strong>
            <button
              type="button"
              aria-label={newerYear ? `Show ${newerYear}` : "No later year"}
              disabled={!newerYear}
              onClick={() => newerYear && setYear(newerYear)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="month-grid">
            {Array.from({ length: 12 }, (_, position) => {
              const value = `${year}-${String(position + 1).padStart(2, "0")}`;
              const available = options.includes(value);
              return (
                <button
                  type="button"
                  key={value}
                  ref={value === month ? selectedRef : undefined}
                  aria-label={
                    available
                      ? monthLabel(value, startDay)
                      : `${monthLabel(value, startDay)}, no activity`
                  }
                  aria-pressed={value === month}
                  disabled={!available}
                  onClick={() => {
                    step(value);
                    triggerRef.current?.focus();
                  }}
                >
                  {monthShortName(value, startDay)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TopNav({
  activeView,
  onNavigate,
  month,
  startDay,
  monthOptions,
  onMonthChange,
  onConnect,
  email,
  onSignOut,
  displayName,
  fullName,
}: {
  activeView: View;
  onNavigate: (view: View) => void;
  month: string;
  startDay: number;
  monthOptions: string[];
  onMonthChange: (value: string) => void;
  onConnect: () => void;
  email: string;
  onSignOut: () => void;
  displayName: string;
  fullName: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const nameParts = (fullName || displayName).trim().split(/\s+/);
  const initials = (
    nameParts.length > 1
      ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`
      : nameParts[0].slice(0, 1)
  ).toUpperCase();

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <header className="topnav">
      <div className="topnav-inner">
        <button
          type="button"
          className="brand"
          onClick={() => onNavigate("overview")}
          aria-label="SpendLens home"
        >
          <span className="brand-word">
            spendlens<span>.</span>
          </span>
        </button>

        <nav className="pill-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`pill-nav-item ${activeView === item.id ? "is-active" : ""}`}
              aria-current={activeView === item.id ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="topnav-actions">
          <MonthPicker
            month={month}
            startDay={startDay}
            options={monthOptions}
            onChange={onMonthChange}
          />
          <button
            type="button"
            className="btn btn-primary connect-button"
            aria-label="Connect account"
            onClick={onConnect}
          >
            <Plus size={17} aria-hidden="true" />
            <span>Connect</span>
          </button>
          <div className="avatar-menu" ref={menuRef}>
            <button
              type="button"
              className="avatar"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`${displayName}'s menu`}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {initials}
            </button>
            {menuOpen && (
              <div className="menu" role="menu">
                <div className="menu-head">
                  <strong>{displayName}</strong>
                  <span>{email}</span>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate("settings");
                  }}
                >
                  <Settings size={17} /> Settings
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                >
                  <LogOut size={17} /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function TabBar({
  activeView,
  onNavigate,
}: {
  activeView: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <nav className="tabbar" aria-label="Primary navigation">
      {navItems.map((item) => (
        <button
          type="button"
          key={item.id}
          className={activeView === item.id ? "is-active" : ""}
          aria-current={activeView === item.id ? "page" : undefined}
          onClick={() => onNavigate(item.id)}
        >
          <item.icon size={21} strokeWidth={2.1} aria-hidden="true" />
          <span>{item.short}</span>
        </button>
      ))}
    </nav>
  );
}

/* ---------- loading ---------- */

/** A grey bar standing in for text or a figure that hasn't loaded. */
function Bone({ width, height }: { width: number | string; height: number }) {
  return <span className="bone" style={{ width, height }} />;
}

function BoneRows({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <div className="bone-row" key={index}>
      <span className="bone bone-logo" />
      <div>
        <Bone width={index % 2 ? "46%" : "62%"} height={15} />
        <Bone width={index % 2 ? "34%" : "28%"} height={12} />
      </div>
      <Bone width={68} height={18} />
    </div>
  ));
}

/** The page's outline, shown until the accounts arrive. */
function LoadingView({
  view,
  displayName,
}: {
  view: View;
  displayName: string;
}) {
  const overview = view === "overview";
  return (
    <div className={overview ? "overview" : undefined}>
      <section className="page-heading overview-heading">
        <div>
          {overview && (
            <p className="eyebrow eyebrow-plum">Good morning, {displayName}</p>
          )}
          <h1 className="loading-title" role="status">
            <span className="loading-ring spin" aria-hidden="true" />
            Loading your accounts…
          </h1>
        </div>
      </section>

      {overview ? (
        <div className="overview-grid" aria-hidden="true">
          <div className="card month-card">
            <div className="month-figures">
              <div className="bone-stack">
                <Bone width={150} height={15} />
                <Bone width="min(230px, 80%)" height={48} />
                <Bone width="min(260px, 90%)" height={14} />
              </div>
              <div className="month-totals">
                {[0, 1].map((item) => (
                  <div className="bone-stack" key={item}>
                    <Bone width="min(110px, 80%)" height={15} />
                    <Bone width="min(160px, 95%)" height={34} />
                  </div>
                ))}
              </div>
            </div>
            <span className="bone bone-bar" />
          </div>
          <div className="card payments-card">
            <div className="bone-stack bone-head">
              <Bone width={160} height={22} />
              <Bone width="75%" height={13} />
            </div>
            <BoneRows count={3} />
          </div>
          <div className="card categories-card">
            <div className="bone-stack bone-head">
              <Bone width="min(240px, 80%)" height={22} />
              <Bone width="min(280px, 90%)" height={13} />
            </div>
            <div className="tile-grid">
              {Array.from({ length: 6 }, (_, index) => (
                <span className="bone bone-tile" key={index} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="card list-card" aria-hidden="true">
          <BoneRows count={7} />
        </div>
      )}
    </div>
  );
}

/* ---------- overview ---------- */

/** Shown on any page that has nothing to show until a bank is connected. */
function ConnectFirst({
  title,
  onConnect,
  children,
}: {
  title: string;
  onConnect: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="empty-hero card">
      <span className="empty-hero-art" aria-hidden="true">
        <Plus size={28} />
      </span>
      <h1>{title}</h1>
      <p>{children}</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={onConnect}>
        <Plus size={18} /> Connect your first account
      </button>
    </section>
  );
}

/** What is left to spend this month, or how far over budget it went. */
function BudgetSummary({
  budget,
  month,
  transactions,
  end,
  today,
  onEdit,
  onTogglePaid,
  children,
}: {
  budget: Budget;
  month: string;
  /** The transactions of the month on screen. */
  transactions: Transaction[];
  /** The month's last day. */
  end: string;
  today: string;
  onEdit: () => void;
  /** Takes the expense's position in the budget. */
  onTogglePaid: (index: number) => Promise<void>;
  /** Shown beside the budget. */
  children: React.ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [showExpenses, setShowExpenses] = useState(false);
  const monthIsOver = end < today;
  const status = budgetStatus(budget, transactions, monthIsOver, month);
  const { fixed, other, left } = status;
  const expenses = status.expenses.map((expense, index) => ({
    ...expense,
    index,
  }));
  const over = left < 0;
  const daysLeft =
    Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000) + 1;
  const scale = Math.max(budget.amount, fixed + other);
  const paid = expenses.filter((expense) => expense.paid);
  const unpaid = expenses.filter((expense) => !expense.paid);
  const total = formatCurrency(budget.amount);

  const note = over
    ? fixed > budget.amount
      ? "Your fixed expenses alone are more than that."
      : !monthIsOver && unpaid.length > 0
        ? "That's with the fixed expenses still to come."
        : null
    : monthIsOver
      ? null
      : daysLeft === 1
        ? "Today is the last day of this month."
        : `About ${formatCurrency(left / daysLeft)} a day for the next ${daysLeft} days.`;

  // Each save sends the whole budget, so they go one at a time.
  async function toggle(index: number) {
    if (saving) return;
    setSaving(true);
    await onTogglePaid(index);
    setSaving(false);
  }

  return (
    <div className={`budget-summary ${over ? "is-over" : ""}`}>
      <div className="month-figures">
        <div>
          <span className="card-label">
            {over
              ? `Over your ${total} budget by`
              : monthIsOver
                ? `Left over from your ${total} budget`
                : `Left of your ${total} budget`}
          </span>
          <Money amount={Math.abs(left)} className="hero-money" />
          {note && <p>{note}</p>}
        </div>
        {children}
      </div>
      <span className="budget-bar" aria-hidden="true">
        <i className="is-fixed" style={{ width: `${(fixed / scale) * 100}%` }} />
        <i className="is-other" style={{ width: `${(other / scale) * 100}%` }} />
      </span>
      <div className="budget-foot">
        {expenses.length > 0 && (
          <button
            type="button"
            className="budget-toggle"
            aria-expanded={showExpenses}
            aria-controls="fixed-expenses"
            onClick={() => setShowExpenses(!showExpenses)}
          >
            <i className="dot is-fixed" /> Fixed expenses{" "}
            <strong className="num">{formatCurrency(fixed)}</strong>
            <span>
              {paid.length} of {expenses.length} paid
            </span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}
        <span>
          <i className="dot is-other" /> Everything else{" "}
          <strong className="num">{formatCurrency(other)}</strong>
        </span>
        <button type="button" className="btn btn-soft btn-sm" onClick={onEdit}>
          Edit budget
        </button>
      </div>
      {expenses.length > 0 && (
        <div id="fixed-expenses" className="expense-groups" hidden={!showExpenses}>
          <ExpenseGroup
            title={monthIsOver ? "No payment seen" : "Still to come"}
            hint="Paid one that isn't showing up? Select it to mark it as paid."
            expenses={unpaid}
            saving={saving}
            onToggle={toggle}
          />
          <ExpenseGroup
            title="Paid"
            expenses={paid}
            saving={saving}
            onToggle={toggle}
          />
        </div>
      )}
    </div>
  );
}

/** The paid or the unpaid fixed expenses, with their total. */
function ExpenseGroup({
  title,
  hint,
  expenses,
  saving,
  onToggle,
}: {
  title: string;
  hint?: string;
  expenses: Array<BudgetStatus["expenses"][number] & { index: number }>;
  saving: boolean;
  onToggle: (index: number) => void;
}) {
  if (expenses.length === 0) return null;
  const cost = ({ paid, amount }: BudgetStatus["expenses"][number]) =>
    paid?.amount ?? amount;
  return (
    <section className="expense-group">
      <h3>
        {title}
        <span className="num">
          {formatCurrency(expenses.reduce((sum, item) => sum + cost(item), 0))}
        </span>
      </h3>
      {hint && <p className="muted expense-hint">{hint}</p>}
      <ul>
        {expenses.map((expense) => {
          const { index, name, paid } = expense;
          const content = (
            <>
              <span className="expense-mark" aria-hidden="true">
                <Check size={14} strokeWidth={3} />
              </span>
              <span className="expense-name">
                <strong>{name}</strong>
                {paid && (
                  <small>
                    {paid.date ? `Paid ${shortDate(paid.date)}` : "Marked as paid"}
                  </small>
                )}
              </span>
            </>
          );
          return (
            <li key={index} className={paid ? "is-paid" : undefined}>
              {/* A payment that was found can't be unmarked. */}
              {paid?.date ? (
                <span className="expense-main">{content}</span>
              ) : (
                <button
                  type="button"
                  className="expense-main"
                  aria-label={`${name} paid`}
                  aria-pressed={Boolean(paid)}
                  title={paid ? "Undo mark as paid" : "Mark as paid"}
                  aria-disabled={saving}
                  onClick={() => onToggle(index)}
                >
                  {content}
                </button>
              )}
              <span className="num">{formatCurrency(cost(expense))}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What is left to pay on each card's latest statement, and by when. */
function CardPayments({
  accounts,
  transactions,
  today,
  onEdit,
}: {
  accounts: Account[];
  transactions: Transaction[];
  today: string;
  onEdit: (card: Account) => void;
}) {
  const cards = accounts
    .filter(({ type }) => type === "credit")
    .map((card) => ({
      card,
      statement:
        card.cardDates &&
        latestStatement(card, transactions, card.cardDates, today),
    }))
    // Whatever needs paying soonest comes first.
    .sort((a, b) => paymentOrder(a.statement) - paymentOrder(b.statement));
  if (cards.length === 0) return null;

  return (
    <article className="card payments-card">
      <div className="card-head">
        <div>
          <h2>Card payments</h2>
          <p>What&apos;s left to pay on your latest statements.</p>
        </div>
      </div>
      <ul className="payment-list">
        {cards.map(({ card, statement }) => (
          <li key={card.id}>
            <button
              type="button"
              className="payment-row"
              title="Change this card's dates"
              onClick={() => onEdit(card)}
            >
              <span
                className="institution-logo"
                style={{ background: card.color }}
                aria-hidden="true"
              >
                {card.institutionShort}
              </span>
              <span className="payment-name">
                <strong>
                  {card.name} ••{card.mask}
                </strong>
                <span>{paymentDetail(statement)}</span>
              </span>
              {statement ? (
                <span className="payment-left">
                  {statement.left > 0 && (
                    <strong className="num">
                      {formatCurrency(statement.left)}
                    </strong>
                  )}
                  <PaymentBadge statement={statement} />
                </span>
              ) : (
                <span className="btn btn-soft btn-sm">Add dates</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </article>
  );
}

function paymentOrder(statement: Statement | undefined) {
  if (!statement) return 2000;
  return statement.left > 0 ? statement.daysLeft : 1000;
}

function paymentDetail(statement: Statement | undefined) {
  if (!statement) return "Add its dates to see what's due and when";
  const { balance, left, daysLeft, dueOn, nextCloseOn } = statement;
  const next = `Next statement closes ${shortDate(nextCloseOn)}`;
  if (balance === 0) return next;
  if (left === 0) return `${formatCurrency(balance)} paid. ${next}`;
  const ofTotal =
    left < balance ? `, ${formatCurrency(balance - left)} already paid` : "";
  return daysLeft < 0
    ? `Was due ${shortDate(dueOn)}. No full payment seen yet`
    : `Due ${shortDate(dueOn)}${ofTotal}`;
}

function PaymentBadge({ statement }: { statement: Statement }) {
  const { balance, left, daysLeft } = statement;
  if (left === 0) {
    return (
      <span className="badge badge-good">
        {balance === 0 ? "Nothing due" : "Paid"}
      </span>
    );
  }
  const label =
    daysLeft < 0
      ? "Past due"
      : daysLeft === 0
        ? "Due today"
        : daysLeft === 1
          ? "Due tomorrow"
          : `${daysLeft} days left`;
  return (
    <span className={`badge ${daysLeft <= 5 ? "badge-warn" : ""}`}>{label}</span>
  );
}

function Overview({
  month,
  startDay,
  summary,
  categories,
  accounts,
  transactions,
  selectedCategory,
  onConnect,
  onCategorySelect,
  onSelectTransaction,
  today,
  onEditCard,
  budget,
  foundExpenses,
  onEditBudget,
  onTogglePaid,
  displayName,
}: {
  month: string;
  startDay: number;
  summary: ReturnType<typeof calculateMonthlySummary>;
  categories: ReturnType<typeof categoryBreakdown>;
  accounts: Account[];
  transactions: Transaction[];
  selectedCategory: string | null;
  onConnect: () => void;
  onCategorySelect: (category: string) => void;
  onSelectTransaction: (transaction: Transaction) => void;
  today: string;
  onEditCard: (card: Account) => void;
  budget: Budget | null;
  foundExpenses: FixedExpense[];
  onEditBudget: () => void;
  onTogglePaid: (index: number) => Promise<void>;
  displayName: string;
}) {
  const changeIsDown = summary.changePercent < 0;
  const kept = summary.net;
  const monthTransactions = transactionsForMonth(transactions, month, startDay);
  const selectedCategoryTransactions = selectedCategory
    ? monthTransactions
        .filter(
          (transaction) =>
            !transaction.excluded &&
            normalizeSpendingCategory(transaction.category) ===
              selectedCategory,
        )
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const selectedCategorySummary = selectedCategory
    ? categories.find((category) => category.category === selectedCategory)
    : undefined;
  const end = monthRange(month, startDay).end;
  const overBudget =
    budget !== null &&
    budgetStatus(budget, monthTransactions, end < today, month).left < 0;
  const tone =
    monthTransactions.length === 0
      ? `Nothing ${inMonth(month, startDay)} yet.`
      : overBudget
        ? `${monthName(month, startDay)} is over budget.`
        : kept < 0
          ? `${monthName(month, startDay)} has been a heavier month.`
          : changeIsDown
            ? `${monthName(month, startDay)} is looking good.`
            : `${monthName(month, startDay)} is on track.`;

  if (monthTransactions.length === 0 && accounts.length === 0) {
    return (
      <div className="overview">
        <ConnectFirst title={`Good morning, ${displayName}`} onConnect={onConnect}>
          Connect a bank or card and SpendLens will show where your money goes,
          month by month.
        </ConnectFirst>
      </div>
    );
  }

  const totals = (
    <dl className="month-totals">
      <div>
        <dt>Spent this month</dt>
        <dd className="num">{formatCurrency(summary.spending)}</dd>
      </div>
      <div>
        <dt>Came in</dt>
        <dd className="num">{formatCurrency(summary.income)}</dd>
      </div>
      {summary.covered > 0 && (
        <div className="covered-total">
          <dt>
            Covered for others
            <small>Not part of what you spent</small>
          </dt>
          <dd className="num">{formatCurrency(summary.covered)}</dd>
        </div>
      )}
    </dl>
  );

  return (
    <div className="overview">
      <section className="page-heading overview-heading">
        <div>
          <p className="eyebrow eyebrow-plum">Good morning, {displayName}</p>
          <h1>{tone}</h1>
        </div>
      </section>

      <section className="overview-grid" aria-label="Monthly summary">
        <article className="card month-card">
          {budget ? (
            <BudgetSummary
              budget={budget}
              month={month}
              transactions={monthTransactions}
              end={end}
              today={today}
              onEdit={onEditBudget}
              onTogglePaid={onTogglePaid}
            >
              {totals}
            </BudgetSummary>
          ) : (
            totals
          )}
          {!budget && (
            <div className="budget-prompt">
              <p>
                {foundExpenses.length > 0
                  ? `Set a budget to see what's left to spend. SpendLens found ${foundExpenses.length} monthly ${foundExpenses.length === 1 ? "payment" : "payments"} to start from.`
                  : "Set a budget to see what's left to spend."}
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onEditBudget}
              >
                Set a budget
              </button>
            </div>
          )}
        </article>

        <CardPayments
          accounts={accounts}
          transactions={transactions}
          today={today}
          onEdit={onEditCard}
        />

        <article
          className={`card categories-card ${selectedCategory ? "is-focused" : ""}`}
        >
          {selectedCategory ? (
            <section
              className="category-focus-view"
              id="category-transaction-list"
              aria-labelledby="category-focus-title"
              data-cat={categoryKey(selectedCategory)}
            >
              <header className="category-focus-header">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Back to all categories"
                  onClick={() => onCategorySelect(selectedCategory)}
                >
                  <ArrowLeft size={19} />
                </button>
                <span className="cat-blob" aria-hidden="true">
                  <CategoryIcon category={selectedCategory} size={22} />
                </span>
                <div className="category-focus-title">
                  <h2 id="category-focus-title">{selectedCategory}</h2>
                  <p>
                    {selectedCategoryTransactions.length}{" "}
                    {selectedCategoryTransactions.length === 1
                      ? "transaction"
                      : "transactions"}{" "}
                    {inMonthOfYear(month, startDay)}
                  </p>
                </div>
                <div className="category-focus-total">
                  <Money amount={selectedCategorySummary?.amount ?? 0} />
                  <span>
                    {summary.spending > 0 && selectedCategorySummary
                      ? `${((selectedCategorySummary.amount / summary.spending) * 100).toFixed(0)}% of spending`
                      : "Total spent"}
                  </span>
                </div>
              </header>
              <TransactionList
                transactions={selectedCategoryTransactions}
                accounts={accounts}
                onSelect={onSelectTransaction}
              />
              {selectedCategoryTransactions.length === 0 && (
                <div className="empty-inline">
                  No transactions in this category {inMonthOfYear(month, startDay)}.
                </div>
              )}
            </section>
          ) : (
            <div className="category-overview-state">
              <div className="card-head">
                <div>
                  <h2>Where your money went</h2>
                  <p>Every spending category from this month.</p>
                </div>
              </div>
              {categories.length === 0 ? (
                <div className="empty-inline">
                  No settled spending {inMonthOfYear(month, startDay)} yet.
                </div>
              ) : (
                <div className="tile-grid">
                  {categories.map((category) => (
                    <button
                      type="button"
                      className="tile"
                      data-cat={categoryKey(category.category)}
                      key={category.category}
                      onClick={() => onCategorySelect(category.category)}
                      aria-expanded="false"
                      aria-controls="category-transaction-list"
                      aria-label={`View ${category.category} transactions, ${formatCurrency(category.amount)}`}
                    >
                      <span className="cat-blob" aria-hidden="true">
                        <CategoryIcon category={category.category} size={18} />
                      </span>
                      <span className="tile-main">
                        <span className="tile-name">{category.category}</span>
                        <span className="tile-amount">
                          {formatCurrency(category.amount)}
                        </span>
                      </span>
                      <span className="tile-share">
                        {summary.spending > 0
                          ? `${Math.round((category.amount / summary.spending) * 100)}%`
                          : ""}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}

/* ---------- transactions ---------- */

function TransactionsView({
  month,
  startDay,
  transactions,
  categories,
  monthIsEmpty,
  accounts,
  searchTerm,
  onSearchChange,
  categoryFilter,
  accountFilter,
  onCategoryFilter,
  onAccountFilter,
  hasSplits,
  splitOnly,
  onSplitOnly,
  onSelectTransaction,
  onAddExpense,
  onExport,
  onConnect,
}: {
  month: string;
  startDay: number;
  transactions: Transaction[];
  categories: string[];
  /** True when the month has no activity at all, whatever the filters. */
  monthIsEmpty: boolean;
  accounts: Account[];
  searchTerm: string;
  onSearchChange: (value: string) => void;
  categoryFilter: string;
  accountFilter: string;
  onCategoryFilter: (value: string) => void;
  onAccountFilter: (value: string) => void;
  /** Whether the month has expenses shared with others. */
  hasSplits: boolean;
  splitOnly: boolean;
  onSplitOnly: (value: boolean) => void;
  onSelectTransaction: (transaction: Transaction) => void;
  onAddExpense: () => void;
  onExport: () => void;
  onConnect: () => void;
}) {
  if (accounts.length === 0 && monthIsEmpty) {
    return (
      <ConnectFirst title="No transactions yet" onConnect={onConnect}>
        Connect a bank or card and your transactions will appear here.
      </ConnectFirst>
    );
  }

  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  const groups: Array<{ date: string; items: Transaction[] }> = [];
  for (const transaction of sorted) {
    const last = groups[groups.length - 1];
    if (last?.date === transaction.date) last.items.push(transaction);
    else groups.push({ date: transaction.date, items: [transaction] });
  }
  const spending = transactions.filter(
    (transaction) =>
      transaction.amount < 0 &&
      transaction.status === "posted" &&
      !transaction.excluded,
  );
  const spendingInView = Math.abs(
    spending.reduce((total, transaction) => total + ownAmount(transaction), 0),
  );
  const coveredInView = spending.reduce(
    (total, transaction) => total + coveredAmount(transaction),
    0,
  );
  const filtersActive =
    categoryFilter !== "All categories" ||
    accountFilter !== "All accounts" ||
    splitOnly ||
    searchTerm !== "";

  return (
    <>
      <section className="page-heading page-heading-row">
        <div>
          <p className="eyebrow">All activity</p>
          <h1>Transactions</h1>
          <p>
            {transactions.length}{" "}
            {transactions.length === 1 ? "transaction" : "transactions"}{" "}
            {accounts.length > 0 &&
              `across ${accounts.length} ${accounts.length === 1 ? "account" : "accounts"} `}
            {inMonthOfYear(month, startDay)}.
          </p>
        </div>
        <div className="heading-aside">
          <p className="view-total" aria-live="polite">
            <span>Spending in view</span>
            <strong className="num">{formatCurrency(spendingInView)}</strong>
            {coveredInView > 0 && (
              <span>{formatCurrency(coveredInView)} covered for others</span>
            )}
          </p>
          <div className="heading-actions">
            <button
              type="button"
              className="btn btn-soft"
              onClick={onExport}
              disabled={transactions.length === 0}
            >
              <Download size={17} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onAddExpense}
            >
              <Plus size={17} /> Add expense
            </button>
          </div>
        </div>
      </section>

      {!monthIsEmpty && (
        <>
          <section className="filters" aria-label="Filters">
            <label className="search-pill">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search transactions"
                value={searchTerm}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Search merchants or statements"
              />
              {searchTerm && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => onSearchChange("")}
                >
                  <X size={15} />
                </button>
              )}
            </label>
            <label className="select-pill">
              <span className="sr-only">Filter by account</span>
              <select
                value={accountFilter}
                onChange={(event) => onAccountFilter(event.target.value)}
              >
                <option>All accounts</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} •{account.mask}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
            {filtersActive && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onCategoryFilter("All categories");
                  onAccountFilter("All accounts");
                  onSplitOnly(false);
                  onSearchChange("");
                }}
              >
                Clear filters
              </button>
            )}
          </section>

          <div className="chip-row" role="group" aria-label="Filter by category">
            <button
              type="button"
              className={`chip ${categoryFilter === "All categories" ? "is-on" : ""}`}
              aria-pressed={categoryFilter === "All categories"}
              onClick={() => onCategoryFilter("All categories")}
            >
              All
            </button>
            {hasSplits && (
              <button
                type="button"
                className={`chip ${splitOnly ? "is-on" : ""}`}
                aria-pressed={splitOnly}
                onClick={() => onSplitOnly(!splitOnly)}
              >
                Split with others
              </button>
            )}
            {categories.map((category) => (
              <button
                type="button"
                key={category}
                data-cat={categoryKey(category)}
                className={`chip chip-cat ${categoryFilter === category ? "is-on" : ""}`}
                aria-pressed={categoryFilter === category}
                onClick={() =>
                  onCategoryFilter(
                    categoryFilter === category ? "All categories" : category,
                  )
                }
              >
                {category}
              </button>
            ))}
          </div>
        </>
      )}

      {groups.length === 0 ? (
        <div className="card empty-state">
          <span className="empty-art" aria-hidden="true">
            <Search size={24} />
          </span>
          <h3>
            {monthIsEmpty
              ? `Nothing ${inMonth(month, startDay)} yet`
              : "No matching transactions"}
          </h3>
          <p>
            {monthIsEmpty
              ? "New transactions appear here after your bank shares them."
              : "Try clearing a filter or searching for another merchant."}
          </p>
        </div>
      ) : (
        <div className="day-groups">
          {groups.map((group) => (
            <section className="day-group" key={group.date}>
              <h2 className="day-heading">{dayHeading(group.date)}</h2>
              <div className="card list-card">
                <TransactionList
                  transactions={group.items}
                  accounts={accounts}
                  onSelect={onSelectTransaction}
                  detailed
                />
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function TransactionList({
  transactions,
  accounts,
  onSelect,
  detailed = false,
}: {
  transactions: Transaction[];
  accounts: Account[];
  onSelect: (transaction: Transaction) => void;
  detailed?: boolean;
}) {
  return (
    <div className={`transaction-list ${detailed ? "is-detailed" : ""}`}>
      {transactions.map((transaction) => {
        const account = accounts.find(
          (item) => item.id === transaction.accountId,
        );
        const shared = coveredAmount(transaction) > 0;
        const categoryLabel =
          normalizeSpendingCategory(transaction.category) ??
          transaction.category;
        return (
          <button
            type="button"
            className="transaction-row"
            key={transaction.id}
            onClick={() => onSelect(transaction)}
          >
            <MerchantLogo transaction={transaction} />
            <span className="transaction-main">
              <strong>{transaction.merchant}</strong>
              <span className="transaction-sub">
                <span
                  className={`cat-pill ${transaction.status === "pending" ? "is-pending" : ""}`}
                  data-cat={categoryKey(transaction.category)}
                >
                  {transaction.status === "pending" && "Pending · "}
                  {categoryLabel}
                </span>
                {transaction.excluded && (
                  <span className="muted small">Not counted</span>
                )}
                {shared && (
                  <span className="split-pill">
                    <Users size={13} strokeWidth={2.5} aria-hidden="true" />
                    {transaction.split?.people
                      ? `Split ${transaction.split.people} ways`
                      : "Split"}
                  </span>
                )}
                {transaction.paidBy && (
                  <span className="paid-by-pill">
                    <span>Paid by {transaction.paidBy}</span>
                  </span>
                )}
                {!detailed && (
                  <span className="muted small">{shortDate(transaction.date)}</span>
                )}
              </span>
            </span>
            {detailed && (
              <span className="transaction-account">
                {account && (
                  <>
                    {account.name}
                    <small>••{account.mask}</small>
                  </>
                )}
              </span>
            )}
            <span
              className={`transaction-amount num ${transaction.amount > 0 ? "amount-positive" : ""}`}
            >
              {formatCurrency(ownAmount(transaction), { showSign: true })}
              {shared && (
                <small>of {formatCurrency(Math.abs(transaction.amount))}</small>
              )}
            </span>
            <ChevronRight className="transaction-chevron" size={16} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/* ---------- accounts ---------- */

function AccountsView({
  accounts,
  syncing,
  onConnect,
  onSync,
  onDisconnect,
  onReconnected,
  onError,
}: {
  accounts: Account[];
  syncing: boolean;
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: (account: Account) => void;
  onReconnected: () => void;
  onError: (message: string) => void;
}) {
  const realBanks = useContext(RealBanksContext);
  if (accounts.length === 0) {
    return (
      <ConnectFirst title="No accounts yet" onConnect={onConnect}>
        Connect a bank or card and its balance will appear here.
      </ConnectFirst>
    );
  }

  const isDebt = (account: Account) =>
    account.type === "credit" || account.type === "loan";
  const cash = accounts
    .filter((account) => !isDebt(account))
    .reduce((total, account) => total + account.balance, 0);
  const owed = Math.max(
    0,
    -accounts
      .filter(isDebt)
      .reduce((total, account) => total + account.balance, 0),
  );
  const cashShare = cash + owed > 0 ? (cash / (cash + owed)) * 100 : 100;
  const institutions = new Set(accounts.map((account) => account.institution))
    .size;

  return (
    <>
      <section className="page-heading page-heading-row">
        <div>
          <p className="eyebrow">Connected money</p>
          <h1>Accounts</h1>
          <p>
            {accounts.length} {accounts.length === 1 ? "account" : "accounts"} at{" "}
            {institutions} {institutions === 1 ? "institution" : "institutions"},
            read-only.
          </p>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className={`btn btn-soft ${syncing ? "is-loading" : ""}`}
            onClick={onSync}
            disabled={syncing}
          >
            <RefreshCw size={16} className={syncing ? "spin" : ""} />
            {syncing ? "Syncing…" : "Sync all"}
          </button>
          <button type="button" className="btn btn-primary" onClick={onConnect}>
            <Plus size={17} /> Connect account
          </button>
        </div>
      </section>

      <section className="card net-card">
        <div>
          <span className="card-label">Combined balance</span>
          <Money amount={totalNetWorth(accounts)} className="hero-money" />
          <small>
            Across {accounts.length} connected{" "}
            {accounts.length === 1 ? "account" : "accounts"}
          </small>
        </div>
        <div className="net-split">
          <span className="net-bar" aria-hidden="true">
            <i style={{ width: `${cashShare}%` }} />
          </span>
          <span className="net-legend">
            <span>
              <i className="dot dot-cash" /> Cash{" "}
              <strong className="num">{formatCurrency(cash)}</strong>
            </span>
            <span>
              <i className="dot dot-owed" />{" "}
              {accounts.some(({ type }) => type === "loan")
                ? "Owed"
                : "Owed on credit"}{" "}
              <strong className="num">{formatCurrency(owed)}</strong>
            </span>
          </span>
        </div>
      </section>

      <section className="account-grid">
        {accounts.map((account) => {
          const isOwed = isDebt(account) && account.balance <= 0;
          return (
            <article className="card account-card" key={account.id}>
              <div className="account-card-top">
                <span
                  className="institution-logo"
                  style={{ background: account.color }}
                  aria-hidden="true"
                >
                  {account.institutionShort}
                </span>
                <div>
                  <strong>{account.name}</strong>
                  <span>
                    {account.institution} ••{account.mask}
                  </span>
                </div>
              </div>
              <div className="account-balance">
                <span className="card-label">
                  {isOwed ? "Owed" : "Balance"}
                </span>
                <strong className={`num ${isOwed ? "amount-owed" : ""}`}>
                  {formatCurrency(Math.abs(account.balance))}
                </strong>
                {account.type === "credit" && account.available !== undefined && (
                  <small className="muted">
                    {formatCurrency(account.available)} available
                  </small>
                )}
              </div>
              <div className="account-meta">
                <span className="badge">
                  {accountTypeLabels[account.type]}
                </span>
                <span className="account-synced">
                  <span className="status-dot" aria-hidden="true" />
                  Synced {account.lastSynced}
                </span>
              </div>
              {account.needsReconnect && (
                <div className="account-alert">
                  <p>
                    {account.institution} needs you to sign in again before it
                    shares new activity.
                  </p>
                  <PlaidReconnectButton
                    accountId={account.id}
                    institution={account.institution}
                    onReconnected={onReconnected}
                    onError={onError}
                  />
                </div>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm disconnect-button"
                aria-label={`Disconnect ${account.institution}`}
                onClick={() => onDisconnect(account)}
              >
                <Unlink size={15} /> Disconnect
              </button>
            </article>
          );
        })}
        <button type="button" className="add-account-card" onClick={onConnect}>
          <span aria-hidden="true">
            <Plus size={22} />
          </span>
          <strong>Connect another account</strong>
          <small>
            {realBanks
              ? "Add another bank or card through Plaid"
              : "Use Plaid Sandbox to add a bank or card"}
          </small>
        </button>
      </section>
    </>
  );
}

/* ---------- ask ---------- */

function AskView({
  month,
  startDay,
  transactions,
  aiEnabled,
  onToast,
}: {
  month: string;
  startDay: number;
  transactions: Transaction[];
  aiEnabled: boolean | null;
  onToast: (message: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<
    Array<{ role: "user" | "assistant"; text: string }>
  >([
    {
      role: "assistant",
      text: `I can help you understand your activity ${inMonthOfYear(month, startDay)}. I only use read-only, user-scoped financial summaries.`,
    },
  ]);
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const realBanks = useContext(RealBanksContext);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, thinking]);

  async function ask(value: string) {
    const trimmed = value.trim();
    if (!trimmed || thinking) return;
    setMessages((current) => [...current, { role: "user", text: trimmed }]);
    setQuestion("");
    setThinking(true);
    try {
      const response = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: trimmed, month }),
      });
      const payload = (await response.json()) as {
        answer?: string;
        error?: string;
      };
      if (!response.ok || !payload.answer) {
        throw new Error(payload.error ?? "Unable to answer");
      }
      setMessages((current) => [
        ...current,
        { role: "assistant", text: payload.answer! },
      ]);
    } catch {
      const answer = answerFinancialQuestion(
        trimmed,
        transactions,
        month,
        startDay,
      );
      setMessages((current) => [
        ...current,
        { role: "assistant", text: answer },
      ]);
    } finally {
      setThinking(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <section className="ask-layout">
      <div className="ask-intro">
        <span className="lens-icon lens-icon-lg" aria-hidden="true">
          <Sparkles size={22} />
        </span>
        <p className="eyebrow eyebrow-plum">AI financial assistant</p>
        <h1>Ask your money a question.</h1>
        <p>
          Plain answers drawn from your connected transactions, with the
          numbers to back them up.
        </p>
        <div className="suggestion-list">
          <span className="card-label">Try asking</span>
          {suggestedQuestions.map((suggestion) => (
            <button
              type="button"
              key={suggestion}
              onClick={() => void ask(suggestion)}
              disabled={thinking}
            >
              <MessageCircleMore size={17} aria-hidden="true" />
              <span>{suggestion}</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="privacy-note">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>Private by design</strong>
            <span>
              Account credentials and Plaid tokens are never sent to the model.
            </span>
          </div>
        </div>
      </div>
      <div className="card chat-panel">
        <div className="chat-header">
          <div>
            <span className="brand-mark brand-mark-sm" aria-hidden="true">
              <span className="brand-lens" />
            </span>
            <div>
              <strong>SpendLens</strong>
              <span className="chat-status">
                <i className={aiEnabled === false ? "is-off" : ""} />{" "}
                {thinking
                  ? "Thinking…"
                  : aiEnabled === false
                    ? "AI is off · simple answers"
                    : "Ready"}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setMessages((current) => current.slice(0, 1));
              onToast("Conversation cleared");
            }}
            disabled={messages.length <= 1}
          >
            <RefreshCw size={15} /> Clear
          </button>
        </div>
        <div className="chat-messages" aria-live="polite">
          {messages.map((message, index) => (
            <div
              className={`chat-message chat-${message.role}`}
              key={`${message.role}-${index}`}
            >
              <div className="bubble">
                <p>{message.text}</p>
                {message.role === "assistant" && index > 0 && (
                  <span className="answer-source">
                    Based on your connected{realBanks ? "" : " Sandbox"}{" "}
                    transactions
                  </span>
                )}
              </div>
            </div>
          ))}
          {thinking && (
            <div className="chat-message chat-assistant">
              <div className="bubble thinking-dots" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
        <div className="chat-suggestions">
          {suggestedQuestions.map((suggestion) => (
            <button
              type="button"
              className="chip"
              key={suggestion}
              onClick={() => void ask(suggestion)}
              disabled={thinking}
            >
              {suggestion}
            </button>
          ))}
        </div>
        <form className="chat-composer" onSubmit={submit}>
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about spending, income or merchants…"
            aria-label="Question for SpendLens"
          />
          <button
            type="submit"
            aria-label="Send question"
            disabled={!question.trim() || thinking}
          >
            <Send size={17} />
          </button>
        </form>
        <p className="chat-disclaimer">
          SpendLens provides informational insights, not financial advice.
        </p>
      </div>
    </section>
  );
}

/* ---------- settings ---------- */

function SettingsView({
  accountCount,
  institutionCount,
  theme,
  onThemeChange,
  startDay,
  savingStartDay,
  onStartDayChange,
  aiEnabled,
  onAiEnabledChange,
  onManage,
  onConnect,
  onToast,
  email,
  onSignOut,
}: {
  accountCount: number;
  institutionCount: number;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  startDay: number;
  savingStartDay: boolean;
  onStartDayChange: (startDay: number) => void;
  aiEnabled: boolean | null;
  onAiEnabledChange: (next: boolean) => void;
  onManage: () => void;
  onConnect: () => void;
  onToast: (message: string) => void;
  email: string;
  onSignOut: () => void;
}) {
  const realBanks = useContext(RealBanksContext);
  const themes: Array<{ id: Theme; label: string; icon: typeof Sun }> = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "System", icon: Monitor },
  ];

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">Preferences</p>
          <h1>Settings</h1>
          <p>
            {ASK_ENABLED
              ? "Connected data, the assistant, months, appearance and your session."
              : "Connected data, months, appearance and your session."}
          </p>
        </div>
      </section>
      <section className="settings-layout">
        <h2 className="settings-group">Your data</h2>
        <article className="card settings-card">
          <span className="settings-icon" aria-hidden="true">
            <Landmark size={19} />
          </span>
          <div>
            <h3>Connected accounts</h3>
            <p>
              {accountCount} {accountCount === 1 ? "account" : "accounts"} at{" "}
              {institutionCount}{" "}
              {institutionCount === 1 ? "institution" : "institutions"}
              {realBanks ? ", read-only." : ", all Sandbox connections."}
            </p>
          </div>
          <div className="settings-actions">
            <button type="button" className="btn btn-soft" onClick={onManage}>
              Manage accounts
            </button>
            <button type="button" className="btn btn-ghost" onClick={onConnect}>
              Connect
            </button>
          </div>
        </article>
        {ASK_ENABLED && (
          <article className="card settings-card">
            <span className="settings-icon" aria-hidden="true">
              <Sparkles size={19} />
            </span>
            <div>
              <h3 id="ai-toggle-label">AI-powered insights</h3>
              <p>
                Let an AI model read your spending, transactions and balances to
                answer questions in Ask SpendLens. When this is off, nothing is
                sent to it and you get simpler built-in answers.
              </p>
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                aria-labelledby="ai-toggle-label"
                checked={aiEnabled ?? false}
                disabled={aiEnabled === null}
                onChange={(event) => onAiEnabledChange(event.target.checked)}
              />
              <span />
            </label>
          </article>
        )}
        <article className="card settings-card">
          <span className="settings-icon" aria-hidden="true">
            <ShieldCheck size={19} />
          </span>
          <div>
            <h3>Privacy and data</h3>
            <p>Review retention or export everything SpendLens has imported.</p>
          </div>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => onToast("Data export prepared")}
          >
            Export data
          </button>
        </article>

        <h2 className="settings-group">Months</h2>
        <article className="card settings-card">
          <span className="settings-icon" aria-hidden="true">
            <CalendarDays size={19} />
          </span>
          <div>
            <h3 id="start-day-label">Month starts on</h3>
            <p id="start-day-hint">
              {startDay === 1
                ? "Pick another day to match a card statement."
                : `Each month runs from the ${ordinal(startDay)} to the ${ordinal(startDay - 1)} of the next month.`}
            </p>
          </div>
          <div className="select-pill start-day">
            <select
              aria-labelledby="start-day-label"
              aria-describedby="start-day-hint"
              value={startDay}
              disabled={savingStartDay}
              onChange={(event) => onStartDayChange(Number(event.target.value))}
            >
              {Array.from({ length: LAST_START_DAY }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {ordinal(index + 1)}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </div>
        </article>

        <h2 className="settings-group">Appearance</h2>
        <article className="card settings-card">
          <span className="settings-icon" aria-hidden="true">
            <Sun size={19} />
          </span>
          <div>
            <h3>Theme</h3>
            <p>System follows your device&apos;s light or dark setting.</p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {themes.map((option) => (
              <button
                type="button"
                role="radio"
                key={option.id}
                aria-checked={theme === option.id}
                className={theme === option.id ? "is-on" : ""}
                onClick={() => onThemeChange(option.id)}
              >
                <option.icon size={15} aria-hidden="true" />
                {option.label}
              </button>
            ))}
          </div>
        </article>

        <h2 className="settings-group">Session</h2>
        <article className="card settings-card">
          <span className="settings-icon" aria-hidden="true">
            <LogOut size={19} />
          </span>
          <div>
            <h3>Sign out</h3>
            <p>Signed in as {email}</p>
          </div>
          <button type="button" className="btn btn-soft" onClick={onSignOut}>
            Sign out
          </button>
        </article>
        <p className="sandbox-note">
          <ShieldCheck size={16} aria-hidden="true" />
          {realBanks
            ? "Read-only: SpendLens can't move your money, and never sees or stores bank passwords."
            : "Sandbox protected: SpendLens only sees simulated bank data and never stores bank passwords."}
        </p>
      </section>
    </>
  );
}

/* ---------- overlays ---------- */

function useEscape(onEscape: () => void) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onEscape();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape]);
}

type DemoInstitution = "sample" | "rbc" | "scotia";

type ConnectOptionsProps = {
  onConnect: (institution: DemoInstitution) => Promise<void>;
  onPlaidConnected: (historyPending: boolean) => void;
  onError: (message: string) => void;
};

const demoInstitutions: {
  id: DemoInstitution;
  badge: string;
  color: string;
  name: string;
  detail: string;
}[] = [
  {
    id: "sample",
    badge: "Aa",
    color: "#6b4fd8",
    name: "Sample accounts",
    detail: "Three made-up accounts with transactions",
  },
  {
    id: "rbc",
    badge: "RBC",
    color: "#1d55a5",
    name: "RBC Royal Bank",
    detail: "One made-up chequing account",
  },
  {
    id: "scotia",
    badge: "S",
    color: "#d94c45",
    name: "Scotiabank",
    detail: "One made-up chequing account",
  },
];

function ConnectOptions({
  onConnect,
  onPlaidConnected,
  onError,
}: ConnectOptionsProps) {
  const realBanks = useContext(RealBanksContext);
  const [adding, setAdding] = useState(false);

  async function add(institution: DemoInstitution) {
    setAdding(true);
    await onConnect(institution);
    setAdding(false);
  }

  return (
    <>
      <div className="institution-options">
        <PlaidLinkButton
          realBanks={realBanks}
          onConnected={onPlaidConnected}
          onError={onError}
        />
        {!realBanks &&
          demoInstitutions.map(({ id, badge, color, name, detail }) => (
            <button
              key={id}
              type="button"
              disabled={adding}
              onClick={() => void add(id)}
            >
              <span style={{ background: color }}>{badge}</span>
              <div>
                <strong>{name}</strong>
                <small>{detail}</small>
              </div>
              <ChevronRight size={18} />
            </button>
          ))}
      </div>
      <div className="modal-security">
        <ShieldCheck size={18} aria-hidden="true" />
        <p>
          {realBanks
            ? "You sign in with Plaid, not SpendLens. SpendLens never sees or stores bank passwords."
            : "This is test mode, so no real bank is used. SpendLens never sees or stores bank passwords."}
        </p>
      </div>
    </>
  );
}

/** The step between creating an account and seeing the dashboard. */
function Onboarding({
  displayName,
  email,
  onSkip,
  onSignOut,
  ...connect
}: ConnectOptionsProps & {
  displayName: string;
  email: string;
  onSkip: () => void;
  onSignOut: () => void;
}) {
  return (
    <main className="auth-page">
      <div className="card auth-card onboarding-card">
        <span className="brand-word">
          spendlens<span>.</span>
        </span>
        <ol className="onboarding-steps">
          <li>
            <span>
              <Check size={14} strokeWidth={3} aria-hidden="true" />
            </span>
            Account created
          </li>
          <li aria-current="step">
            <span aria-hidden="true">2</span>
            Connect your bank
          </li>
        </ol>
        <h1>Welcome, {displayName}. Let&apos;s connect your bank.</h1>
        <p>
          SpendLens uses your own transactions to show where your money goes.
          It can read them, but it can never move your money.
        </p>
        <ConnectOptions {...connect} />
        <button type="button" className="btn btn-ghost" onClick={onSkip}>
          Skip for now
        </button>
        <p className="auth-switch">
          Signed in as {email}.{" "}
          <button type="button" onClick={onSignOut}>
            Sign out
          </button>
        </p>
      </div>
    </main>
  );
}

function ConnectModal({
  onClose,
  onConnect,
  onPlaidConnected,
  onError,
}: ConnectOptionsProps & { onClose: () => void }) {
  const realBanks = useContext(RealBanksContext);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEscape(onClose);
  useEffect(() => closeRef.current?.focus(), []);

  return (
    <div className="modal-layer" role="presentation">
      <button
        type="button"
        className="scrim"
        onClick={onClose}
        aria-label="Close"
        tabIndex={-1}
      />
      <section
        className="modal connect-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-title"
      >
        <div className="modal-header">
          <div>
            {!realBanks && <span className="badge badge-plum">Sandbox</span>}
            <h2 id="connect-title">Connect a bank or card</h2>
            <p>
              {realBanks
                ? "Your bank shares balances and transactions, read-only."
                : "Pick a simulated institution. Nothing real is touched."}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
            ref={closeRef}
          >
            <X size={19} />
          </button>
        </div>
        <ConnectOptions
          onConnect={onConnect}
          onPlaidConnected={onPlaidConnected}
          onError={onError}
        />
      </section>
    </div>
  );
}

type ExpenseRow = Omit<FixedExpense, "amount"> & { key: number; amount: string };

/** Reads what someone typed, such as "$1,200.50". Null if it isn't an amount. */
function readAmount(text: string) {
  const amount = Number(text.replace(/[$,\s]/g, ""));
  return amount > 0 ? Math.round(amount * 100) / 100 : null;
}

/** Starts from the expenses SpendLens found. Nothing counts until it's saved. */
function BudgetDialog({
  budget,
  found,
  lastMonth,
  onClose,
  onSave,
}: {
  budget: Budget | null;
  found: FixedExpense[];
  /** What was spent the month before. */
  lastMonth: number;
  onClose: () => void;
  onSave: (budget: Budget | null) => Promise<void>;
}) {
  const [amount, setAmount] = useState(budget ? String(budget.amount) : "");
  const [rows, setRows] = useState<ExpenseRow[]>(() =>
    (budget?.fixedExpenses ?? found).map((expense, key) => ({
      ...expense,
      key,
      amount: expense.amount.toFixed(2),
    })),
  );
  const nextKey = useRef(rows.length);
  const [busy, setBusy] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useEscape(close);
  useEffect(() => amountRef.current?.focus(), []);

  // An empty row someone added by mistake shouldn't stop them saving.
  const filled = rows.filter((row) => row.name.trim() || row.amount.trim());
  const expenses = filled.map(({ name, amount: text, match, paidMonths }) => ({
    name: name.trim(),
    amount: readAmount(text),
    match,
    paidMonths,
  }));
  const total = readAmount(amount);
  const fixed = expenses.reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const complete = expenses.every((item) => item.name && item.amount);
  const alsoFound = budget
    ? newFixedExpenses(
        found,
        rows.map((row) => ({ ...row, amount: readAmount(row.amount) ?? 0 })),
      )
    : [];

  function addRow(expense?: FixedExpense) {
    const key = nextKey.current;
    nextKey.current += 1;
    setRows((current) => [
      ...current,
      {
        key,
        name: expense?.name ?? "",
        amount: expense?.amount.toFixed(2) ?? "",
        match: expense?.match,
      },
    ]);
  }

  function changeRow(key: number, change: Partial<ExpenseRow>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  }

  async function save(next: Budget | null) {
    setBusy(true);
    await onSave(next);
    setBusy(false);
  }

  return (
    <div className="modal-layer" role="presentation">
      <button
        type="button"
        className="scrim"
        onClick={close}
        aria-label="Close"
        tabIndex={-1}
      />
      <form
        className="modal budget-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="budget-title"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!total || !complete) return;
          void save({
            amount: total,
            fixedExpenses: expenses.map((item) => ({
              ...item,
              amount: item.amount!,
            })),
          });
        }}
      >
        <div className="modal-header">
          <div>
            <h2 id="budget-title">{budget ? "Edit budget" : "Set a budget"}</h2>
            <p>It covers everything you spend in a month, bills included.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </div>
        <label className="budget-total">
          <span>
            <strong>Monthly budget</strong>
            {lastMonth > 0 && (
              <small>{`You spent ${formatCurrency(lastMonth)} the month before.`}</small>
            )}
          </span>
          <input
            ref={amountRef}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>

        <h3>Fixed expenses</h3>
        <p className="muted small">
          {!budget && found.length > 0
            ? "SpendLens found these monthly payments. Rename or change them, and remove any that aren't fixed."
            : "Things you pay every month, such as rent or your phone."}
        </p>
        <ul className="expense-rows">
          {rows.map((row) => (
            <li key={row.key}>
              <input
                aria-label="Expense name"
                placeholder="Name"
                maxLength={60}
                autoComplete="off"
                value={row.name}
                onChange={(event) =>
                  changeRow(row.key, { name: event.target.value })
                }
              />
              <input
                aria-label={`Amount for ${row.name || "this expense"}`}
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                value={row.amount}
                onChange={(event) =>
                  changeRow(row.key, { amount: event.target.value })
                }
              />
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${row.name || "this expense"}`}
                onClick={() =>
                  setRows((current) =>
                    current.filter(({ key }) => key !== row.key),
                  )
                }
              >
                <X size={17} />
              </button>
            </li>
          ))}
        </ul>
        {rows.length < MAX_FIXED_EXPENSES && (
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => addRow()}
          >
            <Plus size={15} /> Add an expense
          </button>
        )}
        {alsoFound.length > 0 && rows.length < MAX_FIXED_EXPENSES && (
          <div className="also-found">
            <p className="muted small">Also found in your transactions:</p>
            <div className="chip-wrap">
              {alsoFound.map((expense, index) => (
                <button
                  type="button"
                  className="chip"
                  key={index}
                  onClick={() => addRow(expense)}
                >
                  <Plus size={14} aria-hidden="true" /> {expense.name}{" "}
                  {formatCurrency(expense.amount)}
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="budget-sum" aria-live="polite">
          {!complete
            ? "Every expense needs a name and an amount."
            : !total
              ? `Fixed expenses come to ${formatCurrency(fixed)}.`
              : total >= fixed
                ? `After ${formatCurrency(fixed)} of fixed expenses, you'd have ${formatCurrency(total - fixed)} for everything else.`
                : `Fixed expenses are already ${formatCurrency(fixed - total)} over this budget.`}
        </p>
        <div className="confirm-actions">
          {budget && (
            <button
              type="button"
              className="btn btn-soft"
              disabled={busy}
              onClick={() => void save(null)}
            >
              Remove budget
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !total || !complete}
          >
            {busy ? "Saving…" : budget ? "Save budget" : "Confirm and save"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Adds or changes an expense that someone else paid for the user. */
function PaidForMeDialog({
  expense,
  today,
  people,
  onClose,
  onSave,
  onDelete,
}: {
  /** The one being changed, or undefined for a new one. */
  expense: Transaction | undefined;
  today: string;
  /** Who has paid before, to pick from. */
  people: string[];
  onClose: () => void;
  onSave: (
    expense: Omit<PaidForMe, "id">,
    id: string | undefined,
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [merchant, setMerchant] = useState(expense?.merchant ?? "");
  const [amount, setAmount] = useState(
    expense ? Math.abs(expense.amount).toFixed(2) : "",
  );
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? "");
  const [date, setDate] = useState(expense?.date ?? today);
  const [category, setCategory] = useState(expense?.category ?? "");
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useEscape(close);
  useEffect(() => firstRef.current?.focus(), []);

  const share = readAmount(amount);
  const inFuture = date > today;
  const complete =
    merchant.trim() && share && paidBy.trim() && category && date && !inFuture;

  async function submit(action: Promise<void>) {
    setBusy(true);
    await action;
    setBusy(false);
  }

  return (
    <div className="modal-layer" role="presentation">
      <button
        type="button"
        className="scrim"
        onClick={close}
        aria-label="Close"
        tabIndex={-1}
      />
      <form
        className="modal paid-for-me-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="paid-for-me-title"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!complete || busy) return;
          void submit(
            onSave(
              {
                merchant: merchant.trim(),
                amount: share,
                paidBy: paidBy.trim(),
                date,
                category,
              },
              expense?.id,
            ),
          );
        }}
      >
        <div className="modal-header">
          <div>
            <h2 id="paid-for-me-title">
              {expense ? "Edit expense" : "Add an expense"}
            </h2>
            <p>For something another person paid for you.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </div>
        <div className="form-grid">
          <label className="is-wide">
            What was it for?
            <input
              ref={firstRef}
              maxLength={80}
              autoComplete="off"
              placeholder="Dinner, Costco, movie tickets"
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
            />
          </label>
          <label>
            Your share
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <label>
            Paid by
            <input
              maxLength={60}
              autoComplete="off"
              placeholder="Name"
              value={paidBy}
              onChange={(event) => setPaidBy(event.target.value)}
            />
          </label>
          {people.length > 0 && (
            <div
              className="chip-wrap is-wide"
              role="group"
              aria-label="People who paid before"
            >
              {people.slice(0, 6).map((person) => (
                <button
                  type="button"
                  key={person}
                  className={`chip ${paidBy.trim() === person ? "is-on" : ""}`}
                  aria-pressed={paidBy.trim() === person}
                  onClick={() => setPaidBy(person)}
                >
                  {person}
                </button>
              ))}
            </div>
          )}
          <label>
            Date
            <input
              type="date"
              max={today}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label>
            Category
            <span className="select-pill">
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="" disabled>
                  Choose one
                </option>
                {categoryOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </label>
        </div>
        <p className="muted small" aria-live="polite">
          {inFuture
            ? "Pick today or an earlier date."
            : "Your share counts towards your spending and budget. If you pay them back by e-transfer, leave that as a transfer so it isn't counted twice."}
        </p>
        <div className="confirm-actions">
          {expense && (
            <button
              type="button"
              className="btn btn-soft"
              disabled={busy}
              onClick={() => void submit(onDelete(expense.id))}
            >
              Delete
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !complete}
          >
            {busy ? "Saving…" : expense ? "Save changes" : "Add expense"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CardDatesDialog({
  card,
  suggestedClose,
  onClose,
  onSave,
}: {
  card: Account;
  /** Worked out from past payments, when it's clear. */
  suggestedClose: number | undefined;
  onClose: () => void;
  onSave: (dates: CardDates | null) => Promise<void>;
}) {
  const [closes, setCloses] = useState(card.cardDates?.closes ?? suggestedClose);
  const [due, setDue] = useState(card.cardDates?.due);
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLSelectElement>(null);
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useEscape(close);
  useEffect(() => firstRef.current?.focus(), []);

  async function save(dates: CardDates | null) {
    setBusy(true);
    await onSave(dates);
    setBusy(false);
  }

  return (
    <div className="modal-layer" role="presentation">
      <button
        type="button"
        className="scrim"
        onClick={close}
        aria-label="Close"
        tabIndex={-1}
      />
      <form
        className="modal card-dates-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-dates-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (closes && due) void save({ closes, due });
        }}
      >
        <div className="modal-header">
          <div>
            <h2 id="card-dates-title">{card.name} dates</h2>
            <p>You&apos;ll find both on any statement for this card.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </div>
        <DayField
          label="Statement closes on"
          hint={
            suggestedClose && closes === suggestedClose
              ? "Worked out from your past payments. Check it's right."
              : undefined
          }
          value={closes}
          onChange={setCloses}
          selectRef={firstRef}
        />
        <DayField label="Payment is due on" value={due} onChange={setDue} />
        <div className="confirm-actions">
          {card.cardDates && (
            <button
              type="button"
              className="btn btn-soft"
              disabled={busy}
              onClick={() => void save(null)}
            >
              Remove dates
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !closes || !due}
          >
            {busy ? "Saving…" : "Save dates"}
          </button>
        </div>
      </form>
    </div>
  );
}

function DayField({
  label,
  hint,
  value,
  onChange,
  selectRef,
}: {
  label: string;
  hint?: string;
  value: number | undefined;
  onChange: (day: number) => void;
  selectRef?: Ref<HTMLSelectElement>;
}) {
  return (
    <label className="day-field">
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <span className="select-pill">
        <select
          ref={selectRef}
          value={value ?? ""}
          onChange={(event) => onChange(Number(event.target.value))}
        >
          <option value="" disabled>
            Choose a day
          </option>
          {Array.from({ length: 31 }, (_, index) => (
            <option key={index + 1} value={index + 1}>
              {ordinal(index + 1)}
            </option>
          ))}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </span>
    </label>
  );
}

function DisconnectDialog({
  account,
  onCancel,
  onConfirm,
}: {
  account: Account;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancel = useCallback(() => {
    if (!busy) onCancel();
  }, [busy, onCancel]);
  useEscape(cancel);
  useEffect(() => cancelRef.current?.focus(), []);

  return (
    <div className="modal-layer" role="presentation">
      <button
        type="button"
        className="scrim"
        onClick={cancel}
        aria-label="Keep connected"
        tabIndex={-1}
      />
      <section
        className="modal confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="disconnect-title"
        aria-describedby="disconnect-body"
      >
        <span className="confirm-icon" aria-hidden="true">
          <Unlink size={22} />
        </span>
        <h2 id="disconnect-title">Disconnect {account.institution}?</h2>
        <p id="disconnect-body">
          All locally imported accounts and transactions for this connection
          will be removed. You can connect it again later.
        </p>
        <div className="confirm-actions">
          <button
            type="button"
            className="btn btn-soft"
            onClick={cancel}
            ref={cancelRef}
            disabled={busy}
          >
            Keep connected
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void onConfirm();
            }}
          >
            {busy ? "Disconnecting…" : "Disconnect"}
          </button>
        </div>
      </section>
    </div>
  );
}

/** Lets a transfer count towards totals, such as rent paid by e-transfer. */
function CountTransfer({
  transaction,
  transactions,
  onUpdateCategory,
}: {
  transaction: Transaction;
  transactions: Transaction[];
  onUpdateCategory: (transactionId: string, category: string) => void;
}) {
  const received = transaction.amount > 0;
  const counted = !transaction.excluded;
  // Turning it off and on again brings back the same category.
  const [lastCategory, setLastCategory] = useState(
    transaction.category === "Transfer"
      ? received
        ? "Income"
        : "Misc"
      : transaction.category,
  );
  const source = transactions.find(({ id }) => id === transaction.countedFrom);
  const repeats = transactions.filter(
    ({ countedFrom }) => countedFrom === transaction.id,
  ).length;

  return (
    <div className="count-transfer">
      <div>
        <strong id="count-transfer-label">
          Count as {received ? "income" : "spending"}
        </strong>
        <p id="count-transfer-hint">
          {!counted
            ? received
              ? "Transfers are left out of your totals. Leave this off if someone is paying you back for their share of something."
              : "Transfers are left out of your totals, in case the money only moved between your own accounts."
            : source
              ? `Counted automatically, like the one on ${dayLabel(source.date)}. Turning this off only changes this one.`
              : repeats > 0
                ? `${repeats} matching monthly ${repeats === 1 ? "transfer counts" : "transfers count"} too. New ones for the same amount will as well.`
                : "New monthly transfers for the same amount will count too."}
        </p>
      </div>
      <label className="toggle">
        <input
          type="checkbox"
          role="switch"
          checked={counted}
          aria-labelledby="count-transfer-label"
          aria-describedby="count-transfer-hint"
          onChange={() => {
            if (counted) setLastCategory(transaction.category);
            onUpdateCategory(
              transaction.id,
              counted ? "Transfer" : lastCategory,
            );
          }}
        />
        <span aria-hidden="true" />
      </label>
    </div>
  );
}

/** Reads part of an amount, which can be nothing or all of it. */
function readPart(text: string, total: number) {
  const part = /^\s*\$?0+(\.0*)?\s*$/.test(text) ? 0 : readAmount(text);
  return part !== null && part <= total ? part : null;
}

/** The number of people offered for an equal split, the user included. */
const SPLIT_SIZES = [1, 2, 3, 4, 5, 6];

/** Shares an expense with others, so only the user's part counts. */
function SplitExpense({
  transaction,
  transactions,
  onSplit,
}: {
  transaction: Transaction;
  transactions: Transaction[];
  onSplit: (choice: SplitChoice) => Promise<void>;
}) {
  const { split, merchant, transfer } = transaction;
  const [custom, setCustom] = useState(split ? !split.people : false);
  const [mine, setMine] = useState((-ownAmount(transaction)).toFixed(2));
  const [others, setOthers] = useState(coveredAmount(transaction).toFixed(2));
  const [saving, setSaving] = useState(false);
  const people = split ? split.people : 1;
  const total = Math.abs(transaction.amount);
  const covered = coveredAmount(transaction);
  const source = transactions.find(({ id }) => id === split?.from);
  const share = readPart(mine, total);
  const saved = split && !split.people && split.share === share;

  /** Starts from the split they have now. */
  function startCustom() {
    setMine((-ownAmount(transaction)).toFixed(2));
    setOthers(covered.toFixed(2));
    setCustom(true);
  }

  /** Filling in one part works out the other. */
  function rest(text: string) {
    const part = readPart(text, total);
    return part === null ? "" : (total - part).toFixed(2);
  }

  async function save(choice: SplitChoice) {
    if (saving) return;
    setSaving(true);
    await onSplit(choice);
    setSaving(false);
  }

  return (
    <section className="split-expense" aria-labelledby="split-label">
      <span className="card-label" id="split-label">
        Who shares this?
      </span>
      <div className="chip-wrap" role="radiogroup" aria-labelledby="split-label">
        {SPLIT_SIZES.map((size) => {
          const on = !custom && people === size;
          return (
            <button
              type="button"
              role="radio"
              key={size}
              aria-checked={on}
              aria-disabled={saving}
              className={`chip ${on ? "is-on" : ""}`}
              onClick={() => {
                if (saving) return;
                setCustom(false);
                if (people !== size) {
                  void save({ people: size, always: split?.always ?? false });
                }
              }}
            >
              {size === 1 ? "Just me" : `${size} people`}
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={custom}
          className={`chip ${custom ? "is-on" : ""}`}
          onClick={() => !custom && startCustom()}
        >
          Custom
        </button>
      </div>
      {custom && (
        <form
          className="split-custom"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (share !== null && !saved) void save({ share });
          }}
        >
          <label>
            Me
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={mine}
              aria-describedby="split-custom-hint"
              onChange={(event) => {
                setMine(event.target.value);
                setOthers(rest(event.target.value));
              }}
            />
          </label>
          <label>
            Others
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={others}
              aria-describedby="split-custom-hint"
              onChange={(event) => {
                setOthers(event.target.value);
                setMine(rest(event.target.value));
              }}
            />
          </label>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || share === null || Boolean(saved)}
          >
            {saved ? "Saved" : "Save"}
          </button>
          <p id="split-custom-hint" className="muted small">
            {`Fill in either one. They add up to ${formatCurrency(total)}.`}
          </p>
        </form>
      )}
      {!custom && covered > 0 && (
        <dl className="split-result" aria-live="polite">
          <div>
            <dt>Your share</dt>
            <dd className="num">{formatCurrency(-ownAmount(transaction))}</dd>
          </div>
          <div>
            <dt>Covered for others</dt>
            <dd className="num">{formatCurrency(covered)}</dd>
          </div>
        </dl>
      )}
      {!custom && split?.people && (
        <div className="split-always">
          <div>
            <strong id="split-always-label">
              {transfer
                ? "Same for this transfer every month"
                : `Same for every ${merchant} payment`}
            </strong>
            <p id="split-always-hint">
              {source
                ? `Split automatically, like the one on ${dayLabel(source.date)}. Changes here only affect this one, unless you turn this on.`
                : "Covers later payments, and earlier ones you haven't split. You can still change any of them."}
            </p>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={split.always}
              aria-labelledby="split-always-label"
              aria-describedby="split-always-hint"
              onChange={() =>
                void save({ people: split.people!, always: !split.always })
              }
            />
            <span aria-hidden="true" />
          </label>
        </div>
      )}
    </section>
  );
}

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

function TransactionDrawer({
  transaction,
  transactions,
  account,
  onClose,
  onUpdateCategory,
  onSplit,
}: {
  transaction: Transaction;
  transactions: Transaction[];
  account?: Account;
  onClose: () => void;
  onUpdateCategory: (transactionId: string, category: string) => void;
  onSplit: (choice: SplitChoice) => Promise<void>;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEscape(onClose);
  useEffect(() => closeRef.current?.focus(), []);
  const current =
    normalizeSpendingCategory(transaction.category) ?? transaction.category;

  return (
    <div className="drawer-layer">
      <button
        type="button"
        className="scrim"
        onClick={onClose}
        aria-label="Close"
        tabIndex={-1}
      />
      <aside
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Transaction details"
      >
        <div className="sheet-header">
          <span className="card-label">Transaction details</span>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
            ref={closeRef}
          >
            <X size={19} />
          </button>
        </div>
        <div className="sheet-merchant">
          <MerchantLogo transaction={transaction} large />
          <h2>{transaction.merchant}</h2>
          <strong
            className={`num sheet-amount ${transaction.amount > 0 ? "amount-positive" : ""}`}
          >
            {formatCurrency(transaction.amount, { showSign: true })}
          </strong>
          <span
            className={`badge ${transaction.status === "pending" ? "badge-warn" : "badge-good"}`}
          >
            {transaction.status === "posted" ? "Posted" : "Pending"}
          </span>
        </div>
        <dl className="sheet-details">
          <div>
            <dt>Date</dt>
            <dd>
              {new Intl.DateTimeFormat("en-CA", {
                dateStyle: "long",
                timeZone: "UTC",
              }).format(new Date(`${transaction.date}T12:00:00Z`))}
            </dd>
          </div>
          <div>
            <dt>Account</dt>
            <dd>
              {account?.name} ••{account?.mask}
            </dd>
          </div>
          <div>
            <dt>Original statement</dt>
            <dd className="statement">{transaction.description}</dd>
          </div>
        </dl>
        {(transaction.transfer || transaction.excluded) && (
          <CountTransfer
            transaction={transaction}
            transactions={transactions}
            onUpdateCategory={onUpdateCategory}
          />
        )}
        {transaction.amount < 0 && !transaction.excluded && (
          <SplitExpense
            transaction={transaction}
            transactions={transactions}
            onSplit={onSplit}
          />
        )}
        <div className="sheet-category">
          <span className="card-label" id="sheet-category-label">
            Category
          </span>
          <div
            className="chip-wrap"
            role="radiogroup"
            aria-labelledby="sheet-category-label"
          >
            {[...categoryOptions, "Income", "Transfer"].map((category) => (
              <button
                type="button"
                role="radio"
                key={category}
                data-cat={categoryKey(category)}
                aria-checked={current === category}
                className={`chip chip-cat ${current === category ? "is-on" : ""}`}
                onClick={() =>
                  current !== category &&
                  onUpdateCategory(transaction.id, category)
                }
              >
                {category}
              </button>
            ))}
          </div>
          <p className="muted small">
            Saved to your account straight away. Totals on Overview update too.
          </p>
        </div>
      </aside>
    </div>
  );
}
