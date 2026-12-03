import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  mapMidtransStatus,
  matchesPaymentAmount,
  paymentNotificationId,
  resolvePaymentStatus,
} from '../dist/payments/payment-helpers.js';
import {
  getMidtransTransactionStatus,
  verifyMidtransSignature,
} from '../dist/payments/midtrans-client.js';

const signatureParts = ['order-123', '200', '15000.00', 'signature-secret'];
const signature = createHash('sha512').update(signatureParts.join('')).digest('hex');
assert.equal(verifyMidtransSignature({
  orderId: signatureParts[0],
  statusCode: signatureParts[1],
  grossAmount: signatureParts[2],
  signatureSecretKey: signatureParts[3],
  signatureKey: signature,
}), true);
assert.equal(verifyMidtransSignature({
  orderId: signatureParts[0],
  statusCode: signatureParts[1],
  grossAmount: signatureParts[2],
  signatureSecretKey: 'wrong-secret',
  signatureKey: signature,
}), false);
console.log('PASS: verifikasi signature notifikasi Midtrans dengan Signature Secret Key');

assert.equal(mapMidtransStatus('settlement', undefined, '200'), 'success');
assert.equal(mapMidtransStatus('settlement', undefined, '500'), 'pending');
assert.equal(mapMidtransStatus('settlement', 'challenge', '200'), 'pending');
assert.equal(mapMidtransStatus('capture', 'challenge', '200'), 'pending');
assert.equal(mapMidtransStatus('capture', 'deny', '200'), 'failed');
assert.equal(mapMidtransStatus('capture', 'accept', '200'), 'success');
assert.equal(mapMidtransStatus('capture', 'accept', '500'), 'pending');
assert.equal(mapMidtransStatus('capture', undefined, '200'), 'pending');
assert.equal(mapMidtransStatus('expire', undefined, '407'), 'failed');
console.log('PASS: pemetaan status webhook Midtrans');

assert.equal(resolvePaymentStatus('success', 'failed'), 'success');
assert.equal(resolvePaymentStatus('failed', 'pending'), 'failed');
assert.equal(resolvePaymentStatus('failed', 'success'), 'success');
console.log('PASS: status pembayaran tidak mundur saat webhook berulang');

assert.equal(matchesPaymentAmount('15000.00', 15000), true);
assert.equal(matchesPaymentAmount('15001.00', 15000), false);
assert.equal(matchesPaymentAmount('15000.001', 15000), false);
assert.equal(matchesPaymentAmount('NaN', 15000), false);
assert.equal(matchesPaymentAmount('15000.00', 0), false);
console.log('PASS: validasi nominal pembayaran');

assert.equal(paymentNotificationId('labora-order-1', 'success'), 'payment-labora-order-1-success');
assert.notEqual(
  paymentNotificationId('labora-order-1', 'success'),
  paymentNotificationId('labora-order-1', 'failed'),
);
console.log('PASS: ID notifikasi deterministik dan unik per status');

const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://api.sandbox.midtrans.com/v2/labora-order-1/status');
    return Response.json({
      order_id: 'labora-order-1',
      status_code: '201',
      transaction_status: 'pending',
      gross_amount: '15000.00',
    });
  };
  assert.deepEqual(await getMidtransTransactionStatus('labora-order-1', 'test-server-key'), {
    statusCode: '201',
    transactionStatus: 'pending',
    grossAmount: '15000.00',
    fraudStatus: undefined,
  });
  globalThis.fetch = async () => Response.json({
    order_id: 'different-order',
    status_code: '200',
    transaction_status: 'settlement',
    gross_amount: '15000.00',
  });
  await assert.rejects(getMidtransTransactionStatus('labora-order-1', 'test-server-key'), /tidak valid/);
  console.log('PASS: verifikasi status dari Midtrans dan kecocokan order ID');
} finally {
  globalThis.fetch = realFetch;
}
