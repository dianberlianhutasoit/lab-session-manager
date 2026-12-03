import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { enqueuePush } from '../notifications/push-queue.js';

import {
  createSnapTransaction,
  getMidtransTransactionStatus,
  verifyMidtransSignature,
} from './midtrans-client.js';
import {
  mapMidtransStatus,
  matchesPaymentAmount,
  paymentNotificationId,
  resolvePaymentStatus,
  type PaymentStatus,
} from './payment-helpers.js';

class PaymentRequestError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

function getMidtransServerKey(): string {
  const key = process.env.MIDTRANS_SERVER_KEY;
  if (!key) {
    throw new Error('MIDTRANS_SERVER_KEY belum dikonfigurasi di server environment.');
  }
  return key;
}

function getMidtransSignatureSecretKey(): string {
  const key = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  if (!key) {
    throw new Error('MIDTRANS_SIGNATURE_SECRET_KEY belum dikonfigurasi di server environment.');
  }
  return key;
}

function makePaymentNotification(params: {
  userId: string;
  fineId: string;
  orderId: string;
  amount: number;
  status: 'success' | 'failed';
  createdAt: string;
}) {
  const succeeded = params.status === 'success';
  return {
    userId: params.userId,
    title: succeeded ? 'Pembayaran Denda Berhasil' : 'Pembayaran Denda Gagal',
    body: succeeded
      ? `Pembayaran denda sebesar Rp${params.amount.toLocaleString('id-ID')} telah lunas (${params.orderId}).`
      : `Transaksi ${params.orderId} gagal atau kedaluwarsa. Silakan lakukan pembayaran ulang.`,
    type: succeeded ? 'payment_success' : 'payment_failed',
    data: { fineId: params.fineId, orderId: params.orderId, amount: params.amount },
    isRead: false,
    createdAt: params.createdAt,
  };
}

/** POST /api/payment/charge — body: { fineId: string } */
export async function handleChargePayment(req: Request, res: Response) {
  try {
    const studentId = res.locals.authenticatedUserId as string | undefined;
    const fineId = typeof req.body?.fineId === 'string' ? req.body.fineId.trim() : '';
    if (!studentId) throw new PaymentRequestError('Autentikasi praktikan wajib.', 401);
    if (!fineId || fineId.length > 256 || fineId.includes('/')) {
      throw new PaymentRequestError('fineId tidak valid.', 400);
    }

    const db = getFirestore();
    const fineRef = db.collection('fines').doc(fineId);
    const userRef = db.collection('users').doc(studentId);
    const orderId = `labora-${randomUUID()}`;
    const paymentRef = db.collection('payments').doc(orderId);
    const now = new Date().toISOString();

    const chargeData = await db.runTransaction(async (transaction) => {
      const [userSnap, fineSnap, paymentSnap] = await Promise.all([
        transaction.get(userRef),
        transaction.get(fineRef),
        transaction.get(paymentRef),
      ]);
      if (!userSnap.exists || userSnap.data()?.role !== 'praktikan') {
        throw new PaymentRequestError('Pembayaran hanya tersedia untuk akun praktikan.', 403);
      }
      if (!fineSnap.exists) throw new PaymentRequestError('Tagihan denda tidak ditemukan.', 404);
      if (paymentSnap.exists) throw new PaymentRequestError('ID transaksi sudah digunakan.', 409);

      const fine = fineSnap.data() as {
        studentId?: string;
        sessionId?: string;
        amount?: number;
        reason?: string;
        status?: string;
        activePaymentId?: string;
      };
      const amount = fine.amount;
      if (fine.studentId !== studentId) {
        throw new PaymentRequestError('Tagihan ini bukan milik akun Anda.', 403);
      }
      if (fine.status === 'pending' && typeof fine.activePaymentId === 'string' &&
        /^labora-[\w-]{1,64}$/.test(fine.activePaymentId)) {
        const existing = (await transaction.get(db.collection('payments').doc(fine.activePaymentId))).data();
        if (existing?.status === 'pending' && existing.fineId === fineId &&
          existing.studentId === studentId && existing.amount === amount &&
          typeof existing.snapToken === 'string' && typeof existing.redirectUrl === 'string') {
          return { existing: {
            paymentId: fine.activePaymentId, orderId: fine.activePaymentId,
            snapToken: existing.snapToken, redirectUrl: existing.redirectUrl, amount,
          } };
        }
      }
      if (fine.status !== 'unpaid') {
        const message = fine.status === 'pending'
          ? 'Pembayaran tagihan ini sedang diproses.'
          : `Tagihan sudah berstatus "${fine.status ?? 'tidak diketahui'}".`;
        throw new PaymentRequestError(message, 409);
      }
      if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
        throw new PaymentRequestError('Nominal tagihan tidak valid.', 400);
      }
      const validAmount = amount as number;

      const payment = {
        id: orderId,
        fineId,
        studentId,
        orderId,
        amount: validAmount,
        status: 'pending' as const,
        provider: 'midtrans',
        createdAt: now,
      };
      transaction.set(paymentRef, payment);
      transaction.update(fineRef, { status: 'pending', activePaymentId: orderId });
      return {
        existing: null,
        payment,
        sessionId: fine.sessionId ?? fineId,
        reason: fine.reason ?? 'Denda praktikum',
        customerName: userSnap.data()?.name as string | undefined,
        customerEmail: userSnap.data()?.email as string | undefined,
      };
    });

    if (chargeData.existing) {
      res.status(200).json(chargeData.existing);
      return;
    }

    let snap: Awaited<ReturnType<typeof createSnapTransaction>>;
    try {
      snap = await createSnapTransaction(
        {
          orderId,
          grossAmount: chargeData.payment.amount,
          customerName: chargeData.customerName,
          customerEmail: chargeData.customerEmail,
          itemId: fineId,
          itemName: `Denda ${chargeData.sessionId}: ${chargeData.reason}`,
        },
        getMidtransServerKey(),
      );
    } catch (error) {
      await db.runTransaction(async (transaction) => {
        const [paymentSnap, fineSnap] = await Promise.all([
          transaction.get(paymentRef),
          transaction.get(fineRef),
        ]);
        if (paymentSnap.exists && paymentSnap.data()?.status === 'pending') {
          transaction.update(paymentRef, { status: 'failed', failedAt: new Date().toISOString() });
        }
        if (
          fineSnap.exists &&
          fineSnap.data()?.status === 'pending' &&
          fineSnap.data()?.activePaymentId === orderId
        ) {
          transaction.update(fineRef, {
            status: 'unpaid',
            activePaymentId: FieldValue.delete(),
          });
        }
      });
      throw error;
    }

    await paymentRef.update({ snapToken: snap.token, redirectUrl: snap.redirect_url });
    res.status(200).json({
      paymentId: orderId,
      orderId,
      snapToken: snap.token,
      redirectUrl: snap.redirect_url,
      amount: chargeData.payment.amount,
    });
  } catch (error) {
    console.error('[Payment Charge Error]', error);
    const statusCode = error instanceof PaymentRequestError ? error.statusCode : 500;
    res.status(statusCode).json({
      error: error instanceof PaymentRequestError ? error.message : 'Gagal membuat transaksi Midtrans.',
    });
  }
}

/** POST /api/payment/notification — Midtrans Sandbox webhook */
export async function handleMidtransNotification(req: Request, res: Response) {
  try {
    const body = req.body as {
      order_id?: string;
      status_code?: string;
      gross_amount?: string;
      signature_key?: string;
    };
    const { order_id: orderId, status_code: statusCode, gross_amount: grossAmount,
      signature_key: signatureKey } = body ?? {};

    if (
      typeof orderId !== 'string' || !/^labora-[\w-]{1,64}$/.test(orderId) ||
      typeof statusCode !== 'string' || !/^\d{3}$/.test(statusCode) ||
      typeof grossAmount !== 'string' || !grossAmount ||
      typeof signatureKey !== 'string' || !signatureKey
    ) {
      throw new PaymentRequestError('Payload webhook Midtrans tidak valid.', 400);
    }
    if (!verifyMidtransSignature({
      orderId, statusCode, grossAmount,
      signatureSecretKey: getMidtransSignatureSecretKey(),
      signatureKey,
    })) {
      throw new PaymentRequestError('Signature Midtrans tidak valid.', 403);
    }

    const db = getFirestore();
    const paymentRef = db.collection('payments').doc(orderId);
    const paymentSnap = await paymentRef.get();
    if (!paymentSnap.exists) throw new PaymentRequestError('Dokumen pembayaran tidak ditemukan.', 404);
    const payment = paymentSnap.data() as {
      fineId: string;
      studentId: string;
      amount: number;
      status: PaymentStatus;
    };
    if (!matchesPaymentAmount(grossAmount, payment.amount)) {
      throw new PaymentRequestError('Nominal webhook tidak sesuai dengan transaksi.', 400);
    }

    // The notification signature does not cover transaction_status or fraud_status.
    const verified = await getMidtransTransactionStatus(orderId, getMidtransServerKey());
    if (!matchesPaymentAmount(verified.grossAmount, payment.amount)) {
      throw new PaymentRequestError('Nominal pada Midtrans Status API tidak sesuai.', 409);
    }
    const fineRef = db.collection('fines').doc(payment.fineId);
    const nextStatus = mapMidtransStatus(verified.transactionStatus, verified.fraudStatus, verified.statusCode);
    const now = new Date().toISOString();
    const notificationStatus = nextStatus === 'success' || nextStatus === 'failed'
      ? nextStatus
      : null;
    const notificationRef = notificationStatus
      ? db.collection('notifications').doc(paymentNotificationId(orderId, notificationStatus))
      : null;

    const finalStatus = await db.runTransaction(async (transaction) => {
      const [currentPaymentSnap, currentFineSnap, notificationSnap] = await Promise.all([
        transaction.get(paymentRef),
        transaction.get(fineRef),
        notificationRef ? transaction.get(notificationRef) : Promise.resolve(null),
      ]);
      if (!currentPaymentSnap.exists) {
        throw new PaymentRequestError('Dokumen pembayaran tidak ditemukan.', 404);
      }
      if (!currentFineSnap.exists) {
        throw new PaymentRequestError('Tagihan untuk transaksi tidak ditemukan.', 409);
      }
      const currentFine = currentFineSnap.data();
      if (
        currentFine?.studentId !== payment.studentId ||
        currentFine?.amount !== payment.amount
      ) {
        throw new PaymentRequestError('Relasi atau nominal tagihan tidak sesuai dengan transaksi.', 409);
      }
      const currentStatus = currentPaymentSnap.data()?.status as PaymentStatus;
      const resolvedStatus = resolvePaymentStatus(currentStatus, nextStatus);

      if (resolvedStatus !== currentStatus) {
        transaction.update(paymentRef, {
          status: resolvedStatus,
          ...(resolvedStatus === 'success' ? { settledAt: now } : {}),
          ...(resolvedStatus === 'failed' ? { failedAt: now } : {}),
        });
      }

      const fine = currentFine;
      if (resolvedStatus === 'success' && fine?.status !== 'paid' && fine?.status !== 'waived') {
        transaction.update(fineRef, {
          status: 'paid',
          paidAt: now,
          activePaymentId: FieldValue.delete(),
        });
      } else if (
        resolvedStatus === 'failed' &&
        fine?.status === 'pending' &&
        fine?.activePaymentId === orderId
      ) {
        transaction.update(fineRef, {
          status: 'unpaid',
          activePaymentId: FieldValue.delete(),
        });
      }

      if (
        notificationStatus &&
        resolvedStatus === notificationStatus &&
        !notificationSnap?.exists
      ) {
        transaction.create(notificationRef!, makePaymentNotification({
          userId: payment.studentId,
          fineId: payment.fineId,
          orderId,
          amount: payment.amount,
          status: notificationStatus,
          createdAt: now,
        }));
        enqueuePush(db, transaction, notificationRef!.id, {
          userId: payment.studentId,
          title: notificationStatus === 'success' ? 'Pembayaran Denda Berhasil' : 'Pembayaran Denda Gagal',
          body: 'Lihat status pembayaran di Labora.',
          data: { type: `payment_${notificationStatus}`, fineId: payment.fineId },
        });
      }
      return resolvedStatus;
    });

    res.status(200).json({ received: true, orderId, status: finalStatus });
  } catch (error) {
    console.error('[Payment Webhook Error]', error);
    const statusCode = error instanceof PaymentRequestError ? error.statusCode : 500;
    res.status(statusCode).json({
      error: error instanceof PaymentRequestError ? error.message : 'Gagal memproses notifikasi Midtrans.',
    });
  }
}
