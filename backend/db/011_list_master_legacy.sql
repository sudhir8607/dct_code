-- Lists that were already in the original database: register their headers
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('APPOINTMENT_STATUS','Appointment status (old list)','Service','Original database',0),
 ('INVENTORY_TXN','Inventory transaction (old list)','Inventory','Original database',0);
