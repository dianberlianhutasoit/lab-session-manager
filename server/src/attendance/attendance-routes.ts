import { raw, Router } from 'express';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { handleCheckIn } from './attendance-controller.js';
import { submitLeaveRequest } from './leave-controller.js';
import { downloadLeaveAttachment, MAX_LEAVE_ATTACHMENT_BYTES } from './leave-attachment.js';

export const attendanceRouter = Router();
attendanceRouter.post('/check-in', requireFirebaseUser, handleCheckIn);
attendanceRouter.post('/leave-requests', requireFirebaseUser,
  raw({ type: 'multipart/form-data', limit: MAX_LEAVE_ATTACHMENT_BYTES + 16384, inflate: false }),
  submitLeaveRequest);
attendanceRouter.get('/leave-requests/:requestId/attachment', requireFirebaseUser, downloadLeaveAttachment);
