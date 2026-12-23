export interface ModuleConfig {
  /** Extra columns that search looks in but that cannot be written (e.g. the case number) */
  searchFields?: string[];
  key: string;
  table: string;
  label: string;
  fields: string[];
  serialPrefix?: string;
  serialField?: string;
  /** Column that gets the id of the user who created the record (not writable from the screen) */
  ownerField?: string;
  /** Other columns that get the same generated number (e.g. expense_number = claim_number) */
  serialCopyTo?: string[];
  requiredFields?: string[];
  requiredError?: string;
}

export interface RowScope {
  sql: string;
  args: unknown[];
}

export interface ListOptions {
  q?: string;
  /** Extra limit on which rows the user may see (e.g. only own cases) */
  scope?: RowScope;
  page?: number;
  limit?: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T = unknown> {
  data: T[];
  pagination: PaginationMeta;
}
