export type PaymentStatus = 'pending' | 'success' | 'failed';

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string,
  statusCode?: string,
): PaymentStatus {
  const normalizedFraudStatus = fraudStatus?.toLowerCase();
  if (transactionStatus === 'settlement') {
    return statusCode === '200' &&
      (normalizedFraudStatus === undefined || normalizedFraudStatus === 'accept')
      ? 'success'
      : 'pending';
  }
  if (transactionStatus === 'capture') {
    if (normalizedFraudStatus === 'deny') return 'failed';
    if (normalizedFraudStatus === 'challenge') return 'pending';
    return normalizedFraudStatus === 'accept' && statusCode === '200'
      ? 'success'
      : 'pending';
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
  return /^\d+(?:\.0+)?$/.test(grossAmount) &&
    Number.isSafeInteger(expectedAmount) &&
    expectedAmount > 0 &&
    Number(grossAmount) === expectedAmount;
}

export function paymentNotificationId(orderId: string, status: 'success' | 'failed'): string {
  return `payment-${orderId}-${status}`;
}
