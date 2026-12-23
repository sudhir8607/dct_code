-- Phase 10: warranty status list (Customer Inventory IN format has Warranty Status)
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES ('WARRANTY_STATUS','Warranty status','Asset','Warranty rules (Phase 2)',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('WARRANTY_STATUS','UNDER','Under Warranty',1,1,1),
 ('WARRANTY_STATUS','OUT','Out of Warranty',2,1,1),
 ('WARRANTY_STATUS','UNKNOWN','Unknown',3,1,1);
