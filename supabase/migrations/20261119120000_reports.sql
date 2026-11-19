-- Report archive: report files (monthly / quarterly / yearly) grouped by a report type, stored in a separate
-- private bucket "report-files".
--
-- Access (RLS): admin only — everything. Managers and employees see nothing here.
-- Purely additive: no existing table or policy is changed.

-- ---------------------------------------------------------------- tables

create table public.report_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 120),
  is_active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  type_id uuid not null references public.report_types (id) on delete restrict,
  period_kind text not null check (period_kind in ('month', 'quarter', 'year')),
  -- First day of the month / quarter / year the report covers.
  period_start date not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  note text check (char_length(note) <= 1000),
  name text not null check (char_length(btrim(name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (extract(day from period_start) = 1),
  check (period_kind <> 'quarter' or extract(month from period_start) in (1, 4, 7, 10)),
  check (period_kind <> 'year' or extract(month from period_start) = 1)
);
create index reports_period_start_idx on public.reports (period_start);
create index reports_type_id_idx on public.reports (type_id);

create trigger report_types_updated_at before update on public.report_types
  for each row execute function private.set_updated_at();
create trigger reports_updated_at before update on public.reports
  for each row execute function private.set_updated_at();

-- A report's file location never changes after upload.
create function private.guard_report_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.storage_path is distinct from old.storage_path then
    raise exception 'Тайлангийн файлын байршлыг өөрчлөх боломжгүй.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger reports_guard before update on public.reports
  for each row execute function private.guard_report_update();
grant execute on function private.guard_report_update() to authenticated, service_role;

-- ---------------------------------------------------------------- RLS

alter table public.report_types enable row level security;
alter table public.reports enable row level security;

create policy "report_types: admin read" on public.report_types for select to authenticated
  using (private.is_admin());
create policy "report_types: admin insert" on public.report_types for insert to authenticated
  with check (private.is_admin());
create policy "report_types: admin update" on public.report_types for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
create policy "report_types: admin delete" on public.report_types for delete to authenticated
  using (private.is_admin());

create policy "reports: admin read" on public.reports for select to authenticated
  using (private.is_admin());
create policy "reports: admin insert" on public.reports for insert to authenticated
  with check (private.is_admin());
create policy "reports: admin update" on public.reports for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
create policy "reports: admin delete" on public.reports for delete to authenticated
  using (private.is_admin());

-- ---------------------------------------------------------------- Storage

insert into storage.buckets (id, name, public, file_size_limit)
values ('report-files', 'report-files', false, 52428800)
on conflict (id) do nothing;

create policy "report-files: admin read" on storage.objects for select to authenticated
  using (bucket_id = 'report-files' and private.is_admin());
create policy "report-files: admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'report-files' and private.is_admin());
create policy "report-files: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'report-files' and private.is_admin());
