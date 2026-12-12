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
  const [editing, setEditing] = useState(null);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");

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
      {message && <p role="status" className="feedback success">{message}</p>}
      <TransactionList
        key={`${query}:${revision}`}
        query={query}
        api={api}
        formatMoney={formatMoney}
        onEdit={(item) => { setMessage(""); setEditing(item); }}
      />
      {editing && (
        <TransactionEditor
          item={editing}
          api={api}
          onUpdated={() => setRevision((value) => value + 1)}
          onClose={(result = "") => { setEditing(null); setMessage(result); }}
        />
      )}
    </section>
  );
}

function TransactionList({ api, query, formatMoney, onEdit }) {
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
                <button type="button" className="transaction-edit" onClick={() => onEdit(item)}
                  aria-label={`Edit ${item.type}: ${item.note || formatMoney(item.amount)}`}>
                  Edit
                </button>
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

function TransactionEditor({ item, api, onUpdated, onClose }) {
  const dialog = useRef(null);
  const [saved, setSaved] = useState(item);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipts, setReceipts] = useState(null);
  const expense = item.type === "expense";

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!expense) return;
    const controller = new AbortController();
    api.get(`/api/v1/expenses/${item.id}/attachments`, { signal: controller.signal })
      .then(setReceipts)
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load saved receipts.");
      });
    return () => controller.abort();
  }, [api, expense, item.id]);

  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const amount = Number(fields.get("amount"));
    const date = fields.get("date");
    const note = fields.get("note");
    const receipt = fields.get("receipt");
    const changed = amount !== saved.amount || date !== saved.date || note !== (saved.note ?? "");
    setBusy(true);
    setError("");

    try {
      if (changed) {
        const resource = expense ? "expenses" : "incomes";
        const updated = await api.put(`/api/v1/${resource}/${item.id}`, {
          amount, date, note, categoryId: item.categoryId,
        });
        setSaved(updated);
        onUpdated();
      }
    } catch (reason) {
      setError(`Could not update ${item.type}. ${reason.message}`);
      setBusy(false);
      return;
    }

    if (receipt?.name) {
      try {
        await api.uploadReceipt(item.id, receipt);
      } catch (reason) {
        const prefix = changed || saved !== item ? "Expense updated. " : "";
        setError(`${prefix}Receipt upload failed. ${reason.message}`);
        setBusy(false);
        return;
      }
    }

    const message = changed ? "Transaction updated." : "";
    onClose(receipt?.name ? "Expense saved with receipt." : message);
  }

  return (
    <dialog ref={dialog} className="panel transaction-editor" aria-labelledby="edit-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id="edit-title">Edit {item.type}</h2>
      <form className="form-grid" onSubmit={save}>
        <label>Amount
          <input name="amount" type="number" min="0.01" step="0.01" defaultValue={item.amount} disabled={busy} required />
        </label>
        <label>Date
          <input name="date" type="date" defaultValue={item.date} disabled={busy} required />
        </label>
        <label>Note
          <textarea name="note" maxLength={500} defaultValue={item.note ?? ""} disabled={busy} />
        </label>
        {expense && (
          <>
            <label>Attach receipt
              <input name="receipt" type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={busy} />
              <span className="field-hint">PDF, JPG or PNG, up to 20 MB.</span>
            </label>
            {receipts?.length > 0 && (
              <div>
                <strong>Saved receipts</strong>
                {receipts.map((file) => <div key={file.id}>{file.fileName}</div>)}
              </div>
            )}
          </>
        )}
        {error && <div role="alert" className="feedback error">{error}</div>}
        <div className="transaction-editor-actions">
          <button type="button" disabled={busy} onClick={() => onClose()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  );
}
