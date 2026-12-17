import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { StatCard } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'engage-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  stats: Record<string, number | undefined> = {};
  error = '';

  statCards: StatCard[] = [
    { key: 'cases', label: 'Cases' },
    { key: 'appointments', label: 'Service Appointments' },
    { key: 'workOrders', label: 'Work Orders' },
    { key: 'wcc', label: 'WCC Records' },
    { key: 'invoices', label: 'Vendor Invoices' },
    { key: 'expenses', label: 'Expense Claims' },
    { key: 'repairs', label: 'Repair Records' },
  ];

  constructor(private readonly api: ApiService) {}

  ngOnInit(): void {
    this.api.getDashboardStats().subscribe({
      next: (data) => (this.stats = data),
      error: () => (this.error = 'Dashboard API is not connected.'),
    });
  }
}
