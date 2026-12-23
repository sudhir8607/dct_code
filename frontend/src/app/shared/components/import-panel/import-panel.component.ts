import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, Input, OnChanges } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

interface ImportResult {
  rows: number;
  valid: number;
  saved: number;
  errors: { row: number; message: string }[];
  ignoredColumns: string[];
}

/** Phase 2 step 2.13 – Excel upload for master screens (check first, then save all or nothing). */
@Component({
  selector: 'engage-import-panel',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './import-panel.component.html',
  styleUrl: './import-panel.component.css',
})
export class ImportPanelComponent implements OnChanges {
  @Input() moduleKey = '';
  @Input() moduleLabel = '';

  open = false;
  file: File | null = null;
  busy = false;
  result: ImportResult | null = null;
  error = '';
  done = '';

  constructor(private readonly cdr: ChangeDetectorRef, private readonly http: HttpClient, private readonly router: Router) {}

  ngOnChanges(): void {
    this.reset();
    this.open = false;
  }

  reset(): void {
    this.file = null;
    this.result = null;
    this.error = '';
    this.done = '';
  }

  async downloadTemplate(): Promise<void> {
    this.error = '';
    try {
      const blob = await firstValueFrom(this.http.get(`/api/import/${this.moduleKey}/template`, { responseType: 'blob' }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${this.moduleKey}_template.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      this.error = 'Could not download the template';
      this.cdr.detectChanges();
    }
  }

  pick(ev: Event): void {
    this.reset();
    const input = ev.target as HTMLInputElement;
    this.file = input.files?.[0] ?? null;
    if (this.file) this.send('check');
  }

  async send(mode: 'check' | 'save'): Promise<void> {
    if (!this.file) return;
    this.busy = true;
    this.error = '';
    try {
      const body = await this.file.arrayBuffer();
      const url = `/api/import/${this.moduleKey}?mode=${mode}&filename=${encodeURIComponent(this.file.name)}`;
      this.result = await firstValueFrom(
        this.http.post<ImportResult>(url, body, { headers: { 'Content-Type': 'application/octet-stream' } })
      );
      if (mode === 'save' && this.result.saved) {
        this.done = `${this.result.saved} record(s) saved.`;
        this.file = null;
        // Reload the screen so the new records show
        const current = this.router.url;
        await this.router.navigateByUrl('/dashboard', { skipLocationChange: true });
        await this.router.navigateByUrl(current);
      }
    } catch (err: any) {
      if (err?.error?.errors) this.result = err.error;
      else this.error = err?.error?.error || 'Upload failed';
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
