import { Router } from 'express';

import {
  handleChargePayment,
  handleMidtransNotification,
} from './payment-controller.js';
import { requireFirebaseUser } from './firebase-auth-middleware.js';

export const paymentRouter = Router();

paymentRouter.post('/charge', requireFirebaseUser, handleChargePayment);
paymentRouter.post('/notification', handleMidtransNotification);
