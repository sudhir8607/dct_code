-- Phase 3: lists on the Case Registration screen come from Reference Values (master), not code
-- Stage names used by the case rules
UPDATE reference_values SET display_value='Pending SCH Confirmation' WHERE domain_code='CASE_STAGE' AND value_code='PENDING_SCH_CONFIRMATION';
UPDATE reference_values SET display_value='Pending Quotation' WHERE domain_code='CASE_STAGE' AND value_code='PENDING_QUOTATION';
-- What the call is about (FAULT = complaint: becomes CM or Paid Repair by warranty)
INSERT IGNORE INTO reference_values (domain_code, value_code, display_value, sequence_no, is_active) VALUES
 ('CALL_TYPE','FAULT','Fault / complaint (CM or Paid Repair)',1,1),
 ('CALL_TYPE','INSTALLATION','Installation & Commissioning',2,1),
 ('CALL_TYPE','AUDIT_AT','Audit / Acceptance Testing (AT)',3,1),
 ('CALL_TYPE','PM','Preventive Maintenance',4,1),
 ('CALL_TYPE','FAULT_DURING_PM','Fault During PM',5,1),
 ('CALL_TYPE','JOB_WARRANTY','Job Warranty',6,1),
 ('CALL_TYPE','SYSTEM_UPGRADE','System Upgrade',7,1),
-- Call Center Checklist V1 choices
 ('CHK_SMR_TYPE','25A_WR','25A Wide Range',1,1),
 ('CHK_SMR_TYPE','25A_4G','25A - 4G',2,1),
 ('CHK_SMR_TYPE','50A','50A',3,1),
 ('CHK_SMR_TYPE','100A','100A',4,1),
 ('CHK_SMR_TYPE','200A','200A',5,1),
 ('CHK_SYSTEM_TYPE','INDOOR','Indoor',1,1),
 ('CHK_SYSTEM_TYPE','OUTDOOR','Outdoor',2,1),
 ('CHK_OK_NOTOK','OK','OK',1,1),
 ('CHK_OK_NOTOK','NOT_OK','NOT OK',2,1),
 ('CHK_YES_NO','Y','Y',1,1),
 ('CHK_YES_NO','N','N',2,1),
 ('CHK_YES_NO_NA','Y','Y',1,1),
 ('CHK_YES_NO_NA','N','N',2,1),
 ('CHK_YES_NO_NA','NA','NA',3,1),
 ('CHK_CONDITION','GOOD','Good',1,1),
 ('CHK_CONDITION','POOR','Poor',2,1);
