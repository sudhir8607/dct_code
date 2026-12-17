import { NextFunction, Request, Response } from 'express';
import { getDashboardCounts } from './dashboard.service';

export async function getDashboard(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const stats = await getDashboardCounts();
    res.json(stats);
  } catch (err) {
    next(err);
  }
}
