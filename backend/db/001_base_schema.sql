/*M!999999\- enable the sandbox mode */ 
-- MariaDB dump 10.19-12.3.2-MariaDB, for osx10.21 (arm64)
--
-- Host: <database server>    Database: engage_master
-- ------------------------------------------------------
-- Server version	8.0.46-0ubuntu0.22.04.5

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*M!100616 SET @OLD_NOTE_VERBOSITY=@@NOTE_VERBOSITY, NOTE_VERBOSITY=0 */;

--
-- Table structure for table `accounts`
--

DROP TABLE IF EXISTS `accounts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `accounts` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `account_name` varchar(255) NOT NULL,
  `parent_account_id` bigint DEFAULT NULL,
  `sap_customer_no` varchar(80) DEFAULT NULL,
  `parent_customer_id` bigint DEFAULT NULL,
  `category` varchar(80) DEFAULT NULL,
  `type` varchar(80) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `email_id` varchar(255) DEFAULT NULL,
  `description` text,
  `billing_address` text,
  `billing_street` varchar(255) DEFAULT NULL,
  `billing_city` varchar(120) DEFAULT NULL,
  `billing_country` varchar(120) DEFAULT NULL,
  `billing_state` varchar(120) DEFAULT NULL,
  `billing_postal_code` varchar(30) DEFAULT NULL,
  `shipping_address` text,
  `shipping_street` varchar(255) DEFAULT NULL,
  `shipping_city` varchar(120) DEFAULT NULL,
  `shipping_country` varchar(120) DEFAULT NULL,
  `shipping_state` varchar(120) DEFAULT NULL,
  `shipping_postal_code` varchar(30) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `approval_history`
--

DROP TABLE IF EXISTS `approval_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `approval_history` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `object_type` varchar(150) DEFAULT NULL,
  `object_id` bigint NOT NULL,
  `stage_code` varchar(80) DEFAULT NULL,
  `assigned_to` bigint DEFAULT NULL,
  `assigned_at` datetime DEFAULT NULL,
  `action` varchar(80) DEFAULT NULL,
  `acted_at` datetime DEFAULT NULL,
  `remarks` text,
  PRIMARY KEY (`id`),
  KEY `idx_approval_object` (`object_type`,`object_id`,`assigned_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `assets`
--

DROP TABLE IF EXISTS `assets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `assets` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `serial_no` varchar(150) NOT NULL,
  `part_code_id` bigint NOT NULL,
  `account_id` bigint NOT NULL,
  `primary_account_id` bigint DEFAULT NULL,
  `site_id` bigint DEFAULT NULL,
  `status` varchar(80) DEFAULT NULL,
  `plant` varchar(100) DEFAULT NULL,
  `remark` text,
  `purchase_date` date DEFAULT NULL,
  `install_date` date DEFAULT NULL,
  `warranty_from_dod_months` int DEFAULT NULL,
  `warranty_from_install_months` int DEFAULT NULL,
  `warranty_expiry_date` date DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `serial_no` (`serial_no`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `case_history`
--

DROP TABLE IF EXISTS `case_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_history` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `case_id` bigint NOT NULL,
  `changed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `field_name` varchar(120) DEFAULT NULL,
  `old_value` text,
  `new_value` text,
  `changed_by` varchar(180) DEFAULT NULL,
  `remarks` text,
  PRIMARY KEY (`id`),
  KEY `idx_case_history` (`case_id`,`changed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `cases`
--

DROP TABLE IF EXISTS `cases`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `cases` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `case_number` varchar(40) NOT NULL,
  `subject` varchar(255) NOT NULL,
  `description` text,
  `case_type` varchar(80) DEFAULT NULL,
  `case_origin` varchar(80) DEFAULT NULL,
  `priority` varchar(40) DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'New',
  `account_id` bigint DEFAULT NULL,
  `contact_id` bigint DEFAULT NULL,
  `asset_id` bigint DEFAULT NULL,
  `site_id` bigint DEFAULT NULL,
  `circle_id` bigint DEFAULT NULL,
  `owner_user_id` bigint DEFAULT NULL,
  `reported_at` datetime DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  `resolution` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `case_number` (`case_number`),
  KEY `idx_case_status` (`status`),
  KEY `idx_case_account` (`account_id`),
  KEY `idx_case_asset` (`asset_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `circle_divisions`
--

DROP TABLE IF EXISTS `circle_divisions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `circle_divisions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `circle_id` bigint NOT NULL,
  `division_type` enum('BATTERY','POWER','EV') NOT NULL,
  `division_ref` varchar(120) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `circle_managers`
--

DROP TABLE IF EXISTS `circle_managers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `circle_managers` (
  `circle_id` bigint NOT NULL,
  `user_id` bigint NOT NULL,
  PRIMARY KEY (`circle_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `circles`
--

DROP TABLE IF EXISTS `circles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `circles` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `circle_name` varchar(150) NOT NULL,
  `zone_id` bigint DEFAULT NULL,
  `country` varchar(100) DEFAULT NULL,
  `legal_entity_id` bigint DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `cities`
--

DROP TABLE IF EXISTS `cities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `cities` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `city_category` varchar(20) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `contacts`
--

DROP TABLE IF EXISTS `contacts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `contacts` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `account_id` bigint DEFAULT NULL,
  `employee_code` varchar(80) DEFAULT NULL,
  `salutation` varchar(20) DEFAULT NULL,
  `first_name` varchar(120) NOT NULL,
  `middle_name` varchar(120) DEFAULT NULL,
  `last_name` varchar(120) DEFAULT NULL,
  `contact_type` varchar(80) DEFAULT NULL,
  `mobile` varchar(40) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `fax` varchar(40) DEFAULT NULL,
  `email_id` varchar(255) DEFAULT NULL,
  `department` varchar(120) DEFAULT NULL,
  `designation` varchar(120) DEFAULT NULL,
  `grade_id` bigint DEFAULT NULL,
  `legal_entity_id` bigint DEFAULT NULL,
  `business_place` varchar(120) DEFAULT NULL,
  `address` text,
  `street` varchar(255) DEFAULT NULL,
  `city` varchar(120) DEFAULT NULL,
  `country` varchar(120) DEFAULT NULL,
  `state` varchar(120) DEFAULT NULL,
  `postal_code` varchar(30) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `customer_inventory`
--

DROP TABLE IF EXISTS `customer_inventory`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_inventory` (
  `id` int NOT NULL AUTO_INCREMENT,
  `customer_name` varchar(255) NOT NULL,
  `product_serial_number` varchar(150) NOT NULL,
  `product_part_code` varchar(150) NOT NULL,
  `product_description` text,
  `product_type` varchar(100) DEFAULT NULL,
  `circle_name` varchar(100) DEFAULT NULL,
  `challan_date` date DEFAULT NULL,
  `challan_number` varchar(100) DEFAULT NULL,
  `docket_number` varchar(100) DEFAULT NULL,
  `product_state` varchar(100) DEFAULT NULL,
  `receive_date` date DEFAULT NULL,
  `remarks` text,
  `lot_no` varchar(100) DEFAULT NULL,
  `returned` varchar(50) DEFAULT NULL,
  `return_date` date DEFAULT NULL,
  `warranty_status` varchar(100) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `document_attachments`
--

DROP TABLE IF EXISTS `document_attachments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `document_attachments` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `object_type` varchar(100) DEFAULT NULL,
  `object_id` bigint DEFAULT NULL,
  `file_name` varchar(255) DEFAULT NULL,
  `storage_path` varchar(500) DEFAULT NULL,
  `mime_type` varchar(120) DEFAULT NULL,
  `uploaded_by` bigint DEFAULT NULL,
  `uploaded_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_attachment_object` (`object_type`,`object_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `engineer_rating`
--

DROP TABLE IF EXISTS `engineer_rating`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `engineer_rating` (
  `id` int NOT NULL AUTO_INCREMENT,
  `engineer_name` varchar(255) NOT NULL,
  `service_center` varchar(255) NOT NULL,
  `rating` varchar(50) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `expense_lines`
--

DROP TABLE IF EXISTS `expense_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `expense_lines` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `expense_id` bigint NOT NULL,
  `expense_date` date DEFAULT NULL,
  `expense_head` varchar(120) DEFAULT NULL,
  `description` text,
  `amount` decimal(14,2) DEFAULT NULL,
  `receipt_path` varchar(500) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_expense_line` (`expense_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `expenses`
--

DROP TABLE IF EXISTS `expenses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `expenses` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `expense_number` varchar(50) NOT NULL,
  `claimant_user_id` bigint DEFAULT NULL,
  `case_id` bigint DEFAULT NULL,
  `service_appointment_id` bigint DEFAULT NULL,
  `expense_type` varchar(100) DEFAULT NULL,
  `expense_date` date DEFAULT NULL,
  `claimed_amount` decimal(14,2) DEFAULT NULL,
  `approved_amount` decimal(14,2) DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'To be Claimed',
  `description` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `expense_category` varchar(120) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `expense_number` (`expense_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `grades`
--

DROP TABLE IF EXISTS `grades`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `grades` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `lodging_class_a` decimal(12,2) DEFAULT NULL,
  `lodging_class_b` decimal(12,2) DEFAULT NULL,
  `lodging_class_c` decimal(12,2) DEFAULT NULL,
  `boarding_class_a` decimal(12,2) DEFAULT NULL,
  `boarding_class_b` decimal(12,2) DEFAULT NULL,
  `boarding_class_c` decimal(12,2) DEFAULT NULL,
  `two_wheeler_per_km` decimal(10,2) DEFAULT NULL,
  `four_wheeler_per_km` decimal(10,2) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `grn_records`
--

DROP TABLE IF EXISTS `grn_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `grn_records` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `vendor_invoice_id` bigint DEFAULT NULL,
  `wcc_id` bigint DEFAULT NULL,
  `grn_number` varchar(100) DEFAULT NULL,
  `grn_date` date DEFAULT NULL,
  `entry_sheet_number` varchar(100) DEFAULT NULL,
  `migo_reference` varchar(100) DEFAULT NULL,
  `service_entry_number` varchar(100) DEFAULT NULL,
  `internal_service_code` varchar(100) DEFAULT NULL,
  `status` varchar(80) DEFAULT 'Draft',
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_grn_invoice` (`vendor_invoice_id`),
  KEY `idx_grn_wcc` (`wcc_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `inventory_balances`
--

DROP TABLE IF EXISTS `inventory_balances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `inventory_balances` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `product_id` bigint NOT NULL,
  `location_id` bigint NOT NULL,
  `quantity_on_hand` decimal(14,3) NOT NULL DEFAULT '0.000',
  `quantity_reserved` decimal(14,3) NOT NULL DEFAULT '0.000',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_stock_product_location` (`product_id`,`location_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `inventory_mgmt_planning`
--

DROP TABLE IF EXISTS `inventory_mgmt_planning`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `inventory_mgmt_planning` (
  `id` int NOT NULL AUTO_INCREMENT,
  `part_code` varchar(150) NOT NULL,
  `product_description` varchar(500) NOT NULL,
  `product_type` varchar(150) DEFAULT NULL,
  `product_family` varchar(150) DEFAULT NULL,
  `product_sub_family` varchar(150) DEFAULT NULL,
  `qty_on_hand` int DEFAULT '0',
  `qty_ok` int DEFAULT '0',
  `qty_faulty` int DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `inventory_transactions`
--

DROP TABLE IF EXISTS `inventory_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `inventory_transactions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `transaction_number` varchar(80) NOT NULL,
  `transaction_type` varchar(80) NOT NULL,
  `product_id` bigint DEFAULT NULL,
  `product_item_reference` varchar(120) DEFAULT NULL,
  `from_location_id` bigint DEFAULT NULL,
  `to_location_id` bigint DEFAULT NULL,
  `case_id` bigint DEFAULT NULL,
  `service_appointment_id` bigint DEFAULT NULL,
  `work_order_id` bigint DEFAULT NULL,
  `quantity` decimal(14,3) NOT NULL,
  `transaction_at` datetime NOT NULL,
  `reference_document` varchar(120) DEFAULT NULL,
  `remarks` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `transaction_number` (`transaction_number`),
  KEY `idx_inv_product` (`product_id`),
  KEY `idx_inv_date` (`transaction_at`),
  KEY `idx_inv_case` (`case_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `legal_entities`
--

DROP TABLE IF EXISTS `legal_entities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `legal_entities` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `type` varchar(80) DEFAULT NULL,
  `fixed_payout` decimal(14,2) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `locations`
--

DROP TABLE IF EXISTS `locations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `locations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `parent_location_id` bigint DEFAULT NULL,
  `location_type` varchar(80) DEFAULT NULL,
  `plant` varchar(80) DEFAULT NULL,
  `legal_entity_id` bigint DEFAULT NULL,
  `inventory_location` tinyint(1) DEFAULT '0',
  `mobile_location` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `manage_inventories`
--

DROP TABLE IF EXISTS `manage_inventories`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `manage_inventories` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `part_code` varchar(150) NOT NULL,
  `case_number` varchar(150) DEFAULT NULL,
  `serial_no` varchar(150) DEFAULT NULL,
  `product_description` varchar(500) DEFAULT NULL,
  `type` varchar(150) DEFAULT NULL,
  `status` varchar(150) DEFAULT NULL,
  `warehouse` varchar(255) DEFAULT NULL,
  `delivery_challan` varchar(150) DEFAULT NULL,
  `engineer` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `master_field_definitions`
--

DROP TABLE IF EXISTS `master_field_definitions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `master_field_definitions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `entity_name` varchar(150) DEFAULT NULL,
  `section_name` varchar(150) DEFAULT NULL,
  `field_label` varchar(180) DEFAULT NULL,
  `field_type` varchar(50) DEFAULT NULL,
  `is_required` tinyint(1) DEFAULT '0',
  `lookup_entity` varchar(150) DEFAULT NULL,
  `sort_order` int DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `msl_request`
--

DROP TABLE IF EXISTS `msl_request`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `msl_request` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `warehouse` varchar(255) NOT NULL,
  `status` varchar(100) DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `my_inventory`
--

DROP TABLE IF EXISTS `my_inventory`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `my_inventory` (
  `id` int NOT NULL AUTO_INCREMENT,
  `part_code` varchar(150) NOT NULL,
  `description` varchar(500) NOT NULL,
  `type` varchar(150) DEFAULT NULL,
  `total_qty_on_hand` int DEFAULT '0',
  `total_ok_qty` int DEFAULT '0',
  `total_faulty_qty` int DEFAULT '0',
  `total_scrap_qty` int DEFAULT '0',
  `total_reject_qty` int DEFAULT '0',
  `total_customer_inventory_qty` int DEFAULT '0',
  `total_ber_qty` int DEFAULT '0',
  `serial_number` varchar(150) DEFAULT NULL,
  `customer_inventory` varchar(255) DEFAULT NULL,
  `status` varchar(100) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `recipient_user_id` bigint DEFAULT NULL,
  `title` varchar(255) DEFAULT NULL,
  `message` text,
  `object_type` varchar(100) DEFAULT NULL,
  `object_id` bigint DEFAULT NULL,
  `read_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notification_user` (`recipient_user_id`,`read_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `opportunities`
--

DROP TABLE IF EXISTS `opportunities`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `opportunities` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `opportunity_number` varchar(50) DEFAULT NULL,
  `case_id` bigint DEFAULT NULL,
  `opportunity_name` varchar(255) DEFAULT NULL,
  `stage` varchar(100) DEFAULT NULL,
  `amount` decimal(14,2) DEFAULT NULL,
  `customer_po_number` varchar(120) DEFAULT NULL,
  `customer_po_date` date DEFAULT NULL,
  `status` varchar(80) DEFAULT 'Open',
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `opportunity_number` (`opportunity_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `partcode_change_request`
--

DROP TABLE IF EXISTS `partcode_change_request`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `partcode_change_request` (
  `id` int NOT NULL AUTO_INCREMENT,
  `ref_id` varchar(150) NOT NULL,
  `service_appointment` varchar(150) DEFAULT NULL,
  `circle` varchar(150) DEFAULT NULL,
  `location` varchar(150) DEFAULT NULL,
  `legal_entity` varchar(255) DEFAULT NULL,
  `consumed_partcode` varchar(150) NOT NULL,
  `consumed_description` varchar(500) DEFAULT NULL,
  `consumed_sl_no` varchar(150) DEFAULT NULL,
  `faulty_partcode` varchar(150) DEFAULT NULL,
  `faulty_description` varchar(500) DEFAULT NULL,
  `faulty_sl_no` varchar(150) DEFAULT NULL,
  `price_difference` decimal(12,2) DEFAULT '0.00',
  `status` varchar(100) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `pre_registration_cases`
--

DROP TABLE IF EXISTS `pre_registration_cases`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `pre_registration_cases` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `pre_registration_number` varchar(50) DEFAULT NULL,
  `case_type` varchar(80) DEFAULT NULL,
  `caller_name` varchar(180) DEFAULT NULL,
  `caller_mobile` varchar(40) DEFAULT NULL,
  `site_reference` varchar(120) DEFAULT NULL,
  `asset_serial_no` varchar(150) DEFAULT NULL,
  `complaint_summary` text,
  `draft_status` varchar(80) DEFAULT 'Draft',
  `engineer_user_id` bigint DEFAULT NULL,
  `decision_remarks` text,
  `converted_case_id` bigint DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pre_registration_number` (`pre_registration_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `price_books`
--

DROP TABLE IF EXISTS `price_books`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `price_books` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `description` text,
  `is_active` tinyint(1) DEFAULT '1',
  `is_standard` tinyint(1) DEFAULT '0',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_help_guide`
--

DROP TABLE IF EXISTS `product_help_guide`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_help_guide` (
  `id` int NOT NULL AUTO_INCREMENT,
  `topic` varchar(255) NOT NULL,
  `platform` varchar(100) NOT NULL,
  `stake_holder` varchar(100) DEFAULT NULL,
  `language` varchar(50) DEFAULT NULL,
  `tutorial_url` varchar(500) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_request`
--

DROP TABLE IF EXISTS `product_request`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_request` (
  `id` int NOT NULL AUTO_INCREMENT,
  `product_request_number` varchar(150) NOT NULL,
  `destination_warehouse` varchar(255) NOT NULL,
  `source_warehouse` varchar(255) NOT NULL,
  `status` varchar(100) DEFAULT NULL,
  `last_modified_by` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_request_lines`
--

DROP TABLE IF EXISTS `product_request_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_request_lines` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `product_request_id` bigint NOT NULL,
  `product_id` bigint DEFAULT NULL,
  `requested_qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `approved_qty` decimal(14,3) DEFAULT NULL,
  `issued_qty` decimal(14,3) DEFAULT NULL,
  `status` varchar(80) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_prl_request` (`product_request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_requests`
--

DROP TABLE IF EXISTS `product_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_requests` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `request_number` varchar(50) NOT NULL,
  `case_id` bigint DEFAULT NULL,
  `service_appointment_id` bigint DEFAULT NULL,
  `requested_by` bigint DEFAULT NULL,
  `source_location_id` bigint DEFAULT NULL,
  `destination_location_id` bigint DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'Draft',
  `requested_at` datetime DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `request_number` (`request_number`),
  KEY `idx_pr_case` (`case_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_return`
--

DROP TABLE IF EXISTS `product_return`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_return` (
  `id` int NOT NULL AUTO_INCREMENT,
  `product_return_number` varchar(150) NOT NULL,
  `destination_warehouse` varchar(255) NOT NULL,
  `source_warehouse` varchar(255) NOT NULL,
  `status` varchar(100) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `product_transfer`
--

DROP TABLE IF EXISTS `product_transfer`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_transfer` (
  `id` int NOT NULL AUTO_INCREMENT,
  `product_transfer_number` varchar(150) NOT NULL,
  `product_request` varchar(150) DEFAULT NULL,
  `status` varchar(100) DEFAULT NULL,
  `destination_warehouse` varchar(255) NOT NULL,
  `source_warehouse` varchar(255) NOT NULL,
  `delivery_date` varchar(50) DEFAULT NULL,
  `received_date` varchar(50) DEFAULT NULL,
  `tracking_number` varchar(150) DEFAULT NULL,
  `created_by` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `products`
--

DROP TABLE IF EXISTS `products`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `products` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `part_code` varchar(100) NOT NULL,
  `type` varchar(80) DEFAULT NULL,
  `product_family` varchar(150) DEFAULT NULL,
  `product_sub_family` varchar(150) DEFAULT NULL,
  `price` decimal(14,2) DEFAULT NULL,
  `product_description` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `part_code` (`part_code`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `profile_navigation_permissions`
--

DROP TABLE IF EXISTS `profile_navigation_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `profile_navigation_permissions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `profile_id` bigint NOT NULL,
  `module_name` varchar(150) NOT NULL,
  `is_accessible` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `profile_id` (`profile_id`,`module_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `profile_object_permissions`
--

DROP TABLE IF EXISTS `profile_object_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `profile_object_permissions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `profile_id` bigint NOT NULL,
  `object_name` varchar(150) NOT NULL,
  `can_view` tinyint(1) DEFAULT '0',
  `can_view_all` tinyint(1) DEFAULT '0',
  `can_create` tinyint(1) DEFAULT '0',
  `can_edit` tinyint(1) DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `profile_id` (`profile_id`,`object_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `query_browser`
--

DROP TABLE IF EXISTS `query_browser`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `query_browser` (
  `id` int NOT NULL AUTO_INCREMENT,
  `query_name` varchar(255) NOT NULL,
  `table_name` varchar(255) NOT NULL,
  `sql_query` text,
  `description` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `quote_templates`
--

DROP TABLE IF EXISTS `quote_templates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `quote_templates` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `terms_and_conditions` text,
  `is_active` tinyint(1) DEFAULT '1',
  `created_by` varchar(255) DEFAULT NULL,
  `modified_by` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `quotes`
--

DROP TABLE IF EXISTS `quotes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `quotes` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `quote_number` varchar(50) DEFAULT NULL,
  `case_id` bigint DEFAULT NULL,
  `opportunity_id` bigint DEFAULT NULL,
  `quote_date` date DEFAULT NULL,
  `amount` decimal(14,2) DEFAULT NULL,
  `status` varchar(80) DEFAULT 'Draft',
  `document_path` varchar(500) DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `quote_number` (`quote_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `reference_values`
--

DROP TABLE IF EXISTS `reference_values`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `reference_values` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `domain_code` varchar(80) NOT NULL,
  `value_code` varchar(100) NOT NULL,
  `display_value` varchar(150) NOT NULL,
  `sequence_no` int DEFAULT '0',
  `is_active` tinyint(1) DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reference` (`domain_code`,`value_code`)
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `repair_dct`
--

DROP TABLE IF EXISTS `repair_dct`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `repair_dct` (
  `id` int NOT NULL AUTO_INCREMENT,
  `job_card_number` varchar(100) NOT NULL,
  `product_serial_number` varchar(100) NOT NULL,
  `product_part_code` varchar(100) DEFAULT NULL,
  `product_description` text,
  `assigned_date` date DEFAULT NULL,
  `repaired` varchar(50) DEFAULT NULL,
  `returned` varchar(50) DEFAULT NULL,
  `assigned_to` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `repair_engineer`
--

DROP TABLE IF EXISTS `repair_engineer`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `repair_engineer` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `part_code` varchar(150) NOT NULL,
  `case_number` varchar(150) DEFAULT NULL,
  `serial_no` varchar(150) DEFAULT NULL,
  `product_description` varchar(500) DEFAULT NULL,
  `type` varchar(150) DEFAULT NULL,
  `status` varchar(150) DEFAULT NULL,
  `warehouse` varchar(255) DEFAULT NULL,
  `delivery_challan` varchar(150) DEFAULT NULL,
  `engineer` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `repairs`
--

DROP TABLE IF EXISTS `repairs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `repairs` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `case_id` bigint DEFAULT NULL,
  `return_order_line_id` bigint DEFAULT NULL,
  `product_id` bigint DEFAULT NULL,
  `serial_no` varchar(150) DEFAULT NULL,
  `repair_centre_location_id` bigint DEFAULT NULL,
  `fault_description` text,
  `repair_action` text,
  `repair_cost` decimal(14,2) DEFAULT NULL,
  `status` varchar(80) DEFAULT 'Received',
  `received_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_repair_case` (`case_id`),
  KEY `idx_repair_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `reports`
--

DROP TABLE IF EXISTS `reports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `reports` (
  `id` int NOT NULL AUTO_INCREMENT,
  `report_name` varchar(255) NOT NULL,
  `description` text,
  `query_key` varchar(255) DEFAULT NULL,
  `last_executed_at` datetime DEFAULT NULL,
  `download_url` varchar(500) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `return_order_lines`
--

DROP TABLE IF EXISTS `return_order_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `return_order_lines` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `return_order_id` bigint NOT NULL,
  `product_id` bigint DEFAULT NULL,
  `asset_id` bigint DEFAULT NULL,
  `product_item_reference` varchar(120) DEFAULT NULL,
  `quantity_returned` decimal(14,3) DEFAULT NULL,
  `quantity_received` decimal(14,3) DEFAULT NULL,
  `return_reason` varchar(255) DEFAULT NULL,
  `processing_plan` varchar(120) DEFAULT NULL,
  `repair_cost` decimal(14,2) DEFAULT NULL,
  `status` varchar(80) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_rol_return` (`return_order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `return_orders`
--

DROP TABLE IF EXISTS `return_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `return_orders` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `return_order_number` varchar(50) NOT NULL,
  `case_id` bigint DEFAULT NULL,
  `source_location_id` bigint DEFAULT NULL,
  `destination_location_id` bigint DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'Draft',
  `shipment_reference` varchar(120) DEFAULT NULL,
  `tracking_number` varchar(120) DEFAULT NULL,
  `invoice_number` varchar(120) DEFAULT NULL,
  `challan_number` varchar(120) DEFAULT NULL,
  `dispatched_at` datetime DEFAULT NULL,
  `received_at` datetime DEFAULT NULL,
  `remarks` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `return_order_number` (`return_order_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `service_appointment_history`
--

DROP TABLE IF EXISTS `service_appointment_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_appointment_history` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `appointment_id` bigint NOT NULL,
  `changed_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `field_name` varchar(120) DEFAULT NULL,
  `old_value` text,
  `new_value` text,
  `changed_by` varchar(180) DEFAULT NULL,
  `remarks` text,
  PRIMARY KEY (`id`),
  KEY `idx_sa_history` (`appointment_id`,`changed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `service_appointments`
--

DROP TABLE IF EXISTS `service_appointments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_appointments` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `appointment_number` varchar(50) NOT NULL,
  `case_id` bigint NOT NULL,
  `appointment_type` varchar(80) DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'New',
  `scheduled_start` datetime DEFAULT NULL,
  `scheduled_end` datetime DEFAULT NULL,
  `service_resource_id` bigint DEFAULT NULL,
  `vendor_account_id` bigint DEFAULT NULL,
  `service_location_id` bigint DEFAULT NULL,
  `site_id` bigint DEFAULT NULL,
  `asset_id` bigint DEFAULT NULL,
  `work_type` varchar(120) DEFAULT NULL,
  `subject` varchar(255) DEFAULT NULL,
  `instructions` text,
  `completion_notes` text,
  `actual_start` datetime DEFAULT NULL,
  `actual_end` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `appointment_number` (`appointment_number`),
  KEY `idx_sa_case` (`case_id`),
  KEY `idx_sa_status` (`status`),
  KEY `idx_sa_schedule` (`scheduled_start`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `service_order`
--

DROP TABLE IF EXISTS `service_order`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_order` (
  `id` int NOT NULL AUTO_INCREMENT,
  `service_order_number` varchar(150) NOT NULL,
  `repair_center` varchar(255) NOT NULL,
  `warehouse` varchar(255) NOT NULL,
  `total_item` int DEFAULT '0',
  `last_modified_by` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `service_order_return`
--

DROP TABLE IF EXISTS `service_order_return`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_order_return` (
  `id` int NOT NULL AUTO_INCREMENT,
  `service_order_return` varchar(150) NOT NULL,
  `source_location` varchar(255) NOT NULL,
  `destination_location` varchar(255) NOT NULL,
  `status` varchar(100) DEFAULT NULL,
  `received_quantity` int DEFAULT '0',
  `return_quantity` int DEFAULT '0',
  `created_by` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `service_resources`
--

DROP TABLE IF EXISTS `service_resources`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_resources` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `resource_type` varchar(80) DEFAULT NULL,
  `user_id` bigint DEFAULT NULL,
  `location_id` bigint DEFAULT NULL,
  `contact_id` bigint DEFAULT NULL,
  `is_active` tinyint(1) DEFAULT '1',
  `user_email` varchar(255) DEFAULT NULL,
  `location_name` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `sites`
--

DROP TABLE IF EXISTS `sites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `sites` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `account_id` bigint NOT NULL,
  `site_id` varchar(100) NOT NULL,
  `site_name` varchar(255) NOT NULL,
  `infra_id` varchar(100) DEFAULT NULL,
  `service_center_id` bigint DEFAULT NULL,
  `service_resource_id` bigint DEFAULT NULL,
  `circle_id` bigint DEFAULT NULL,
  `cluster_id` bigint DEFAULT NULL,
  `site_address` text,
  `site_description` text,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `site_id` (`site_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ssa`
--

DROP TABLE IF EXISTS `ssa`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `ssa` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `circle_name` varchar(255) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `user_profiles`
--

DROP TABLE IF EXISTS `user_profiles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_profiles` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `user_roles`
--

DROP TABLE IF EXISTS `user_roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_roles` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `parent_role_id` bigint DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `account_id` bigint DEFAULT NULL,
  `contact_id` bigint DEFAULT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `role_id` bigint DEFAULT NULL,
  `profile_id` bigint DEFAULT NULL,
  `location_id` bigint DEFAULT NULL,
  `resource_type` varchar(80) DEFAULT NULL,
  `manager_id` bigint DEFAULT NULL,
  `approval_manager_id` bigint DEFAULT NULL,
  `is_active` tinyint(1) DEFAULT '1',
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `user_id` varchar(255) DEFAULT NULL,
  `first_name` varchar(100) DEFAULT NULL,
  `middle_name` varchar(100) DEFAULT NULL,
  `last_name` varchar(100) DEFAULT NULL,
  `account_name` varchar(255) DEFAULT NULL,
  `account_sap_number` varchar(100) DEFAULT NULL,
  `employee_code` varchar(100) DEFAULT NULL,
  `business_domain` varchar(100) DEFAULT NULL,
  `role_name` varchar(100) DEFAULT NULL,
  `profile_name` varchar(100) DEFAULT NULL,
  `manager_name` varchar(255) DEFAULT NULL,
  `approver_name` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `vendor_invoices`
--

DROP TABLE IF EXISTS `vendor_invoices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `vendor_invoices` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `invoice_number` varchar(150) DEFAULT NULL,
  `wcc_id` bigint DEFAULT NULL,
  `vendor_account_id` bigint DEFAULT NULL,
  `invoice_date` date DEFAULT NULL,
  `invoice_amount` decimal(14,2) DEFAULT NULL,
  `tax_amount` decimal(14,2) DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'Draft',
  `sap_document_number` varchar(120) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `po_number` varchar(120) DEFAULT NULL,
  `po_date` date DEFAULT NULL,
  `invoice_scan_path` varchar(500) DEFAULT NULL,
  `tds_deducted` tinyint(1) DEFAULT '0',
  `tds_certificate_received` tinyint(1) DEFAULT '0',
  `finance_reference` varchar(120) DEFAULT NULL,
  `finance_posting_date` date DEFAULT NULL,
  `remarks` text,
  `vendor_name` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_invoice_wcc` (`wcc_id`),
  KEY `idx_invoice_vendor` (`vendor_account_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `warehouse`
--

DROP TABLE IF EXISTS `warehouse`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `warehouse` (
  `id` int NOT NULL AUTO_INCREMENT,
  `warehouse_name` varchar(255) NOT NULL,
  `warehouse_type` varchar(100) NOT NULL,
  `legal_entity_name` varchar(255) DEFAULT NULL,
  `owner` varchar(255) DEFAULT NULL,
  `parent_location_name` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wcc_headers`
--

DROP TABLE IF EXISTS `wcc_headers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wcc_headers` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `wcc_number` varchar(50) NOT NULL,
  `vendor_account_id` bigint DEFAULT NULL,
  `circle_id` bigint DEFAULT NULL,
  `wcc_type` varchar(80) DEFAULT NULL,
  `contract_reference` varchar(120) DEFAULT NULL,
  `po_number` varchar(120) DEFAULT NULL,
  `period_start` date DEFAULT NULL,
  `period_end` date DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'Draft',
  `submitted_at` datetime DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `activity_rate_mode` varchar(30) DEFAULT 'Manual',
  `remarks` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `wcc_number` (`wcc_number`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `wcc_lines`
--

DROP TABLE IF EXISTS `wcc_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wcc_lines` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `wcc_id` bigint NOT NULL,
  `service_appointment_id` bigint DEFAULT NULL,
  `activity_code` varchar(100) DEFAULT NULL,
  `activity_description` varchar(255) DEFAULT NULL,
  `quantity` decimal(14,3) DEFAULT NULL,
  `rate` decimal(14,2) DEFAULT NULL,
  `amount` decimal(14,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_wcc_line` (`wcc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `work_order_line_items`
--

DROP TABLE IF EXISTS `work_order_line_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `work_order_line_items` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `work_order_id` bigint NOT NULL,
  `line_number` int DEFAULT NULL,
  `product_id` bigint DEFAULT NULL,
  `asset_id` bigint DEFAULT NULL,
  `quantity` decimal(14,3) DEFAULT '1.000',
  `line_type` varchar(80) DEFAULT NULL,
  `status` varchar(80) DEFAULT NULL,
  `description` text,
  PRIMARY KEY (`id`),
  KEY `idx_woli_workorder` (`work_order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `work_order_materials`
--

DROP TABLE IF EXISTS `work_order_materials`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `work_order_materials` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `work_order_id` bigint NOT NULL,
  `product_id` bigint DEFAULT NULL,
  `quantity` decimal(14,3) DEFAULT NULL,
  `material_type` varchar(80) DEFAULT NULL,
  `issue_status` varchar(80) DEFAULT 'Requested',
  PRIMARY KEY (`id`),
  KEY `idx_wom_workorder` (`work_order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `work_orders`
--

DROP TABLE IF EXISTS `work_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `work_orders` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `work_order_number` varchar(50) NOT NULL,
  `case_id` bigint DEFAULT NULL,
  `service_appointment_id` bigint DEFAULT NULL,
  `account_id` bigint DEFAULT NULL,
  `asset_id` bigint DEFAULT NULL,
  `location_id` bigint DEFAULT NULL,
  `service_resource_id` bigint DEFAULT NULL,
  `work_type` varchar(120) DEFAULT NULL,
  `status` varchar(80) NOT NULL DEFAULT 'New',
  `subject` varchar(255) DEFAULT NULL,
  `description` text,
  `planned_start` datetime DEFAULT NULL,
  `planned_end` datetime DEFAULT NULL,
  `actual_start` datetime DEFAULT NULL,
  `actual_end` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `work_order_number` (`work_order_number`),
  KEY `idx_wo_case` (`case_id`),
  KEY `idx_wo_appointment` (`service_appointment_id`),
  KEY `idx_wo_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `workflow_definitions`
--

DROP TABLE IF EXISTS `workflow_definitions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_definitions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `workflow_code` varchar(100) NOT NULL,
  `object_type` varchar(100) NOT NULL,
  `stage_code` varchar(100) NOT NULL,
  `stage_name` varchar(150) DEFAULT NULL,
  `sequence_no` int NOT NULL,
  `approver_role_id` bigint DEFAULT NULL,
  `approver_user_id` bigint DEFAULT NULL,
  `is_mandatory` tinyint(1) DEFAULT '1',
  `is_active` tinyint(1) DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_workflow_stage` (`workflow_code`,`stage_code`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `workflow_instances`
--

DROP TABLE IF EXISTS `workflow_instances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `workflow_instances` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `workflow_code` varchar(100) DEFAULT NULL,
  `object_type` varchar(100) DEFAULT NULL,
  `object_id` bigint DEFAULT NULL,
  `current_stage` varchar(100) DEFAULT NULL,
  `status` varchar(80) DEFAULT 'Pending',
  `initiated_by` bigint DEFAULT NULL,
  `initiated_at` datetime DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_workflow_object` (`object_type`,`object_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `zones`
--

DROP TABLE IF EXISTS `zones`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `zones` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `zone_name` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `zone_name` (`zone_name`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*M!100616 SET NOTE_VERBOSITY=@OLD_NOTE_VERBOSITY */;

-- Dump completed on 2026-12-21 17:38:00
