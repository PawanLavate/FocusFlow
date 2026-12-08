import type { NextFunction, Request, Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export function requireAuth(request: Request, response: Response, next: NextFunction) {
  const authorization = request.header("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) {
    response.status(401).json({ error: "Sign in to continue." });
    return;
  }

  try {
    const payload = jwt.verify(token, secret) as JwtPayload;
    if (typeof payload.sub !== "string") throw new Error("Token subject is missing.");
    request.userId = payload.sub;
    next();
  } catch {
    response.status(401).json({ error: "Your session is invalid or expired. Sign in again." });
  }
}
