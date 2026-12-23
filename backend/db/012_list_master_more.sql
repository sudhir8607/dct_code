-- Two more lists that were typed into screen layouts
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('REPAIR_ITEM_STATUS','Repair item status','Repair','Existing screens',0),
 ('PARTCODE_CHANGE_STATUS','Part code change request status','Inventory','Existing screens',0);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active) VALUES
 ('REPAIR_ITEM_STATUS','UNDER_REPAIR','Under Repair',1,1),
 ('REPAIR_ITEM_STATUS','REPAIRED_AND_READY_FOR_DISPATCHED','Repaired and Ready for Dispatched',2,1),
 ('REPAIR_ITEM_STATUS','REPAIRED_AND_DISPATCHED','Repaired and Dispatched',3,1),
 ('REPAIR_ITEM_STATUS','BR_AND_READY_FOR_DISPATCHED','BR and Ready for Dispatched',4,1),
 ('REPAIR_ITEM_STATUS','BR_AND_DISPATCHED','BR and Dispatched',5,1),
 ('PARTCODE_CHANGE_STATUS','PENDING','Pending',1,1),
 ('PARTCODE_CHANGE_STATUS','APPROVED','Approved',2,1);
