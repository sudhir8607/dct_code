import { Router } from 'express';
import { getWorkflowTimeline, postWorkflowAction } from './workflow.controller';

const router = Router();
router.post('/action', postWorkflowAction);
router.get('/:object_type/:object_id', getWorkflowTimeline);

export default router;
