/// <reference types="node" />

import assert from "node:assert/strict";

import {
  getDisplayedFineTotal,
  resolveSinglePayableFine,
  toggleSingleFineSelection,
  type SelectableFine,
} from "@/features/payment/fine-selection";

const sampleFines: SelectableFine[] = [
  { id: "session-01_user-mhs-1", amount: 15000 },
  { id: "session-02_user-mhs-1", amount: 25000 },
];

let selected: string | null = null;
selected = toggleSingleFineSelection(selected, "session-01_user-mhs-1");
assert.equal(selected, "session-01_user-mhs-1");

selected = toggleSingleFineSelection(selected, "session-02_user-mhs-1");
assert.equal(selected, "session-02_user-mhs-1");

selected = toggleSingleFineSelection(selected, "session-02_user-mhs-1");
assert.equal(selected, null);

assert.equal(resolveSinglePayableFine(sampleFines, null), null);

assert.deepEqual(
  resolveSinglePayableFine(sampleFines, "session-01_user-mhs-1"),
  sampleFines[0],
);

assert.deepEqual(
  resolveSinglePayableFine([sampleFines[0]], null),
  sampleFines[0],
);

assert.equal(
  resolveSinglePayableFine(sampleFines, "session-99_user-mhs-1"),
  null,
);

assert.deepEqual(getDisplayedFineTotal(sampleFines, "session-02_user-mhs-1"), {
  selectedFine: sampleFines[1],
  totalAmount: 25000,
});
assert.deepEqual(getDisplayedFineTotal(sampleFines, null), {
  selectedFine: null,
  totalAmount: 40000,
});

console.log("PASS: pemilihan tagihan tunggal (PAY-08)");
