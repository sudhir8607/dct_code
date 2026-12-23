import { CrudService } from '../../shared/crud/crud.service';
import { ListOptions, PaginatedResult } from '../../shared/crud/crud.types';

const HIDDEN = ['password_hash'];

function clean<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row };
  for (const k of HIDDEN) delete out[k];
  return out;
}

/**
 * Users: never sends password hashes to the screen.
 * Passwords are set only through /api/access/users/:id/reset-password or /api/auth/change-password.
 */
export class UsersService extends CrudService {
  override async list(options: ListOptions = {}): Promise<PaginatedResult> {
    const res = await super.list(options);
    return { ...res, data: (res.data as Record<string, unknown>[]).map(clean) };
  }

  override async getById(id: number) {
    return clean(await super.getById(id));
  }

  override async create(payload: Record<string, unknown>, actor: string) {
    const res = await super.create(payload, actor);
    return { ...res, record: clean(res.record) };
  }

  override async update(id: number, payload: Record<string, unknown>, actor: string) {
    return clean(await super.update(id, payload, actor));
  }
}
