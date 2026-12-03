import { getAuth } from 'firebase/auth';

import { app, db } from '@/config/firebase';

export const firebaseAuth = app ? getAuth(app) : null;
export const firestore = db;
