import { masterDb } from '../../config/db';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';

export interface WorkflowActionInput {
  object_type?: string;
  object_id?: string | number;
  stage_code?: string;
  action?: string;
  assigned_to?: string | number | null;
  remarks?: string | null;
  actor?: string;
}

export async function recordWorkflowAction(input: WorkflowActionInput) {
  const { object_type, object_id, stage_code, action, assigned_to, remarks, actor } = input;
  if (!object_type || !object_id || !stage_code || !action) {
    throw new AppError(400, 'object_type, object_id, stage_code and action are required');
  }

  try {
    const [result]: any = await masterDb.query(
      'INSERT INTO approval_history(object_type,object_id,stage_code,assigned_to,assigned_at,action,acted_at,remarks) VALUES(?,?,?,?,NOW(),?,NOW(),?)',
      [object_type, object_id, stage_code, assigned_to || null, action, remarks || null]
    );
    await recordAudit('WORKFLOW_ACTION', object_type, object_id, String(actor || 'manual-user'), null, {
      stage_code,
      action,
      remarks,
    });
    return { id: result.insertId, status: 'recorded' };
  } catch (err) {
    throw new AppError(400, String(err));
  }
}

export async function getWorkflowHistory(objectType: string, objectId: string) {
  const [rows] = await masterDb.query(
    'SELECT * FROM approval_history WHERE object_type=? AND object_id=? ORDER BY assigned_at,id',
    [objectType, objectId]
  );
  return rows;
}
