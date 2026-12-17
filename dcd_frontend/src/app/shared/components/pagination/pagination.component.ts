import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PaginationMeta } from '../../../core/models/module.model';

@Component({
  selector: 'engage-pagination',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './pagination.component.html',
  styleUrl: './pagination.component.css',
})
export class PaginationComponent {
  @Input() pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  @Output() pageChange = new EventEmitter<number>();
  @Output() limitChange = new EventEmitter<number>();

  pageSizes = [10, 20, 50, 100];

  get startItem(): number {
    if (this.pagination.total === 0) return 0;
    return (this.pagination.page - 1) * this.pagination.limit + 1;
  }

  get endItem(): number {
    return Math.min(this.pagination.page * this.pagination.limit, this.pagination.total);
  }

  goTo(page: number): void {
    if (page < 1 || page > this.pagination.totalPages || page === this.pagination.page) return;
    this.pageChange.emit(page);
  }

  onLimitChange(value: string): void {
    this.limitChange.emit(Number(value));
  }
}
