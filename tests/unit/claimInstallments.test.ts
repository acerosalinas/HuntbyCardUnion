import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSchedule, maxInstallmentPayment, readPlan } from "../../lib/claimInstallments";

test("a plan is equal weekly installments that add up exactly, the last absorbing rounding", () => {
  const r = buildSchedule(100, 3, "2026-11-10");
  assert.deepEqual(r.installments, [
    { seq: 1, dueDate: "2026-11-10", amount: 33.33 },
    { seq: 2, dueDate: "2026-11-17", amount: 33.33 },
    { seq: 3, dueDate: "2026-11-24", amount: 33.34 },
  ]);
  assert.equal(r.installments!.reduce((n, i) => Math.round((n + i.amount) * 100) / 100, 0), 100);
});

test("two installments, and a plan always ends within 4 weeks of its start", () => {
  const two = buildSchedule(300, 2, "2026-11-10").installments!;
  assert.deepEqual(two.map((i) => i.amount), [150, 150]);
  const four = buildSchedule(1000, 4, "2026-11-10").installments!;
  assert.equal(four[3].dueDate, "2026-12-01");
  const spanDays = (new Date(`${four[3].dueDate}T00:00:00Z`).getTime() - new Date(`${four[0].dueDate}T00:00:00Z`).getTime()) / 86400000;
  assert.ok(spanDays <= 28);
});

test("a plan can't have fewer than 2 or more than 4 installments, or installments under the minimum", () => {
  assert.ok(buildSchedule(300, 1, "2026-11-10").error);
  assert.ok(buildSchedule(300, 5, "2026-11-10").error);
  assert.match(buildSchedule(50, 4, "2026-11-10").error ?? "", /under ₱20/);
  assert.ok(buildSchedule(0, 2, "2026-11-10").error);
  assert.equal(buildSchedule(40, 2, "2026-11-10").error, undefined);
});

test("confirmed payments fill the installments in order; what's due now and next are read from the dates", () => {
  const { installments } = buildSchedule(300, 3, "2026-11-10");
  const none = readPlan(installments!, 0, "2026-11-10");
  assert.equal(none.evaluation.dueNow, 100);
  assert.equal(none.left, 300);
  const part = readPlan(installments!, 150, "2026-11-18");
  assert.equal(part.paid, 150);
  assert.equal(part.left, 150);
  // The 2nd installment (₱100, due Nov 17) is only half covered by Nov 18, so it is late.
  assert.equal(part.evaluation.overdue, true);
  assert.equal(readPlan(installments!, 200, "2026-11-18").evaluation.overdue, false);
  const late = readPlan(installments!, 100, "2026-11-25");
  assert.equal(late.evaluation.overdue, true);
  const done = readPlan(installments!, 300, "2026-11-25");
  assert.equal(done.evaluation.complete, true);
});

test("a buyer can't send more than is still unpaid, counting payments the seller hasn't reviewed yet", () => {
  assert.equal(maxInstallmentPayment(300, 100, 0), 200);
  assert.equal(maxInstallmentPayment(300, 100, 150), 50);
  assert.equal(maxInstallmentPayment(300, 300, 0), 0);
  assert.equal(maxInstallmentPayment(300, 200, 150), 0);
});

import { isRealDate, lastAllowedDate, validateClaimSchedule } from "../../lib/claimInstallments";
import { redistributeAfterDownPayment } from "../../lib/tracker/installments";

const TODAY = "2026-11-10";
const ok = (rows: { dueDate: string; amount: number }[], total = 1000) => validateClaimSchedule(rows, total, TODAY);

test("a custom schedule is accepted when the payments add up to the total, on real dates in order within 4 weeks", () => {
  assert.equal(ok([{ dueDate: "2026-11-10", amount: 700 }, { dueDate: "2026-11-24", amount: 300 }]), null);
  assert.equal(ok([{ dueDate: "2026-11-12", amount: 250.5 }, { dueDate: "2026-11-15", amount: 400 }, { dueDate: "2026-12-08", amount: 349.5 }]), null);
});
test("it refuses past dates, dates beyond 4 weeks, bad or out-of-order dates", () => {
  assert.match(ok([{ dueDate: "2026-11-09", amount: 500 }, { dueDate: "2026-11-20", amount: 500 }]) ?? "", /past/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 500 }, { dueDate: "2026-12-09", amount: 500 }]) ?? "", /within 4 weeks/);
  assert.equal(lastAllowedDate(TODAY), "2026-12-08");
  assert.match(ok([{ dueDate: "", amount: 500 }, { dueDate: "2026-11-20", amount: 500 }]) ?? "", /Pick a date/);
  assert.match(ok([{ dueDate: "2026-11-20", amount: 500 }, { dueDate: "2026-11-15", amount: 500 }]) ?? "", /date order/);
  assert.equal(isRealDate("2026-02-30"), false);
  assert.equal(isRealDate("2026-02-28"), true);
});
test("it refuses zero, negative, tiny or fractional-centavo amounts and totals that are short or over", () => {
  assert.match(ok([{ dueDate: "2026-11-10", amount: 0 }, { dueDate: "2026-11-20", amount: 1000 }]) ?? "", /more than zero/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: -5 }, { dueDate: "2026-11-20", amount: 1005 }]) ?? "", /more than zero/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 10 }, { dueDate: "2026-11-20", amount: 990 }]) ?? "", /under/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 500.005 }, { dueDate: "2026-11-20", amount: 499.995 }]) ?? "", /centavos/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 500 }, { dueDate: "2026-11-20", amount: 400 }]) ?? "", /still to assign/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 600 }, { dueDate: "2026-11-20", amount: 500 }]) ?? "", /over/);
  assert.match(ok([{ dueDate: "2026-11-10", amount: 1000 }]) ?? "", /2, 3 or 4/);
  assert.match(ok(Array.from({ length: 5 }, (_, i) => ({ dueDate: "2026-11-1" + i, amount: 200 }))) ?? "", /2, 3 or 4/);
});
test("changing the down payment spreads what is left evenly over the other payments, to the centavo", () => {
  assert.deepEqual(redistributeAfterDownPayment(1000, [400, 0, 0]), [400, 300, 300]);
  assert.deepEqual(redistributeAfterDownPayment(100, [34, 0, 0, 0]), [34, 22, 22, 22]);
  const r = redistributeAfterDownPayment(100, [10, 0, 0]);
  assert.equal(Math.round((r[0] + r[1] + r[2]) * 100) / 100, 100);
  assert.deepEqual(redistributeAfterDownPayment(1000, [0, 500, 500]), [0, 500, 500]); // empty down payment: leave it
  assert.deepEqual(redistributeAfterDownPayment(1000, [1000, 0]), [1000, 0]); // nothing left to spread: leave it
});
