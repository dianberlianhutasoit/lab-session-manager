import { Router } from 'express';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { handleCheckIn } from './attendance-controller.js';
import { submitLeaveRequest } from './leave-controller.js';

export const attendanceRouter = Router();
attendanceRouter.post('/check-in', requireFirebaseUser, handleCheckIn);
attendanceRouter.post('/leave-requests', requireFirebaseUser, submitLeaveRequest);
