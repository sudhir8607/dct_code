-- Phase 11: the existing "Expense Management" menu item opens the new expense screen; give it to everyone who claims or approves
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT profile_id, 'expense_management', 1 FROM profile_navigation_permissions WHERE module_name='expenses' AND is_accessible=1
ON DUPLICATE KEY UPDATE is_accessible=1;
DELETE FROM profile_navigation_permissions WHERE module_name='expenses';
