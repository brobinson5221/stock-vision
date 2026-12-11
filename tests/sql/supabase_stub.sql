-- Minimal stand-in for the Supabase roles and auth helpers the migration uses.
-- Supabase reads the caller's JWT claims from request.jwt.claims the same way.
-- The test applies it as a superuser, then migrates as stock_vision_migrator,
-- which stands in for Supabase's non-superuser postgres role.
create role anon nologin;
create role authenticated nologin;
grant anon, authenticated to stock_vision_migrator;
create schema auth;
grant usage on schema auth to anon, authenticated, public;
create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$;
create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid;
$$;
-- Supabase grants new objects in public to its API roles by default.
alter default privileges for role stock_vision_migrator in schema public
    grant all on tables to anon, authenticated;
alter default privileges for role stock_vision_migrator in schema public
    grant all on functions to anon, authenticated;
