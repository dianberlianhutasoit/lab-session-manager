import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

Object.assign(process.env, {
  FIREBASE_PROJECT_ID: 'demo-labora',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIREBASE_CLIENT_EMAIL: '',
  FIREBASE_PRIVATE_KEY: '',
  MIDTRANS_SERVER_KEY: 'fake-sandbox-key',
  MIDTRANS_SIGNATURE_SECRET_KEY: 'fake-sandbox-signature',
  PUSH_NOTIFICATIONS_ENABLED: 'false',
  PORT: '0',
});

const realFetch = globalThis.fetch;
const orders = new Map();
const pushMessages = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.hostname === 'app.sandbox.midtrans.com') {
    const { order_id, gross_amount } = JSON.parse(options.body).transaction_details;
    orders.set(order_id, { grossAmount: gross_amount, status: 'pending' });
    return Response.json({ token: 'fake-snap', redirect_url: `https://app.sandbox.midtrans.com/${order_id}` });
  }
  if (url.hostname === 'api.sandbox.midtrans.com') {
    const orderId = url.pathname.split('/')[2];
    const order = orders.get(orderId);
    return Response.json({
      order_id: orderId, gross_amount: order.grossAmount.toFixed(2),
      transaction_status: order.status, status_code: order.status === 'settlement' ? '200' : '201',
    });
  }
  if (url.hostname === 'exp.host') {
    if (url.pathname.endsWith('/getReceipts')) {
      const { ids } = JSON.parse(options.body);
      return Response.json({ data: { [ids[0]]: { status: 'ok' } } });
    }
    pushMessages.push(JSON.parse(options.body));
    return Response.json({ data: { status: 'ok', id: randomUUID() } });
  }
  assert.equal(url.hostname, '127.0.0.1', 'Integration test only permits local requests');
  return realFetch(input, options);
};

const { server } = await import('../dist/index.js');
if (!server.listening) await once(server, 'listening');
const db = getFirestore();
const { drainPushQueue } = await import('../dist/notifications/push-queue.js');
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const suffix = randomUUID();
const refs = [];
const users = [];
const activeToken = `ExpoPushToken[test-${suffix}]`;

async function put(collection, id, data) {
  const ref = db.collection(collection).doc(id);
  refs.push(ref);
  await ref.set(data);
  return ref;
}

async function user(role) {
  const email = `${randomUUID()}@labora.test`;
  const response = await realFetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'LaboraTest123!', returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  const { localId: uid, idToken } = await response.json();
  users.push(uid);
  await put('users', uid, { role });
  return { uid, idToken };
}

async function post(path, data, actor) {
  return realFetch(baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.idToken}` } : {}) },
    body: JSON.stringify(data),
  });
}

try {
  const [asprak, student, outsider, aslabCreator, aslabOperator] = await Promise.all([
    user('asprak'), user('praktikan'), user('praktikan'), user('aslab'), user('aslab'),
  ]);
  const labId = `lab-${suffix}`;
  const sessionId = `session-${suffix}`;
  const fineId = `${sessionId}_${student.uid}`;
  const changedAt = new Date().toISOString();
  await Promise.all([
    put('labs', labId, {
      aslabId: aslabCreator.uid,
      location: { latitude: -7, longitude: 110 },
      radiusMeters: 50,
    }),
    put('sessions', sessionId, {
      labId, asprakId: asprak.uid, status: 'OPEN', openedAt: changedAt,
      startAt: new Date(Date.now() - 20 * 60_000).toISOString(),
      configSnapshot: { gracePeriodMinutes: 5, lateFineAmount: 10000 },
      lastUpdatedBy: aslabOperator.uid, updatedAt: changedAt,
    }),
    put('session_status_logs', sessionId, { sessionId, changedBy: asprak.uid, previousStatus: 'SCHEDULED', newStatus: 'OPEN', changedAt }),
    put('labMembers', `${labId}_${student.uid}`, { labId, role: 'praktikan', userId: student.uid, isActive: true }),
    put('labMembers', `${labId}_${outsider.uid}`, { labId, role: 'praktikan', userId: outsider.uid, isActive: false }),
    put('push_devices', student.uid, { token: activeToken }),
    put('push_devices', outsider.uid, { token: `ExpoPushToken[other-${suffix}]` }),
  ]);

  const pushEvent = { type: 'session_opened', sourceId: sessionId };
  assert.equal((await post('/api/push/event', pushEvent)).status, 401);
  assert.equal((await post('/api/push/event', pushEvent, outsider)).status, 403);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await post('/api/push/event', pushEvent, asprak)).status, 204);
  }
  const jobs = db.collection('push_jobs');
  const listJobs = async (uid) => (await jobs.where('userId', '==', uid).get()).docs;
  assert.equal((await listJobs(student.uid)).length, 1);
  assert.equal((await listJobs(outsider.uid)).length, 0);

  const scheduleEvent = { type: 'schedule_updated', sourceId: sessionId };
  assert.equal((await post('/api/push/event', scheduleEvent, aslabCreator)).status, 403);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await post('/api/push/event', scheduleEvent, aslabOperator)).status, 204);
  }
  assert.equal((await listJobs(student.uid)).length, 2);

  const coords = { sessionId, latitude: -7, longitude: 110 };
  assert.equal((await post('/api/attendance/check-in', coords, outsider)).status, 403);
  assert.equal((await post('/api/attendance/check-in', { ...coords, longitude: 111 }, student)).status, 403);
  const roomId = `room-${suffix}`;
  await put('rooms', roomId, {
    name: 'Master Ruangan', building: 'Gedung Uji', latitude: -8, longitude: 111, radiusMeters: 10,
  });
  await db.collection('labs').doc(labId).update({ roomId, location: { latitude: -8, longitude: 111 } });
  assert.equal((await post('/api/attendance/check-in', coords, student)).status, 409);
  await db.collection('sessions').doc(sessionId).update({
    roomId,
    configSnapshot: FieldValue.delete(),
    snapshot: { latitude: -7, longitude: 110, radiusMeters: 50, gracePeriodMinutes: 5, lateFineAmount: 10000 },
  });
  assert.equal((await post('/api/attendance/check-in', { ...coords, latitude: -8, longitude: 111 }, student)).status, 403);
  const onTimeSession = `session-on-time-${suffix}`;
  const onTimeId = `${onTimeSession}_${student.uid}`;
  await put('sessions', onTimeSession, {
    labId, roomId, asprakId: asprak.uid, status: 'OPEN',
    startAt: new Date(Date.now() - 60_000).toISOString(),
    snapshot: { latitude: -7, longitude: 110, radiusMeters: 50, gracePeriodMinutes: 5, lateFineAmount: 10000 },
  });
  const onTime = await post('/api/attendance/check-in', { ...coords, sessionId: onTimeSession }, student);
  assert.equal(onTime.status, 201);
  const onTimeResult = await onTime.json();
  refs.push(db.collection('attendances').doc(onTimeId));
  assert.equal(onTimeResult.attendanceDoc.isLate, false);
  assert.equal(onTimeResult.attendanceDoc.lateMinutes, 0);
  assert.equal(onTimeResult.fineDoc, null);
  assert.equal((await db.collection('fines').doc(onTimeId).get()).exists, false);
  const leaveId = `leave-${suffix}`;
  await put('leave_requests', leaveId, {
    sessionId: onTimeSession, labId, userId: student.uid, status: 'REJECTED',
    reviewedBy: asprak.uid, reviewedAt: new Date().toISOString(), reviewNote: 'Fixture emulator',
  });
  const leaveEvent = { type: 'leave_decision', sourceId: leaveId };
  assert.equal((await post('/api/push/event', leaveEvent, outsider)).status, 403);
  assert.equal((await post('/api/push/event', leaveEvent, asprak)).status, 204);
  assert.equal((await post('/api/push/event', leaveEvent, asprak)).status, 204);
  assert.equal((await listJobs(student.uid)).length, 3);
  assert.equal((await post('/api/attendance/check-in', coords, student)).status, 201);
  assert.equal((await db.collection('attendance').doc(`attendance-${sessionId}-${student.uid}`).get()).exists, false);
  for (const [collection, id] of [
    ['attendances', fineId],
    ['fines', fineId], ['notifications', `fine_${fineId}`],
  ]) refs.push(db.collection(collection).doc(id));
  assert.equal((await post('/api/attendance/check-in', coords, student)).status, 409);

  assert.equal((await post('/api/payment/charge', { fineId }, outsider)).status, 403);
  const charge = async () => {
    const response = await post('/api/payment/charge', { fineId, amount: 1 }, student);
    assert.equal(response.status, 200);
    const result = await response.json();
    refs.push(db.collection('payments').doc(result.orderId));
    assert.equal(result.amount, 10000);
    return result;
  };
  const notification = async (orderId, statusCode, suppliedStatus) => {
    const gross = '10000.00';
    const signature = createHash('sha512').update(orderId + statusCode + gross + process.env.MIDTRANS_SIGNATURE_SECRET_KEY).digest('hex');
    const response = await post('/api/payment/notification', {
      order_id: orderId, gross_amount: gross, status_code: statusCode, signature_key: signature,
      transaction_status: suppliedStatus,
    });
    assert.equal(response.status, 200);
    return (await response.json()).status;
  };
  const first = await charge();
  assert.equal((await charge()).orderId, first.orderId);
  assert.equal(orders.size, 1);
  assert.equal(await notification(first.orderId, '200', 'settlement'), 'pending');
  orders.get(first.orderId).status = 'expire';
  assert.equal(await notification(first.orderId, '407', 'expire'), 'failed');
  refs.push(db.collection('notifications').doc(`payment-${first.orderId}-failed`));
  const second = await charge();
  assert.notEqual(second.orderId, first.orderId);
  orders.get(second.orderId).status = 'settlement';
  assert.equal(await notification(second.orderId, '200', 'settlement'), 'success');
  assert.equal(await notification(second.orderId, '200', 'settlement'), 'success');
  refs.push(db.collection('notifications').doc(`payment-${second.orderId}-success`));
  assert.equal((await db.collection('fines').doc(fineId).get()).data().status, 'paid');
  assert.equal((await db.collection('payments').doc(second.orderId).get()).data().provider, 'midtrans');
  assert.equal((await post('/api/payment/charge', { fineId }, student)).status, 409);
  assert.equal((await listJobs(student.uid)).length, 6);
  // Process only this fixture's jobs, so other emulator work is unaffected.
  const scopedDb = Object.create(db);
  scopedDb.collection = (name) => name === 'push_jobs' ? jobs.where('userId', '==', student.uid) : db.collection(name);
  await drainPushQueue(scopedDb, Date.now() + 1000);
  assert.equal(pushMessages.length, 6);
  assert.ok(pushMessages.every(({ to }) => to === activeToken));
  await drainPushQueue(scopedDb, Date.now() + 16 * 60_000);
  const deliveredJobs = await listJobs(student.uid);
  assert.ok(deliveredJobs.every((job) => job.data().state === 'delivered'));
  assert.ok(deliveredJobs.every((job) => job.data().sentToken === undefined));
  console.log('PASS: otorisasi Aslab lintas lab, presensi, pembayaran, dan antrean push');
} finally {
  for (const uid of users) {
    const queued = await db.collection('push_jobs').where('userId', '==', uid).get();
    refs.push(...queued.docs.map((entry) => entry.ref));
  }
  for (const ref of refs) await ref.delete();
  for (const uid of users) await getAuth().deleteUser(uid);
  server.close();
  await db.terminate();
  globalThis.fetch = realFetch;
}
