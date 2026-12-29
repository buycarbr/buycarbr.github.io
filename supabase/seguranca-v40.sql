-- ============================================================================
-- BUY CAR — correções de segurança v40 (2026-12-28)
-- IDEMPOTENTE. Aplicar depois de schema.sql, google.sql,
-- cadastro-completo.sql e revisao-geral.sql.
--
-- A2 anti-spam de interesses; M1 campos sensíveis do perfil;
-- M3 URLs de fotos restritas; A1 formato versionado do hash de CPF;
-- M7 trava contra zero admins; limites/formato e VALIDATE CONSTRAINT.
-- Fotos ilustrativas da vitrine permanecem: URLs próprias do site são
-- aceitas junto das URLs públicas do bucket fotos-carros.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Formato versionado do CPF: legado (64 hex) ou v2:<64 hex> (HMAC servidor)
-- ----------------------------------------------------------------------------
alter table public.perfis drop constraint if exists perfis_cpf_hash_formato;
alter table public.perfis
  add constraint perfis_cpf_hash_formato
  check (cpf_hash is null or cpf_hash ~ '^([0-9a-f]{64}|v2:[0-9a-f]{64})$')
  not valid;

-- ----------------------------------------------------------------------------
-- 2. Limites de tamanho/formato (perfis, interesses e veículos)
-- ----------------------------------------------------------------------------
do $$
declare
  item record;
begin
  for item in
    select * from (values
      ('perfis', 'perfis_nome_tamanho',
       'char_length(trim(nome)) between 2 and 120'),
      ('perfis', 'perfis_genero_tamanho',
       'genero is null or char_length(genero) <= 40'),
      ('perfis', 'perfis_instagram_formato',
       'instagram is null or instagram ~ ''^[A-Za-z0-9._]{1,30}$'''),
      ('perfis', 'perfis_logradouro_tamanho',
       'logradouro is null or char_length(logradouro) <= 160'),
      ('perfis', 'perfis_numero_tamanho',
       'numero is null or char_length(numero) <= 20'),
      ('perfis', 'perfis_complemento_tamanho',
       'complemento is null or char_length(complemento) <= 80'),
      ('perfis', 'perfis_bairro_tamanho',
       'bairro is null or char_length(bairro) <= 80'),
      ('perfis', 'perfis_cidade_tamanho',
       'cidade is null or char_length(cidade) <= 80'),
      ('perfis', 'perfis_uf_formato',
       'uf is null or uf in (''AC'',''AL'',''AP'',''AM'',''BA'',''CE'',''DF'',''ES'',''GO'',''MA'',''MT'',''MS'',''MG'',''PA'',''PB'',''PR'',''PE'',''PI'',''RJ'',''RN'',''RS'',''RO'',''RR'',''SC'',''SP'',''SE'',''TO'')'),
      ('interesses', 'interesses_nome_tamanho',
       'nome is null or char_length(nome) <= 120'),
      ('interesses', 'interesses_contato_tamanho',
       'contato is null or char_length(contato) <= 254'),
      ('interesses', 'interesses_mensagem_tamanho',
       'mensagem is null or char_length(mensagem) <= 1000'),
      ('veiculos', 'veiculos_marca_tamanho',
       'char_length(trim(marca)) between 1 and 80'),
      ('veiculos', 'veiculos_modelo_tamanho',
       'char_length(trim(modelo)) between 1 and 100'),
      ('veiculos', 'veiculos_versao_tamanho',
       'versao is null or char_length(versao) <= 120'),
      ('veiculos', 'veiculos_textos_tamanho',
       '(cambio is null or char_length(cambio) <= 40) and (combustivel is null or char_length(combustivel) <= 40) and (cor is null or char_length(cor) <= 40) and (carroceria is null or char_length(carroceria) <= 40) and (cidade is null or char_length(cidade) <= 80)'),
      ('veiculos', 'veiculos_descricao_tamanho',
       'descricao is null or char_length(descricao) <= 5000'),
      ('veiculos', 'veiculos_whatsapp_formato',
       'whatsapp is null or whatsapp ~ ''^[0-9]{10,11}$'''),
      ('veiculos', 'veiculos_uf_formato',
       'uf is null or uf in (''AC'',''AL'',''AP'',''AM'',''BA'',''CE'',''DF'',''ES'',''GO'',''MA'',''MT'',''MS'',''MG'',''PA'',''PB'',''PR'',''PE'',''PI'',''RJ'',''RN'',''RS'',''RO'',''RR'',''SC'',''SP'',''SE'',''TO'')'),
      ('veiculos', 'veiculos_fotos_quantidade',
       'cardinality(fotos) <= 6'),
      ('veiculos', 'veiculos_equipamentos_quantidade',
       'cardinality(equipamentos) <= 50')
    ) as t(tabela, nome, regra)
  loop
    if not exists (
      select 1 from pg_constraint
       where conname = item.nome
         and conrelid = ('public.' || item.tabela)::regclass
    ) then
      execute format(
        'alter table public.%I add constraint %I check (%s) not valid',
        item.tabela, item.nome, item.regra
      );
    end if;
  end loop;
end
$$;

-- Valida as constraints antigas e novas contra os dados existentes.
-- (Conferido antes da aplicação: 2 perfis e 13 veículos dentro dos formatos.)
do $$
declare
  item record;
begin
  for item in
    select c.conname, c.conrelid::regclass as tabela
      from pg_constraint c
     where c.conrelid in (
             'public.perfis'::regclass,
             'public.veiculos'::regclass,
             'public.interesses'::regclass
           )
       and c.contype = 'c'
       and not c.convalidated
  loop
    execute format('alter table %s validate constraint %I',
                   item.tabela, item.conname);
  end loop;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. M1 — CPF/consentimento não mudam pelo próprio usuário depois de gravados
-- ----------------------------------------------------------------------------
create or replace function public.proteger_campos_sensiveis_perfil()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- service_role/SQL Editor/trigger de cadastro podem gravar; o usuário
  -- comum (authenticated) só preenche o que ainda está vazio.
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.cpf_hash is not null then
      new.cpf_hash := old.cpf_hash;
    end if;
    if old.cpf_mascarado is not null then
      new.cpf_mascarado := old.cpf_mascarado;
    end if;
    if old.consentimento_lgpd_em is not null then
      new.consentimento_lgpd_em := old.consentimento_lgpd_em;
    elsif new.consentimento_lgpd_em is not null then
      -- Consentimento novo nasce com o relógio do servidor, não do cliente.
      new.consentimento_lgpd_em := now();
    end if;
  elsif tg_op = 'INSERT' and new.consentimento_lgpd_em is not null then
    new.consentimento_lgpd_em := now();
  end if;

  return new;
end;
$$;

revoke all on function public.proteger_campos_sensiveis_perfil()
  from public, anon, authenticated;

drop trigger if exists trg_perfis_proteger_campos_sensiveis on public.perfis;
create trigger trg_perfis_proteger_campos_sensiveis
  before insert or update of cpf_hash, cpf_mascarado, consentimento_lgpd_em
  on public.perfis
  for each row
  execute function public.proteger_campos_sensiveis_perfil();

-- ----------------------------------------------------------------------------
-- 4. Cadastro: metadados saneados/limitados antes de virar perfil (B4)
-- ----------------------------------------------------------------------------
create or replace function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nascimento date;
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_cpf_hash text := nullif(v_meta ->> 'cpf_hash', '');
  v_cpf_mascarado text := nullif(v_meta ->> 'cpf_mascarado', '');
  v_instagram text := nullif(v_meta ->> 'instagram', '');
  v_telefone text := nullif(v_meta ->> 'telefone', '');
  v_cep text := nullif(v_meta ->> 'cep', '');
  v_uf text := upper(nullif(v_meta ->> 'uf', ''));
begin
  begin
    v_nascimento := nullif(v_meta ->> 'nascimento', '')::date;
  exception
    when others then
      v_nascimento := null;
  end;
  if v_nascimento is not null
     and v_nascimento > (current_date - interval '18 years')::date then
    v_nascimento := null;
  end if;
  if v_cpf_hash is not null
     and v_cpf_hash !~ '^([0-9a-f]{64}|v2:[0-9a-f]{64})$' then
    v_cpf_hash := null;
  end if;
  if v_cpf_mascarado is not null
     and v_cpf_mascarado !~ '^\*\*\*\.[0-9]{3}\.\*\*\*-\*\*$' then
    v_cpf_mascarado := null;
  end if;
  if v_instagram is not null and v_instagram !~ '^[A-Za-z0-9._]{1,30}$' then
    v_instagram := null;
  end if;
  if v_telefone is not null and v_telefone !~ '^[0-9]{10,11}$' then
    v_telefone := null;
  end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then
    v_cep := null;
  end if;
  if v_uf is not null and v_uf not in (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
    'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
  ) then
    v_uf := null;
  end if;

  insert into public.perfis (
    id, nome, cpf_mascarado, cpf_hash, nascimento,
    consentimento_lgpd_em, instagram, genero, telefone, cep,
    logradouro, numero, complemento, bairro, cidade, uf, mostrar_contato
  )
  values (
    new.id,
    left(coalesce(
      nullif(trim(v_meta ->> 'nome'), ''),
      nullif(trim(v_meta ->> 'full_name'), ''),
      nullif(trim(v_meta ->> 'name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Usuário'
    ), 120),
    v_cpf_mascarado,
    v_cpf_hash,
    v_nascimento,
    case
      when lower(coalesce(v_meta ->> 'consentimento', '')) = 'true'
        then now()
      else null
    end,
    v_instagram,
    left(nullif(v_meta ->> 'genero', ''), 40),
    v_telefone,
    v_cep,
    left(nullif(v_meta ->> 'logradouro', ''), 160),
    left(nullif(v_meta ->> 'numero', ''), 20),
    left(nullif(v_meta ->> 'complemento', ''), 80),
    left(nullif(v_meta ->> 'bairro', ''), 80),
    left(nullif(v_meta ->> 'cidade', ''), 80),
    v_uf,
    lower(coalesce(v_meta ->> 'mostrar_contato', '')) = 'true'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.criar_perfil_novo_usuario()
  from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. A2 — anti-spam de interesses + nome/contato amarrados ao perfil
-- ----------------------------------------------------------------------------
create index if not exists idx_interesses_comprador_criado
  on public.interesses (comprador_id, criado_em desc);
create index if not exists idx_interesses_comprador_veiculo_criado
  on public.interesses (comprador_id, veiculo_id, criado_em desc);

create or replace function public.proteger_interesse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome text;
  v_telefone text;
  v_email text;
  v_total_dia integer;
begin
  if new.comprador_id is null then
    raise exception 'interesse_sem_comprador'
      using errcode = 'P0001';
  end if;

  -- Serializa inserções simultâneas do mesmo comprador (sem corrida).
  perform pg_advisory_xact_lock(
    hashtextextended('buycar-interesse:' || new.comprador_id::text, 0)
  );

  select p.nome, p.telefone
    into v_nome, v_telefone
    from public.perfis p
   where p.id = new.comprador_id;
  select u.email into v_email from auth.users u where u.id = new.comprador_id;

  if v_nome is null then
    raise exception 'interesse_sem_perfil'
      using errcode = 'P0001';
  end if;

  -- Nome/contato vêm do cadastro, nunca do texto livre do cliente.
  new.nome := left(v_nome, 120);
  new.contato := left(coalesce(nullif(v_telefone, ''), v_email), 254);
  new.mensagem := left(nullif(trim(coalesce(new.mensagem, '')), ''), 1000);
  new.criado_em := now();

  if exists (
    select 1
      from public.interesses i
     where i.comprador_id = new.comprador_id
       and i.veiculo_id = new.veiculo_id
       and i.criado_em >= now() - interval '24 hours'
  ) then
    raise exception 'interesse_duplicado_24h'
      using errcode = 'P0001';
  end if;

  select count(*)
    into v_total_dia
    from public.interesses i
   where i.comprador_id = new.comprador_id
     and i.criado_em >= now() - interval '24 hours';

  if v_total_dia >= 10 then
    raise exception 'interesse_limite_diario'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.proteger_interesse()
  from public, anon, authenticated;

drop trigger if exists trg_interesses_proteger on public.interesses;
create trigger trg_interesses_proteger
  before insert on public.interesses
  for each row
  execute function public.proteger_interesse();

-- ----------------------------------------------------------------------------
-- 6. M3 — fotos só do bucket próprio ou dos assets do próprio site
-- ----------------------------------------------------------------------------
create or replace function public.validar_urls_fotos_veiculo()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_url text;
  v_padrao constant text :=
    '^(assets/|icons/|https://buycarbr\.github\.io/(assets|icons)/|https://cizwzavciczrrmpssfho\.supabase\.co/storage/v1/object/public/fotos-carros/)';
begin
  if new.foto_url is not null and new.foto_url !~ v_padrao then
    raise exception 'foto_url_nao_permitida'
      using errcode = 'P0001';
  end if;
  foreach v_url in array coalesce(new.fotos, '{}'::text[])
  loop
    if v_url is null or v_url !~ v_padrao then
      raise exception 'foto_url_nao_permitida'
        using errcode = 'P0001';
    end if;
  end loop;
  if exists (
    select 1 from unnest(coalesce(new.equipamentos, '{}'::text[])) e
     where char_length(e) > 80
  ) then
    raise exception 'equipamento_muito_longo'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.validar_urls_fotos_veiculo()
  from public, anon, authenticated;

drop trigger if exists trg_veiculos_validar_fotos on public.veiculos;
create trigger trg_veiculos_validar_fotos
  before insert or update of foto_url, fotos, equipamentos
  on public.veiculos
  for each row
  execute function public.validar_urls_fotos_veiculo();

-- ----------------------------------------------------------------------------
-- 7. A1 — limite de tentativas da Edge Function cpf-hash (por chave opaca)
-- ----------------------------------------------------------------------------
create table if not exists public.cpf_hash_tentativas (
  id bigint generated always as identity primary key,
  chave text not null,
  criado_em timestamptz not null default now()
);
create index if not exists idx_cpf_hash_tentativas_chave_criado
  on public.cpf_hash_tentativas (chave, criado_em desc);
alter table public.cpf_hash_tentativas enable row level security;
revoke all on table public.cpf_hash_tentativas
  from public, anon, authenticated;

create or replace function public.registrar_tentativa_cpf_hash(p_chave text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  if p_chave is null or char_length(p_chave) not between 16 and 128 then
    return false;
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('buycar-cpf-hash:' || p_chave, 0)
  );
  delete from public.cpf_hash_tentativas
   where chave = p_chave
     and criado_em < now() - interval '2 hours';
  select count(*)
    into v_total
    from public.cpf_hash_tentativas
   where chave = p_chave
     and criado_em >= now() - interval '1 hour';
  if v_total >= 60 then
    return false;
  end if;
  insert into public.cpf_hash_tentativas (chave) values (p_chave);
  return true;
end;
$$;

revoke all on function public.registrar_tentativa_cpf_hash(text)
  from public, anon, authenticated;
grant execute on function public.registrar_tentativa_cpf_hash(text)
  to service_role;

-- ----------------------------------------------------------------------------
-- 8. M7 — trava transacional/reserva contra zero admins
-- ----------------------------------------------------------------------------
create table if not exists public.admin_operacao_reserva (
  id smallint primary key check (id = 1),
  token uuid not null,
  alvo_id uuid not null,
  operacao text not null,
  expira_em timestamptz not null
);
alter table public.admin_operacao_reserva enable row level security;
revoke all on table public.admin_operacao_reserva
  from public, anon, authenticated;

create or replace function public.reservar_operacao_admin(
  p_alvo_id uuid,
  p_operacao text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_alvo_admin boolean;
  v_total_admins integer;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('buycar-admin-operacao', 0)
  );
  delete from public.admin_operacao_reserva where expira_em <= now();
  if exists (select 1 from public.admin_operacao_reserva where id = 1) then
    raise exception 'operacao_admin_em_andamento' using errcode = 'P0001';
  end if;

  select coalesce(p.is_admin, false)
    into v_alvo_admin
    from public.perfis p
   where p.id = p_alvo_id;
  select count(*) into v_total_admins
    from public.perfis where is_admin = true;
  if coalesce(v_alvo_admin, false) and v_total_admins <= 1 then
    raise exception 'ultimo_admin' using errcode = 'P0001';
  end if;

  insert into public.admin_operacao_reserva
    (id, token, alvo_id, operacao, expira_em)
  values
    (1, v_token, p_alvo_id, left(coalesce(p_operacao, 'admin'), 40),
     now() + interval '2 minutes');
  return v_token;
end;
$$;

create or replace function public.liberar_operacao_admin(p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.admin_operacao_reserva where token = p_token;
end;
$$;

create or replace function public.definir_admin_seguro(
  p_alvo_id uuid,
  p_admin boolean,
  p_nome_reserva text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_alvo_admin boolean;
  v_total_admins integer;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('buycar-admin-operacao', 0)
  );
  delete from public.admin_operacao_reserva where expira_em <= now();
  if exists (select 1 from public.admin_operacao_reserva where id = 1) then
    raise exception 'operacao_admin_em_andamento' using errcode = 'P0001';
  end if;

  select coalesce(p.is_admin, false)
    into v_alvo_admin
    from public.perfis p
   where p.id = p_alvo_id;
  select count(*) into v_total_admins
    from public.perfis where is_admin = true;
  if not p_admin and coalesce(v_alvo_admin, false)
     and v_total_admins <= 1 then
    raise exception 'ultimo_admin' using errcode = 'P0001';
  end if;

  -- A reserva vive só nesta transação: uma operação concorrente espera
  -- o commit/rollback e então enxerga a contagem já atualizada.
  insert into public.admin_operacao_reserva
    (id, token, alvo_id, operacao, expira_em)
  values
    (1, v_token, p_alvo_id, 'definir_admin', now() + interval '2 minutes');

  insert into public.perfis (id, nome, is_admin)
  values (p_alvo_id, left(coalesce(nullif(trim(p_nome_reserva), ''), 'Usuário'), 120), p_admin)
  on conflict (id) do update set is_admin = excluded.is_admin;

  delete from public.admin_operacao_reserva where token = v_token;
end;
$$;

revoke all on function public.reservar_operacao_admin(uuid, text)
  from public, anon, authenticated;
revoke all on function public.liberar_operacao_admin(uuid)
  from public, anon, authenticated;
revoke all on function public.definir_admin_seguro(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.reservar_operacao_admin(uuid, text)
  to service_role;
grant execute on function public.liberar_operacao_admin(uuid)
  to service_role;
grant execute on function public.definir_admin_seguro(uuid, boolean, text)
  to service_role;
