import { NextFunction, Request, Response } from 'express';
import { actorOf } from '../../shared/auth/auth.middleware';
import { getWorkflowHistory, recordWorkflowAction } from './workflow.service';

export async function postWorkflowAction(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await recordWorkflowAction({ ...(req.body || {}), actor: actorOf(req) });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function getWorkflowTimeline(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rows = await getWorkflowHistory(
      String(req.params.object_type),
      String(req.params.object_id)
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}
