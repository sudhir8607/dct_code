import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface LovItem {
  code: string;
  label: string;
  parent: string | null;
}

/**
 * List master on the screen side. Loaded once after login (and again with refresh()).
 * Every dropdown reads its values from here, so lists are changed in the master, not in code.
 */
@Injectable({ providedIn: 'root' })
export class LovService {
  private lists: Record<string, LovItem[]> = {};
  private labelCache: Record<string, string[]> = {};
  private loading: Promise<void> | null = null;
  private loaded = false;

  constructor(private readonly http: HttpClient) {}

  ensureLoaded(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    return this.refresh();
  }

  refresh(): Promise<void> {
    if (!this.loading) {
      this.loading = firstValueFrom(this.http.get<Record<string, LovItem[]>>('/api/lov'))
        .then((l) => {
          this.lists = l || {};
          this.labelCache = {};
          this.loaded = true;
        })
        .catch(() => undefined)
        .finally(() => (this.loading = null));
    }
    return this.loading;
  }

  clear(): void {
    this.lists = {};
    this.labelCache = {};
    this.loaded = false;
  }

  /** Values of a list (code, label, parent) */
  items(list: string): LovItem[] {
    return this.lists[list] || [];
  }

  /** Display values of a list; the same array each time so screens stay stable */
  labels(list: string): string[] {
    return (this.labelCache[list] ||= this.items(list).map((i) => i.label));
  }

  /** Values whose parent is the given code, e.g. the stages of a case status */
  children(list: string, parentCode: string): LovItem[] {
    return this.items(list).filter((i) => i.parent === parentCode);
  }

  label(list: string, code: string): string {
    return this.items(list).find((i) => i.code === code)?.label || code;
  }
}
