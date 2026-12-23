-- Phase 9: Inventory menu for the people who hold stock (engineer van stock, SCH store, Main Store, NRC)
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'inventory', 1 FROM user_profiles p
 WHERE p.name IN ('Engineer','Service Centre Head (SCH)','Main Store (Inventory)','Repair Centre (NRC)')
ON DUPLICATE KEY UPDATE is_accessible=1;
INSERT INTO profile_object_permissions (profile_id, object_name, can_view, can_create, can_edit, can_view_all)
SELECT p.id, 'inventory', 1, 1, 1, IF(p.name='Main Store (Inventory)',1,0) FROM user_profiles p
 WHERE p.name IN ('Engineer','Service Centre Head (SCH)','Main Store (Inventory)','Repair Centre (NRC)')
   AND NOT EXISTS (SELECT 1 FROM profile_object_permissions x WHERE x.profile_id=p.id AND x.object_name='inventory');
