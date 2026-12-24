-- Hosted Postgres providers may grant this app role without SET ROLE ability.
-- The connection role (the migration runner's current_user) needs to assume
-- authenticated inside request transactions so row-level policies are applied.
grant authenticated to current_user with set true;
