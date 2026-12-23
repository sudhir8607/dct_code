import { InventoryComponent } from './features/inventory/inventory.component';
import { RepairComponent } from './features/repair/repair.component';
import { ExpensesComponent } from './features/expenses/expenses.component';
import { VendorClaimsComponent } from './features/vendor-claims/vendor-claims.component';
import { MessageTemplatesComponent } from './features/message-templates/message-templates.component';
import { ReportsComponent } from './features/reports/reports.component';
import { SapLinkComponent } from './features/sap-link/sap-link.component';
import { GoLiveComponent } from './features/go-live/go-live.component';
import { PmComponent } from './features/pm/pm.component';
import { PaidRepairComponent } from './features/paid-repair/paid-repair.component';
import { CaseClosureComponent } from './features/case-closure/case-closure.component';
import { ApprovalsComponent } from './features/approvals/approvals.component';
import { FieldServiceComponent } from './features/field-service/field-service.component';
import { CaseRegistrationComponent } from './features/case-registration/case-registration.component';
import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/auth/auth.guard';
import { LoginComponent } from './features/login/login.component';
import { ChangePasswordComponent } from './features/change-password/change-password.component';
import { AccountsWorkspaceComponent } from './features/accounts/accounts-workspace.component';
import { AssetsWorkspaceComponent } from './features/assets/assets-workspace.component';
import { CirclesWorkspaceComponent } from './features/circles/circles-workspace.component';
import { ContactsWorkspaceComponent } from './features/contacts/contacts-workspace.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { EngineerRatingWorkspaceComponent } from './features/engineer-rating/engineer-rating-workspace.component';
import { InvoiceWorkspaceComponent } from './features/invoice/invoice-workspace.component';
import { LegalEntityWorkspaceComponent } from './features/legal-entity/legal-entity-workspace.component';
import { PreRegistrationCaseWorkspaceComponent } from './features/pre-registration-case/pre-registration-case-workspace.component';
import { ProductHelpGuideWorkspaceComponent } from './features/product-help-guide/product-help-guide-workspace.component';
import { ProductsWorkspaceComponent } from './features/products/products-workspace.component';
import { QuoteTemplatesWorkspaceComponent } from './features/quote-templates/quote-templates-workspace.component';
import { RepairDctWorkspaceComponent } from './features/repair-dct/repair-dct-workspace.component';
import { ReportsWorkspaceComponent } from './features/reports/reports-workspace.component';
import { ServiceResourcesWorkspaceComponent } from './features/service-resources/service-resources-workspace.component';
import { SitesWorkspaceComponent } from './features/sites/sites-workspace.component';
import { SsaWorkspaceComponent } from './features/ssa/ssa-workspace.component';
import { UsersWorkspaceComponent } from './features/users/users-workspace.component';
import { UserProfileWorkspaceComponent } from './features/user-profile/user-profile-workspace.component';
import { RoleManagementWorkspaceComponent } from './features/role-management/role-management-workspace.component';
import { WccWorkspaceComponent } from './features/wcc/wcc-workspace.component';
import { ZoneWorkspaceComponent } from './features/zone/zone-workspace.component';
import { QueryBrowserWorkspaceComponent } from './features/query-browser/query-browser-workspace.component';
import { CasesWorkspaceComponent } from './features/cases/cases-workspace.component';
import { OpportunitiesWorkspaceComponent } from './features/opportunities/opportunities-workspace.component';
import { QuotesWorkspaceComponent } from './features/quotes/quotes-workspace.component';
import { ServiceAppointmentsWorkspaceComponent } from './features/service-appointments/service-appointments-workspace.component';
import { VendorServiceAppointmentsWorkspaceComponent } from './features/vendor-service-appointments/vendor-service-appointments-workspace.component';
import { CustomerInventoryWorkspaceComponent } from './features/customer-inventory/customer-inventory-workspace.component';
import { InventoryMgmtPlanningWorkspaceComponent } from './features/inventory-mgmt-planning/inventory-mgmt-planning-workspace.component';
import { MslRequestWorkspaceComponent } from './features/msl-request/msl-request-workspace.component';
import { ManageInventoriesWorkspaceComponent } from './features/manage-inventories/manage-inventories-workspace.component';
import { MyInventoryWorkspaceComponent } from './features/my-inventory/my-inventory-workspace.component';
import { PartcodeChangeRequestWorkspaceComponent } from './features/partcode-change-request/partcode-change-request-workspace.component';
import { ProductRequestWorkspaceComponent } from './features/product-request/product-request-workspace.component';
import { ProductReturnWorkspaceComponent } from './features/product-return/product-return-workspace.component';
import { ProductTransferWorkspaceComponent } from './features/product-transfer/product-transfer-workspace.component';
import { RepairEngineerWorkspaceComponent } from './features/repair-engineer/repair-engineer-workspace.component';
import { ServiceOrderWorkspaceComponent } from './features/service-order/service-order-workspace.component';
import { ServiceOrderReturnWorkspaceComponent } from './features/service-order-return/service-order-return-workspace.component';
import { WarehouseWorkspaceComponent } from './features/warehouse/warehouse-workspace.component';
import { CrudWorkspaceComponent } from './shared/components/crud-workspace/crud-workspace.component';

export const routes: Routes = [
  { path: 'login', component: LoginComponent, canActivate: [loginGuard] },
  { path: 'change-password', component: ChangePasswordComponent, canActivate: [authGuard] },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', component: DashboardComponent, canActivate: [authGuard] },
  { path: 'm/accounts', component: AccountsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/assets', component: AssetsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/circles', component: CirclesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/contacts', component: ContactsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/repair_dct', component: RepairDctWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/engineer_rating', component: EngineerRatingWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/expense_management', component: ExpensesComponent, canActivate: [authGuard] },
  { path: 'm/invoice', component: InvoiceWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/legal_entities', component: LegalEntityWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/inventory', component: InventoryComponent, canActivate: [authGuard] },
  { path: 'm/repair', component: RepairComponent, canActivate: [authGuard] },
  { path: 'm/vendor_claims', component: VendorClaimsComponent, canActivate: [authGuard] },
  { path: 'm/message_templates', component: MessageTemplatesComponent, canActivate: [authGuard] },
  { path: 'm/reports', component: ReportsComponent, canActivate: [authGuard] },
  { path: 'm/sap_link', component: SapLinkComponent, canActivate: [authGuard] },
  { path: 'm/go_live', component: GoLiveComponent, canActivate: [authGuard] },
  { path: 'm/pm', component: PmComponent, canActivate: [authGuard] },
  { path: 'm/paid_repair', component: PaidRepairComponent, canActivate: [authGuard] },
  { path: 'm/case_closure', component: CaseClosureComponent, canActivate: [authGuard] },
  { path: 'm/approvals', component: ApprovalsComponent, canActivate: [authGuard] },
  { path: 'm/field_service', component: FieldServiceComponent, canActivate: [authGuard] },
  { path: 'm/case_registration', component: CaseRegistrationComponent, canActivate: [authGuard] },
  { path: 'm/pre_registration_cases', component: PreRegistrationCaseWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/product_help_guide', component: ProductHelpGuideWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/products', component: ProductsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/quote_templates', component: QuoteTemplatesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/reports', component: ReportsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/ssa', component: SsaWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/service_resources', component: ServiceResourcesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/sites', component: SitesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/users', component: UsersWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/user_profiles', component: UserProfileWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/roles', component: RoleManagementWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/wcc', component: WccWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/zone', component: ZoneWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/query_browser', component: QueryBrowserWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/cases', component: CasesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/opportunities', component: OpportunitiesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/quotes', component: QuotesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/service_appointments', component: ServiceAppointmentsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/vendor_service_appointments', component: VendorServiceAppointmentsWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/customer_inventory', component: CustomerInventoryWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/inventory_mgmt_planning', component: InventoryMgmtPlanningWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/msl_request', component: MslRequestWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/manage_inventories', component: ManageInventoriesWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/my_inventory', component: MyInventoryWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/partcode_change_request', component: PartcodeChangeRequestWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/product_request', component: ProductRequestWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/product_return', component: ProductReturnWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/product_transfer', component: ProductTransferWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/repair_engineer', component: RepairEngineerWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/service_order', component: ServiceOrderWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/service_order_return', component: ServiceOrderReturnWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/warehouse', component: WarehouseWorkspaceComponent, canActivate: [authGuard] },
  { path: 'm/:entity', component: CrudWorkspaceComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'dashboard' },
];
