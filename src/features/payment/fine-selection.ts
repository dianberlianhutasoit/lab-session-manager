export interface SelectableFine {
  id: string;
  amount: number;
}

/**
 * Mengatur pemilihan tagihan tunggal (satu fine per transaksi Midtrans).
 * Memilih fine baru akan menggantikan pilihan sebelumnya; menekan fine yang sama membatalkan pilihan.
 */
export function toggleSingleFineSelection(
  currentSelectedId: string | null,
  fineId: string,
): string | null {
  if (!fineId) return currentSelectedId;
  return currentSelectedId === fineId ? null : fineId;
}

/**
 * Menentukan satu tagihan yang akan dibayar.
 * Jika belum ada yang dipilih dan hanya ada 1 tagihan aktif, tagihan tersebut dipilih otomatis.
 */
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

/**
 * Menghitung nominal tampilan pada banner tagihan sesuai pilihan tunggal.
 */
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
