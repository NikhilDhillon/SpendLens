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
  type Budget,
  type BudgetStatus,
  type FixedExpense,
} from "@/lib/budget";
import { ASK_ENABLED } from "@/lib/features";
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
  previousMonth,
} from "@/lib/months";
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

function pendingSpending(
  transactions: Transaction[],
  month: string,
  startDay: number,
) {
  return Math.abs(
    transactionsForMonth(transactions, month, startDay)
      .filter(
        (transaction) =>
          transaction.status === "pending" &&
          transaction.amount < 0 &&
          !transaction.excluded,
      )
      .reduce((total, transaction) => total + transaction.amount, 0),
  );
}

/** A one-line insight computed from the month's own data. */
function buildInsight(
  transactions: Transaction[],
  month: string,
  startDay: number,
  summary: ReturnType<typeof calculateMonthlySummary>,
) {
  const current = categoryBreakdown(transactions, month, startDay);
  const previous = categoryBreakdown(
    transactions,
    previousMonth(month),
    startDay,
  );
  // Two sets of dates in one sentence would be hard to read.
  const custom = startDay !== 1;
  const previousName = custom
    ? "the month before"
    : monthName(previousMonth(month), startDay);
  const inPrevious = custom ? previousName : `in ${previousName}`;
  const overall =
    summary.previousSpending > 0
      ? ` Overall you spent ${Math.abs(summary.changePercent).toFixed(1)}% ${
          summary.changePercent <= 0 ? "less" : "more"
        } than ${inPrevious}.`
      : "";

  let biggest:
    | { category: string; now: number; before: number; diff: number }
    | undefined;
  for (const category of current) {
    const before = previous.find(
      (item) => item.category === category.category,
    );
    if (!before) continue;
    const diff = category.amount - before.amount;
    if (Math.abs(diff) < 1) continue;
    if (!biggest || Math.abs(diff) > Math.abs(biggest.diff)) {
      biggest = {
        category: category.category,
        now: category.amount,
        before: before.amount,
        diff,
      };
    }
  }

  if (biggest) {
    const ratio = biggest.now / biggest.before;
    const change = Math.abs((ratio - 1) * 100).toFixed(0);
    const phrase =
      ratio >= 1.8 && ratio <= 2.3
        ? "roughly doubled"
        : ratio > 2.3
          ? `is ${ratio.toFixed(1)}× higher`
          : ratio > 1
            ? `is up ${change}%`
            : `is down ${change}%`;
    return {
      headline: `${biggest.category} ${phrase} compared with ${previousName}.`,
      body: `${formatCurrency(biggest.now)} this month, compared with ${formatCurrency(biggest.before)} ${inPrevious}.${overall}`,
    };
  }

  const top = current[0];
  if (top && summary.spending > 0) {
    return {
      headline: `${top.category} was your biggest category.`,
      body: `${formatCurrency(top.amount)}, which is ${((top.amount / summary.spending) * 100).toFixed(0)}% of what you spent ${inMonth(month, startDay)}.${overall}`,
    };
  }

  return {
    headline: "Nothing to compare yet.",
    body: "Once a few transactions settle, SpendLens will point out what changed.",
  };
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
  ];
  const rows = transactions.map((transaction) => {
    const account = accounts.find((item) => item.id === transaction.accountId);
    return [
      transaction.date,
      escape(transaction.merchant),
      escape(transaction.description),
      escape(transaction.category),
      escape(account ? `${account.name} ${account.mask}` : ""),
      transaction.amount.toFixed(2),
      transaction.status,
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

  async function saveBudget(next: Budget | null) {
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
    showToast(next ? "Budget saved" : "Budget removed");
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
          .includes(searchTerm.toLowerCase());
      const matchesCategory =
        categoryFilter === "All categories" ||
        filterCategory(transaction) === categoryFilter;
      const matchesAccount =
        accountFilter === "All accounts" ||
        transaction.accountId === accountFilter;
      return matchesSearch && matchesCategory && matchesAccount;
    },
  );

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
          {loadState !== "ready" && view !== "settings" && (
            <section className="empty-hero card" aria-live="polite">
              {loadState === "loading" ? (
                <p>Loading your accounts…</p>
              ) : (
                <>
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
                </>
              )}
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
              onAsk={() => navigate("ask")}
              onConnect={() => setShowConnect(true)}
              onCategorySelect={showCategoryTransactions}
              onSelectTransaction={setSelectedTransaction}
              today={today}
              onEditCard={setEditingCard}
              budget={budget}
              foundExpenses={foundExpenses}
              onEditBudget={() => setEditingBudget(true)}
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
              onSelectTransaction={setSelectedTransaction}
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
function BudgetCard({
  budget,
  transactions,
  end,
  today,
  pending,
  onEdit,
}: {
  budget: Budget;
  /** The transactions of the month on screen. */
  transactions: Transaction[];
  /** The month's last day. */
  end: string;
  today: string;
  pending: number;
  onEdit: () => void;
}) {
  const monthIsOver = end < today;
  const { fixed, other, left, expenses } = budgetStatus(
    budget,
    transactions,
    monthIsOver,
  );
  const over = left < 0;
  const daysLeft =
    Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000) + 1;
  const scale = Math.max(budget.amount, fixed + other);
  const paid = expenses.filter((expense) => expense.paid);
  const unpaid = expenses.filter((expense) => !expense.paid);
  const total = formatCurrency(budget.amount);

  return (
    <article className={`card budget-card ${over ? "is-over" : ""}`}>
      <div>
        <span className="card-label">
          {over ? "Over budget by" : monthIsOver ? "Left over" : "Left to spend"}
        </span>
        <Money amount={Math.abs(left)} className="hero-money" />
        <p>
          {over
            ? fixed > budget.amount
              ? `Your fixed expenses alone are more than your ${total} budget.`
              : monthIsOver || unpaid.length === 0
                ? `You spent more than your ${total} budget.`
                : `That's with the fixed expenses still to come.`
            : monthIsOver
              ? `You stayed within your ${total} budget.`
              : daysLeft === 1
                ? "Today is the last day of this month."
                : `About ${formatCurrency(left / daysLeft)} a day for the next ${daysLeft} days.`}
        </p>
        {pending > 0 && (
          <p className="muted small">
            {`${formatCurrency(pending)} still pending isn't counted yet.`}
          </p>
        )}
      </div>
      <div className="budget-detail">
        <span className="budget-bar" aria-hidden="true">
          <i className="is-fixed" style={{ width: `${(fixed / scale) * 100}%` }} />
          <i className="is-other" style={{ width: `${(other / scale) * 100}%` }} />
        </span>
        <span className="budget-legend">
          <span>
            <i className="dot is-fixed" /> Fixed{" "}
            <strong className="num">{formatCurrency(fixed)}</strong>
          </span>
          <span>
            <i className="dot is-other" /> Everything else{" "}
            <strong className="num">{formatCurrency(other)}</strong>
          </span>
          <span>
            Budget <strong className="num">{total}</strong>
          </span>
        </span>
        {expenses.length > 0 && (
          <details className="budget-expenses">
            <summary>
              <span>
                Fixed expenses: {paid.length} of {expenses.length} paid
              </span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <ExpenseGroup
              title={monthIsOver ? "No payment seen" : "Still to come"}
              expenses={unpaid}
            />
            <ExpenseGroup title="Paid" expenses={paid} />
          </details>
        )}
        <button type="button" className="btn btn-soft btn-sm" onClick={onEdit}>
          Edit budget
        </button>
      </div>
    </article>
  );
}

/** The paid or the unpaid fixed expenses, with their total. */
function ExpenseGroup({
  title,
  expenses,
}: {
  title: string;
  expenses: BudgetStatus["expenses"];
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
      <ul>
        {expenses.map((expense, index) => (
          <li key={index} className={expense.paid ? "is-paid" : undefined}>
            <span className="expense-mark" aria-hidden="true">
              {expense.paid && <Check size={14} strokeWidth={3} />}
            </span>
            <span className="expense-name">
              <strong>{expense.name}</strong>
              {expense.paid && (
                <small>{`Paid ${shortDate(expense.paid.date)}`}</small>
              )}
            </span>
            <span className="num">{formatCurrency(cost(expense))}</span>
          </li>
        ))}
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
  onAsk,
  onConnect,
  onCategorySelect,
  onSelectTransaction,
  today,
  onEditCard,
  budget,
  foundExpenses,
  onEditBudget,
  displayName,
}: {
  month: string;
  startDay: number;
  summary: ReturnType<typeof calculateMonthlySummary>;
  categories: ReturnType<typeof categoryBreakdown>;
  accounts: Account[];
  transactions: Transaction[];
  selectedCategory: string | null;
  onAsk: () => void;
  onConnect: () => void;
  onCategorySelect: (category: string) => void;
  onSelectTransaction: (transaction: Transaction) => void;
  today: string;
  onEditCard: (card: Account) => void;
  budget: Budget | null;
  foundExpenses: FixedExpense[];
  onEditBudget: () => void;
  displayName: string;
}) {
  const changeIsDown = summary.changePercent < 0;
  const changeAmount = Math.abs(summary.spending - summary.previousSpending);
  const pending = pendingSpending(transactions, month, startDay);
  const insight = buildInsight(transactions, month, startDay, summary);
  const kept = summary.net;
  const jarFill =
    summary.income > 0 ? Math.min(Math.max(kept / summary.income, 0), 1) : 0;
  const monthTransactions = transactionsForMonth(transactions, month, startDay);
  const recent = [...monthTransactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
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
    budgetStatus(budget, monthTransactions, end < today).left < 0;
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

  return (
    <div className="overview">
      <section className="page-heading overview-heading">
        <div>
          <p className="eyebrow eyebrow-plum">Good morning, {displayName}</p>
          <h1>{tone}</h1>
        </div>
      </section>

      <section className="overview-grid" aria-label="Monthly summary">
        {budget && (
          <BudgetCard
            budget={budget}
            transactions={monthTransactions}
            end={end}
            today={today}
            pending={pending}
            onEdit={onEditBudget}
          />
        )}
        <article className="card jar-card">
          <svg
            className="jar"
            viewBox="0 0 150 190"
            role="img"
            aria-label={`${Math.round(jarFill * 100)}% of income kept`}
          >
            <rect x="45" y="4" width="60" height="18" rx="7" className="jar-lid" />
            <defs>
              <clipPath id="jar-shape">
                <path d="M30 30h90c10 0 18 8 18 18v116c0 13-10 22-22 22H34c-12 0-22-9-22-22V48c0-10 8-18 18-18z" />
              </clipPath>
            </defs>
            <path
              className="jar-glass"
              d="M30 30h90c10 0 18 8 18 18v116c0 13-10 22-22 22H34c-12 0-22-9-22-22V48c0-10 8-18 18-18z"
            />
            <g clipPath="url(#jar-shape)">
              <path
                className="jar-fill"
                style={{ transform: `translateY(${(1 - jarFill) * 156}px)` }}
                d="M0 30 q37 -10 75 0 t75 0 V190 H0z"
              />
            </g>
            <text x="75" y="120" textAnchor="middle" className="jar-label">
              {Math.round(jarFill * 100)}%
            </text>
          </svg>
          <div className="jar-copy">
            {kept >= 0 ? (
              <>
                <span className="card-label">You kept</span>
                <Money amount={kept} className="hero-money" />
                <p>
                  of the {formatCurrency(summary.income)} that came in this
                  month.
                </p>
              </>
            ) : (
              <>
                <span className="card-label">Spent more than came in</span>
                <Money amount={Math.abs(kept)} className="hero-money" />
                <p>
                  That happens. {formatCurrency(summary.spending)} went out
                  against {formatCurrency(summary.income)} in.
                </p>
              </>
            )}
          </div>
        </article>

        <article className="card spent-card">
          <span className="card-label">Spent this month</span>
          <Money amount={summary.spending} className="big-money" />
          {summary.previousSpending > 0 && (
            <span className={`chip-stat ${changeIsDown ? "is-good" : "is-warn"}`}>
              {changeIsDown ? "↓" : "↑"} {formatCurrency(changeAmount, { compact: true })}{" "}
              {changeIsDown ? "less" : "more"} than last month
              <span className="sr-only">
                ({Math.abs(summary.changePercent).toFixed(1)}%)
              </span>
            </span>
          )}
          {pending > 0 && (
            <p className="muted small">
              {`${formatCurrency(pending)} still pending isn't counted yet.`}
            </p>
          )}
          <div className="spent-balance">
            <span className="card-label">Total balance</span>
            <strong className="num">{formatCurrency(totalNetWorth(accounts))}</strong>
            <small className="muted">
              Across {accounts.length} connected{" "}
              {accounts.length === 1 ? "account" : "accounts"}
            </small>
          </div>
        </article>

        <aside className="card lens-card" aria-label="SpendLens insight">
          <span className="lens-kicker">
            <span className="lens-icon" aria-hidden="true">
              <Sparkles size={15} />
            </span>
            SpendLens insight
          </span>
          <strong className="lens-headline">{insight.headline}</strong>
          <p>{insight.body}</p>
          {ASK_ENABLED && (
            <button type="button" className="btn btn-dark" onClick={onAsk}>
              Ask SpendLens <ArrowUpRight size={16} />
            </button>
          )}
        </aside>

        {!budget && (
          <article className="card budget-prompt">
            <div>
              <h2>Set a monthly budget</h2>
              <p>
                {foundExpenses.length > 0
                  ? `SpendLens found ${foundExpenses.length} monthly ${foundExpenses.length === 1 ? "payment" : "payments"} that could be fixed expenses. Check the list, pick a budget, and see what's left to spend.`
                  : "Add your fixed expenses, pick a budget, and see what's left to spend."}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onEditBudget}
            >
              Set a budget
            </button>
          </article>
        )}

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
                  <p>Every spending category from this month. Tap one to see its transactions.</p>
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
                      <span className="tile-name">{category.category}</span>
                      <span className="tile-foot">
                        <span className="tile-amount">
                          {formatCurrency(category.amount)}
                        </span>
                        <span className="tile-share">
                          {summary.spending > 0
                            ? `${Math.round((category.amount / summary.spending) * 100)}%`
                            : ""}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>

        <article className="card lately-card">
          <div className="card-head">
            <div>
              <h2>Lately</h2>
              <p>Your most recent activity.</p>
            </div>
          </div>
          {recent.length === 0 ? (
            <div className="empty-inline">No activity this month yet.</div>
          ) : (
            <TransactionList
              transactions={recent}
              accounts={accounts}
              onSelect={onSelectTransaction}
            />
          )}
          {ASK_ENABLED && (
            <button type="button" className="ask-pill" onClick={onAsk}>
              <span>Ask anything about your money…</span>
              <span className="ask-pill-go" aria-hidden="true">
                <ArrowUpRight size={18} />
              </span>
            </button>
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
  onSelectTransaction,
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
  onSelectTransaction: (transaction: Transaction) => void;
  onExport: () => void;
  onConnect: () => void;
}) {
  if (accounts.length === 0) {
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
  const spendingInView = Math.abs(
    transactions
      .filter(
        (transaction) =>
          transaction.amount < 0 &&
          transaction.status === "posted" &&
          !transaction.excluded,
      )
      .reduce((total, transaction) => total + transaction.amount, 0),
  );
  const filtersActive =
    categoryFilter !== "All categories" ||
    accountFilter !== "All accounts" ||
    searchTerm !== "";

  return (
    <>
      <section className="page-heading page-heading-row">
        <div>
          <p className="eyebrow">All activity</p>
          <h1>Transactions</h1>
          <p>
            {transactions.length}{" "}
            {transactions.length === 1 ? "transaction" : "transactions"} across{" "}
            {accounts.length}{" "}
            {accounts.length === 1 ? "account" : "accounts"}{" "}
            {inMonthOfYear(month, startDay)}.
          </p>
        </div>
        <div className="heading-aside">
          <p className="view-total" aria-live="polite">
            <span>Spending in view</span>
            <strong className="num">{formatCurrency(spendingInView)}</strong>
          </p>
          <button
            type="button"
            className="btn btn-soft"
            onClick={onExport}
            disabled={transactions.length === 0}
          >
            <Download size={17} /> Export CSV
          </button>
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
                {!detailed && (
                  <span className="muted small">{shortDate(transaction.date)}</span>
                )}
              </span>
            </span>
            {detailed && (
              <span className="transaction-account">
                {account?.name}
                <small>••{account?.mask}</small>
              </span>
            )}
            <span
              className={`transaction-amount num ${transaction.amount > 0 ? "amount-positive" : ""}`}
            >
              {formatCurrency(transaction.amount, { showSign: true })}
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

type ExpenseRow = { key: number; name: string; amount: string; match?: string };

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
  const expenses = filled.map(({ name, amount: text, match }) => ({
    name: name.trim(),
    amount: readAmount(text),
    match,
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
            ? "Transfers are left out of your totals, in case the money only moved between your own accounts."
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
}: {
  transaction: Transaction;
  transactions: Transaction[];
  account?: Account;
  onClose: () => void;
  onUpdateCategory: (transactionId: string, category: string) => void;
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
