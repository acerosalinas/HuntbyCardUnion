"use client";

import { FormEvent, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { requestInstallmentPlan, submitInstallmentProof } from "@/app/account/installmentActions";
import { buildSchedule, lastAllowedDate, PLAN_COUNTS, validateClaimSchedule } from "@/lib/claimInstallments";
import { redistributeAfterDownPayment } from "@/lib/tracker/installments";
import { round2 } from "@/lib/tracker/money";
import { formatShortDate } from "@/lib/tracker/statement";
import { preparePaymentProof } from "@/lib/imageNormalize";
import { cn, extractErrorMessage, formatCurrency } from "@/lib/utils";

// Manila date, the same day the server uses to check "not in the past" (the shop and its buyers are in the Philippines).
const manilaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

interface Row {
  dueDate: string;
  amount: string;
}

/**
 * The buyer builds their own plan: a down payment (due today or later) and 1-3 more payments, each with its own date and amount. The preset
 * buttons (2, 3 or 4 payments) just fill in an even weekly schedule to start from; everything stays editable. The remaining balance updates
 * as they type, and the request can only be sent once the payments add up to the order total. The seller then approves or declines.
 */
export function InstallmentRequestDialog({ title, total, claimId, onClose, onRequested }: { title: string; total: number; claimId: string; onClose: () => void; onRequested: () => void }) {
  const today = manilaToday();
  const last = lastAllowedDate(today);
  const toRows = (count: number): Row[] => (buildSchedule(total, count, today).installments ?? []).map((i) => ({ dueDate: i.dueDate, amount: String(i.amount) }));
  const [count, setCount] = useState<number>(2);
  const [rows, setRows] = useState<Row[]>(() => toRows(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = rows.map((r) => ({ dueDate: r.dueDate, amount: r.amount.trim() === "" ? 0 : Number(r.amount) }));
  const assigned = round2(parsed.reduce((n, r) => n + (Number.isFinite(r.amount) ? r.amount : 0), 0));
  const diff = round2(total - assigned);
  const balanced = Math.abs(diff) <= 0.01;
  const problem = validateClaimSchedule(parsed, total, today);

  const choose = (n: number) => {
    setCount(n);
    setRows(toRows(n));
    setError(null);
  };
  const setDate = (i: number, dueDate: string) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, dueDate } : r)));
  // Changing the down payment re-spreads what is left over the other payments; the other rows are the buyer's to set.
  const setAmount = (i: number, text: string) => {
    const clean = text.replace(/[^0-9.]/g, "");
    setRows((prev) => {
      const next = prev.map((r, j) => (j === i ? { ...r, amount: clean } : r));
      if (i !== 0) return next;
      const amounts = redistributeAfterDownPayment(total, next.map((r) => (r.amount.trim() === "" ? 0 : Number(r.amount))));
      return next.map((r, j) => (j === 0 ? r : { ...r, amount: String(amounts[j]) }));
    });
  };
  // Puts whatever is unassigned (or over) onto the last payment.
  const fillLast = () => setRows((prev) => prev.map((r, j) => (j === prev.length - 1 ? { ...r, amount: String(Math.max(0, round2((Number(r.amount) || 0) + diff))) } : r)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const result = await requestInstallmentPlan(claimId, parsed);
    setBusy(false);
    if (result.error) return setError(result.error);
    onRequested();
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="Pay in installments" className="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-foreground-muted">
          <span className="font-medium text-foreground">{title}</span> · {formatCurrency(total)}. Choose your own down payment, dates and amounts - 2 to 4 payments, all within 4 weeks (by {formatShortDate(last)}). The seller approves your plan first, and the card stays reserved for you until it&apos;s fully paid.
        </p>
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-foreground-muted">Start from an even split</p>
          <div role="group" aria-label="Number of installments" className="grid grid-cols-3 gap-2">
            {PLAN_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={count === n}
                onClick={() => choose(n)}
                className={cn("rounded-lg border px-3 py-2 text-sm font-semibold transition-colors", count === n ? "border-gold bg-gold text-navy-950" : "border-card-border text-foreground-muted hover:border-gold/50 hover:text-foreground")}
              >
                {n} payments
              </button>
            ))}
          </div>
        </div>

        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-xs font-medium leading-tight text-foreground-muted">{i === 0 ? "Down payment" : `Payment ${i + 1}`}</span>
              <DateInput value={r.dueDate} min={today} max={last} onChange={(e) => setDate(i, e.target.value)} aria-label={i === 0 ? "Down payment date" : `Payment ${i + 1} date`} />
              <Input
                inputMode="decimal"
                value={r.amount}
                onChange={(e) => setAmount(i, e.target.value)}
                placeholder="0.00"
                aria-label={i === 0 ? "Down payment amount" : `Payment ${i + 1} amount`}
                className="w-28 shrink-0 tabular-nums"
              />
            </li>
          ))}
        </ul>

        <div className="rounded-xl border border-card-border bg-foreground/5 px-3 py-2 text-sm">
          <div className="flex justify-between">
            <span className="text-foreground-muted">Order total</span>
            <span className="tabular-nums">{formatCurrency(total)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-foreground-muted">Your payments add up to</span>
            <span className="tabular-nums">{formatCurrency(assigned)}</span>
          </div>
          <div className={cn("flex items-center justify-between font-semibold", balanced ? "text-available" : "text-pending")}>
            <span>{balanced ? "Balanced" : diff > 0 ? "Still to assign" : "Over by"}</span>
            <span className="tabular-nums">{balanced ? "✓" : formatCurrency(Math.abs(diff))}</span>
          </div>
          {!balanced && (
            <button type="button" onClick={fillLast} className="mt-1 text-xs text-gold hover:underline">
              {diff > 0 ? "Put the rest on the last payment" : "Take the extra off the last payment"}
            </button>
          )}
        </div>

        {problem && balanced && <p className="rounded-lg bg-pending-bg px-3 py-2 text-sm text-pending">{problem}</p>}
        {error && <p className="text-sm text-sold">{error}</p>}
        <Button type="submit" variant="gold" disabled={busy || Boolean(problem)} className="w-full">
          {busy ? "Sending..." : "Ask the seller to approve this plan"}
        </Button>
      </form>
    </Modal>
  );
}

/** Send a screenshot for one installment: how much it covers and the proof. It counts once the seller confirms it. */
export function InstallmentProofDialog({ title, claimId, suggested, most, onClose, onSent }: { title: string; claimId: string; suggested: number; most: number; onClose: () => void; onSent: () => void }) {
  const [amount, setAmount] = useState(String(Math.min(suggested, most)));
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setError("Enter how much you paid.");
    if (value > most + 0.001) return setError(`That's more than what's left (${formatCurrency(most)}).`);
    if (!file) return setError("Attach a screenshot of your payment.");
    setBusy(true);
    setError(null);
    try {
      const prepared = await preparePaymentProof(file);
      if (!prepared.file) return setError(prepared.error);
      const body = new FormData();
      body.set("claimId", claimId);
      body.set("amount", String(value));
      body.set("note", note);
      body.set("proof", prepared.file);
      const result = await submitInstallmentProof(body);
      if (result.error) return setError(result.error);
      onSent();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err) ?? "Couldn't send the proof. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Send installment proof" className="max-w-md">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-foreground-muted">
          For <span className="font-medium text-foreground">{title}</span>. The seller checks the screenshot and confirms it; the amount counts once they do.
        </p>
        <div>
          <label htmlFor="installment-amount" className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">
            Amount you paid
          </label>
          <Input id="installment-amount" type="number" inputMode="decimal" min={0.01} max={most} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <p className="mt-1 text-xs text-foreground-muted">Up to {formatCurrency(most)} (what&apos;s left, counting payments still waiting for the seller).</p>
        </div>
        <div>
          <label htmlFor="installment-file" className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">
            Screenshot
          </label>
          <input
            id="installment-file"
            type="file"
            accept="image/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-card-border file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:text-foreground"
          />
        </div>
        <div>
          <label htmlFor="installment-note" className="mb-1 block text-xs font-medium uppercase tracking-wide text-foreground-muted">
            Note (optional)
          </label>
          <Input id="installment-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. 2nd payment via GCash" />
        </div>
        {error && <p className="text-sm text-sold">{error}</p>}
        <Button type="submit" variant="gold" disabled={busy} className="w-full">
          <Send size={14} /> {busy ? "Sending..." : "Send proof"}
        </Button>
      </form>
    </Modal>
  );
}
