import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

Object.assign(process.env, {
  FIREBASE_PROJECT_ID: 'demo-labora',
  FIREBASE_STORAGE_BUCKET: 'demo-labora.example',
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
const { expireSessions } = await import('../dist/attendance/session-routes.js');
const objects = new Map();
let failAttachmentSave = false;
getStorage().bucket = name => {
  assert.equal(name, 'demo-labora.example');
  return { file: path => ({
    save: async bytes => {
      objects.set(path, Buffer.from(bytes));
      if (failAttachmentSave) throw new Error('Mock upload interrupted');
    },
    download: async () => [objects.get(path)],
    delete: async () => objects.delete(path),
  }) };
};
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

const fsRoot = 'projects/demo-labora/databases/(default)/documents';
const fsUrl = 'http://127.0.0.1:8080/v1/' + fsRoot;
function field(value) {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, field(v)])) } };
}
function write(collection, id, data, edit = false) {
  const ref = db.collection(collection).doc(id);
  refs.push(ref);
  return { update: { name: fsRoot + '/' + ref.path, fields: field(data).mapValue.fields },
    ...(edit ? { updateMask: { fieldPaths: Object.keys(data) } } : { currentDocument: { exists: false } }) };
}
async function asClient(actor, endpoint, body) {
  return realFetch(fsUrl + endpoint, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${actor.idToken}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}
async function commit(actor, ...writes) {
  const response = await asClient(actor, ':commit', { writes });
  assert.equal(response.status, 200, await response.text());
}
async function querySessions(actor, key, value) {
  const response = await asClient(actor, ':runQuery', { structuredQuery: {
    from: [{ collectionId: 'sessions' }],
    ...(key ? { where: { fieldFilter: { field: { fieldPath: key }, op: 'EQUAL', value: field(value) } } } : {}),
  } });
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).filter(row => row.document).length;
}

try {
  const [asprak, student, outsider, aslabCreator, aslabOperator, substitute, absentStudent] = await Promise.all([
    user('asprak'), user('praktikan'), user('praktikan'), user('aslab'), user('aslab'), user('asprak'), user('praktikan'),
  ]);
  assert.deepEqual((await db.listCollections()).map(col => col.id), ['users']);
  assert.equal(await querySessions(aslabCreator), 0);
  assert.equal(await querySessions(asprak, 'asprakId', asprak.uid), 0);
  const labId = `lab-${suffix}`;
  const roomId = `room-${suffix}`;
  const courseId = `course-${suffix}`;
  const sessionId = `${labId}_p1`;
  const fineId = `${sessionId}_${student.uid}`;
  const changedAt = new Date().toISOString();
  const geo = { latitude: -7, longitude: 110, radiusMeters: 50 };
  const attendanceConfig = { gracePeriodMinutes: 5, lateFineAmount: 10000 };
  await commit(aslabCreator,
    write('courses', courseId, { code: 'E2E', name: 'Praktikum Uji', totalMeetings: 3, isActive: true, createdAt: changedAt }),
    write('rooms', roomId, { name: 'Master Ruangan', building: 'Gedung Uji', ...geo, isActive: true, createdAt: changedAt }));
  await commit(aslabCreator, write('labs', labId, {
    aslabId: aslabCreator.uid, name: 'A1', courseId, roomId, attendanceConfig, isActive: true, createdAt: changedAt,
  }));
  await commit(aslabCreator,
    write('labMembers', `${labId}_${asprak.uid}`, { labId, userId: asprak.uid, role: 'asprak', isActive: true, assignedAt: changedAt }),
    write('labMembers', `${labId}_${student.uid}`, { labId, userId: student.uid, role: 'praktikan', isActive: true, assignedAt: changedAt }));
  const membership = (actor, role) => ({ labId, userId: actor.uid, role, isActive: true, assignedAt: changedAt });
  await commit(aslabCreator,
    write('labMembers', `${labId}_${substitute.uid}`, membership(substitute, 'asprak')),
    write('labMembers', `${labId}_${absentStudent.uid}`, membership(absentStudent, 'praktikan')));
  const schedule = {
    labId, roomId, courseId, sessionNumber: 1, asprakId: asprak.uid, substituteAsprakId: substitute.uid,
    startAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    endAt: new Date(Date.now() + 40 * 60_000).toISOString(), edit: false,
  };
  const save = (input, actor = aslabCreator) => post('/api/sessions/schedule', input, actor);
  const change = (status, actor) => post('/api/sessions/transition', { sessionId, status }, actor);
  const duplicate = await Promise.all([save(schedule), save(schedule)]);
  assert.deepEqual(duplicate.map(response => response.status).sort(), [200, 409]);
  assert.equal(await querySessions(asprak, 'asprakId', asprak.uid), 1);
  assert.equal(await querySessions(substitute, 'substituteAsprakId', substitute.uid), 1);
  assert.equal(await querySessions(student, 'labId', labId), 1);
  assert.equal((await asClient(outsider, '/sessions/' + sessionId)).status, 403);
  assert.equal((await save({ ...schedule, edit: true }, aslabOperator)).status, 200);
  const shift = (value, ms) => new Date(Date.parse(value) + ms).toISOString();
  const past = { ...schedule, startAt: shift(schedule.startAt, -86400000), endAt: shift(schedule.endAt, -86400000) };
  assert.equal((await save({ ...past, sessionNumber: 2 })).status, 409);
  assert.equal((await save({ ...past, edit: true })).status, 409);
  const earlier = { ...schedule, edit: true, startAt: shift(schedule.startAt, 86400000),
    endAt: shift(schedule.endAt, 86400000) };
  const dateEdit = await save(earlier);
  assert.equal(dateEdit.status, 200);
  assert.equal((await dateEdit.json()).id, sessionId);
  const timeEdit = { ...earlier, startAt: shift(earlier.startAt, 1800000), endAt: shift(earlier.endAt, 1800000) };
  assert.equal((await save(timeEdit)).status, 200);
  for (const actor of [aslabCreator, asprak, student]) {
    const response = await asClient(actor, '/sessions/' + sessionId);
    assert.equal(response.status, 200);
    const { fields } = await response.json();
    assert.equal(fields.startAt.stringValue, timeEdit.startAt);
    assert.equal(fields.endAt.stringValue, timeEdit.endAt);
    assert.equal(fields.asprakId.stringValue, schedule.asprakId);
    assert.equal(fields.substituteAsprakId.stringValue, schedule.substituteAsprakId);
  }
  assert.equal((await save({ ...schedule, edit: true, endAt: schedule.startAt })).status, 400);
  assert.equal((await save({ ...schedule, edit: true }, aslabOperator)).status, 200);
  assert.equal((await save({ ...schedule, substituteAsprakId: outsider.uid, edit: true })).status, 403);
  assert.equal((await save({ ...schedule, sessionNumber: 2 })).status, 409);
  const next = { ...schedule, sessionNumber: 2, startAt: schedule.endAt,
    endAt: new Date(Date.parse(schedule.endAt) + 60_000).toISOString() };
  const competing = await Promise.all([save(next), save({ ...next, sessionNumber: 3 })]);
  assert.deepEqual(competing.map(response => response.status).sort(), [200, 409]);
  const secondId = (await competing.find(response => response.ok).json()).id;
  assert.equal((await save({ ...schedule, edit: true, endAt: next.endAt })).status, 409);
  const submitLeave = (id, actor) => post('/api/attendance/leave-requests',
    { sessionId: id, category: 'SAKIT', reason: 'Pengajuan izin fixture emulator' }, actor);
  const submitAttachment = (id, bytes, type, name = 'bukti.dat') => {
    const form = new FormData();
    form.append('data', JSON.stringify({ sessionId: id, category: 'SAKIT', reason: 'Bukti izin fixture emulator' }));
    form.append('attachment', new Blob([bytes], { type }), name);
    return realFetch(baseUrl + '/api/attendance/leave-requests', {
      method: 'POST', headers: { Authorization: `Bearer ${student.idToken}` }, body: form,
    });
  };
  assert.equal((await submitAttachment(secondId, Buffer.from('teks biasa'), 'application/pdf', 'fake.pdf')).status, 400);
  assert.equal((await submitAttachment(secondId, Buffer.alloc(5 * 1024 * 1024 + 1), 'application/pdf')).status, 413);
  failAttachmentSave = true;
  assert.equal((await submitAttachment(secondId, Buffer.from('%PDF-1.4\n%%EOF'), 'application/pdf')).status, 503);
  failAttachmentSave = false;
  assert.equal(objects.size, 0);
  assert.equal((await db.collection('leave_requests').where('sessionId', '==', secondId).get()).size, 0);
  for (const [index, sample] of [
    [Buffer.from('%PDF-1.4\n%%EOF'), 'application/pdf'],
    [Buffer.from('ffd8ffe00010ffd9', 'hex'), 'image/jpeg'],
    [Buffer.from('89504e470d0a1a0a00000000', 'hex'), 'image/png'],
  ].entries()) {
    const [bytes, mime] = sample;
    const attachmentSessionId = `attachment-${index}-${suffix}`;
    const fixtureSession = await put('sessions', attachmentSessionId, { ...schedule, status: 'SCHEDULED' });
    const response = await submitAttachment(attachmentSessionId, bytes, mime, `fixture-${index}`);
    assert.equal(response.status, 201, await response.clone().text());
    const leave = await response.json();
    refs.push(db.collection('leave_requests').doc(leave.id));
    assert.equal(leave.attachmentMimeType, mime);
    assert.equal(leave.attachmentSize, bytes.length);
    assert.deepEqual(objects.get(leave.attachmentPath), bytes);
    const download = actor => realFetch(baseUrl + `/api/attendance/leave-requests/${leave.id}/attachment`, {
      headers: { Authorization: `Bearer ${actor.idToken}` },
    });
    for (const actor of [student, asprak, substitute]) {
      const result = await download(actor);
      assert.equal(result.status, 200);
      assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
      assert.match(result.headers.get('cache-control'), /no-store/);
    }
    for (const actor of [outsider, aslabCreator]) assert.equal((await download(actor)).status, 403);
    await commit(asprak, write('leave_requests', leave.id, {
      status: 'REJECTED', reviewedBy: asprak.uid, reviewedAt: new Date().toISOString(),
    }, true));
    await fixtureSession.delete();
  }
  assert.equal((await submitLeave(secondId, outsider)).status, 403);
  assert.equal((await submitLeave(secondId, asprak)).status, 403);
  const concurrentLeaves = await Promise.all([submitLeave(secondId, student), submitLeave(secondId, student)]);
  assert.deepEqual(concurrentLeaves.map(response => response.status).sort(), [201, 409]);
  const secondLeave = await concurrentLeaves.find(response => response.ok).json();
  assert.equal((await db.collection('leave_requests').where('sessionId', '==', secondId).get()).size, 1);
  const destination = `${roomId}-two`;
  await commit(aslabCreator, write('rooms', destination, {
    name: 'Ruangan Pindah', building: 'Gedung Uji', ...geo, isActive: true, createdAt: changedAt,
  }));
  const move = () => post('/api/sessions/move-lab', { labId, roomId: destination }, aslabOperator);
  const reservedId = `reserved-${suffix}`;
  const reserved = await put('sessions', reservedId, {
    roomId: destination, startAt: schedule.startAt, endAt: schedule.endAt, status: 'CLOSED',
  });
  assert.equal((await move()).status, 409);
  assert.equal((await db.collection('sessions').doc(sessionId).get()).data().roomId, roomId);
  await reserved.delete();
  assert.equal((await move()).status, 200);
  assert.equal((await db.collection('sessions').doc(secondId).get()).data().roomId, destination);

  // Soft delete sesi (CANCELLED): hanya Aslab, hanya SCHEDULED, dengan pemeriksaan dependensi
  const cancel = (id, actor) => post('/api/sessions/cancel', { sessionId: id }, actor);
  // secondId memiliki izin PENDING dari praktikan, sehingga tidak boleh dibatalkan
  assert.equal((await cancel(secondId, aslabOperator)).status, 409);
  assert.equal((await db.collection('sessions').doc(secondId).get()).data().status, 'SCHEDULED');
  // Sesi cadangan memakai nomor pertemuan yang tidak dipakai secondId
  const spareNumber = secondId.endsWith('_p2') ? 3 : 2;
  const spare = { ...next, sessionNumber: spareNumber, roomId: destination,
    startAt: new Date(Date.parse(next.endAt) + 60_000).toISOString(),
    endAt: new Date(Date.parse(next.endAt) + 120_000).toISOString() };
  const spareSaved = await save(spare);
  assert.equal(spareSaved.status, 200, await spareSaved.clone().text());
  const spareId = (await spareSaved.json()).id;
  refs.push(db.collection('sessions').doc(spareId));
  assert.equal((await cancel(spareId, asprak)).status, 403);
  const cancelled = await cancel(spareId, aslabOperator);
  assert.equal(cancelled.status, 200, await cancelled.clone().text());
  const cancelledDoc = (await db.collection('sessions').doc(spareId).get()).data();
  assert.equal(cancelledDoc.status, 'CANCELLED');
  assert.equal((await save({ ...spare, edit: true })).status, 409);
  assert.equal(cancelledDoc.cancelledBy, aslabOperator.uid);
  const cancelLogs = await db.collection('session_status_logs').where('sessionId', '==', spareId).get();
  refs.push(...cancelLogs.docs.map((entry) => entry.ref));
  assert.ok(cancelLogs.docs.some((entry) => entry.data().newStatus === 'CANCELLED'));
  assert.equal((await cancel(spareId, aslabOperator)).status, 200);
  assert.equal((await post('/api/sessions/transition', { sessionId: spareId, status: 'OPEN' }, asprak)).status, 409);
  assert.equal((await submitLeave(spareId, student)).status, 409);
  // Izin ditolak bila waktu kelas sudah berakhir walau status masih OPEN
  const endedSession = `session-ended-${suffix}`;
  await put('sessions', endedSession, {
    labId, roomId, asprakId: asprak.uid, status: 'OPEN',
    startAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    endAt: new Date(Date.now() - 3600_000).toISOString(),
  });
  const endedLeave = await submitLeave(endedSession, student);
  assert.equal(endedLeave.status, 409);
  assert.match((await endedLeave.json()).error, /sudah berakhir/);
  // Izin ditolak untuk pertemuan lebih dari 7 hari ke depan
  const farSession = `session-far-${suffix}`;
  await put('sessions', farSession, {
    labId, roomId, asprakId: asprak.uid, status: 'SCHEDULED',
    startAt: new Date(Date.now() + 8 * 24 * 3600_000).toISOString(),
    endAt: new Date(Date.now() + 8 * 24 * 3600_000 + 3600_000).toISOString(),
  });
  const farLeave = await submitLeave(farSession, student);
  assert.equal(farLeave.status, 409);
  assert.match((await farLeave.json()).error, /7 hari/);
  assert.equal((await db.collection('leave_requests').where('sessionId', 'in', [endedSession, farSession]).get()).size, 0);
  // Nomor pertemuan yang dibatalkan dapat dijadwalkan ulang; field pembatalan hilang
  const rescheduled = await save(spare);
  assert.equal(rescheduled.status, 200, await rescheduled.clone().text());
  const restored = (await db.collection('sessions').doc(spareId).get()).data();
  assert.equal(restored.status, 'SCHEDULED');
  assert.equal(restored.cancelledAt, undefined);

  assert.equal((await change('OPEN', outsider)).status, 403);
  assert.equal((await change('OPEN', substitute)).status, 409);
  await db.collection('sessions').doc(sessionId).update({ startAt: new Date(Date.now() - 20 * 60_000).toISOString() });
  const opening = await change('OPEN', substitute);
  assert.equal(opening.status, 200, await opening.clone().text());
  assert.equal((await cancel(sessionId, aslabOperator)).status, 409);
  const opened = await opening.json();
  assert.equal(opened.session.asprakId, asprak.uid);
  assert.equal(opened.session.openedBy, substitute.uid);
  assert.equal(opened.log.isSubstitute, true);
  assert.deepEqual(opened.session.rosterSnapshot, [student.uid, absentStudent.uid].sort());
  assert.equal((await save({ ...schedule, roomId: destination, edit: true })).status, 409);
  assert.equal((await asClient(substitute, '/sessions/' + sessionId)).status, 200);
  const openingLog = sessionId + '_open';
  await Promise.all([
    put('push_devices', student.uid, { token: activeToken }),
    put('push_devices', outsider.uid, { token: `ExpoPushToken[other-${suffix}]` }),
  ]);

  const pushEvent = { type: 'session_opened', sourceId: openingLog };
  assert.equal((await post('/api/push/event', pushEvent)).status, 401);
  assert.equal((await post('/api/push/event', pushEvent, outsider)).status, 403);
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await post('/api/push/event', pushEvent, substitute)).status, 204);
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

  const qrPost = (action, id, actor) => post(`/api/sessions/qr/${action}`, { sessionId: id }, actor);
  const qrGet = (id, actor) => realFetch(baseUrl + `/api/sessions/qr/${id}`, {
    headers: { Authorization: `Bearer ${actor.idToken}` },
  });
  assert.equal((await qrPost('generate', secondId, asprak)).status, 409);
  assert.equal((await qrGet(sessionId, aslabOperator)).status, 404);
  assert.equal((await qrPost('generate', sessionId, outsider)).status, 403);
  assert.equal((await qrPost('generate', sessionId, aslabOperator)).status, 403);
  await commit(aslabCreator, write('labMembers', `${labId}_${substitute.uid}`, { isActive: false }, true));
  assert.equal((await qrPost('generate', sessionId, substitute)).status, 403);
  await commit(aslabCreator, write('labMembers', `${labId}_${substitute.uid}`, { isActive: true }, true));
  const generates = await Promise.all([qrPost('generate', sessionId, substitute), qrPost('generate', sessionId, asprak)]);
  assert.ok(generates.every(response => response.status === 200 && response.headers.get('cache-control') === 'no-store'));
  const [initialQr, repeatedQr] = await Promise.all(generates.map(response => response.json()));
  assert.ok(initialQr.token === repeatedQr.token);
  const displayed = await qrGet(sessionId, aslabOperator);
  assert.equal(displayed.status, 200);
  assert.ok((await displayed.json()).token === initialQr.token);
  assert.equal((await qrGet(sessionId, student)).status, 403);
  const rotated = await qrPost('regenerate', sessionId, substitute);
  assert.equal(rotated.status, 200);
  const activeQr = await rotated.json();
  assert.ok(activeQr.token !== initialQr.token);
  const coords = { sessionId, qrToken: activeQr.token, latitude: -7, longitude: 110 };
  assert.equal((await post('/api/attendance/check-in', { ...coords, qrToken: undefined }, student)).status, 400);
  assert.equal((await post('/api/attendance/check-in', { ...coords, qrToken: 'a'.repeat(43) }, student)).status, 403);
  assert.equal((await post('/api/attendance/check-in', { ...coords, qrToken: initialQr.token }, student)).status, 403);
  assert.equal((await post('/api/attendance/check-in', coords, outsider)).status, 403);
  await commit(aslabCreator, write('rooms', destination, { latitude: -8, longitude: 111, radiusMeters: 10 }, true));
  assert.equal((await post('/api/attendance/check-in', { ...coords, latitude: -8, longitude: 111 }, student)).status, 403);
  const onTimeSession = `session-on-time-${suffix}`;
  const onTimeId = `${onTimeSession}_${student.uid}`;
  await put('sessions', onTimeSession, {
    labId, roomId, asprakId: asprak.uid, status: 'OPEN',
    startAt: new Date(Date.now() - 60_000).toISOString(),
    endAt: new Date(Date.now() + 60_000).toISOString(),
    rosterSnapshot: [student.uid],
    snapshot: { latitude: -7, longitude: 110, radiusMeters: 50, gracePeriodMinutes: 5, lateFineAmount: 10000 },
  });
  assert.equal((await post('/api/attendance/check-in', { ...coords, sessionId: onTimeSession }, student)).status, 403);
  const onTimeQrResponse = await qrPost('generate', onTimeSession, asprak);
  assert.equal(onTimeQrResponse.status, 200);
  const onTimeQr = await onTimeQrResponse.json();
  refs.push(db.collection('session_qr').doc(onTimeSession));
  assert.equal((await post('/api/attendance/check-in', { ...coords, qrToken: onTimeQr.token }, student)).status, 403);
  const onTime = await post('/api/attendance/check-in', { ...coords, sessionId: onTimeSession, qrToken: onTimeQr.token }, student);
  assert.equal(onTime.status, 201);
  const onTimeResult = await onTime.json();
  assert.equal(onTimeResult.attendanceDoc.method, 'QR_LOCATION');
  assert.ok(!Object.hasOwn(onTimeResult.attendanceDoc, 'qrToken') && !Object.hasOwn(onTimeResult.attendanceDoc, 'qrCodeToken'));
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
  assert.equal((await submitLeave(onTimeSession, student)).status, 409);
  assert.equal((await post('/api/push/event', leaveEvent, outsider)).status, 403);
  assert.equal((await post('/api/push/event', leaveEvent, asprak)).status, 204);
  assert.equal((await post('/api/push/event', leaveEvent, asprak)).status, 204);
  assert.equal((await listJobs(student.uid)).length, 3);
  assert.equal((await post('/api/attendance/check-in', coords, student)).status, 201);
  // Sudah presensi (terlambat sekalipun) tidak bisa mengajukan izin
  const lateLeaveResponse = await submitLeave(sessionId, student);
  assert.equal(lateLeaveResponse.status, 409);
  assert.match((await lateLeaveResponse.json()).error, /sudah melakukan presensi/);
  // Izin lama (dibuat sebelum aturan ini) tetap diuji lewat fixture untuk alur persetujuan di bawah
  const lateLeave = { id: `leave-legacy-${suffix}` };
  await put('leave_requests', lateLeave.id, {
    id: lateLeave.id, sessionId, labId, userId: student.uid, reason: 'Izin lama fixture emulator',
    category: 'SAKIT', status: 'PENDING', submittedAt: new Date().toISOString(),
  });
  const absentLeaveResponse = await submitLeave(sessionId, absentStudent);
  assert.equal(absentLeaveResponse.status, 201);
  const { id: absentLeaveId } = await absentLeaveResponse.json();
  assert.equal((await db.collection('attendance').doc(`attendance-${sessionId}-${student.uid}`).get()).exists, false);
  for (const [collection, id] of [
    ['attendances', fineId],
    ['fines', fineId], ['notifications', `fine_${fineId}`],
  ]) refs.push(db.collection(collection).doc(id));
  assert.equal((await post('/api/attendance/check-in', coords, student)).status, 409);

  await commit(aslabCreator,
    write('labMembers', `${labId}_${outsider.uid}`, membership(outsider, 'praktikan')),
    write('labMembers', `${labId}_${absentStudent.uid}`, { isActive: false, removedAt: changedAt }, true));
  assert.equal((await post('/api/attendance/check-in', coords, outsider)).status, 403);
  assert.equal((await post('/api/attendance/check-in', coords, absentStudent)).status, 403);
  const [raceRotation, raceClose] = await Promise.all([
    qrPost('regenerate', sessionId, substitute), change('CLOSED', asprak),
  ]);
  assert.ok([200, 409].includes(raceRotation.status));
  assert.equal(raceClose.status, 200);
  assert.equal((await db.collection('session_qr').doc(sessionId).get()).exists, false);
  assert.equal((await qrPost('generate', sessionId, asprak)).status, 409);
  assert.equal((await qrGet(sessionId, asprak)).status, 409);
  assert.equal((await submitLeave(sessionId, outsider)).status, 409);
  assert.equal((await change('CLOSED', asprak)).status, 200);
  assert.equal((await save({ ...schedule, roomId: destination, edit: true })).status, 409);
  const absentId = `${sessionId}_${absentStudent.uid}`;
  const absentRef = db.collection('attendances').doc(absentId);
  refs.push(absentRef);
  assert.equal((await absentRef.get()).data().status, 'ABSENT');
  assert.equal((await db.collection('attendances').doc(fineId).get()).data().status, 'PRESENT');
  await put('fines', absentId, {
    id: absentId, sessionId, labId, studentId: absentStudent.uid, amount: 10000, status: 'unpaid',
    reason: 'Fixture waiver', createdAt: changedAt,
  });
  await commit(asprak,
    write('leave_requests', absentLeaveId, { status: 'APPROVED', reviewedBy: asprak.uid,
      reviewedAt: new Date().toISOString(), reviewNote: 'Uji izin ABSENT' }, true),
    write('attendances', absentId, { status: 'EXCUSED', leaveRequestId: absentLeaveId }, true),
    write('fines', absentId, { status: 'waived' }, true));
  assert.equal((await absentRef.get()).data().status, 'EXCUSED');
  assert.equal((await db.collection('fines').doc(absentId).get()).data().status, 'waived');

  await db.collection('sessions').doc(secondId).update({ startAt: new Date(Date.now() - 60_000).toISOString() });
  assert.equal((await post('/api/sessions/transition', { sessionId: secondId, status: 'OPEN' }, asprak)).status, 200);
  const raceQrResponse = await qrPost('generate', secondId, asprak);
  assert.equal(raceQrResponse.status, 200);
  const raceQr = await raceQrResponse.json();
  const racingCheckIn = { sessionId: secondId, qrToken: raceQr.token, latitude: -8, longitude: 111 };
  const [racingAttendance, racingRegenerate, racingClose, racingLeave] = await Promise.all([
    post('/api/attendance/check-in', racingCheckIn, student),
    qrPost('regenerate', secondId, substitute),
    post('/api/sessions/transition', { sessionId: secondId, status: 'CLOSED' }, asprak),
    submitLeave(secondId, outsider),
  ]);
  assert.ok([201, 403, 409].includes(racingAttendance.status));
  assert.ok([200, 409].includes(racingRegenerate.status));
  assert.equal(racingClose.status, 200);
  assert.ok([201, 409].includes(racingLeave.status));
  const leavesAfterRace = await db.collection('leave_requests').where('sessionId', '==', secondId).get();
  assert.equal(leavesAfterRace.size, racingLeave.status === 201 ? 2 : 1);
  await commit(asprak, write('leave_requests', secondLeave.id, {
    status: 'REJECTED', reviewedBy: asprak.uid, reviewedAt: new Date().toISOString(), reviewNote: 'Keputusan fixture',
  }, true));
  assert.equal((await db.collection('attendances').doc(`${secondId}_${student.uid}`).get()).data().leaveRequestId, undefined);
  assert.equal((await db.collection('session_qr').doc(secondId).get()).exists, false);
  const racingRecord = await db.collection('attendances').doc(`${secondId}_${student.uid}`).get();
  assert.equal(racingRecord.data().status, racingAttendance.status === 201 ? 'PRESENT' : 'ABSENT');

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
  const blockedApproval = await asClient(asprak, ':commit', { writes: [
    write('leave_requests', lateLeave.id, { status: 'APPROVED', reviewedBy: asprak.uid,
      reviewedAt: new Date().toISOString() }, true),
    write('attendances', fineId, { status: 'EXCUSED', leaveRequestId: lateLeave.id }, true),
  ] });
  assert.equal(blockedApproval.status, 403);
  assert.equal((await db.collection('leave_requests').doc(lateLeave.id).get()).data().status, 'PENDING');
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
  await commit(asprak,
    write('leave_requests', lateLeave.id, { status: 'APPROVED', reviewedBy: asprak.uid,
      reviewedAt: new Date().toISOString(), reviewNote: 'Pembayaran tetap utuh' }, true),
    write('attendances', fineId, { status: 'EXCUSED', leaveRequestId: lateLeave.id }, true));
  assert.equal((await db.collection('attendances').doc(fineId).get()).data().method, 'QR_LOCATION');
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
  const autoOpen = `auto-open-${suffix}`;
  const autoScheduled = `auto-scheduled-${suffix}`;
  const nowMs = Date.now();
  const expiredTimes = { startAt: new Date(nowMs - 60000).toISOString(), endAt: new Date(nowMs).toISOString() };
  await put('sessions', autoOpen, { ...schedule, ...expiredTimes, status: 'OPEN', rosterSnapshot: [student.uid],
    snapshot: { ...geo, ...attendanceConfig } });
  await put('sessions', autoScheduled, { ...schedule, ...expiredTimes, status: 'SCHEDULED' });
  const autoLeave = `auto-leave-${suffix}`;
  await put('leave_requests', autoLeave, {
    sessionId: autoScheduled, labId, userId: student.uid, category: 'SAKIT', reason: 'Fixture izin pending',
    status: 'PENDING', submittedAt: expiredTimes.startAt,
  });
  const expiredToken = 'b'.repeat(43);
  await put('session_qr', autoOpen, { sessionId: autoOpen, labId, token: expiredToken });
  assert.equal((await post('/api/attendance/check-in', {
    sessionId: autoOpen, qrToken: expiredToken, latitude: geo.latitude, longitude: geo.longitude,
  }, student)).status, 409);
  assert.equal((await post('/api/sessions/transition', { sessionId: autoScheduled, status: 'OPEN' }, asprak)).status, 409);
  const [manual] = await Promise.all([
    post('/api/sessions/transition', { sessionId: autoOpen, status: 'CLOSED' }, asprak),
    expireSessions(db, nowMs), expireSessions(db, nowMs),
  ]);
  assert.equal(manual.status, 200);
  const [closed, autoCancelledDoc, absent, discardedQr, closeLogs, autoCancelLogs] = await Promise.all([
    db.collection('sessions').doc(autoOpen).get(),
    db.collection('sessions').doc(autoScheduled).get(),
    db.collection('attendances').doc(`${autoOpen}_${student.uid}`).get(),
    db.collection('session_qr').doc(autoOpen).get(),
    db.collection('session_status_logs').where('sessionId', '==', autoOpen).get(),
    db.collection('session_status_logs').where('sessionId', '==', autoScheduled).get(),
  ]);
  assert.equal(closed.data().status, 'CLOSED');
  assert.equal(autoCancelledDoc.data().status, 'CANCELLED');
  assert.equal(autoCancelledDoc.data().cancelledBy, 'system');
  assert.equal(absent.data().status, 'ABSENT');
  assert.equal(discardedQr.exists, false);
  assert.equal(closeLogs.size, 1);
  assert.equal(autoCancelLogs.size, 1);
  assert.equal((await db.collection('attendances').where('sessionId', '==', autoScheduled).get()).size, 0);
  assert.equal((await db.collection('fines').where('sessionId', '==', autoOpen).get()).size, 0);
  refs.push(absent.ref, ...closeLogs.docs.map(doc => doc.ref), ...autoCancelLogs.docs.map(doc => doc.ref));
  await commit(asprak, write('leave_requests', autoLeave, {
    status: 'REJECTED', reviewedBy: asprak.uid, reviewedAt: new Date().toISOString(),
  }, true));

  await new Promise(resolve => server.close(resolve));
  const restartId = `restart-${suffix}`;
  const restartFixture = await put('sessions', restartId, {
    ...schedule, ...expiredTimes, status: 'OPEN', rosterSnapshot: [],
  });
  const { server: restarted } = await import('../dist/index.js?session-worker-restart');
  try {
    const expectedLog = db.collection('session_status_logs').doc(`${restartId}_close`);
    refs.push(expectedLog);
    for (let attempt = 0; attempt < 50 && (await restartFixture.get()).data().status !== 'CLOSED'; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal((await restartFixture.get()).data().closedBy, 'system');
    assert.equal((await expectedLog.get()).data().changedBy, 'system');
  } finally {
    await new Promise(resolve => restarted.close(resolve));
  }
  console.log('PASS: jadwal, batas presensi, penutupan sesi, pembayaran, dan antrean push');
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
