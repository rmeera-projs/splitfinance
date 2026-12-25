-- Down migration for: add_group_invites
--
-- LOSSY: every outstanding invite link stops working, and the record of
-- who created which link (and how many people used it) is gone. Nothing
-- else is affected - anyone who already joined through a link is an
-- ordinary row in group_members, which this does not touch.
DROP TABLE IF EXISTS "group_invites";
