import { Router } from 'express';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { handleCheckIn } from './attendance-controller.js';

export const attendanceRouter = Router();
attendanceRouter.post('/check-in', requireFirebaseUser, handleCheckIn);
