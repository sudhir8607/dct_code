export interface FieldDef {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: string[];
}

export interface ModuleDef {
  key: string;
  label: string;
  fields: FieldDef[];
}

export interface StatCard {
  key: string;
  label: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T = any> {
  data: T[];
  pagination: PaginationMeta;
}
