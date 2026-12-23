-- Record types the approval engine may work on (must match the engine's allow-list)
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES ('APPROVAL_OBJECT','Record type an approval works on','Approvals','Approval engine',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('APPROVAL_OBJECT','service_appointments','service_appointments',1,1,1),
 ('APPROVAL_OBJECT','expenses','expenses',2,1,1),
 ('APPROVAL_OBJECT','vendor_invoices','vendor_invoices',3,1,1),
 ('APPROVAL_OBJECT','quotes','quotes',4,1,1),
 ('APPROVAL_OBJECT','wcc_headers','wcc_headers',5,1,1);
