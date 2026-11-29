-- Singleton lease lock for the scheduled price-refresh job (generalized from production).
-- Why a lease, not an advisory lock: the job talks to the DB through a stateless HTTP API
-- (PostgREST), so there is no long-lived session to hold pg_advisory_lock. A lease row with an
-- expiry survives crashes: if a run dies, the next run can take over after locked_until.
create table refresh_lock (
  id text primary key check (id = 'singleton'),
  run_id text,
  locked_at timestamptz,
  locked_until timestamptz
);
insert into refresh_lock values ('singleton', null, null, null);

-- Atomic acquire: one conditional UPDATE decides; no read-then-write race.
create or replace function try_acquire_refresh_lock(p_run_id text, p_now timestamptz, p_until timestamptz)
returns boolean language plpgsql as $$
declare n int;
begin
  if p_until <= p_now then raise exception 'lease must end after it starts'; end if;
  update refresh_lock set run_id = p_run_id, locked_at = p_now, locked_until = p_until
   where id = 'singleton' and (locked_until is null or locked_until < p_now or run_id = p_run_id);
  get diagnostics n = row_count;
  if n = 0 and not exists (select 1 from refresh_lock where id = 'singleton') then
    raise exception 'refresh_lock singleton row missing (migration not applied?)';  -- loud, not "always busy"
  end if;
  return n = 1;
end $$;

-- Release only your own lease.
create or replace function release_refresh_lock(p_run_id text, p_now timestamptz)
returns void language sql as $$
  update refresh_lock set locked_until = p_now where id = 'singleton' and run_id = p_run_id;
$$;
