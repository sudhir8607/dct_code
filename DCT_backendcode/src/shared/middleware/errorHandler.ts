import { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly detail?: string
  ) {
    super(message);
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Unknown module or route' });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json(
      err.detail ? { error: err.message, detail: err.detail } : { error: err.message }
    );
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error', detail: String(err) });
}
