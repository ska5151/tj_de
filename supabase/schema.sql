-- =========================================================
-- 텅장 디버깅 (tj-debug) · Supabase schema
-- Supabase 대시보드 > SQL Editor 에 전체 붙여넣고 실행하세요.
-- =========================================================

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  name text not null,
  phone text not null unique,
  email text not null unique,
  period_start_day int not null default 1 check (period_start_day between 1 and 28),
  created_at timestamptz not null default now()
);
-- 특정 월만 다른 시작일: { "YYYY-MM"(기간 시작 월): 시작일 }
alter table public.profiles add column if not exists period_overrides jsonb not null default '{}'::jsonb;

-- ---------- categories ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  type text not null check (type in ('out','in','move')),
  name text not null,
  budget bigint,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, type, name)
);

-- ---------- assets ----------
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  kind text not null default '입출금' check (kind in ('입출금','저축','신용카드','현금')),
  number text,           -- 계좌번호 / 카드번호 / 메모
  pay_day int,           -- 신용카드 결제일
  base_amount bigint not null default 0,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- transactions ----------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  type text not null check (type in ('out','in','move')),
  amount bigint not null check (amount > 0),
  date date not null,
  category_id uuid references public.categories(id) on delete set null,
  asset_id uuid references public.assets(id) on delete set null,
  to_asset_id uuid references public.assets(id) on delete set null, -- 이체 대상
  memo text,
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_date on public.transactions(user_id, date desc);
-- 기존 DB 마이그레이션: 해시태그 ('#' 없이 저장, 예: {여행,친구})
alter table public.transactions add column if not exists tags text[] not null default '{}';
create index if not exists transactions_tags on public.transactions using gin (tags);
-- 기존 DB 마이그레이션: 가계부에서 직접 고정지출로 체크한 내역 (고정관리 결제 체크로 등록된 내역은 fixed_payments 로 판별)
alter table public.transactions add column if not exists is_fixed boolean not null default false;

-- ---------- fixed expenses ----------
create table if not exists public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  day int check (day between 1 and 31), -- null = 유동 (결제일 일정하지 않음)
  amount bigint not null check (amount > 0),
  category_id uuid references public.categories(id) on delete set null,
  asset_id uuid references public.assets(id) on delete set null,
  memo text,
  start_period text, -- 'YYYY-MM' 적용 시작 달 (null = 처음부터)
  end_period text,   -- 'YYYY-MM' 적용 마지막 달 (null = 계속). 삭제 시 전달로 설정 → 지난 달 기록 유지
  series_id uuid,    -- 기간별로 나뉜 같은 고정지출 묶음 (null = 자기 id 가 묶음 id)
  created_at timestamptz not null default now()
);
-- 기존 DB 마이그레이션: 유동 결제일 · 메모 · 적용 기간
alter table public.fixed_expenses alter column day drop not null;
alter table public.fixed_expenses add column if not exists memo text;
alter table public.fixed_expenses add column if not exists start_period text;
alter table public.fixed_expenses add column if not exists end_period text;
alter table public.fixed_expenses add column if not exists series_id uuid;

-- 월별 결제 체크 (가계부 내역에는 등록되지 않음)
create table if not exists public.fixed_payments (
  fixed_id uuid not null references public.fixed_expenses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  period text not null, -- 'YYYY-MM'
  paid_at timestamptz not null default now(),
  -- 체크 시 가계부에 등록한 지출 내역. 가계부에서 내역을 지우면 체크도 함께 해제됨
  transaction_id uuid references public.transactions(id) on delete cascade,
  primary key (fixed_id, period)
);
alter table public.fixed_payments add column if not exists transaction_id uuid references public.transactions(id) on delete cascade;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.assets enable row level security;
alter table public.transactions enable row level security;
alter table public.fixed_expenses enable row level security;
alter table public.fixed_payments enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['categories','assets','transactions','fixed_expenses','fixed_payments'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- ---------- RPC: 중복확인 (로그인 전 호출) ----------
create or replace function public.check_unique(field text, val text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if field = 'username' then
    return not exists (select 1 from profiles where lower(username) = lower(val));
  elsif field = 'phone' then
    return not exists (select 1 from profiles where regexp_replace(phone, '\D', '', 'g') = regexp_replace(val, '\D', '', 'g'));
  elsif field = 'email' then
    return not exists (select 1 from profiles where lower(email) = lower(val))
       and not exists (select 1 from auth.users where lower(email) = lower(val));
  end if;
  raise exception 'invalid field';
end $$;

-- ---------- RPC: 아이디 로그인 ----------
-- 아이디 + 비밀번호가 맞을 때만 이메일을 돌려줌 (아이디만으로 이메일을 알아낼 수 없게)
-- 같은 아이디로 15분 안에 10번 틀리면 잠시 막음 (비밀번호 무차별 대입 방지)
create table if not exists public.login_attempts (
  username text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists login_attempts_user_time on public.login_attempts(username, attempted_at desc);
alter table public.login_attempts enable row level security; -- 정책 없음 → 아래 함수로만 접근
revoke all on public.login_attempts from anon, authenticated;

create or replace function public.login_email(uname text, pw text)
returns text
language plpgsql security definer set search_path = public, extensions
as $$
declare
  u text := lower(trim(uname));
  em text;
  hash text;
begin
  if (select count(*) from login_attempts
      where username = u and attempted_at > now() - interval '15 minutes') >= 10 then
    raise exception 'too_many_attempts';
  end if;

  select au.email, au.encrypted_password into em, hash
  from profiles p join auth.users au on au.id = p.id
  where lower(p.username) = u
  limit 1;

  if hash is not null and hash <> '' and crypt(pw, hash) = hash then
    delete from login_attempts where username = u;
    return em;
  end if;

  insert into login_attempts (username) values (u);
  delete from login_attempts where attempted_at < now() - interval '1 day';
  return null;
end $$;

-- 예전 함수: 아이디만으로 이메일 전체를 돌려줘서 삭제 (새 프론트 배포 후 실행)
drop function if exists public.email_for_username(text);

-- ---------- RPC: 아이디 찾기 (이메일 일부 마스킹) ----------
create or replace function public.find_username(p_name text, p_phone text)
returns text
language sql security definer set search_path = public
as $$
  select left(username, 2) || repeat('*', greatest(length(username) - 2, 0))
  from profiles
  where name = p_name and regexp_replace(phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g')
  limit 1;
$$;

grant execute on function public.check_unique(text, text) to anon, authenticated;
grant execute on function public.login_email(text, text) to anon, authenticated;
grant execute on function public.find_username(text, text) to anon, authenticated;

-- ---------- 회원가입 시 프로필 생성 ----------
-- 카테고리·자산은 계정별(user_id) 데이터이며, 신규 계정은 빈 상태로 시작 (설정에서 직접 추가)
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare m jsonb := new.raw_user_meta_data;
begin
  insert into profiles (id, username, name, phone, email)
  values (new.id, lower(m->>'username'), m->>'name', m->>'phone', new.email);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 자산별 현재 잔액 ----------
create or replace view public.asset_balances with (security_invoker = true) as
select a.id,
       a.base_amount + coalesce(sum(
         case
           when t.type = 'in'   and t.asset_id = a.id    then t.amount
           when t.type = 'out'  and t.asset_id = a.id    then -t.amount
           when t.type = 'move' and t.asset_id = a.id    then -t.amount
           when t.type = 'move' and t.to_asset_id = a.id then t.amount
           else 0
         end), 0) as balance
from public.assets a
left join public.transactions t on (t.asset_id = a.id or t.to_asset_id = a.id)
group by a.id, a.base_amount;

grant select on public.asset_balances to authenticated;
