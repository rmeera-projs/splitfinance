-- Down migration for: add_friends
--
-- LOSSY: every friendship and pending friend request is forgotten, and all
-- outstanding friend links stop working. Nothing else is affected - groups,
-- memberships, expenses and balances never depend on who is friends with
-- whom.
DROP TABLE IF EXISTS "friend_links";
DROP TABLE IF EXISTS "friendships";
