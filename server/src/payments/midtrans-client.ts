import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

const MIDTRANS_SANDBOX_SNAP_URL =
  'https://app.sandbox.midtrans.com/snap/v1/transactions';
const MIDTRANS_SANDBOX_STATUS_URL = 'https://api.sandbox.midtrans.com/v2';

export async function getMidtransTransactionStatus(orderId: string, serverKey: string) {
  const authorization = Buffer.from(`${serverKey}:`).toString('base64');
  const response = await fetch(`${MIDTRANS_SANDBOX_STATUS_URL}/${encodeURIComponent(orderId)}/status`, {
    headers: { Accept: 'application/json', Authorization: `Basic ${authorization}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Midtrans Status API HTTP ${response.status}`);

  const data = await response.json();
  if (
    data?.order_id !== orderId ||
    typeof data.transaction_status !== 'string' ||
    typeof data.status_code !== 'string' ||
    typeof data.gross_amount !== 'string' ||
    (data.fraud_status !== undefined && typeof data.fraud_status !== 'string')
  ) {
    throw new Error('Midtrans Status API mengembalikan data transaksi tidak valid.');
  }
  return {
    transactionStatus: data.transaction_status as string,
    grossAmount: data.gross_amount as string,
    statusCode: data.status_code as string,
    fraudStatus: data.fraud_status as string | undefined,
  };
}

export interface CreateSnapTransactionInput {
  orderId: string;
  grossAmount: number;
  customerName?: string;
  customerEmail?: string;
  itemName: string;
  itemId: string;
}

export interface SnapTransactionResponse {
  token: string;
  redirect_url: string;
}

export async function createSnapTransaction(
  input: CreateSnapTransactionInput,
  serverKey: string,
): Promise<SnapTransactionResponse> {
  const authHeader = Buffer.from(`${serverKey}:`).toString('base64');

  const payload = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: Math.round(input.grossAmount),
    },
    item_details: [
      {
        id: input.itemId,
        price: Math.round(input.grossAmount),
        quantity: 1,
        name: input.itemName.slice(0, 50),
      },
    ],
    customer_details: {
      first_name: input.customerName || 'Praktikan',
      email: input.customerEmail || 'praktikan@labora.local',
    },
  };

  const response = await fetch(MIDTRANS_SANDBOX_SNAP_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Basic ${authHeader}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Midtrans Snap API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as Partial<SnapTransactionResponse>;
  if (!data.token || !data.redirect_url) {
    throw new Error('Midtrans Snap API tidak mengembalikan token/redirect_url.');
  }

  return {
    token: data.token,
    redirect_url: data.redirect_url,
  };
}

/**
 * Verifikasi signature Midtrans: SHA512(order_id + status_code + gross_amount + SignatureSecretKey)
 */
export function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureSecretKey: string;
  signatureKey: string;
}): boolean {
  const raw = `${params.orderId}${params.statusCode}${params.grossAmount}${params.signatureSecretKey}`;
  const expected = crypto.createHash('sha512').update(raw).digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(params.signatureKey, 'utf8');

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
