-- "Mi día": espacio propio, fuera de la API pública de Supabase.
-- Solo entra la función mi-dia, por conexión directa a la base de datos.
create schema mi_dia;
revoke all on schema mi_dia from public, anon, authenticated;

create table mi_dia.accounts (
  id text primary key,
  name text not null,
  role text not null check (role in ('admin', 'user')),
  pin text not null,
  pin_version bigint not null,
  sort_order double precision not null default 0,
  attempts integer not null default 0,
  lock_level integer not null default 0,
  locked_until bigint not null default 0,
  created text not null,
  updated text not null
);

create table mi_dia.sessions (
  token text primary key,
  account_id text not null references mi_dia.accounts (id) on delete cascade,
  pin_version bigint not null,
  ttl bigint not null
);
create index sessions_account_id_idx on mi_dia.sessions (account_id);

-- Sin clave foránea: si se elimina una cuenta, su historial se conserva 90 días.
create table mi_dia.datasets (
  account_id text primary key,
  payload jsonb not null,
  updated timestamptz not null default now()
);
create table mi_dia.dataset_history (
  id bigint generated always as identity primary key,
  account_id text not null,
  payload jsonb not null,
  saved timestamptz not null default now()
);
create index dataset_history_account_idx on mi_dia.dataset_history (account_id, saved desc);

alter table mi_dia.accounts enable row level security;
alter table mi_dia.sessions enable row level security;
alter table mi_dia.datasets enable row level security;
alter table mi_dia.dataset_history enable row level security;

-- Guarda la versión anterior como máximo una vez por hora, y siempre antes de eliminar.
create function mi_dia.keep_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or not exists (
    select 1 from mi_dia.dataset_history h
    where h.account_id = old.account_id and h.saved > now() - interval '1 hour'
  ) then
    insert into mi_dia.dataset_history (account_id, payload) values (old.account_id, old.payload);
    delete from mi_dia.dataset_history where saved < now() - interval '90 days';
  end if;
  return null;
end $$;
revoke all on function mi_dia.keep_history() from public, anon, authenticated;
create trigger keep_history after update or delete on mi_dia.datasets
for each row execute function mi_dia.keep_history();
