do $$
declare t0 timestamptz := '2026-01-01 00:00:00+00';
begin
  assert try_acquire_refresh_lock('run-a', t0, t0 + interval '10 min'), 'run-a should acquire';
  assert not try_acquire_refresh_lock('run-b', t0 + interval '1 min', t0 + interval '11 min'), 'run-b must wait';
  assert try_acquire_refresh_lock('run-a', t0 + interval '2 min', t0 + interval '12 min'), 'owner can renew';
  perform release_refresh_lock('run-b', t0 + interval '3 min');  -- not owner: no effect
  assert not try_acquire_refresh_lock('run-b', t0 + interval '4 min', t0 + interval '14 min'), 'foreign release ignored';
  assert try_acquire_refresh_lock('run-b', t0 + interval '13 min', t0 + interval '23 min'), 'expired lease can be taken over';
  delete from refresh_lock;
  begin
    perform try_acquire_refresh_lock('run-c', t0, t0 + interval '1 min');
    assert false, 'missing row must raise';
  exception when raise_exception then null;
  end;
  raise notice 'PASS: 6 lease scenarios';
end $$;
