export interface ModuleConfig {
  key: string;
  table: string;
  label: string;
  fields: string[];
  serialPrefix?: string;
  serialField?: string;
  requiredFields?: string[];
  requiredError?: string;
}

export interface ListOptions {
  q?: string;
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
