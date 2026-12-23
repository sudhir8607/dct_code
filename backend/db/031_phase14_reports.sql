-- Phase 14: Reports screen in the menu for managers (dashboard is for everyone)
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'reports', 1 FROM user_profiles p
 WHERE p.name IN ('System Administrator','Service Centre Head (SCH)','Zonal Head / RSH','HOD','Commercial','Finance','Call Centre Head','Main Store (Inventory)','Repair Centre (NRC)')
ON DUPLICATE KEY UPDATE is_accessible=1;
