import 'express';

export interface AuthUser {
  id: string;
  email: string;
  isAdmin: boolean;
  verified: boolean;
  /** Present when the request authenticated with a session access token (not an API token). */
  sessionId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}
