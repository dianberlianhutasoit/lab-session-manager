export type PaymentStatus = 'pending' | 'success' | 'failed';

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string,
): PaymentStatus {
  if (transactionStatus === 'settlement') return 'success';
  if (transactionStatus === 'capture') {
    return fraudStatus === 'challenge' ? 'pending' : 'success';
  }
  if (transactionStatus === 'pending') return 'pending';
  if (['deny', 'cancel', 'expire', 'failure'].includes(transactionStatus)) {
    return 'failed';
  }
  return 'pending';
}

export function resolvePaymentStatus(
  currentStatus: PaymentStatus,
  incomingStatus: PaymentStatus,
): PaymentStatus {
  if (currentStatus === 'success') return 'success';
  if (incomingStatus === 'success') return 'success';
  if (currentStatus === 'failed' && incomingStatus === 'pending') return 'failed';
  return incomingStatus;
}

export function matchesPaymentAmount(grossAmount: string, expectedAmount: number): boolean {
  const receivedAmount = Number(grossAmount);
  return Number.isFinite(receivedAmount) &&
    Number.isSafeInteger(expectedAmount) &&
    expectedAmount > 0 &&
    Math.abs(receivedAmount - expectedAmount) < 0.01;
}

export function paymentNotificationId(orderId: string, status: 'success' | 'failed'): string {
  return `payment-${orderId}-${status}`;
}
