import { Fragment, useEffect, useRef, useState } from "react";
import "./TransactionsPage.css";

const pageSize = 20;
const transactionTypes = { all: "All", income: "Income", expense: "Expenses" };
const dayLabel = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export default function TransactionsPage({ api, formatMoney }) {
  const [type, setType] = useState("all");
  const [search, setSearch] = useState("");
  const [date, setDate] = useState("");

  const params = new URLSearchParams({ type, limit: pageSize });
  if (date) params.set("date", date);
  if (search.trim()) params.set("search", search.trim());
  const query = params.toString();

  return (
    <section className="panel transactions-panel">
      <div className="panel-header panel-header-tight">
        <h2>Transactions</h2>
        <div className="transaction-types" role="group" aria-label="Transaction type">
          {Object.entries(transactionTypes).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="transaction-filters">
        <label className="transaction-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            type="search"
            aria-label="Search by reason"
            placeholder="Search by reason…"
            maxLength={500}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="transaction-date">
          <label>
            <input
              type="date"
              aria-label="Transaction date"
              value={date}
              onClick={(event) => event.currentTarget.showPicker?.()}
              onChange={(event) => setDate(event.target.value)}
            />
            {!date && <span aria-hidden="true">All dates</span>}
          </label>
          {date && <button type="button" onClick={() => setDate("")}>All dates</button>}
        </div>
      </div>
      <TransactionList key={query} query={query} api={api} formatMoney={formatMoney} />
    </section>
  );
}

function TransactionList({ api, query, formatMoney }) {
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [requestedOffset, setRequestedOffset] = useState(0);
  const [error, setError] = useState(false);
  const feed = useRef(null);
  const loadMore = useRef(null);
  const loading = requestedOffset !== null;
  const hasMore = items.length < totalCount;

  useEffect(() => {
    if (requestedOffset === null) return;

    const controller = new AbortController();
    async function loadPage() {
      try {
        const page = await api.get(`/api/v1/activities?${query}&offset=${requestedOffset}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        setItems((current) => [...current, ...page.items]);
        setTotalCount(page.totalCount);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setRequestedOffset(null);
      }
    }

    const delay = requestedOffset === 0 && query.includes("search=") ? 300 : 0;
    const timer = setTimeout(loadPage, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, query, requestedOffset]);

  useEffect(() => {
    if (!loadMore.current || !window.IntersectionObserver) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setRequestedOffset(items.length);
    }, { root: feed.current, rootMargin: "0px 0px 120px" });
    observer.observe(loadMore.current);
    return () => observer.disconnect();
  }, [items.length, hasMore, loading, error]);

  function requestNextPage() {
    setError(false);
    setRequestedOffset(items.length);
  }

  return (
    <>
      <div className="transaction-feed" ref={feed} role="region" aria-label="Transaction history" tabIndex={0}>
        {items.map((item, index) => {
          const income = item.type === "income";
          return (
            <Fragment key={`${item.type}-${item.id}`}>
              {item.date !== items[index - 1]?.date && (
                <h3 className="transaction-day">{dayLabel.format(new Date(item.date))}</h3>
              )}
              <div className={`transaction-row transaction-${item.type}`}>
                <span className="transaction-icon" aria-hidden="true">{income ? "↙" : "↗"}</span>
                <div>
                  <strong>{item.note || "No note"}</strong>
                  <small className="muted">{income ? "Income" : "Expense"}</small>
                </div>
                <strong className="transaction-amount">{income ? "+" : "−"}{formatMoney(item.amount)}</strong>
              </div>
            </Fragment>
          );
        })}
        <div className="transaction-status" role="status">
          {loading && (items.length ? "Loading more…" : "Loading transactions…")}
          {error && (
            <>
              Could not load transactions.
              <button type="button" onClick={requestNextPage}>Try again</button>
            </>
          )}
          {!loading && !error && !items.length && "No matching transactions."}
          {!loading && !error && hasMore && (
            <button type="button" ref={loadMore} onClick={requestNextPage}>Load more</button>
          )}
        </div>
      </div>
      <footer className="transaction-footer muted" aria-live="polite">
        <span>{items.length} of {totalCount} {totalCount === 1 ? "transaction" : "transactions"}</span>
        {hasMore && <span>Scroll for more ↓</span>}
      </footer>
    </>
  );
}
