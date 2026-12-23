-- Nytårsquiz 2026. Everything lives in a private schema that the web API cannot
-- reach. The pages can only call the public.nytaar_* functions at the bottom.
create schema if not exists nytaar;
revoke all on schema nytaar from public, anon, authenticated;

create table nytaar.config (id int primary key default 1 check (id = 1), host_key text not null);

create table nytaar.questions (
  id int primary key,
  pos numeric not null,
  active boolean not null default false,
  kind text not null check (kind in ('mc','tf','closest','wager')),
  category text not null,
  parts text[] not null,          -- read aloud one at a time; the last part may hold the twist
  options text[],                 -- mc/tf/wager
  answer numeric not null,        -- option index (0-based), or the number for 'closest'
  num_min numeric, num_max numeric, num_step numeric, num_start numeric, unit text,
  fact text not null,
  source text not null
);

create table nytaar.games (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  version int not null default 1,
  phase text not null default 'lobby',
  qidx int not null default 0,
  part int not null default 1,
  phase_at timestamptz not null default clock_timestamp(),
  deadline timestamptz,
  qids int[] not null,
  created_at timestamptz not null default now()
);

create table nytaar.teams (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references nytaar.games on delete cascade,
  name text not null,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp()
);
create unique index on nytaar.teams (game_id, lower(name));

create table nytaar.answers (
  game_id uuid not null references nytaar.games on delete cascade,
  team_id uuid not null references nytaar.teams on delete cascade,
  qid int not null references nytaar.questions,
  value numeric not null,
  joker boolean not null default false,
  stake int not null default 0,
  at timestamptz not null default clock_timestamp(),
  primary key (team_id, qid)
);
create index on nytaar.answers (game_id, qid);
create index on nytaar.answers (qid);

alter table nytaar.config enable row level security;
alter table nytaar.questions enable row level security;
alter table nytaar.games enable row level security;
alter table nytaar.teams enable row level security;
alter table nytaar.answers enable row level security;

-- Points per answer. Correct = 100, first correct = +25, joker doubles,
-- closest number = 100, final question = 100 + stake or - stake.
create function nytaar.points(p_game uuid)
returns table (team_id uuid, idx int, correct boolean, pts int)
language sql stable set search_path = '' as $$
  with a as (
    select an.team_id, array_position(g.qids, an.qid) - 1 as idx, q.kind, an.joker, an.stake, an.at,
      case when q.kind = 'closest'
        then abs(an.value - q.answer) = min(abs(an.value - q.answer)) over (partition by an.qid)
        else an.value = q.answer end as ok
    from nytaar.answers an
    join nytaar.games g on g.id = an.game_id
    join nytaar.questions q on q.id = an.qid
    where an.game_id = p_game
  ), b as (
    select a.*, a.ok and a.at = min(a.at) filter (where a.ok) over (partition by a.idx) as first_ok from a
  )
  select b.team_id, b.idx, b.ok,
    case when b.kind = 'wager' then case when b.ok then 100 + b.stake else -b.stake end
         when not b.ok then 0
         else (100 + case when b.kind in ('mc','tf') and b.first_ok then 25 else 0 end)
              * case when b.joker then 2 else 1 end
    end::int
  from b
$$;

create function nytaar.state(p_game uuid, p_team uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  g nytaar.games; q nytaar.questions; ph text; res jsonb; live boolean; rev boolean;
begin
  select * into g from nytaar.games where id = p_game;
  if not found then return null; end if;
  ph := case when g.phase = 'timer' and clock_timestamp() > g.deadline then 'closed' else g.phase end;
  live := ph in ('read','timer','closed');
  rev := ph = 'reveal';
  select * into q from nytaar.questions where id = g.qids[g.qidx + 1];

  res := jsonb_build_object(
    'game', g.id, 'version', g.version, 'phase', ph, 'idx', g.qidx,
    'total', cardinality(g.qids),
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'phaseAt', floor(extract(epoch from g.phase_at) * 1000),
    'deadline', floor(extract(epoch from g.deadline) * 1000));

  if live or rev then
    res := res || jsonb_build_object('q', jsonb_build_object(
      'kind', q.kind, 'category', q.category, 'options', q.options,
      'parts', case when rev then q.parts else q.parts[1:g.part] end,
      'nparts', cardinality(q.parts),
      'min', q.num_min, 'max', q.num_max, 'step', q.num_step, 'start', q.num_start, 'unit', q.unit));
  end if;
  if rev then res := res || jsonb_build_object('answer', q.answer, 'fact', q.fact); end if;

  res := res || jsonb_build_object('teams', coalesce((
    select jsonb_agg(
      jsonb_build_object('name', t.name)
      || case when live then jsonb_build_object('answered', a.team_id is not null) else '{}' end
      || case when rev then jsonb_build_object(
           'value', a.value, 'joker', coalesce(a.joker, false), 'stake', a.stake,
           'correct', coalesce(p.correct, false), 'pts', coalesce(p.pts, 0), 'before', coalesce(s.before, 0)) else '{}' end
      || case when ph = 'end' then jsonb_build_object('score', coalesce(s.score, 0), 'right', coalesce(s.n, 0)) else '{}' end
      order by t.created_at)
    from nytaar.teams t
    left join nytaar.answers a on a.team_id = t.id and a.qid = q.id
    left join nytaar.points(g.id) p on p.team_id = t.id and p.idx = g.qidx
    left join (select team_id, sum(pts) filter (where idx < g.qidx) as before, sum(pts) as score,
                      count(*) filter (where correct) as n
               from nytaar.points(g.id) group by team_id) s on s.team_id = t.id
    where t.game_id = g.id), '[]'));

  if p_team is not null then
    res := res || (select jsonb_build_object('me', jsonb_build_object(
        'name', t.name,
        'jokerUsed', exists (select 1 from nytaar.answers x where x.team_id = t.id and x.joker),
        'mine', (select jsonb_build_object('value', a.value, 'joker', a.joker, 'stake', a.stake)
                 from nytaar.answers a where a.team_id = t.id and a.qid = q.id)))
      from nytaar.teams t where t.id = p_team);
  end if;
  return res;
end $$;

-- Host screen: 'state', 'new', or 'next' (moves the show one step forward).
create function public.nytaar_host(p_key text, p_action text, p_version int default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g nytaar.games; ids int[]; nparts int; k text; everyone boolean; v text; i int; pt int; dl timestamptz;
begin
  if not exists (select 1 from nytaar.config where host_key = p_key) then
    raise exception 'Forkert værtsnøgle' using errcode = '28000';
  end if;
  if p_action = 'new' then
    select array_agg(id order by pos) into ids from nytaar.questions where active;
    if ids is null then raise exception 'Ingen spørgsmål'; end if;
    insert into nytaar.games (code, qids)
      values (lpad((floor(random() * 9000) + 1000)::int::text, 4, '0'), ids) returning * into g;
  else
    select * into g from nytaar.games order by created_at desc limit 1 for update;
    if not found then return null; end if;
  end if;

  if p_action = 'next' and p_version = g.version then
    v := g.phase; i := g.qidx; pt := g.part; dl := null;
    if v = 'timer' and clock_timestamp() > g.deadline then v := 'closed'; end if;
    if v = 'lobby' then
      if not exists (select 1 from nytaar.teams where game_id = g.id) then raise exception 'Ingen hold endnu'; end if;
      v := 'read';
    elsif v = 'read' then
      select cardinality(parts), kind into nparts, k from nytaar.questions where id = g.qids[i + 1];
      select not exists (select 1 from nytaar.teams t where t.game_id = g.id and not exists
        (select 1 from nytaar.answers a where a.team_id = t.id and a.qid = g.qids[i + 1])) into everyone;
      if pt < nparts then pt := pt + 1;
      elsif everyone then v := 'closed';
      else v := 'timer'; dl := clock_timestamp() + case when k in ('closest','wager') then interval '45 seconds' else interval '30 seconds' end;
      end if;
    elsif v = 'timer' then v := 'closed';
    elsif v = 'closed' then
      if i + 1 < cardinality(g.qids) then i := i + 1; pt := 1; v := 'read';
      else v := 'intro'; i := 0; end if;
    elsif v = 'intro' then v := 'reveal'; i := 0;
    elsif v = 'reveal' then
      if i + 1 < cardinality(g.qids) then i := i + 1; else v := 'end'; end if;
    end if;
    update nytaar.games set phase = v, qidx = i, part = pt, deadline = dl,
      phase_at = clock_timestamp(), version = version + 1 where id = g.id;
  end if;
  return nytaar.state(g.id, null) || jsonb_build_object('code', g.code);
end $$;

-- A team joins, or gets back in with the same name if the phone was lost.
create function public.nytaar_join(p_code text, p_name text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare g nytaar.games; nm text := left(regexp_replace(trim(p_name), '\s+', ' ', 'g'), 22); tk uuid;
begin
  select * into g from nytaar.games order by created_at desc limit 1 for update;
  if not found or g.code <> trim(p_code) then raise exception 'Koden passer ikke. Tjek skærmen.'; end if;
  if nm = '' or nm is null then raise exception 'Skriv et holdnavn'; end if;
  select token into tk from nytaar.teams where game_id = g.id and lower(name) = lower(nm);
  if found then return tk; end if;
  if g.phase <> 'lobby' then raise exception 'Quizzen er i gang. Skriv jeres holdnavn præcis som før for at komme ind igen.'; end if;
  if (select count(*) from nytaar.teams where game_id = g.id) >= 12 then raise exception 'Der er ikke plads til flere hold'; end if;
  insert into nytaar.teams (game_id, name) values (g.id, nm) returning token into tk;
  return tk;
end $$;

create function public.nytaar_state(p_token uuid)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select nytaar.state(t.game_id, t.id) from nytaar.teams t
  where t.token = p_token
    and t.game_id = (select id from nytaar.games order by created_at desc limit 1)
$$;

-- First answer is final. A second try is ignored.
create function public.nytaar_answer(p_token uuid, p_idx int, p_value numeric, p_joker boolean default false, p_stake int default 0)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t nytaar.teams; g nytaar.games; q nytaar.questions; jk boolean;
begin
  select * into t from nytaar.teams where token = p_token;
  if not found then raise exception 'Holdet findes ikke'; end if;
  select * into g from nytaar.games where id = t.game_id for update;
  if g.qidx <> p_idx or not (g.phase = 'read' or (g.phase = 'timer' and clock_timestamp() <= g.deadline + interval '700 milliseconds')) then
    return nytaar.state(g.id, t.id);
  end if;
  select * into q from nytaar.questions where id = g.qids[g.qidx + 1];
  if p_value is null
     or (q.kind = 'closest' and (p_value < q.num_min or p_value > q.num_max))
     or (q.kind <> 'closest' and not (p_value >= 0 and p_value < cardinality(q.options) and p_value = trunc(p_value)))
     or (q.kind = 'wager' and coalesce(p_stake, -1) not in (0, 100, 200, 300)) then
    raise exception 'Ugyldigt svar';
  end if;
  jk := coalesce(p_joker, false) and q.kind <> 'wager'
        and not exists (select 1 from nytaar.answers where team_id = t.id and joker);
  insert into nytaar.answers (game_id, team_id, qid, value, joker, stake)
    values (g.id, t.id, q.id, p_value, jk, case when q.kind = 'wager' then p_stake else 0 end)
    on conflict do nothing;
  if g.phase = 'timer' and not exists (select 1 from nytaar.teams x where x.game_id = g.id and not exists
      (select 1 from nytaar.answers a where a.team_id = x.id and a.qid = q.id)) then
    update nytaar.games set phase = 'closed', deadline = null, phase_at = clock_timestamp(), version = version + 1 where id = g.id;
  end if;
  return nytaar.state(g.id, t.id);
end $$;

revoke all on all functions in schema nytaar from public, anon, authenticated;
revoke all on function public.nytaar_host(text, text, int), public.nytaar_join(text, text),
  public.nytaar_state(uuid), public.nytaar_answer(uuid, int, numeric, boolean, int) from public, anon, authenticated;
grant execute on function public.nytaar_host(text, text, int), public.nytaar_join(text, text),
  public.nytaar_state(uuid), public.nytaar_answer(uuid, int, numeric, boolean, int) to anon;
