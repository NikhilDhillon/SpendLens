"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  Link2,
  ListFilter,
  LogOut,
  Menu,
  MessageCircleMore,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  WalletCards,
  X,
} from "lucide-react";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { PlaidLinkButton } from "@/app/plaid-link-button";
import {
  categoryColors,
  demoAccounts,
  demoTransactions,
  suggestedQuestions,
} from "@/lib/demo-data";
import {
  answerFinancialQuestion,
  calculateMonthlySummary,
  categoryBreakdown,
  formatCurrency,
  monthLabel,
  spendingTimeline,
  totalNetWorth,
  transactionsForMonth,
} from "@/lib/finance";
import type { Account, Transaction } from "@/lib/types";

type View = "overview" | "transactions" | "accounts" | "ask" | "settings";

const navItems: Array<{
  id: View;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "transactions", label: "Transactions", icon: WalletCards },
  { id: "accounts", label: "Accounts", icon: Landmark },
  { id: "ask", label: "Ask SpendLens", icon: Sparkles },
];

const monthOptions = ["2026-07", "2026-06"];
const categoryOptions = Object.keys(categoryColors).filter(
  (category) => category !== "Income" && category !== "Transfer",
);

export function SpendLensApp({
  initialDisplayName = "Nikhil",
}: {
  initialDisplayName?: string;
}) {
  const [view, setView] = useState<View>("overview");
  const [month, setMonth] = useState("2026-07");
  const [accounts, setAccounts] = useState<Account[]>(demoAccounts);
  const [transactions, setTransactions] =
    useState<Transaction[]>(demoTransactions);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [accountFilter, setAccountFilter] = useState("All accounts");
  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null);
  const [showConnect, setShowConnect] = useState(false);
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(
    initialDisplayName.split(" ")[0] || "Nikhil",
  );

  const refreshFinancialData = useCallback(async () => {
    const response = await fetch("/api/finance");
    if (!response.ok) throw new Error("Unable to load saved financial data");
    const payload = (await response.json()) as {
      user: { displayName: string };
      accounts: Account[];
      transactions: Transaction[];
    };
    setDisplayName(payload.user.displayName.split(" ")[0] || "Nikhil");
    setAccounts(payload.accounts);
    setTransactions(payload.transactions);
  }, []);

  useEffect(() => {
    void fetch("/api/finance")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load saved financial data");
        }
        return response.json() as Promise<{
          user: { displayName: string };
          accounts: Account[];
          transactions: Transaction[];
        }>;
      })
      .then((payload) => {
        setDisplayName(payload.user.displayName.split(" ")[0] || "Nikhil");
        setAccounts(payload.accounts);
        setTransactions(payload.transactions);
      })
      .catch(() => {
        // The built-in Sandbox dataset keeps the preview useful offline.
      });
  }, []);

  async function syncAccounts() {
    showToast("Syncing connected accounts…");
    try {
      const response = await fetch("/api/plaid/sync", { method: "POST" });
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(payload.error ?? "Unable to sync accounts");
      }
      await refreshFinancialData();
      showToast("All accounts are up to date");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Sync failed");
    }
  }

  async function disconnectAccount(account: Account) {
    const confirmed = window.confirm(
      `Disconnect ${account.institution}? All locally imported accounts and transactions for this connection will be removed.`,
    );
    if (!confirmed) return;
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
    }
  }

  const summary = useMemo(
    () => calculateMonthlySummary(transactions, month),
    [transactions, month],
  );
  const categories = useMemo(
    () => categoryBreakdown(transactions, month),
    [transactions, month],
  );
  const timeline = useMemo(
    () => spendingTimeline(transactions, month),
    [transactions, month],
  );
  const visibleTransactions = transactionsForMonth(transactions, month).filter(
    (transaction) => {
      const matchesSearch =
        !searchTerm ||
        transaction.merchant.toLowerCase().includes(searchTerm.toLowerCase()) ||
        transaction.description
          .toLowerCase()
          .includes(searchTerm.toLowerCase());
      const matchesCategory =
        categoryFilter === "All categories" ||
        transaction.category === categoryFilter;
      const matchesAccount =
        accountFilter === "All accounts" ||
        transaction.accountId === accountFilter;
      return matchesSearch && matchesCategory && matchesAccount;
    },
  );

  function navigate(nextView: View) {
    setView(nextView);
    setShowMobileNav(false);
  }

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  function updateCategory(transactionId: string, category: string) {
    setTransactions((current) =>
      current.map((transaction) =>
        transaction.id === transactionId
          ? { ...transaction, category }
          : transaction,
      ),
    );
    setSelectedTransaction((current) =>
      current?.id === transactionId ? { ...current, category } : current,
    );
    showToast("Category updated");
    void fetch("/api/transactions/category", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transactionId, category }),
    }).then((response) => {
      if (!response.ok) showToast("Saved locally; server sync is unavailable");
    });
  }

  async function connectDemoInstitution(institution: "rbc" | "scotia") {
    const isRbc = institution === "rbc";
    const nextAccount: Account = {
      id: isRbc ? "acc-rbc-chequing" : "acc-scotia-chequing",
      institution: isRbc ? "RBC Royal Bank" : "Scotiabank",
      institutionShort: isRbc ? "RBC" : "S",
      name: isRbc ? "Day to Day Banking" : "Preferred Package",
      mask: isRbc ? "7712" : "6149",
      type: "chequing",
      balance: isRbc ? 1840.6 : 2365.14,
      available: isRbc ? 1640.6 : 2165.14,
      currency: "CAD",
      color: isRbc ? "#1d55a5" : "#d94c45",
      lastSynced: "Just now",
    };

    try {
      const response = await fetch("/api/plaid/demo-connect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ institution }),
      });
      if (!response.ok) throw new Error("Unable to save Sandbox connection");
      await refreshFinancialData();
      showToast(`${nextAccount.institution} connected in Sandbox`);
    } catch {
      if (!accounts.some((account) => account.id === nextAccount.id)) {
        setAccounts((current) => [...current, nextAccount]);
      }
      showToast(`${nextAccount.institution} connected in local preview`);
    }
    setShowConnect(false);
  }

  return (
    <div className="app-frame">
      <Sidebar
        activeView={view}
        onNavigate={navigate}
        mobileOpen={showMobileNav}
        onClose={() => setShowMobileNav(false)}
        displayName={displayName}
      />

      <main className="main-shell">
        <Topbar
          month={month}
          onMonthChange={setMonth}
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          onConnect={() => setShowConnect(true)}
          onMenu={() => setShowMobileNav(true)}
        />

        <div className="page-content">
          {view === "overview" && (
            <Overview
              month={month}
              summary={summary}
              categories={categories}
              timeline={timeline}
              accounts={accounts}
              transactions={visibleTransactions}
              onViewAll={() => navigate("transactions")}
              onAsk={() => navigate("ask")}
              onSelectTransaction={setSelectedTransaction}
              displayName={displayName}
            />
          )}
          {view === "transactions" && (
            <TransactionsView
              month={month}
              transactions={visibleTransactions}
              accounts={accounts}
              categoryFilter={categoryFilter}
              accountFilter={accountFilter}
              onCategoryFilter={setCategoryFilter}
              onAccountFilter={setAccountFilter}
              onSelectTransaction={setSelectedTransaction}
            />
          )}
          {view === "accounts" && (
            <AccountsView
              accounts={accounts}
              onConnect={() => setShowConnect(true)}
              onSync={() => void syncAccounts()}
              onDisconnect={(account) => void disconnectAccount(account)}
            />
          )}
          {view === "ask" && (
            <AskView
              month={month}
              transactions={transactions}
              onToast={showToast}
            />
          )}
          {view === "settings" && (
            <SettingsView
              accountCount={accounts.length}
              onConnect={() => setShowConnect(true)}
              onToast={showToast}
            />
          )}
        </div>
      </main>

      {showConnect && (
        <ConnectModal
          onClose={() => setShowConnect(false)}
          onConnect={(institution) => void connectDemoInstitution(institution)}
          onPlaidConnected={() => {
            void refreshFinancialData();
            setShowConnect(false);
            showToast("Institution connected through Plaid Sandbox");
          }}
          onError={showToast}
        />
      )}
      {selectedTransaction && (
        <TransactionDrawer
          transaction={selectedTransaction}
          account={accounts.find(
            (account) => account.id === selectedTransaction.accountId,
          )}
          onClose={() => setSelectedTransaction(null)}
          onUpdateCategory={updateCategory}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span className="toast-check">
            <Check size={14} strokeWidth={3} />
          </span>
          {toast}
        </div>
      )}
    </div>
  );
}

function Sidebar({
  activeView,
  onNavigate,
  mobileOpen,
  onClose,
  displayName,
}: {
  activeView: View;
  onNavigate: (view: View) => void;
  mobileOpen: boolean;
  onClose: () => void;
  displayName: string;
}) {
  return (
    <>
      {mobileOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={onClose}
        />
      )}
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <span className="brand-lens" />
          </span>
          <span>SpendLens</span>
          <button
            className="sidebar-close"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>

        <nav className="primary-nav" aria-label="Primary navigation">
          <p className="nav-section-label">Workspace</p>
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeView === item.id ? "nav-item-active" : ""}`}
              onClick={() => onNavigate(item.id)}
            >
              <item.icon size={19} strokeWidth={1.9} />
              <span>{item.label}</span>
              {item.id === "ask" && <span className="nav-new">AI</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-trust">
          <ShieldCheck size={18} />
          <div>
            <strong>Sandbox protected</strong>
            <span>Only simulated bank data</span>
          </div>
        </div>
        <nav className="secondary-nav" aria-label="Secondary navigation">
          <button
            className={`nav-item ${activeView === "settings" ? "nav-item-active" : ""}`}
            onClick={() => onNavigate("settings")}
          >
            <Settings size={18} />
            Settings
          </button>
          <button className="nav-item">
            <HelpCircle size={18} />
            Help centre
          </button>
        </nav>
        <div className="profile-card">
          <span className="avatar">ND</span>
          <div>
            <strong>{displayName}</strong>
            <span>Personal workspace</span>
          </div>
          <MoreHorizontal size={18} />
        </div>
      </aside>
    </>
  );
}

function Topbar({
  month,
  onMonthChange,
  searchTerm,
  onSearchChange,
  onConnect,
  onMenu,
}: {
  month: string;
  onMonthChange: (value: string) => void;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  onConnect: () => void;
  onMenu: () => void;
}) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="mobile-menu" aria-label="Open menu" onClick={onMenu}>
          <Menu size={21} />
        </button>
        <label className="global-search">
          <Search size={18} />
          <input
            aria-label="Search transactions"
            value={searchTerm}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search transactions"
          />
          <span className="search-shortcut">⌘ K</span>
        </label>
      </div>
      <div className="topbar-actions">
        <label className="month-select">
          <span className="sr-only">Reporting month</span>
          <select
            value={month}
            onChange={(event) => onMonthChange(event.target.value)}
          >
            {monthOptions.map((option) => (
              <option key={option} value={option}>
                {monthLabel(option)}
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
        <button className="icon-button" aria-label="Notifications">
          <Bell size={19} />
          <span className="notification-dot" />
        </button>
        <button className="primary-button" onClick={onConnect}>
          <Plus size={17} />
          <span>Connect account</span>
        </button>
      </div>
    </header>
  );
}

function Overview({
  month,
  summary,
  categories,
  timeline,
  accounts,
  transactions,
  onViewAll,
  onAsk,
  onSelectTransaction,
  displayName,
}: {
  month: string;
  summary: ReturnType<typeof calculateMonthlySummary>;
  categories: ReturnType<typeof categoryBreakdown>;
  timeline: ReturnType<typeof spendingTimeline>;
  accounts: Account[];
  transactions: Transaction[];
  onViewAll: () => void;
  onAsk: () => void;
  onSelectTransaction: (transaction: Transaction) => void;
  displayName: string;
}) {
  const topCategory = categories[0];
  const changeIsDown = summary.changePercent < 0;

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">Financial overview</p>
          <h1>Good morning, {displayName}</h1>
          <p>
            Here is what happened across your money in {monthLabel(month)}.
          </p>
        </div>
        <div className="sync-status">
          <span className="status-dot" />
          All accounts synced
          <span>2m ago</span>
        </div>
      </section>

      <section className="metric-grid" aria-label="Monthly summary">
        <MetricCard
          label="Total balance"
          value={formatCurrency(totalNetWorth(accounts))}
          note={`${accounts.length} connected accounts`}
          icon={WalletCards}
          tone="neutral"
        />
        <MetricCard
          label="Monthly spending"
          value={formatCurrency(summary.spending)}
          note={`${Math.abs(summary.changePercent).toFixed(1)}% ${changeIsDown ? "less" : "more"} than June`}
          icon={ArrowUpRight}
          tone={changeIsDown ? "positive" : "warning"}
        />
        <MetricCard
          label="Monthly income"
          value={formatCurrency(summary.income)}
          note="2 payroll deposits"
          icon={ArrowDownLeft}
          tone="positive"
        />
        <MetricCard
          label="Cash flow"
          value={formatCurrency(summary.net, { showSign: true })}
          note={`${((summary.net / Math.max(summary.income, 1)) * 100).toFixed(0)}% of income retained`}
          icon={TrendingUp}
          tone="positive"
        />
      </section>

      <section className="overview-grid">
        <article className="panel spending-panel">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">Cash flow</span>
              <h2>Spending pace</h2>
            </div>
            <span className="panel-period">{monthLabel(month)}</span>
          </div>
          <div className="chart-summary">
            <strong>{formatCurrency(summary.spending)}</strong>
            <span className={changeIsDown ? "change-good" : "change-warn"}>
              {changeIsDown ? (
                <TrendingDown size={14} />
              ) : (
                <TrendingUp size={14} />
              )}
              {Math.abs(summary.changePercent).toFixed(1)}%
            </span>
          </div>
          <div className="line-chart-wrap" aria-label="Cumulative spending chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={timeline}
                margin={{ top: 12, right: 4, left: -22, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#9cc56b" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#9cc56b" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#edf0eb" vertical={false} />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  interval={5}
                  tick={{ fill: "#7a837e", fontSize: 11 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "#7a837e", fontSize: 11 }}
                  tickFormatter={(value) => `$${Number(value) / 1000}k`}
                />
                <Tooltip content={<SpendingTooltip />} />
                <Area
                  type="monotone"
                  dataKey="spending"
                  stroke="#628e48"
                  strokeWidth={2.5}
                  fill="url(#spendFill)"
                  activeDot={{ r: 4, fill: "#244d3f", strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="panel category-panel">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">Breakdown</span>
              <h2>Spending by category</h2>
            </div>
            <button className="ghost-icon" aria-label="More category options">
              <MoreHorizontal size={19} />
            </button>
          </div>
          <div className="bar-chart-wrap" aria-label="Category spending chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categories.slice(0, 5)}
                layout="vertical"
                margin={{ top: 4, right: 8, left: 6, bottom: 0 }}
              >
                <XAxis type="number" hide />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={78}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#59635e", fontSize: 11 }}
                />
                <Tooltip content={<CategoryTooltip />} />
                <Bar dataKey="amount" radius={[0, 6, 6, 0]} barSize={13}>
                  {categories.slice(0, 5).map((category) => (
                    <Cell key={category.category} fill={category.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {topCategory && (
            <div className="category-callout">
              <span
                className="category-callout-icon"
                style={{ background: topCategory.color }}
              >
                <Building2 size={15} />
              </span>
              <div>
                <span>Largest category</span>
                <strong>{topCategory.category}</strong>
              </div>
              <b>{formatCurrency(topCategory.amount)}</b>
            </div>
          )}
        </article>
      </section>

      <section className="lower-grid">
        <article className="panel transactions-panel">
          <div className="panel-header">
            <div>
              <span className="panel-kicker">Latest activity</span>
              <h2>Recent transactions</h2>
            </div>
            <button className="text-button" onClick={onViewAll}>
              View all <ChevronRight size={15} />
            </button>
          </div>
          <TransactionList
            transactions={transactions.slice(0, 6)}
            accounts={accounts}
            onSelect={onSelectTransaction}
          />
        </article>

        <article className="insight-card">
          <div className="insight-orbit">
            <Sparkles size={18} />
          </div>
          <span className="insight-label">SpendLens insight</span>
          <h2>Your everyday spending is trending down.</h2>
          <p>
            You spent 14% less on dining and shopping than at the same point
            last month. That kept an extra <strong>$186</strong> in your cash
            flow.
          </p>
          <div className="insight-stat">
            <div className="mini-bars" aria-hidden="true">
              <span style={{ height: "72%" }} />
              <span style={{ height: "58%" }} />
              <span style={{ height: "42%" }} />
              <span style={{ height: "31%" }} />
            </div>
            <div>
              <strong>−14%</strong>
              <span>discretionary spending</span>
            </div>
          </div>
          <button className="insight-button" onClick={onAsk}>
            Ask about this <ArrowUpRight size={16} />
          </button>
          <p className="ai-disclaimer">AI insights can make mistakes.</p>
        </article>
      </section>
    </>
  );
}

function MetricCard({
  label,
  value,
  note,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  icon: typeof WalletCards;
  tone: "neutral" | "positive" | "warning";
}) {
  return (
    <article className="metric-card">
      <div className={`metric-icon metric-${tone}`}>
        <Icon size={18} />
      </div>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      <span className={`metric-note metric-note-${tone}`}>{note}</span>
    </article>
  );
}

function TransactionsView({
  month,
  transactions,
  accounts,
  categoryFilter,
  accountFilter,
  onCategoryFilter,
  onAccountFilter,
  onSelectTransaction,
}: {
  month: string;
  transactions: Transaction[];
  accounts: Account[];
  categoryFilter: string;
  accountFilter: string;
  onCategoryFilter: (value: string) => void;
  onAccountFilter: (value: string) => void;
  onSelectTransaction: (transaction: Transaction) => void;
}) {
  return (
    <>
      <section className="page-heading page-heading-row">
        <div>
          <p className="eyebrow">All activity</p>
          <h1>Transactions</h1>
          <p>
            {transactions.length} transactions across {accounts.length} accounts
            in {monthLabel(month)}.
          </p>
        </div>
        <button className="secondary-button">
          <ArrowDownLeft size={17} /> Export CSV
        </button>
      </section>
      <section className="panel full-panel">
        <div className="filter-row">
          <div className="filter-label">
            <ListFilter size={17} />
            Filters
          </div>
          <label className="filter-select">
            <span className="sr-only">Filter by category</span>
            <select
              value={categoryFilter}
              onChange={(event) => onCategoryFilter(event.target.value)}
            >
              <option>All categories</option>
              {Object.keys(categoryColors).map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <label className="filter-select">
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
            <ChevronDown size={14} />
          </label>
          {(categoryFilter !== "All categories" ||
            accountFilter !== "All accounts") && (
            <button
              className="clear-button"
              onClick={() => {
                onCategoryFilter("All categories");
                onAccountFilter("All accounts");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="transaction-table-header">
          <span>Merchant</span>
          <span>Account</span>
          <span>Category</span>
          <span>Date</span>
          <span>Amount</span>
        </div>
        <TransactionList
          transactions={transactions}
          accounts={accounts}
          onSelect={onSelectTransaction}
          detailed
        />
        {transactions.length === 0 && (
          <div className="empty-state">
            <Search size={24} />
            <h3>No matching transactions</h3>
            <p>Try clearing a filter or searching for another merchant.</p>
          </div>
        )}
      </section>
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
    <div className={`transaction-list ${detailed ? "transaction-list-detailed" : ""}`}>
      {transactions.map((transaction) => {
        const account = accounts.find(
          (item) => item.id === transaction.accountId,
        );
        return (
          <button
            className="transaction-row"
            key={transaction.id}
            onClick={() => onSelect(transaction)}
          >
            <span
              className="merchant-logo"
              style={{ backgroundColor: transaction.logoColor }}
            >
              {transaction.logoText}
            </span>
            <span className="transaction-main">
              <strong>{transaction.merchant}</strong>
              <small>
                {transaction.status === "pending" && (
                  <span className="pending-pill">Pending</span>
                )}
                {!detailed && transaction.category}
              </small>
            </span>
            {detailed && (
              <>
                <span className="transaction-account">
                  {account?.name}
                  <small>••{account?.mask}</small>
                </span>
                <span className="transaction-category">
                  <i
                    style={{
                      background:
                        categoryColors[transaction.category] ?? "#8a928d",
                    }}
                  />
                  {transaction.category}
                </span>
              </>
            )}
            <span className="transaction-date">
              {new Intl.DateTimeFormat("en-CA", {
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              }).format(new Date(`${transaction.date}T12:00:00Z`))}
            </span>
            <span
              className={`transaction-amount ${transaction.amount > 0 ? "amount-positive" : ""}`}
            >
              {formatCurrency(transaction.amount, { showSign: true })}
            </span>
            <ChevronRight className="transaction-chevron" size={15} />
          </button>
        );
      })}
    </div>
  );
}

function AccountsView({
  accounts,
  onConnect,
  onSync,
  onDisconnect,
}: {
  accounts: Account[];
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: (account: Account) => void;
}) {
  return (
    <>
      <section className="page-heading page-heading-row">
        <div>
          <p className="eyebrow">Connected money</p>
          <h1>Accounts</h1>
          <p>Balances and connection status across your financial life.</p>
        </div>
        <div className="heading-actions">
          <button className="secondary-button" onClick={onSync}>
            <RefreshCw size={16} /> Sync all
          </button>
          <button className="primary-button" onClick={onConnect}>
            <Plus size={17} /> Connect account
          </button>
        </div>
      </section>

      <section className="account-hero">
        <div>
          <span>Combined balance</span>
          <strong>{formatCurrency(totalNetWorth(accounts))}</strong>
          <small>Across {accounts.length} connected accounts</small>
        </div>
        <div className="account-hero-icon">
          <CircleDollarSign size={34} />
        </div>
      </section>

      <section className="account-grid">
        {accounts.map((account) => (
          <article className="account-card" key={account.id}>
            <div className="account-card-top">
              <span
                className="institution-logo"
                style={{ background: account.color }}
              >
                {account.institutionShort}
              </span>
              <div>
                <strong>{account.institution}</strong>
                <span>{account.name}</span>
              </div>
              <button
                className="ghost-icon"
                aria-label={`Disconnect ${account.institution}`}
                title="Disconnect institution"
                onClick={() => onDisconnect(account)}
              >
                <MoreHorizontal size={18} />
              </button>
            </div>
            <div className="account-balance">
              <span>{account.type === "credit" ? "Current balance" : "Balance"}</span>
              <strong>{formatCurrency(Math.abs(account.balance))}</strong>
            </div>
            <div className="account-meta">
              <span>•••• {account.mask}</span>
              <span className="account-synced">
                <span className="status-dot" />
                Synced {account.lastSynced}
              </span>
            </div>
          </article>
        ))}
        <button className="add-account-card" onClick={onConnect}>
          <span>
            <Plus size={22} />
          </span>
          <strong>Connect another account</strong>
          <small>Use Plaid Sandbox to add a bank or card</small>
        </button>
      </section>
    </>
  );
}

function AskView({
  month,
  transactions,
  onToast,
}: {
  month: string;
  transactions: Transaction[];
  onToast: (message: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<
    Array<{ role: "user" | "assistant"; text: string }>
  >([
    {
      role: "assistant",
      text: `I can help you understand your ${monthLabel(month)} activity. I only use read-only, user-scoped financial summaries.`,
    },
  ]);
  const [thinking, setThinking] = useState(false);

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
      const answer = answerFinancialQuestion(trimmed, transactions, month);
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
        <span className="ask-spark">
          <Sparkles size={22} />
        </span>
        <p className="eyebrow">AI financial assistant</p>
        <h1>Ask your money a question.</h1>
        <p>
          SpendLens turns your connected account activity into clear,
          evidence-backed answers.
        </p>
        <div className="suggestion-list">
          {suggestedQuestions.map((suggestion) => (
            <button key={suggestion} onClick={() => void ask(suggestion)}>
              <MessageCircleMore size={16} />
              {suggestion}
              <ArrowUpRight size={15} />
            </button>
          ))}
        </div>
        <div className="ask-privacy">
          <ShieldCheck size={18} />
          <div>
            <strong>Private by design</strong>
            <span>
              Account credentials and Plaid tokens are never sent to the model.
            </span>
          </div>
        </div>
      </div>
      <div className="chat-panel">
        <div className="chat-header">
          <div>
            <span className="chat-bot-icon">
              <Bot size={18} />
            </span>
            <div>
              <strong>SpendLens AI</strong>
              <span>
                <i /> Ready
              </span>
            </div>
          </div>
          <button
            className="ghost-icon"
            aria-label="Clear conversation"
            onClick={() => {
              setMessages((current) => current.slice(0, 1));
              onToast("Conversation cleared");
            }}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        <div className="chat-messages" aria-live="polite">
          {messages.map((message, index) => (
            <div
              className={`chat-message chat-${message.role}`}
              key={`${message.role}-${index}`}
            >
              {message.role === "assistant" && (
                <span className="message-avatar">
                  <Sparkles size={13} />
                </span>
              )}
              <div>
                <p>{message.text}</p>
                {message.role === "assistant" && index > 0 && (
                  <span className="answer-source">
                    Based on your connected Sandbox transactions
                  </span>
                )}
              </div>
            </div>
          ))}
          {thinking && (
            <div className="chat-message chat-assistant">
              <span className="message-avatar">
                <Sparkles size={13} />
              </span>
              <div className="thinking-dots" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
        </div>
        <form className="chat-composer" onSubmit={submit}>
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about spending, income, or merchants…"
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

function SettingsView({
  accountCount,
  onConnect,
  onToast,
}: {
  accountCount: number;
  onConnect: () => void;
  onToast: (message: string) => void;
}) {
  const [aiEnabled, setAiEnabled] = useState(true);

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">Preferences</p>
          <h1>Settings</h1>
          <p>Manage connected data, AI preferences, and your workspace.</p>
        </div>
      </section>
      <section className="settings-layout">
        <article className="panel settings-card">
          <div className="settings-heading">
            <span>
              <Link2 size={19} />
            </span>
            <div>
              <h2>Connected accounts</h2>
              <p>{accountCount} active Sandbox connections</p>
            </div>
            <button className="secondary-button" onClick={onConnect}>
              Manage
            </button>
          </div>
        </article>
        <article className="panel settings-card">
          <div className="settings-heading">
            <span>
              <Sparkles size={19} />
            </span>
            <div>
              <h2>AI-powered insights</h2>
              <p>Allow aggregated financial data to generate explanations.</p>
            </div>
            <label className="toggle">
              <input
                type="checkbox"
                checked={aiEnabled}
                onChange={(event) => {
                  setAiEnabled(event.target.checked);
                  onToast(
                    event.target.checked
                      ? "AI insights enabled"
                      : "AI insights disabled",
                  );
                }}
              />
              <span />
            </label>
          </div>
        </article>
        <article className="panel settings-card">
          <div className="settings-heading">
            <span>
              <ShieldCheck size={19} />
            </span>
            <div>
              <h2>Privacy and data</h2>
              <p>Review retention or delete all imported Sandbox data.</p>
            </div>
            <button
              className="secondary-button"
              onClick={() => onToast("Data export prepared")}
            >
              Export data
            </button>
          </div>
        </article>
        <article className="panel settings-card">
          <div className="settings-heading">
            <span>
              <LogOut size={19} />
            </span>
            <div>
              <h2>Session</h2>
              <p>Sign out of your SpendLens workspace.</p>
            </div>
            <button
              className="secondary-button"
              onClick={() => onToast("Sign-out is managed by the host")}
            >
              Sign out
            </button>
          </div>
        </article>
      </section>
    </>
  );
}

function ConnectModal({
  onClose,
  onConnect,
  onPlaidConnected,
  onError,
}: {
  onClose: () => void;
  onConnect: (institution: "rbc" | "scotia") => void;
  onPlaidConnected: () => void;
  onError: (message: string) => void;
}) {
  return (
    <div className="modal-layer" role="presentation">
      <button className="modal-scrim" onClick={onClose} aria-label="Close" />
      <section
        className="connect-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-title"
      >
        <div className="modal-header">
          <div>
            <span className="plaid-badge">Sandbox</span>
            <h2 id="connect-title">Connect an institution</h2>
            <p>Choose a simulated Plaid institution for this MVP.</p>
          </div>
          <button className="ghost-icon" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        <div className="institution-options">
          <PlaidLinkButton
            onConnected={onPlaidConnected}
            onError={onError}
          />
          <button onClick={() => onConnect("rbc")}>
            <span style={{ background: "#1d55a5" }}>RBC</span>
            <div>
              <strong>RBC Royal Bank</strong>
              <small>Chequing and savings</small>
            </div>
            <ChevronRight size={18} />
          </button>
          <button onClick={() => onConnect("scotia")}>
            <span style={{ background: "#d94c45" }}>S</span>
            <div>
              <strong>Scotiabank</strong>
              <small>Chequing and credit cards</small>
            </div>
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="modal-security">
          <ShieldCheck size={18} />
          <p>
            This preview uses simulated data. SpendLens never sees or stores
            bank passwords.
          </p>
        </div>
      </section>
    </div>
  );
}

function TransactionDrawer({
  transaction,
  account,
  onClose,
  onUpdateCategory,
}: {
  transaction: Transaction;
  account?: Account;
  onClose: () => void;
  onUpdateCategory: (transactionId: string, category: string) => void;
}) {
  return (
    <div className="drawer-layer">
      <button className="drawer-scrim" onClick={onClose} aria-label="Close" />
      <aside className="transaction-drawer" aria-label="Transaction details">
        <div className="drawer-header">
          <span>Transaction details</span>
          <button className="ghost-icon" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        <div className="drawer-merchant">
          <span
            className="drawer-logo"
            style={{ background: transaction.logoColor }}
          >
            {transaction.logoText}
          </span>
          <h2>{transaction.merchant}</h2>
          <strong
            className={transaction.amount > 0 ? "amount-positive" : ""}
          >
            {formatCurrency(transaction.amount, { showSign: true })}
          </strong>
          <span className="drawer-status">
            <i /> {transaction.status === "posted" ? "Posted" : "Pending"}
          </span>
        </div>
        <dl className="drawer-details">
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
            <dd>{transaction.description}</dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>
              <label className="drawer-category">
                <span className="sr-only">Transaction category</span>
                <select
                  value={transaction.category}
                  onChange={(event) =>
                    onUpdateCategory(transaction.id, event.target.value)
                  }
                >
                  {categoryOptions.map((category) => (
                    <option key={category}>{category}</option>
                  ))}
                  <option>Income</option>
                  <option>Transfer</option>
                </select>
                <ChevronDown size={14} />
              </label>
            </dd>
          </div>
        </dl>
        {transaction.excluded && (
          <div className="excluded-note">
            <RefreshCw size={17} />
            <p>
              This looks like an internal transfer, so it is excluded from
              spending totals.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}

function SpendingTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value: number; payload: { day: string } }>;
}) {
  if (!active || !payload?.[0]) return null;
  return (
    <div className="chart-tooltip">
      <span>July {payload[0].payload.day}</span>
      <strong>{formatCurrency(payload[0].value)}</strong>
    </div>
  );
}

function CategoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value: number; payload: { category: string } }>;
}) {
  if (!active || !payload?.[0]) return null;
  return (
    <div className="chart-tooltip">
      <span>{payload[0].payload.category}</span>
      <strong>{formatCurrency(payload[0].value)}</strong>
    </div>
  );
}
