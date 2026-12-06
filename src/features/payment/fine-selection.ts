export interface SelectableFine {
  id: string;
  amount: number;
}

// Pilih satu denda
export function toggleSingleFineSelection(
  currentSelectedId: string | null,
  fineId: string,
): string | null {
  if (!fineId) return currentSelectedId;
  return currentSelectedId === fineId ? null : fineId;
}

// Ambil denda terbayar
export function resolveSinglePayableFine<T extends SelectableFine>(
  payableFines: readonly T[],
  selectedFineId: string | null,
): T | null {
  if (payableFines.length === 0) return null;

  if (selectedFineId) {
    return payableFines.find((fine) => fine.id === selectedFineId) ?? null;
  }

  return payableFines.length === 1 ? payableFines[0] : null;
}

// Hitung total denda
export function getDisplayedFineTotal<T extends SelectableFine>(
  payableFines: readonly T[],
  selectedFineId: string | null,
): { selectedFine: T | null; totalAmount: number } {
  const selectedFine = selectedFineId
    ? (payableFines.find((fine) => fine.id === selectedFineId) ?? null)
    : null;

  if (selectedFine) {
    return { selectedFine, totalAmount: selectedFine.amount };
  }

  const totalAmount = payableFines.reduce((sum, fine) => sum + fine.amount, 0);
  return { selectedFine: null, totalAmount };
}
