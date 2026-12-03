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

// 1. Single-select menggantikan pilihan sebelumnya (tidak pernah multi-select)
let selected: string | null = null;
selected = toggleSingleFineSelection(selected, "session-01_user-mhs-1");
assert.equal(selected, "session-01_user-mhs-1");

selected = toggleSingleFineSelection(selected, "session-02_user-mhs-1");
assert.equal(selected, "session-02_user-mhs-1");

// 2. Menekan item yang sama membatalkan pilihan
selected = toggleSingleFineSelection(selected, "session-02_user-mhs-1");
assert.equal(selected, null);

// 3. Jika lebih dari 1 tagihan dan belum ada yang dipilih -> null (harus pilih 1)
assert.equal(resolveSinglePayableFine(sampleFines, null), null);

// 4. Jika 1 tagihan dipilih -> mengembalikan tepat 1 tagihan tersebut
assert.deepEqual(
  resolveSinglePayableFine(sampleFines, "session-01_user-mhs-1"),
  sampleFines[0],
);

// 5. Jika hanya ada 1 tagihan aktif dan belum dipilih -> otomatis pilih tagihan tunggal
assert.deepEqual(
  resolveSinglePayableFine([sampleFines[0]], null),
  sampleFines[0],
);

// 6. Jika ID terpilih tidak lagi ada di daftar payable (misal sudah pending/paid) -> null
assert.equal(
  resolveSinglePayableFine(sampleFines, "session-99_user-mhs-1"),
  null,
);

// 7. Total nominal pada banner mengikuti pilihan tunggal atau total keseluruhan
assert.deepEqual(getDisplayedFineTotal(sampleFines, "session-02_user-mhs-1"), {
  selectedFine: sampleFines[1],
  totalAmount: 25000,
});
assert.deepEqual(getDisplayedFineTotal(sampleFines, null), {
  selectedFine: null,
  totalAmount: 40000,
});

console.log("PASS: pemilihan tagihan tunggal (PAY-08)");
