import assert from 'node:assert/strict';

import {
  mapMidtransStatus,
  matchesPaymentAmount,
  paymentNotificationId,
  resolvePaymentStatus,
} from '../dist/payments/payment-helpers.js';

assert.equal(mapMidtransStatus('settlement'), 'success');
assert.equal(mapMidtransStatus('capture', 'challenge'), 'pending');
assert.equal(mapMidtransStatus('capture', 'accept'), 'success');
assert.equal(mapMidtransStatus('expire'), 'failed');
console.log('PASS: pemetaan status webhook Midtrans');

assert.equal(resolvePaymentStatus('success', 'failed'), 'success');
assert.equal(resolvePaymentStatus('failed', 'pending'), 'failed');
assert.equal(resolvePaymentStatus('failed', 'success'), 'success');
console.log('PASS: status pembayaran tidak mundur saat webhook berulang');

assert.equal(matchesPaymentAmount('15000.00', 15000), true);
assert.equal(matchesPaymentAmount('15001.00', 15000), false);
assert.equal(matchesPaymentAmount('NaN', 15000), false);
assert.equal(matchesPaymentAmount('15000.00', 0), false);
console.log('PASS: validasi nominal pembayaran');

assert.equal(paymentNotificationId('labora-order-1', 'success'), 'payment-labora-order-1-success');
assert.notEqual(
  paymentNotificationId('labora-order-1', 'success'),
  paymentNotificationId('labora-order-1', 'failed'),
);
console.log('PASS: ID notifikasi deterministik dan unik per status');
