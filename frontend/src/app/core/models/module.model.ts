export interface FieldDef {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: string[];
  /** List master code: the dropdown values come from Reference Values (e.g. 'CASE_STATUS') */
  lov?: string;
  /** Save the list value's code (e.g. an id) instead of its display name */
  lovValue?: 'code';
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
