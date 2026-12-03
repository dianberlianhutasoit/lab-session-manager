const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const PROJECT_ID = 'demo-labora';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const createdUsers = [];
const createdDocuments = [];
let passed = 0;
let failed = 0;

function toValue(value) {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value === null) return { nullValue: 'NULL_VALUE' };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, toValue(child)])),
    },
  };
}

function toFields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, toValue(value)]));
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch {}
  return { status: response.status, body };
}

function documentUrl(collection, id) {
  return `${FIRESTORE}/${collection}/${encodeURIComponent(id)}`;
}

async function putDocument(collection, id, data) {
  const result = await request(documentUrl(collection, id), {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: toFields(data) }),
  });
  assert.equal(result.status, 200, `fixture ${collection}/${id} could not be seeded`);
  createdDocuments.push([collection, id]);
}

async function signUp(label) {
  const email = `rules-${label}-${randomUUID()}@labora.test`;
  const result = await request(`${AUTH}:signUp?key=demo-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'RulesTest123!', returnSecureToken: true }),
  });
  assert.equal(result.status, 200, `Auth Emulator sign-up failed for ${label}`);
  const user = { uid: result.body.localId, idToken: result.body.idToken, email };
  createdUsers.push(user);
  return user;
}

async function expectAccess(name, status, operation) {
  try {
    const result = await operation();
    assert.equal(result.status, status, `got HTTP ${result.status}; expected ${status}; ${JSON.stringify(result.body)}`);
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

function authorized(user, method = 'GET', body) {
  return {
    method,
    headers: {
      Authorization: `Bearer ${user.idToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
}

function queryUrl(collection, field, value) {
  return `${FIRESTORE}:runQuery`;
}

async function queryDocuments(user, collection, filters) {
  const structuredQuery = { from: [{ collectionId: collection }] };
  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0][0] },
        op: 'EQUAL',
        value: toValue(filters[0][1]),
      },
    };
  }
  return request(queryUrl(collection), authorized(user, 'POST', { structuredQuery }));
}

async function cleanup() {
  for (const [collection, id] of createdDocuments.reverse()) {
    await request(documentUrl(collection, id), { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
  }
  for (const user of createdUsers) {
    await request(`${AUTH}:delete?idToken=${encodeURIComponent(user.idToken)}`, { method: 'POST' });
  }
}

async function main() {
  for (const port of [8080, 9099]) {
    const response = await request(`http://127.0.0.1:${port}/`);
    assert.notEqual(response.status, 0, `Emulator port ${port} is unreachable`);
  }

  const [praktikanA, praktikanB, asprakA, asprakB, aslabA, aslabB] = await Promise.all([
    signUp('praktikan-a'), signUp('praktikan-b'),
    signUp('asprak-a'), signUp('asprak-b'),
    signUp('aslab-a'), signUp('aslab-b'),
  ]);

  const profiles = [
    [praktikanA, 'praktikan'], [praktikanB, 'praktikan'],
    [asprakA, 'asprak'], [asprakB, 'asprak'],
    [aslabA, 'aslab'], [aslabB, 'aslab'],
  ];
  for (const [user, role] of profiles) {
    await putDocument('users', user.uid, {
      id: user.uid, uid: user.uid, name: `Test ${role}`, email: user.email, role,
      createdAt: new Date().toISOString(),
    });
  }

  const sessionA = `rules-session-a-${praktikanA.uid}`;
  const sessionB = `rules-session-b-${praktikanB.uid}`;
  const labA = `rules-lab-a-${aslabA.uid}`;
  const labB = `rules-lab-b-${aslabB.uid}`;
  const labC = `rules-lab-c-${aslabB.uid}`;
  const fineA = `${sessionA}_${praktikanA.uid}`;
  const fineB = `${sessionB}_${praktikanB.uid}`;
  const paymentA = `rules-payment-a-${praktikanA.uid}`;
  const paymentB = `rules-payment-b-${praktikanB.uid}`;
  const leaveA = `rules-leave-a-${praktikanA.uid}`;
  const leaveB = `rules-leave-b-${praktikanB.uid}`;
  const permissionB = `rules-permission-b-${praktikanB.uid}`;
  const permissionA = `rules-permission-a-${praktikanA.uid}`;
  const statusLogB = `rules-status-log-b-${praktikanB.uid}`;
  const sessionStatusLogB = `rules-session-status-log-b-${praktikanB.uid}`;

  const attendanceConfig = { gracePeriodMinutes: 10, lateFineAmount: 5000 };
  await putDocument('labs', labA, { id: labA, name: 'Lab Uji A', aslabId: aslabA.uid, attendanceConfig });
  await putDocument('labs', labB, { id: labB, name: 'Lab Uji B', aslabId: aslabB.uid });
  await putDocument('labMembers', `${labA}_${praktikanA.uid}`, {
    labId: labA, userId: praktikanA.uid, role: 'praktikan', isActive: true,
  });
  await putDocument('sessions', sessionA, { id: sessionA, labId: labA, asprakId: asprakA.uid, status: 'OPEN' });
  await putDocument('sessions', sessionB, { id: sessionB, labId: labB, asprakId: asprakB.uid, status: 'OPEN' });
  await putDocument('fines', fineA, {
    id: fineA, studentId: praktikanA.uid, sessionId: sessionA, labId: labA,
    amount: 15000, reason: 'Terlambat 5 menit', status: 'unpaid', createdAt: new Date().toISOString(),
  });
  await putDocument('fines', fineB, {
    id: fineB, studentId: praktikanB.uid, sessionId: sessionB, labId: labB,
    amount: 20000, reason: 'Terlambat 7 menit', status: 'unpaid', createdAt: new Date().toISOString(),
  });
  await putDocument('payments', paymentA, {
    id: paymentA, fineId: fineA, studentId: praktikanA.uid, orderId: paymentA,
    amount: 15000, status: 'pending', createdAt: new Date().toISOString(),
  });
  await putDocument('payments', paymentB, {
    id: paymentB, fineId: fineB, studentId: praktikanB.uid, orderId: paymentB,
    amount: 20000, status: 'pending', createdAt: new Date().toISOString(),
  });
  await putDocument('attendances', fineA, {
    id: fineA, sessionId: sessionA, labId: labA, studentId: praktikanA.uid,
    status: 'PRESENT', checkedInAt: new Date().toISOString(), isLate: true,
    lateMinutes: 5, latitude: -7.0, longitude: 110.0, distanceMeters: 5, method: 'LOCATION',
  });
  await putDocument('attendances', fineB, {
    id: fineB, sessionId: sessionB, labId: labB, studentId: praktikanB.uid,
    status: 'PRESENT', checkedInAt: new Date().toISOString(), isLate: false,
    lateMinutes: 0, latitude: -7.0, longitude: 110.0, distanceMeters: 5, method: 'LOCATION',
  });
  await putDocument('leave_requests', leaveB, {
    id: leaveB, userId: praktikanB.uid, userName: 'Praktikan B', userEmail: praktikanB.email,
    sessionId: sessionB, reason: 'Sakit', status: 'PENDING', submittedAt: new Date().toISOString(),
  });
  await putDocument('leave_requests', leaveA, {
    id: leaveA, userId: praktikanA.uid, userName: 'Praktikan A', userEmail: praktikanA.email,
    sessionId: sessionA, reason: 'Sakit', status: 'PENDING', submittedAt: new Date().toISOString(),
  });
  await putDocument('permissions', permissionB, {
    id: permissionB, userId: praktikanB.uid, sessionId: sessionB,
    reason: 'Sakit', category: 'SAKIT', status: 'PENDING', createdAt: new Date().toISOString(),
  });
  const log = {
    id: statusLogB, sessionId: sessionB, previousStatus: 'SCHEDULED',
    newStatus: 'OPEN', changedBy: asprakB.uid, changedAt: new Date().toISOString(),
  };
  await putDocument('status_logs', statusLogB, log);
  await putDocument('session_status_logs', sessionStatusLogB, { ...log, id: sessionStatusLogB });
  const legacyAttendanceA = `attendance-${sessionA}-${praktikanA.uid}`;
  await putDocument('attendance', legacyAttendanceA, {
    id: legacyAttendanceA, sessionId: sessionA, userId: praktikanA.uid,
    recordedAt: new Date().toISOString(), method: 'LOCATION',
  });

  createdDocuments.push(['labs', labC]);
  await expectAccess('hanya Aslab dapat membuat lab baru', 200, () => request(documentUrl('labs', labC), authorized(aslabB, 'PATCH', {
    fields: toFields({ id: labC, name: 'Lab Uji C', aslabId: aslabB.uid, radius: 30 }),
  })));
  await expectAccess('Asprak tidak dapat membuat master lab', 403, () => request(documentUrl('labs', `rules-forged-asprak-${asprakA.uid}`), authorized(asprakA, 'PATCH', {
    fields: toFields({ name: 'Lab Palsu', aslabId: asprakA.uid, radius: 30 }),
  })));
  await expectAccess('Praktikan tidak dapat membuat master lab', 403, () => request(documentUrl('labs', `rules-forged-praktikan-${praktikanA.uid}`), authorized(praktikanA, 'PATCH', {
    fields: toFields({ name: 'Lab Palsu', aslabId: praktikanA.uid, radius: 30 }),
  })));
  await expectAccess('Aslab dapat mengubah lab yang dibuat Aslab lain', 200, () => request(documentUrl('labs', labC) + '?updateMask.fieldPaths=name', authorized(aslabA, 'PATCH', {
    fields: toFields({ name: 'Lab Uji C Direvisi' }),
  })));
  await expectAccess('Asprak tidak dapat mengubah master lab', 403, () => request(documentUrl('labs', labC) + '?updateMask.fieldPaths=name', authorized(asprakA, 'PATCH', {
    fields: toFields({ name: 'Edit Asprak' }),
  })));
  await expectAccess('Praktikan tidak dapat mengubah master lab', 403, () => request(documentUrl('labs', labC) + '?updateMask.fieldPaths=name', authorized(praktikanA, 'PATCH', {
    fields: toFields({ name: 'Edit Praktikan' }),
  })));
  await expectAccess('Aslab tidak dapat mengubah ID pembuat lab', 403, () => request(documentUrl('labs', labC) + '?updateMask.fieldPaths=aslabId', authorized(aslabA, 'PATCH', {
    fields: toFields({ aslabId: aslabA.uid }),
  })));
  await expectAccess('penghapusan fisik lab ditolak', 403, () => request(documentUrl('labs', labC), authorized(aslabA, 'DELETE')));

  const legacyLab = `rules-lab-legacy-${aslabA.uid}`;
  await putDocument('labs', legacyLab, { name: 'Lab Legacy', radius: 30 });
  const patchLab = (lab, actor, field, fields) =>
    request(documentUrl('labs', lab) + '?updateMask.fieldPaths=' + field,
      authorized(actor, 'PATCH', { fields: toFields(fields) }));
  await expectAccess('Aslab dapat memperbarui lab tanpa pembuat', 200,
    () => patchLab(legacyLab, aslabA, 'name', { name: 'Lab Legacy Diperbarui' }));
  await expectAccess('Asprak tidak dapat memperbarui lab legacy', 403,
    () => patchLab(legacyLab, asprakA, 'name', { name: 'Edit tidak sah' }));
  await expectAccess('Aslab tidak dapat mengarang pembuat lab legacy', 403,
    () => patchLab(legacyLab, aslabA, 'aslabId', { aslabId: aslabA.uid }));
  await expectAccess('Aslab dapat menyimpan penanda pembuat kosong dari klien legacy', 200,
    () => patchLab(legacyLab, aslabA, 'aslabId', { aslabId: '' }));
  await expectAccess('Penanda pembuat kosong tidak dapat diganti UID', 403,
    () => patchLab(legacyLab, aslabA, 'aslabId', { aslabId: aslabA.uid }));
  await expectAccess('Aslab tidak dapat menghapus pembuat lab modern', 403,
    () => patchLab(labC, aslabA, 'aslabId', {}));

  const legacyAssistant = await signUp('asisten-legacy');
  await putDocument('users', legacyAssistant.uid, {
    id: legacyAssistant.uid, name: 'Legacy Assistant', email: legacyAssistant.email, role: 'asisten',
  });
  const addMember = (actor, userId, role) => {
    const id = `${legacyLab}_${userId}`;
    return request(documentUrl('labMembers', id), authorized(actor, 'PATCH', {
      fields: toFields({ labId: legacyLab, userId, role }),
    }));
  };
  await expectAccess('Asisten legacy tidak dapat menambah membership', 403,
    () => addMember(legacyAssistant, legacyAssistant.uid, 'asprak'));
  await expectAccess('Praktikan tidak dapat ditugaskan sebagai Asprak', 403,
    () => addMember(aslabA, praktikanA.uid, 'asprak'));
  await expectAccess('Asisten tidak dapat ditugaskan sebagai Aslab', 403,
    () => addMember(aslabA, legacyAssistant.uid, 'aslab'));
  await expectAccess('Role membership harus memakai asprak kanonis', 403,
    () => addMember(aslabA, legacyAssistant.uid, 'asisten'));
  await expectAccess('Role profil legacy tidak memenuhi syarat membership Asprak', 403,
    () => addMember(aslabA, legacyAssistant.uid, 'asprak'));
  await expectAccess('Profil legacy tidak memiliki akses staf', 403,
    () => request(documentUrl('users', praktikanA.uid), authorized(legacyAssistant)));
  const updateRole = (actor, user, role) =>
    request(documentUrl('users', user.uid) + '?updateMask.fieldPaths=role',
      authorized(actor, 'PATCH', { fields: toFields({ role }) }));
  await expectAccess('Aslab tidak dapat menyimpan role profil legacy', 403,
    () => updateRole(aslabA, legacyAssistant, 'asisten'));
  await expectAccess('Praktikan tidak dapat menaikkan role sendiri menjadi Asprak', 403,
    () => updateRole(praktikanA, praktikanA, 'asprak'));
  await expectAccess('Aslab dapat menormalkan profil pengguna terverifikasi', 200,
    () => updateRole(aslabA, legacyAssistant, 'asprak'));
  createdDocuments.push(['labMembers', `${legacyLab}_${legacyAssistant.uid}`]);
  await expectAccess('Profil Asprak kanonis dapat ditugaskan sebagai Asprak', 200,
    () => addMember(aslabA, legacyAssistant.uid, 'asprak'));

  const pilotSession = `rules-pilot-${asprakA.uid}`;
  const pilotSchedule = `rules-schedule-${asprakA.uid}`;
  const now = new Date().toISOString();
  const write = (collection, id, values, mask) => ({
    update: {
      name: `projects/${PROJECT_ID}/databases/(default)/documents/${collection}/${id}`,
      fields: toFields(values),
    },
    ...(mask ? { updateMask: { fieldPaths: mask } } : { currentDocument: { exists: false } }),
  });
  const commitSession = (user, writes) =>
    request(`${FIRESTORE}:commit`, authorized(user, 'POST', { writes }));
  const roomId = `rules-room-${aslabA.uid}`;
  const linkedLab = `rules-linked-lab-${aslabA.uid}`;
  const linkedCourse = `rules-course-${aslabA.uid}`;
  const linkedSession = `rules-linked-session-${aslabA.uid}`;
  const geofence = { latitude: -7, longitude: 110, radiusMeters: 30 };
  const room = { name: 'Lab Fisik', building: 'Gedung A', ...geofence };
  const linked = { name: 'A1', courseId: linkedCourse, roomId, attendanceConfig, aslabId: aslabA.uid, isActive: true, createdAt: now };
  const writeSingle = (user, collection, id, data, mask) =>
    commitSession(user, [write(collection, id, data, mask)]);
  createdDocuments.push(['rooms', roomId], ['labs', linkedLab], ['sessions', linkedSession]);
  createdDocuments.push(['courses', linkedCourse]);
  const canonicalCourse = { code: 'UJI', name: 'Praktikum Uji', totalMeetings: 8, isActive: true, createdAt: now, attendanceConfig };
  await expectAccess('Asprak tidak dapat membuat master praktikum', 403,
    () => writeSingle(asprakA, 'courses', linkedCourse, canonicalCourse));
  await expectAccess('Jumlah pertemuan harus integer', 403,
    () => writeSingle(aslabA, 'courses', linkedCourse, { ...canonicalCourse, totalMeetings: 1.5 }));
  await expectAccess('Aslab dapat membuat praktikum kanonis', 200,
    () => writeSingle(aslabA, 'courses', linkedCourse, canonicalCourse));
  await expectAccess('Master praktikum tidak dapat dihapus fisik', 403,
    () => request(documentUrl('courses', linkedCourse), authorized(aslabA, 'DELETE')));
  await expectAccess('Lab tidak dapat menunjuk ruangan hilang', 403,
    () => writeSingle(aslabA, 'labs', linkedLab, linked));
  await expectAccess('Asprak tidak dapat menulis master ruangan', 403,
    () => writeSingle(asprakA, 'rooms', roomId, room));
  await expectAccess('Aslab dapat membuat master ruangan', 200,
    () => writeSingle(aslabA, 'rooms', roomId, room));
  await expectAccess('Praktikan dapat membaca master ruangan', 200,
    () => request(documentUrl('rooms', roomId), authorized(praktikanA)));
  await expectAccess('Ruangan tidak dapat dihapus fisik', 403,
    () => request(documentUrl('rooms', roomId), authorized(aslabA, 'DELETE')));
  const setRoomActive = isActive => writeSingle(aslabB, 'rooms', roomId, { isActive }, ['isActive']);
  await expectAccess('Aslab dapat menonaktifkan ruangan', 200, () => setRoomActive(false));
  await expectAccess('Lab tidak dapat menunjuk ruangan nonaktif', 403,
    () => writeSingle(aslabA, 'labs', linkedLab, linked));
  await expectAccess('Aslab dapat mengaktifkan kembali ruangan', 200, () => setRoomActive(true));
  await expectAccess('Kelas tanpa mirror tidak dapat menunjuk praktikum hilang', 403,
    () => writeSingle(aslabA, 'labs', linkedLab, { ...linked, courseId: 'missing' }));
  await expectAccess('Lab dapat menunjuk ruangan aktif', 200,
    () => writeSingle(aslabA, 'labs', linkedLab, linked));
  const movedMember = `${linkedLab}_${praktikanA.uid}`;
  const oldMember = `${labA}_${praktikanA.uid}`;
  const transfer = role => commitSession(aslabA, [
    write('labMembers', oldMember, { isActive: false, removedAt: now }, ['isActive', 'removedAt']),
    write('labMembers', movedMember, { labId: linkedLab, userId: praktikanA.uid, role,
      isActive: true, assignedAt: now }),
  ]);
  createdDocuments.push(['labMembers', movedMember]);
  await expectAccess('Transfer role tidak cocok ditolak atomik', 403, () => transfer('asprak'));
  await expectAccess('Transfer gagal mempertahankan keanggotaan asal', 200, async () => {
    const result = await request(documentUrl('labMembers', oldMember), authorized(aslabA));
    assert.equal(result.body.fields.isActive.booleanValue, true);
    return result;
  });
  await expectAccess('Transfer anggota valid dapat dilakukan atomik', 200, () => transfer('praktikan'));
  await expectAccess('Anggota asal dapat dipulihkan untuk fixture pengujian lain', 200,
    () => writeSingle(aslabA, 'labMembers', oldMember, { isActive: true, removedAt: null }, ['isActive', 'removedAt']));
  await expectAccess('Aslab dapat menjadwalkan sesi lab tertaut', 200,
    () => writeSingle(aslabA, 'sessions', linkedSession, {
      labId: linkedLab, status: 'SCHEDULED', asprakId: asprakA.uid, assistantId: asprakA.uid,
    }));
  const openLinked = (snapshot, actor = asprakA) => {
    const fields = { status: 'OPEN', openedAt: now, lastUpdatedBy: actor.uid, configSnapshot: attendanceConfig,
      ...(snapshot ? { geofenceSnapshot: snapshot } : {}) };
    return writeSingle(actor, 'sessions', linkedSession, fields, Object.keys(fields));
  };
  await expectAccess('Sesi tertaut tidak dapat dibuka tanpa snapshot', 403, () => openLinked());
  await expectAccess('Asprak tidak dapat memalsukan snapshot', 403,
    () => openLinked({ ...geofence, radiusMeters: 300 }));
  await expectAccess('Asprak lain tidak dapat membuka sesi tertaut', 403, () => openLinked(geofence, asprakB));
  await expectAccess('Sesi ruangan nonaktif ditolak', 200, () => setRoomActive(false));
  await expectAccess('Snapshot ruangan nonaktif ditolak', 403, () => openLinked(geofence));
  await expectAccess('Aktifkan ruangan untuk membuka sesi', 200, () => setRoomActive(true));
  await expectAccess('Snapshot sesuai ruangan saat buka sesi diterima', 200, () => openLinked(geofence));
  await expectAccess('Aslab dapat memperbarui master saat sesi aktif', 200,
    () => writeSingle(aslabA, 'rooms', roomId, { radiusMeters: 60 }, ['radiusMeters']));
  const closeLinked = (geofenceSnapshot) => {
    const fields = { status: 'CLOSED', closedAt: now, lastUpdatedBy: asprakA.uid,
      ...(geofenceSnapshot ? { geofenceSnapshot } : {}) };
    return writeSingle(asprakA, 'sessions', linkedSession, fields, Object.keys(fields));
  };
  await expectAccess('Snapshot tidak dapat berubah saat tutup sesi', 403,
    () => closeLinked({ ...geofence, radiusMeters: 60 }));
  await expectAccess('Tutup sesi mempertahankan snapshot lama', 200, () => closeLinked());
  const canonicalId = `${linkedLab}_p1`;
  await putDocument('labMembers', `${linkedLab}_${asprakA.uid}`, {
    labId: linkedLab, userId: asprakA.uid, role: 'asprak', isActive: true,
  });
  const canonical = { labId: linkedLab, courseId: linkedCourse, roomId, asprakId: asprakA.uid,
    sessionNumber: 1, startAt: '2026-12-03T02:00:00.000Z', endAt: '2026-12-03T03:00:00.000Z',
    status: 'SCHEDULED', createdAt: now };
  createdDocuments.push(['sessions', canonicalId], ['session_status_logs', canonicalId + '_open'],
    ['session_status_logs', canonicalId + '_close']);
  await expectAccess('Sesi V2 menolak Asprak tanpa membership', 403,
    () => writeSingle(aslabA, 'sessions', canonicalId, { ...canonical, asprakId: asprakB.uid }));
  await expectAccess('Sesi V2 menolak ID alternatif untuk nomor yang sama', 403,
    () => writeSingle(aslabA, 'sessions', canonicalId + '-dupe', canonical));
  await expectAccess('Sesi V2 menolak waktu selesai sebelum mulai', 403,
    () => writeSingle(aslabA, 'sessions', canonicalId, { ...canonical, endAt: '2026-12-03T01:00:00.000Z' }));
  await expectAccess('Aslab membuat jadwal hanya di sessions', 200,
    () => writeSingle(aslabA, 'sessions', canonicalId, canonical));
  await expectAccess('Sesi V2 menolak pemakaian ulang ID pertemuan', 409,
    () => writeSingle(aslabA, 'sessions', canonicalId, canonical));
  const racingId = `${linkedLab}_p2`;
  createdDocuments.push(['sessions', racingId]);
  const race = await Promise.all(Array.from({ length: 2 }, () =>
    writeSingle(aslabA, 'sessions', racingId, { ...canonical, sessionNumber: 2 })));
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  await expectAccess('Pembuatan serentak menyisakan satu sesi per nomor pertemuan', 200,
    async () => race.find(result => result.status === 200));
  const movedRoom = roomId + '-moved';
  createdDocuments.push(['rooms', movedRoom]);
  await expectAccess('Master ruangan baru dapat disiapkan saat sesi terjadwal', 200,
    () => writeSingle(aslabA, 'rooms', movedRoom, { ...room, radiusMeters: 60 }));
  await expectAccess('Lab dapat pindah ruangan sebelum sesi dibuka', 200,
    () => writeSingle(aslabA, 'labs', linkedLab, { roomId: movedRoom }, ['roomId']));
  const canonicalOpen = { status: 'OPEN', openedAt: now, openedBy: asprakA.uid, roomId: movedRoom,
    snapshot: { ...geofence, radiusMeters: 60, ...attendanceConfig } };
  const logFor = (previousStatus, newStatus) => ({
    sessionId: canonicalId, previousStatus, newStatus, changedAt: now,
    changedBy: asprakA.uid, isSubstitute: false,
  });
  const step = (actor, data, suffix, log) => commitSession(actor, [
    write('sessions', canonicalId, data, Object.keys(data)),
    write('session_status_logs', canonicalId + suffix, log),
  ]);
  await expectAccess('Buka sesi V2 menolak roomId lama saat kelas telah pindah', 403,
    () => step(asprakA, { ...canonicalOpen, roomId }, '_open', logFor('SCHEDULED', 'OPEN')));
  await expectAccess('Sesi V2 tidak dapat dibuka tanpa log', 403,
    () => writeSingle(asprakA, 'sessions', canonicalId, canonicalOpen, Object.keys(canonicalOpen)));
  await expectAccess('Asprak lain tidak dapat membuka sesi V2', 403,
    () => step(asprakB, canonicalOpen, '_open', logFor('SCHEDULED', 'OPEN')));
  await expectAccess('Log V2 tidak dapat ditulis terpisah', 403,
    () => writeSingle(asprakA, 'session_status_logs', canonicalId + '_open', logFor('SCHEDULED', 'OPEN')));
  await expectAccess('Sesi V2 dibuka dengan snapshot dan log atomik', 200,
    () => step(asprakA, canonicalOpen, '_open', logFor('SCHEDULED', 'OPEN')));
  const canonicalLeaveId = 'leave-' + canonicalId;
  createdDocuments.push(['leave_requests', canonicalLeaveId]);
  const canonicalLeave = {
    sessionId: canonicalId, labId: linkedLab, userId: praktikanA.uid, category: 'SAKIT',
    status: 'PENDING', reason: 'Izin uji', submittedAt: now,
  };
  await expectAccess('Izin V2 menolak lab yang tidak sesuai sesi', 403,
    () => writeSingle(praktikanA, 'leave_requests', canonicalLeaveId, { ...canonicalLeave, labId: labA }));
  await expectAccess('Praktikan anggota dapat membuat izin V2 dengan userId asli', 200,
    () => writeSingle(praktikanA, 'leave_requests', canonicalLeaveId, canonicalLeave));
  await expectAccess('Master room dapat berubah setelah sesi V2 dibuka', 200,
    () => writeSingle(aslabA, 'rooms', movedRoom, { radiusMeters: 80 }, ['radiusMeters']));
  const canonicalClose = { status: 'CLOSED', closedAt: now, closedBy: asprakA.uid };
  await expectAccess('Tutup sesi V2 menolak snapshot yang diubah', 403, () =>
    step(asprakA, { ...canonicalClose, snapshot: { ...canonicalOpen.snapshot, radiusMeters: 80 } },
      '_close', logFor('OPEN', 'CLOSED')));
  await expectAccess('Sesi V2 ditutup dengan log atomik', 200,
    () => step(asprakA, canonicalClose, '_close', logFor('OPEN', 'CLOSED')));
  await expectAccess('Sesi V2 yang selesai tidak boleh dihapus', 403,
    () => request(documentUrl('sessions', canonicalId), authorized(aslabA, 'DELETE')));
  createdDocuments.push(['sessions', pilotSession], ['schedules', pilotSchedule]);
  await expectAccess('Aslab membuat jadwal dan sesi terjadwal untuk lab miliknya', 200, () =>
    commitSession(aslabA, [
      write('schedules', pilotSchedule, {
        id: pilotSchedule, title: 'Sesi Uji', courseCode: 'UJI', date: '2026-12-01',
        startTime: '09:00', endTime: '10:00', room: 'Lab Uji A',
      }),
      write('sessions', pilotSession, {
        id: pilotSession, scheduleId: pilotSchedule, labId: labA, asprakId: asprakA.uid,
        assistantId: asprakA.uid, status: 'SCHEDULED', startAt: '2026-12-01T02:00:00.000Z',
        endAt: '2026-12-01T03:00:00.000Z', lastUpdatedBy: aslabA.uid,
      }),
    ]));
  const editedSession = {
    classId: 'kelas-uji-b', asprakId: asprakB.uid, assistantId: asprakB.uid,
    startAt: '2026-12-02T03:00:00.000Z', endAt: '2026-12-02T04:30:00.000Z',
    lastUpdatedBy: aslabA.uid, updatedAt: now,
  };
  const editedSchedule = {
    classId: editedSession.classId, title: 'Sesi Uji Direvisi', date: '2026-12-02',
    startTime: '10:00', endTime: '11:30',
  };
  const editSession = (user, fields = {}) => {
    const update = { ...editedSession, ...fields };
    return commitSession(user, [
      write('sessions', pilotSession, update, Object.keys(update)),
      write('schedules', pilotSchedule, editedSchedule, Object.keys(editedSchedule)),
    ]);
  };
  await expectAccess('Aslab lintas lab tidak dapat mencatat pengedit lain', 403, () =>
    editSession(aslabB));
  await expectAccess('Aslab dapat mengedit sesi lab lain dengan atribusi sendiri', 200, () =>
    editSession(aslabB, { lastUpdatedBy: aslabB.uid }));
  await expectAccess('Aslab tidak dapat menyisakan ID Asprak lama saat mengganti penugasan', 403, () =>
    editSession(aslabA, { assistantId: asprakA.uid }));
  await expectAccess('Aslab tidak dapat menugaskan Praktikan sebagai Asprak sesi', 403, () =>
    editSession(aslabA, { asprakId: praktikanA.uid, assistantId: praktikanA.uid }));
  await expectAccess('Aslab tidak dapat mengganti lab sesi lewat edit jadwal', 403, () =>
    editSession(aslabA, { labId: labB }));
  await expectAccess('Aslab tidak dapat mencatat ID pengguna lain sebagai pengedit sesi', 403, () =>
    editSession(aslabA, { lastUpdatedBy: asprakA.uid }));
  await expectAccess('Batch edit yang ditolak tidak mengubah jadwal terbaru', 200, async () => {
    const result = await request(documentUrl('schedules', pilotSchedule), authorized(aslabA));
    assert.equal(result.body.fields?.title?.stringValue, 'Sesi Uji Direvisi');
    return result;
  });
  await expectAccess('Aslab memperbarui waktu, kelas, dan penugasan sesi sekaligus', 200, () =>
    editSession(aslabA));
  await expectAccess('Sesi dan jadwal menyimpan waktu serta Asprak yang baru', 200, async () => {
    const session = await request(documentUrl('sessions', pilotSession), authorized(aslabA));
    const schedule = await request(documentUrl('schedules', pilotSchedule), authorized(aslabA));
    for (const [field, value] of Object.entries(editedSession)) {
      assert.equal(session.body.fields?.[field]?.stringValue, value, field);
    }
    for (const [field, value] of Object.entries(editedSchedule)) {
      assert.equal(schedule.body.fields?.[field]?.stringValue, value, field);
    }
    assert.equal(session.body.fields?.status?.stringValue, 'SCHEDULED');
    return schedule;
  });
  const sessionTransition = (user, before, after, fields) => {
    const logId = `${pilotSession}-${after}`;
    const update = { ...fields, status: after, lastUpdatedBy: user.uid, updatedAt: now };
    return commitSession(user, [
      write('sessions', pilotSession, update, Object.keys(update)),
      write('session_status_logs', logId, {
        id: logId, sessionId: pilotSession, previousStatus: before,
        newStatus: after, changedBy: user.uid, changedAt: now,
      }),
    ]);
  };
  createdDocuments.push(
    ['session_status_logs', `${pilotSession}-OPEN`],
    ['session_status_logs', `${pilotSession}-CLOSED`],
  );
  await expectAccess('Asprak sebelumnya tidak bisa membuka sesi setelah penugasan diganti', 403, () =>
    sessionTransition(asprakA, 'SCHEDULED', 'OPEN', { openedAt: now, configSnapshot: attendanceConfig }));
  await expectAccess('Asprak yang baru ditugaskan dapat membuka sesi dan membuat log', 200, () =>
    sessionTransition(asprakB, 'SCHEDULED', 'OPEN', { openedAt: now, configSnapshot: attendanceConfig }));
  await expectAccess('Aslab tidak dapat mengubah jadwal sesi yang sudah dibuka', 403, () =>
    editSession(aslabA, { startAt: '2026-12-02T03:30:00.000Z' }));
  await expectAccess('Asprak yang baru ditugaskan dapat menutup sesi dan membuat log', 200, () =>
    sessionTransition(asprakB, 'OPEN', 'CLOSED', { closedAt: now }));

  await expectAccess('praktikan dapat membaca profil sendiri', 200, () => request(documentUrl('users', praktikanA.uid), authorized(praktikanA)));
  await expectAccess('praktikan tidak dapat membaca profil praktikan lain', 403, () => request(documentUrl('users', praktikanB.uid), authorized(praktikanA)));
  await expectAccess('praktikan dapat membaca tagihan sendiri', 200, () => request(documentUrl('fines', fineA), authorized(praktikanA)));
  await expectAccess('praktikan tidak dapat membaca tagihan orang lain', 403, () => request(documentUrl('fines', fineB), authorized(praktikanA)));
  await expectAccess('query tagihan praktikan wajib dibatasi ke studentId sendiri', 200, () => queryDocuments(praktikanA, 'fines', [['studentId', praktikanA.uid]]));
  await expectAccess('query semua tagihan praktikan ditolak', 403, () => queryDocuments(praktikanA, 'fines', []));
  await expectAccess('praktikan dapat membaca pembayaran sendiri', 200, () => request(documentUrl('payments', paymentA), authorized(praktikanA)));
  await expectAccess('praktikan tidak dapat membaca pembayaran orang lain', 403, () => request(documentUrl('payments', paymentB), authorized(praktikanA)));
  await expectAccess('praktikan tidak dapat mengubah role sendiri', 403, () => request(documentUrl('users', praktikanA.uid) + '?updateMask.fieldPaths=role', authorized(praktikanA, 'PATCH', { fields: { role: { stringValue: 'aslab' } } })));
  await expectAccess('praktikan tidak dapat membuat presensi PRESENT langsung', 403, () => request(`${FIRESTORE}/attendances?documentId=rules-forged-${praktikanA.uid}`, authorized(praktikanA, 'POST', { fields: toFields({ id: 'rules-forged', sessionId: sessionA, studentId: praktikanA.uid, status: 'PRESENT' }) })));
  await expectAccess('praktikan tidak dapat membuat pembayaran langsung', 403, () => request(`${FIRESTORE}/payments?documentId=rules-forged-${praktikanA.uid}`, authorized(praktikanA, 'POST', { fields: toFields({ id: 'rules-forged', fineId: fineA, studentId: praktikanA.uid, orderId: 'forged', amount: 1, status: 'success' }) })));
  await expectAccess('praktikan tidak dapat mengubah status pembayaran', 403, () => request(documentUrl('payments', paymentA) + '?updateMask.fieldPaths=status', authorized(praktikanA, 'PATCH', { fields: { status: { stringValue: 'success' } } })));

  await expectAccess('asprak dapat membaca denda sesi yang ditugaskan', 200, () => request(documentUrl('fines', fineA), authorized(asprakA)));
  await expectAccess('asprak tidak dapat membaca denda sesi asprak lain', 403, () => request(documentUrl('fines', fineB), authorized(asprakA)));
  await expectAccess('asprak tidak dapat membaca pembayaran praktikan', 403, () => request(documentUrl('payments', paymentA), authorized(asprakA)));
  await expectAccess('asprak tidak dapat membaca presensi sesi yang tidak ditugaskan', 403, () => request(documentUrl('attendances', fineB), authorized(asprakA)));
  await expectAccess('asprak tidak dapat membuat pengajuan izin untuk praktikan', 403, () => request(`${FIRESTORE}/leave_requests?documentId=rules-forged-leave-${asprakA.uid}`, authorized(asprakA, 'POST', { fields: toFields({ id: 'forged', userId: praktikanA.uid, sessionId: sessionA, reason: 'forged', status: 'APPROVED', submittedAt: new Date().toISOString() }) })));
  await expectAccess('asprak tidak dapat membuat attendance EXCUSED dari izin yang masih pending', 403, () => request(`${FIRESTORE}/attendances?documentId=rules-forged-excused-${praktikanA.uid}`, authorized(asprakA, 'POST', { fields: toFields({ id: 'forged', sessionId: sessionA, labId: labA, studentId: praktikanA.uid, status: 'EXCUSED', isLate: false, lateMinutes: 0, leaveRequestId: leaveA }) })));
  await expectAccess('asprak tidak dapat membuat attendance ABSENT palsu', 403, () => request(`${FIRESTORE}/attendances?documentId=rules-forged-absent-${praktikanA.uid}`, authorized(asprakA, 'POST', { fields: toFields({ id: 'forged', sessionId: sessionA, labId: labA, studentId: praktikanA.uid, status: 'ABSENT', isLate: false, lateMinutes: 0 }) })));
  await expectAccess('asprak tidak dapat mengubah legacy attendance menjadi EXCUSED tanpa alur izin', 403, () => request(documentUrl('attendance', legacyAttendanceA) + '?updateMask.fieldPaths=status', authorized(asprakA, 'PATCH', { fields: { status: { stringValue: 'EXCUSED' } } })));
  await expectAccess('asprak tidak dapat membuat permission untuk praktikan', 403, () => request(`${FIRESTORE}/permissions?documentId=rules-forged-permission-${asprakA.uid}`, authorized(asprakA, 'POST', { fields: toFields({ id: 'forged', userId: praktikanA.uid, sessionId: sessionA, reason: 'forged', category: 'SAKIT', status: 'APPROVED' }) })));
  await expectAccess('praktikan tidak dapat membuat permission untuk sesi lab lain', 403, () => request(`${FIRESTORE}/permissions?documentId=rules-unassigned-${praktikanA.uid}`, authorized(praktikanA, 'POST', { fields: toFields({ userId: praktikanA.uid, sessionId: sessionB, reason: 'Sakit', status: 'PENDING' }) })));
  await expectAccess('asprak tidak dapat membuat permission untuk dirinya sendiri', 403, () => request(`${FIRESTORE}/permissions?documentId=rules-asprak-${asprakA.uid}`, authorized(asprakA, 'POST', { fields: toFields({ userId: asprakA.uid, sessionId: sessionA, reason: 'Sakit', status: 'PENDING' }) })));
  createdDocuments.push(['permissions', permissionA]);
  await expectAccess('praktikan anggota lab dapat membuat permission sendiri', 200, () => request(documentUrl('permissions', permissionA), authorized(praktikanA, 'PATCH', { fields: toFields({ id: permissionA, userId: praktikanA.uid, sessionId: sessionA, reason: 'Sakit', status: 'PENDING' }) })));
  await expectAccess('asprak tidak dapat mengubah alasan saat menolak permission', 403, () => request(documentUrl('permissions', permissionB) + '?updateMask.fieldPaths=reason&updateMask.fieldPaths=status&updateMask.fieldPaths=reviewedBy&updateMask.fieldPaths=reviewedAt', authorized(asprakB, 'PATCH', { fields: toFields({ reason: 'Diubah reviewer', status: 'REJECTED', reviewedBy: asprakB.uid, reviewedAt: new Date().toISOString() }) })));
  await expectAccess('asprak tidak dapat mencatat reviewer lain', 403, () => request(documentUrl('permissions', permissionB) + '?updateMask.fieldPaths=status&updateMask.fieldPaths=reviewedBy&updateMask.fieldPaths=reviewedAt', authorized(asprakB, 'PATCH', { fields: toFields({ status: 'REJECTED', reviewedBy: asprakA.uid, reviewedAt: new Date().toISOString() }) })));
  await expectAccess('asprak yang ditugaskan dapat menolak permission', 200, () => request(documentUrl('permissions', permissionB) + '?updateMask.fieldPaths=status&updateMask.fieldPaths=reviewedBy&updateMask.fieldPaths=reviewedAt', authorized(asprakB, 'PATCH', { fields: toFields({ status: 'REJECTED', reviewedBy: asprakB.uid, reviewedAt: new Date().toISOString() }) })));
  await expectAccess('asprak hanya dapat membaca pengajuan izin sesi yang ditugaskan', 403, () => request(documentUrl('leave_requests', leaveB), authorized(asprakA)));
  await expectAccess('asprak yang ditugaskan dapat membaca pengajuan izin sesi', 200, () => request(documentUrl('leave_requests', leaveB), authorized(asprakB)));
  await expectAccess('asprak hanya dapat membaca permission sesi yang ditugaskan', 403, () => request(documentUrl('permissions', permissionB), authorized(asprakA)));
  await expectAccess('asprak hanya dapat membaca log sesi yang ditugaskan', 403, () => request(documentUrl('status_logs', statusLogB), authorized(asprakA)));
  await expectAccess('asprak hanya dapat membaca log Sprint 4 sesi yang ditugaskan', 403, () => request(documentUrl('session_status_logs', sessionStatusLogB), authorized(asprakA)));
  await expectAccess('asprak tidak dapat membebaskan denda di luar persetujuan izin', 403, () => request(documentUrl('fines', fineA) + '?updateMask.fieldPaths=status', authorized(asprakA, 'PATCH', { fields: { status: { stringValue: 'waived' } } })));
  await expectAccess('asprak tidak dapat membebaskan denda sesi lain', 403, () => request(documentUrl('fines', fineB) + '?updateMask.fieldPaths=status', authorized(asprakA, 'PATCH', { fields: { status: { stringValue: 'waived' } } })));

  const leaveApprovalCommit = {
    writes: [
      {
        update: {
          name: documentUrl('leave_requests', leaveA).replace('http://127.0.0.1:8080/v1/', ''),
          fields: toFields({ status: 'APPROVED', reviewedBy: asprakA.uid, reviewedByName: 'Test Asprak', reviewedAt: new Date().toISOString(), reviewNote: 'Izin diverifikasi' }),
        },
        updateMask: { fieldPaths: ['status', 'reviewedBy', 'reviewedByName', 'reviewedAt', 'reviewNote'] },
      },
      {
        update: {
          name: documentUrl('attendances', fineA).replace('http://127.0.0.1:8080/v1/', ''),
          fields: toFields({
            id: fineA, sessionId: sessionA, labId: labA, studentId: praktikanA.uid,
            status: 'EXCUSED', checkedInAt: new Date().toISOString(), isLate: true,
            lateMinutes: 5, latitude: -7.0, longitude: 110.0, distanceMeters: 5,
            method: 'LOCATION', leaveRequestId: leaveA,
          }),
        },
        updateMask: { fieldPaths: ['status', 'leaveRequestId'] },
      },
      {
        update: {
          name: documentUrl('fines', fineA).replace('http://127.0.0.1:8080/v1/', ''),
          fields: toFields({ status: 'waived' }),
        },
        updateMask: { fieldPaths: ['status'] },
      },
    ],
  };
  await expectAccess('approval izin tanpa presensi ditolak', 403, () => request(`${FIRESTORE}:commit`, authorized(asprakA, 'POST', { writes: leaveApprovalCommit.writes.slice(0, 1) })));
  await expectAccess('approval izin tanpa pembebasan denda unpaid ditolak', 403, () => request(`${FIRESTORE}:commit`, authorized(asprakA, 'POST', { writes: leaveApprovalCommit.writes.slice(0, 2) })));
  const finePath = documentUrl('fines', fineA) + '?updateMask.fieldPaths=status';
  const emulatorFineStatus = status => request(finePath, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: toFields({ status }) }),
  });
  assert.equal((await emulatorFineStatus('pending')).status, 200);
  await expectAccess('Pembayaran pending menahan approval dan waiver', 403,
    () => request(`${FIRESTORE}:commit`, authorized(asprakA, 'POST', leaveApprovalCommit)));
  assert.equal((await emulatorFineStatus('paid')).status, 200);
  await expectAccess('Denda paid tidak boleh di-waive', 403,
    () => request(`${FIRESTORE}:commit`, authorized(asprakA, 'POST', leaveApprovalCommit)));
  assert.equal((await emulatorFineStatus('unpaid')).status, 200);
  const beforeReview = await request(documentUrl('attendances', fineA), authorized(asprakA));
  await expectAccess('Approval atomik memakai reviewNote, EXCUSED dan waiver', 200, () => request(`${FIRESTORE}:commit`, authorized(asprakA, 'POST', leaveApprovalCommit)));
  await expectAccess('Approval mempertahankan check-in dan presensi legacy', 200, async () => {
    const after = await request(documentUrl('attendances', fineA), authorized(asprakA));
    assert.deepEqual(after.body.fields.checkedInAt, beforeReview.body.fields.checkedInAt);
    assert.deepEqual(after.body.fields.lateMinutes, beforeReview.body.fields.lateMinutes);
    return request(documentUrl('attendance', legacyAttendanceA), authorized(asprakA));
  });
  await expectAccess('presensi canonical tidak dapat dihapus oleh asprak', 403, () => request(documentUrl('attendances', fineA), authorized(asprakA, 'DELETE')));

  const deviceA = documentUrl('push_devices', praktikanA.uid);
  const pushToken = { fields: toFields({ token: 'ExpoPushToken[test_token]' }) };
  createdDocuments.push(['push_devices', praktikanA.uid]);
  await expectAccess('praktikan dapat mendaftarkan token sendiri', 200, () => request(deviceA, authorized(praktikanA, 'PATCH', pushToken)));
  await expectAccess('token perangkat tidak bocor ke asprak', 403, () => request(deviceA, authorized(asprakA)));
  await expectAccess('praktikan tidak dapat menulis token akun lain', 403, () => request(deviceA, authorized(praktikanB, 'PATCH', pushToken)));
  await expectAccess('praktikan tidak dapat menyisipkan pekerjaan push', 403, () => request(documentUrl('push_jobs', fineA), authorized(praktikanA, 'PATCH', { fields: toFields({ userId: praktikanA.uid }) })));

  await expectAccess('aslab dapat membaca denda laboratorium miliknya', 200, () => request(documentUrl('fines', fineA), authorized(aslabA)));
  await expectAccess('aslab dapat membaca denda laboratorium lain', 200, () => request(documentUrl('fines', fineB), authorized(aslabA)));
  await expectAccess('aslab dapat membaca riwayat pembayaran lab miliknya', 200, () => request(documentUrl('payments', paymentA), authorized(aslabA)));
  await expectAccess('aslab dapat membaca riwayat pembayaran lab lain', 200, () => request(documentUrl('payments', paymentB), authorized(aslabA)));
  await expectAccess('aslab dapat membaca presensi lab lain', 200, () => request(documentUrl('attendances', fineB), authorized(aslabA)));
  await expectAccess('aslab dapat membaca presensi lab miliknya', 200, () => request(documentUrl('attendances', fineA), authorized(aslabA)));
  await expectAccess('aslab dapat membaca izin lab lain', 200, () => request(documentUrl('leave_requests', leaveB), authorized(aslabA)));
  await expectAccess('aslab dapat membaca log sesi lab lain', 200, () => request(documentUrl('status_logs', statusLogB), authorized(aslabA)));
  await expectAccess('aslab tidak dapat membuat pembayaran langsung', 403, () => request(`${FIRESTORE}/payments?documentId=rules-aslab-forged-${aslabA.uid}`, authorized(aslabA, 'POST', { fields: toFields({ id: 'forged', fineId: fineA, studentId: praktikanA.uid, orderId: 'forged', amount: 1, status: 'success' }) })));

  console.log(`Firestore Rules Emulator: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`Rules Emulator setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(cleanup);
