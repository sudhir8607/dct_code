-- Phase 2: master data from the project documents
-- Sources: "LIST OF DCT Business Place.xlsx", "DCT-TA-DA ENTITLEMENT AS PER POLICY.xlsx",
--          "NEW CRM GL CODE.xlsx", "MasterDataModuleFields- Updated.xlsx"
-- Only adds rows that are missing. Never changes or deletes existing rows.

-- ---------- Zones, circles and SAP business places ----------
ALTER TABLE circles ADD COLUMN IF NOT EXISTS bp_code VARCHAR(20) NULL;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS sap_circle_name VARCHAR(100) NULL;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS location_name VARCHAR(100) NULL;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS is_active TINYINT(1) NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS business_places (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  zone_name VARCHAR(50) NOT NULL,
  bp_code VARCHAR(20) NOT NULL,
  sap_circle_name VARCHAR(100) NOT NULL,
  location_name VARCHAR(100) NOT NULL,
  UNIQUE KEY uq_bp (bp_code, sap_circle_name)
);

INSERT IGNORE INTO business_places (zone_name, bp_code, sap_circle_name, location_name) VALUES
 ('Zone 1','1000','SC-Solan','Solan'),
 ('Zone 1','1100','SC-New Delhi','New Delhi'),
 ('Zone 3','1200','SC-Bhopal','Bhopal'),
 ('Zone 2','1300','SC-Mumbai','Mumbai'),
 ('Zone 3','1800','SC-Bhubaneshwar','Bhubaneshwar'),
 ('Zone 1','1900','SC-Jalandhar','Jalandhar'),
 ('Zone 1','2000','SC-Jaipur','Jaipur'),
 ('Zone 2','2200','SC-Chennai','Chennai'),
 ('Zone 1','2400','SC-Lucknow','Lucknow'),
 ('Zone 1','2400','SC-Meerut','Meerut'),
 ('Zone 3','2500','SC-Kolkata','Kolkata'),
 ('Zone 2','3000','SC-Palakkad','Palakkad'),
 ('Zone 3','3400','SC-Ranchi','Ranchi'),
 ('Zone 2','3600','SC-Hyderabad','Hyderabad'),
 ('Zone 3','3800','SC-Guwahati','Guwahati'),
 ('Zone 3','3900','SC-Patna','Patna'),
 ('Zone 3','4100','SC-Ahmedabad','Ahmedabad'),
 ('Zone 1','4200','SC-Rohtak','Rohtak'),
 ('Zone 1','4200','SC-KARNAL','Karnal'),
 ('Zone 2','4300','SC-Bangalore','Bangalore'),
 ('Zone 1','4400','SC-Jammu','Jammu'),
 ('Zone 1','4400','SC-Srinagar','Srinagar');

-- Zones as named in the business place list (existing North/South/East/West are kept)
INSERT INTO zones (zone_name) SELECT 'Zone 1' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM zones WHERE zone_name='Zone 1');
INSERT INTO zones (zone_name) SELECT 'Zone 2' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM zones WHERE zone_name='Zone 2');
INSERT INTO zones (zone_name) SELECT 'Zone 3' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM zones WHERE zone_name='Zone 3');

-- One circle per business place, linked to its zone
INSERT INTO circles (circle_name, zone_id, country, bp_code, sap_circle_name, location_name, is_active)
SELECT bp.location_name, z.id, 'India', bp.bp_code, bp.sap_circle_name, bp.location_name, 1
  FROM business_places bp
  JOIN zones z ON z.zone_name = bp.zone_name
 WHERE NOT EXISTS (SELECT 1 FROM circles c WHERE c.sap_circle_name = bp.sap_circle_name);

-- ---------- TA / DA grades (policy w.e.f. 22.10.2012) ----------
ALTER TABLE grades ADD COLUMN IF NOT EXISTS description VARCHAR(255) NULL;
ALTER TABLE grades ADD COLUMN IF NOT EXISTS self_lodging_class_a DECIMAL(10,2) NULL;
ALTER TABLE grades ADD COLUMN IF NOT EXISTS self_lodging_class_b DECIMAL(10,2) NULL;
ALTER TABLE grades ADD COLUMN IF NOT EXISTS self_lodging_class_c DECIMAL(10,2) NULL;
ALTER TABLE grades ADD COLUMN IF NOT EXISTS at_actual TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE grades ADD COLUMN IF NOT EXISTS travel_entitlement TEXT NULL;

INSERT INTO grades (name, description, at_actual, travel_entitlement)
SELECT 'MD & CXO', 'MD and CXO', 1, 'Air: J/Y class (CXO Y class). Rail: 2nd AC / AC chair car executive. Road: up to 300 km own car @7.50/km or AC sedan.'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grades WHERE name='MD & CXO');

INSERT INTO grades (name, description, lodging_class_a, lodging_class_b, lodging_class_c, self_lodging_class_a, self_lodging_class_b, self_lodging_class_c, boarding_class_a, boarding_class_b, boarding_class_c, two_wheeler_per_km, four_wheeler_per_km, travel_entitlement)
SELECT 'M1-M2', 'President, Sr. VP, AVP, GM, DGM, Sr. Manager', 6000, 4000, 3000, 1800, 1200, 900, 1200, 1200, 750, 4.50, 7.50,
       'Air: Y class. Rail: 2nd AC / AC chair car. Road: up to 300 km own car @7.50/km or AC taxi.'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grades WHERE name='M1-M2');

INSERT INTO grades (name, description, lodging_class_a, lodging_class_b, lodging_class_c, self_lodging_class_a, self_lodging_class_b, self_lodging_class_c, boarding_class_a, boarding_class_b, boarding_class_c, two_wheeler_per_km, four_wheeler_per_km, travel_entitlement)
SELECT 'M3', 'Manager, Deputy Manager, Asst. Manager', 4000, 2500, 2000, 1200, 750, 600, 650, 650, 450, 4.50, 7.50,
       'Air: Y class (prior approval of CS head). Rail: 2nd AC / AC chair car. Road: up to 300 km own car @7.50/km or AC taxi.'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grades WHERE name='M3');

INSERT INTO grades (name, description, lodging_class_a, lodging_class_b, lodging_class_c, self_lodging_class_a, self_lodging_class_b, self_lodging_class_c, boarding_class_a, boarding_class_b, boarding_class_c, two_wheeler_per_km, four_wheeler_per_km, travel_entitlement)
SELECT 'M4', 'Officer, Sr. Officer, Executive, Sr. Executive, Engineer, Sr. Engineer', 1500, 1000, 750, 450, 300, 225, 400, 400, 350, 4.50, NULL,
       'Air: Y class (prior approval of CS head). Rail: sleeper / AC chair car; 3rd AC with RSH approval. Road: Volvo bus on approval; shared taxi (2-3 people) up to 300 km; auto, bus, own two-wheeler @4.50/km.'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grades WHERE name='M4');

INSERT INTO grades (name, description, lodging_class_a, lodging_class_b, lodging_class_c, self_lodging_class_a, self_lodging_class_b, self_lodging_class_c, boarding_class_a, boarding_class_b, boarding_class_c, two_wheeler_per_km, four_wheeler_per_km, travel_entitlement)
SELECT 'M5-M6', 'Technicians to Assistant Engineers, Helpers, Drivers, Operators', 1000, 750, 500, 300, 225, 150, 300, 300, 300, 4.50, NULL,
       'Rail: sleeper / AC chair car; 3rd AC with RSH approval. Road: Volvo bus on approval; shared taxi (2-3 people) up to 300 km; auto, bus, own two-wheeler @4.50/km.'
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM grades WHERE name='M5-M6');

-- City class for lodging / boarding limits
ALTER TABLE cities ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;

-- ---------- GL account codes ----------
CREATE TABLE IF NOT EXISTS gl_codes (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  gl_account VARCHAR(20) NOT NULL,
  description VARCHAR(150) NOT NULL,
  cost_centre VARCHAR(20) NOT NULL,
  service VARCHAR(100) NULL,
  usage_type VARCHAR(60) NOT NULL,
  remark VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_gl (gl_account, cost_centre, usage_type)
);

INSERT IGNORE INTO gl_codes (gl_account, description, cost_centre, service, usage_type, remark) VALUES
 ('800205','Travelling domestic','3002010102','DCT-Field Service','Expense - Travel','Fare + lodging + boarding + conveyance. Initiator chooses; Finance can edit'),
 ('800205','Travelling domestic','3002010103','DCT-National Repair Centre','Expense - Travel','Fare + lodging + boarding + conveyance'),
 ('800205','Travelling domestic','3001010116','DCT-Field Service','Expense - Travel','Fare + lodging + boarding + conveyance'),
 ('800211','Conveyance Expenses','3002010102','DCT-Field Service','Expense - Local Conveyance','Local conveyance charges'),
 ('800205','Travelling domestic','3002010102','DCT-Field Service','Service Appointment','Fixed pay-out on Service Appointment'),
 ('800205','Travelling domestic','3002010103','DCT-National Repair Centre','Service Appointment','Fixed pay-out on Service Appointment'),
 ('800205','Travelling domestic','3001010116','DCT-Field Service','Service Appointment','Fixed pay-out on Service Appointment'),
 ('800116','Business Promotion Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800188','Staff Welfare','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800201','Postage Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800202','Telephone and Fax Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800209','Hotel Boarding & Lodging','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800213','Taxi hiring charge','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800219','Printing & Stationery','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800227','Shifting Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800230','Office Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800233','Computer Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800235','Festival & Pooja Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800238','Repair and Maintenance-CS & Battery','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800240','Electrical charges for office','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800246','Legal Fee and Professional Expenses','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800297','Freight & Cartage - Others','3002010102','DCT-Field Service','Expense - Other Charges',NULL),
 ('800278','Installation & Commissioning Expenses-services','3002010102','DCT-Field Service','Vendor WCC',NULL),
 ('800287','AMC Expenses-services','3002010102','DCT-Field Service','Vendor WCC',NULL),
 ('800121','Out of Warranty Expenses-services','3002010102','DCT-Field Service','Vendor WCC',NULL),
 ('800319','Under Warranty Expenses-Services','3001010116','DCT Supply-Under Warranty Service','Vendor WCC',NULL),
 ('800353','Upgradation','3001010116','DCT Supply-Under Warranty Service','Vendor WCC',NULL),
 ('800353','RJIL-Upgradation','3002010107','DCT-Reliance Upgradation','Vendor WCC',NULL);

-- ---------- Dropdown values from the documents ----------
INSERT IGNORE INTO reference_values (domain_code, value_code, display_value, sequence_no, is_active) VALUES
 ('CASE_TYPE','INSTALLATION','Installation & Commissioning',1,1),
 ('CASE_TYPE','AUDIT_AT','Audit / Acceptance Testing (AT)',2,1),
 ('CASE_TYPE','PM','Preventive Maintenance',3,1),
 ('CASE_TYPE','FAULT_DURING_PM','Fault During PM',4,1),
 ('CASE_TYPE','CM','Corrective Maintenance',5,1),
 ('CASE_TYPE','PAID_REPAIR','Paid Repair',6,1),
 ('CASE_TYPE','JOB_WARRANTY','Job Warranty',7,1),
 ('CASE_TYPE','SYSTEM_UPGRADE','System Upgrade',8,1),
 ('CASE_TYPE','EXCEPTIONAL','Exceptional',9,1),
 ('ASSET_STATUS','ACTIVE','Active',1,1),
 ('ASSET_STATUS','INACTIVE','Inactive',2,1),
 ('ASSET_STATUS','FAULTY','Faulty',3,1),
 ('ASSET_STATUS','UNDER_REPAIR','Under Repair',4,1),
 ('CITY_CLASS','A','Class A',1,1),
 ('CITY_CLASS','B','Class B',2,1),
 ('CITY_CLASS','C','Class C',3,1),
 ('DIVISION','BATTERY','Battery',1,1),
 ('DIVISION','POWER','Power',2,1),
 ('DIVISION','EV','EV',3,1);
