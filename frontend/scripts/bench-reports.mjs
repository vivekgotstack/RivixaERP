// Exercise the real monthly report calculations with a fixed, fictional territory. No API or database needed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { summarize, views } from "../.next/bench/insights/summary.js";

const month = "2026-12";
const today = month + "-30";
const source = { members: [], customers: [], days: [], calls: [], plans: [], targets: [], claims: [], trends: [] };

// Repeated IDs across owners catch accidental joins on customer ID alone.
for (let rep = 0; rep < 60; rep++) {
  const ownerId = "rep" + rep;
  source.members.push({ username: ownerId, displayName: ownerId, joinedOn: month + "-01", territory: "HQ " + rep % 5 });
  for (let id = 1; id <= 40; id++) {
    source.customers.push({ ownerId, id, name: ownerId + "/" + id, kind: id % 4 ? "DOCTOR" : "CHEMIST",
      locality: "Town " + id % 3, segment: "A", listed: true });
  }
  for (let d = 1; d <= 25; d++) {
    const workDate = month + "-" + String(d).padStart(2, "0");
    const day = { ownerId, workDate, workType: "FIELD" };
    source.days.push({ ...day, submitted: true });
    source.plans.push({ ...day, status: "APPROVED", town: "HQ", jointWith: "" });
    source.claims.push({ ownerId, kind: "EXPENSE", category: "Travel", amount: 101.25,
      startDate: workDate, endDate: workDate, status: "APPROVED" });
    for (let k = 0; k < 8; k++) {
      const customerId = (d * 8 + k) % 40 + 1;
      source.calls.push({ ownerId, workDate, customerId, visitTime: (10 + k) + ":00", notes: "" });
      source.targets.push({ ownerId, workDate, customerId: k === 7 && d === 25 ? 40 : customerId });
    }
  }
  source.claims.push({ ownerId, kind: "LEAVE", category: "Casual", amount: null,
    startDate: month + "-26", endDate: month + "-27", status: "APPROVED" });
}

// Keep fixture creation, assertions and output checks outside the timed section.
function calculate() {
  return summarize(source, source.members, month, today, "rep0");
}
const stats = calculate();
assert.equal(stats.total, 12000);
assert.equal(stats.expenseTotal, 151875);
assert.equal(stats.calendar.filter(d => d.status === "Leave").length, 120);
assert.equal(new Map(stats.metrics).get("Tour deviations"), 60);
assert.equal(stats.calendar[0].expense, 101.25);
assert.equal(stats.table("Tour plan report", today).rows.length, 1500);
const digest = createHash("sha256");
for (const view of views) digest.update(JSON.stringify(stats.table(view, today)));
console.log("All report tables", digest.digest("hex"));

// Warm the JS engine. Median avoids treating one garbage collection pause as a regression.
for (let i = 0; i < 3; i++) calculate();
const samples = Array.from({ length: 11 }, () => {
  const start = performance.now();
  calculate();
  return performance.now() - start;
}).sort((a, b) => a - b);
console.log("60 reps, 12,000 calls, 11 runs. Median", samples[5].toFixed(1), "ms");
