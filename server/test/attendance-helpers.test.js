import assert from 'node:assert/strict';
import {
  calculateLateness,
  distanceInMeters,
  isInsideGeofence,
  sessionWindow,
  validateCoordinates,
} from '../dist/attendance/attendance-helpers.js';

assert.equal(validateCoordinates({ latitude: -6.2, longitude: 106.8 }), true);
assert.equal(validateCoordinates({ latitude: 91, longitude: 106.8 }), false);
assert.equal(validateCoordinates({ latitude: Number.NaN, longitude: 106.8 }), false);

const lab = { latitude: -6.2, longitude: 106.8 };
const window = { startAt: '2026-12-04T02:00:00.000Z', endAt: '2026-12-04T04:00:00.000Z' };
assert.equal(sessionWindow(window, Date.parse(window.startAt) - 1), 'early');
assert.equal(sessionWindow(window, Date.parse(window.startAt)), 'active');
assert.equal(sessionWindow(window, Date.parse(window.endAt) - 1), 'active');
assert.equal(sessionWindow(window, Date.parse(window.endAt)), 'expired');
assert.equal(distanceInMeters(lab, lab), 0);
assert.equal(isInsideGeofence(lab, lab, 30), true);
assert.equal(isInsideGeofence({ latitude: -6.2, longitude: 106.802 }, lab, 30), false);
assert.equal(isInsideGeofence(lab, lab, 0), false);

assert.deepEqual(
  calculateLateness('2026-11-30T08:00:00.000Z', '2026-11-30T08:15:00.000Z', 15),
  { isLate: false, lateMinutes: 0 },
);
assert.deepEqual(
  calculateLateness('2026-11-30T08:00:00.000Z', '2026-11-30T08:15:00.001Z', 15),
  { isLate: true, lateMinutes: 1 },
);

console.log('PASS: validasi koordinat, geofence, dan waktu presensi server');
