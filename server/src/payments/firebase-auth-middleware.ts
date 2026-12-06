import type { NextFunction, Request, Response } from 'express';
import { getAuth } from 'firebase-admin/auth';

// Wajibkan login Firebase
export async function requireFirebaseUser(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const authorization = req.header('authorization');
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Token autentikasi wajib disertakan.' });
    return;
  }

  try {
    const decodedToken = await getAuth().verifyIdToken(match[1]);
    res.locals.authenticatedUserId = decodedToken.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Token autentikasi tidak valid atau kedaluwarsa.' });
  }
}
