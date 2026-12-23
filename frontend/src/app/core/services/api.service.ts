import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { PaginatedResponse } from '../models/module.model';

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private readonly http: HttpClient) {}

  getDashboardStats(): Observable<Record<string, number>> {
    return this.http.get<Record<string, number>>('/api/dashboard');
  }

  getAssetLookups(): Observable<{ products: any[]; accounts: any[]; sites: any[] }> {
    return this.http.get<{ products: any[]; accounts: any[]; sites: any[] }>('/api/assets/lookups');
  }

  getCircleLookups(): Observable<{ zones: any[]; legalEntities: any[]; managers: any[] }> {
    return this.http.get<{ zones: any[]; legalEntities: any[]; managers: any[] }>('/api/circles/lookups');
  }

  getContactLookups(): Observable<{ accounts: any[]; grades: any[]; legalEntities: any[] }> {
    return this.http.get<{ accounts: any[]; grades: any[]; legalEntities: any[] }>('/api/contacts/lookups');
  }

  list(entity: string, query?: string, page = 1, limit = 20): Observable<PaginatedResponse> {
    let params = new HttpParams()
      .set('page', String(page))
      .set('limit', String(limit));
    if (query?.trim()) {
      params = params.set('q', query.trim());
    }
    return this.http.get<PaginatedResponse>(`/api/${entity}`, { params });
  }

  create(entity: string, payload: Record<string, unknown>): Observable<any> {
    return this.http.post(`/api/${entity}`, payload);
  }

  // Phase 1 – access management (admin only)
  getProfilePermissions(profileId: number): Observable<any> {
    return this.http.get(`/api/access/profiles/${profileId}/permissions`);
  }

  saveProfilePermissions(profileId: number, body: { objects: any[]; navigation: any[] }): Observable<any> {
    return this.http.put(`/api/access/profiles/${profileId}/permissions`, body);
  }

  resetUserPassword(userId: number, password: string): Observable<any> {
    return this.http.post(`/api/access/users/${userId}/reset-password`, { password });
  }

  setUserLocked(userId: number, locked: boolean): Observable<any> {
    return this.http.post(`/api/access/users/${userId}/lock`, { locked });
  }

  update(entity: string, id: number, payload: Record<string, unknown>): Observable<any> {
    return this.http.patch(`/api/${entity}/${id}`, payload);
  }
}
