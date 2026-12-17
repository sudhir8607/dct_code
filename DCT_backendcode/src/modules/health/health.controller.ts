import { Request, Response } from 'express';
import { checkHealth } from './health.service';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  try {
    const status = await checkHealth();
    res.json(status);
  } catch (err) {
    res.status(503).json({ status: 'degraded', detail: String(err) });
  }
}
