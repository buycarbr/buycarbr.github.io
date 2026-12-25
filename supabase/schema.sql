-- ============================================================================
-- BUY CAR — schema do banco de dados (Supabase / PostgreSQL)
-- ============================================================================
-- Como usar: cole este arquivo inteiro no SQL Editor do Supabase e execute.
--
-- IDEMPOTENTE: pode executar de novo sem erro e sem duplicar dados.
--   * tabelas/índices: CREATE ... IF NOT EXISTS
--   * políticas: DROP POLICY IF EXISTS antes de cada CREATE POLICY
--   * funções/view: CREATE OR REPLACE
--   * bucket e seed: ON CONFLICT (não duplica)
-- Atenção: se uma tabela já existir com colunas diferentes, o CREATE TABLE
-- IF NOT EXISTS não altera a tabela antiga (ele só cria quando não existe).
--
-- No cadastro (supabase.auth.signUp), envie em options.data APENAS:
--   nome, cpf_mascarado, cpf_hash, nascimento ('AAAA-MM-DD'),
--   consentimento ('true' ou true) e instagram (opcional).
-- NUNCA envie o CPF completo nos metadados: só a versão mascarada e o hash.
-- O trigger da seção 5 cria a linha em public.perfis a partir desses dados.
-- ============================================================================


-- ============================================================================
-- 1. Extensões
-- ============================================================================
-- gen_random_uuid() já é nativo do PostgreSQL 13+, mas o pgcrypto fica
-- disponível para usos futuros (ex.: digest para conferir hash de CPF).
create extension if not exists pgcrypto with schema extensions;


-- ============================================================================
-- 2. Tabelas
-- ============================================================================

-- Perfil público/privado de cada usuário do Supabase Auth.
-- cpf_hash é ÚNICO (impede dois perfis com o mesmo CPF) e NUNCA deve ser
-- exposto para outros usuários — ver políticas da seção 4 e a view mínima.
create table if not exists public.perfis (
  id                   uuid primary key references auth.users (id) on delete cascade,
  nome                 text not null,
  cpf_mascarado        text,
  cpf_hash             text unique,
  nascimento           date,
  consentimento_lgpd_em timestamptz,
  instagram            text,
  is_admin             boolean not null default false,
  criado_em            timestamptz not null default now()
);

-- Anúncios de veículos. vendedor_id nulo = carro da vitrine inicial (seed)
-- ou anúncio cujo vendedor apagou a conta (ON DELETE SET NULL).
create table if not exists public.veiculos (
  id            uuid primary key default gen_random_uuid(),
  vendedor_id   uuid references public.perfis (id) on delete set null,
  marca         text not null,
  modelo        text not null,
  versao        text,
  ano           int not null,
  km            int not null default 0,
  cambio        text,
  combustivel   text,
  preco         numeric(12,2) not null,
  descricao     text,
  equipamentos  text[] not null default '{}',
  foto_url      text,
  fotos         text[] not null default '{}',
  whatsapp      text,
  cidade        text,
  uf            text,
  destaque      boolean not null default false,
  status        text not null default 'ativo'
                check (status in ('ativo', 'pausado', 'vendido')),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Carros favoritados por cada usuário.
create table if not exists public.favoritos (
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  veiculo_id uuid not null references public.veiculos (id) on delete cascade,
  criado_em  timestamptz not null default now(),
  primary key (usuario_id, veiculo_id)
);

-- Carros vistos recentemente por cada usuário (visto_em atualizado a cada
-- nova visita via upsert no front-end).
create table if not exists public.recentes (
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  veiculo_id uuid not null references public.veiculos (id) on delete cascade,
  visto_em   timestamptz not null default now(),
  primary key (usuario_id, veiculo_id)
);

-- Demonstrações de interesse ("Tenho interesse" / contato com o vendedor).
-- comprador_id pode ser nulo se o perfil do comprador for apagado depois.
create table if not exists public.interesses (
  id           uuid primary key default gen_random_uuid(),
  veiculo_id   uuid not null references public.veiculos (id) on delete cascade,
  comprador_id uuid references public.perfis (id) on delete set null,
  nome         text,
  contato      text,
  mensagem     text,
  criado_em    timestamptz not null default now()
);

-- Índices para as consultas mais comuns da vitrine/busca e das FKs.
create index if not exists idx_veiculos_status_preco
  on public.veiculos (status, preco);
create index if not exists idx_veiculos_marca
  on public.veiculos (marca);
create index if not exists idx_veiculos_vendedor
  on public.veiculos (vendedor_id);
create index if not exists idx_interesses_veiculo
  on public.interesses (veiculo_id);
create index if not exists idx_interesses_comprador
  on public.interesses (comprador_id);
create index if not exists idx_favoritos_veiculo
  on public.favoritos (veiculo_id);
create index if not exists idx_recentes_veiculo
  on public.recentes (veiculo_id);

-- Mantém veiculos.atualizado_em sempre com o horário da última alteração.
create or replace function public.atualizar_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

drop trigger if exists trg_veiculos_atualizado_em on public.veiculos;
create trigger trg_veiculos_atualizado_em
  before update on public.veiculos
  for each row
  execute function public.atualizar_atualizado_em();


-- ============================================================================
-- 3. Função auxiliar: o usuário logado é admin?
-- ============================================================================
-- SECURITY DEFINER: roda com os direitos do dono (postgres), que não sofre
-- RLS. Isso evita recursão infinita quando uma política de public.perfis
-- precisa consultar a própria public.perfis para saber se é admin.
-- Retorna false para visitante (auth.uid() nulo) e para quem não tem perfil.
create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin
       from public.perfis p
      where p.id = (select auth.uid())),
    false
  );
$$;

revoke all on function public.eh_admin() from public;
grant execute on function public.eh_admin() to anon, authenticated;


-- ============================================================================
-- 4. Row Level Security (RLS) e políticas
-- ============================================================================
-- RLS ligado em todas as tabelas: sem política que permita, nada passa
-- (exceto service_role e o SQL Editor, que ignoram RLS — nunca exponha a
-- chave service_role no front-end; use só a chave anon/publishable).
alter table public.perfis     enable row level security;
alter table public.veiculos   enable row level security;
alter table public.favoritos  enable row level security;
alter table public.recentes   enable row level security;
alter table public.interesses enable row level security;

-- Privilégios mínimos por papel (defesa em profundidade, além do RLS):
-- visitante (anon) só lê veículos; o restante exige login (authenticated).
revoke all on table public.perfis, public.veiculos, public.favoritos,
                    public.recentes, public.interesses
  from public, anon, authenticated;
grant select on table public.veiculos to anon;
grant select, insert, update, delete on table public.perfis     to authenticated;
grant select, insert, update, delete on table public.veiculos   to authenticated;
grant select, insert, update, delete on table public.favoritos  to authenticated;
grant select, insert, update, delete on table public.recentes   to authenticated;
grant select, insert, delete         on table public.interesses to authenticated;

-- ----------------------------------------------------------------------------
-- 4.1 veiculos
-- Políticas de SELECT se somam (OR): público vê só 'ativo'; o dono vê os
-- próprios em qualquer status; admin vê tudo.
-- ----------------------------------------------------------------------------
drop policy if exists "veiculos_select_publico" on public.veiculos;
create policy "veiculos_select_publico"
  on public.veiculos
  for select
  to anon, authenticated
  using (status = 'ativo');

drop policy if exists "veiculos_select_dono" on public.veiculos;
create policy "veiculos_select_dono"
  on public.veiculos
  for select
  to authenticated
  using (vendedor_id = (select auth.uid()));

drop policy if exists "veiculos_select_admin" on public.veiculos;
create policy "veiculos_select_admin"
  on public.veiculos
  for select
  to authenticated
  using ((select public.eh_admin()));

-- Só anuncia em nome próprio (admin pode anunciar em nome de outro ou
-- sem vendedor, ex.: vitrine da loja).
drop policy if exists "veiculos_insert_autenticado" on public.veiculos;
create policy "veiculos_insert_autenticado"
  on public.veiculos
  for insert
  to authenticated
  with check (
    vendedor_id = (select auth.uid())
    or (select public.eh_admin())
  );

-- Dono ou admin altera; o WITH CHECK impede o dono de transferir o anúncio
-- para outra pessoa mudando vendedor_id.
drop policy if exists "veiculos_update_dono_ou_admin" on public.veiculos;
create policy "veiculos_update_dono_ou_admin"
  on public.veiculos
  for update
  to authenticated
  using (
    vendedor_id = (select auth.uid())
    or (select public.eh_admin())
  )
  with check (
    vendedor_id = (select auth.uid())
    or (select public.eh_admin())
  );

drop policy if exists "veiculos_delete_dono_ou_admin" on public.veiculos;
create policy "veiculos_delete_dono_ou_admin"
  on public.veiculos
  for delete
  to authenticated
  using (
    vendedor_id = (select auth.uid())
    or (select public.eh_admin())
  );

-- Destaque é curadoria da equipe: vendedor comum não se autodestaca
-- (nem pela API). Só admin, service_role ou o SQL Editor mudam
-- destaque; para os demais o valor é silenciosamente mantido.
-- Função propositalmente NÃO security definer (ver proteger_is_admin).
create or replace function public.proteger_destaque()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin')
     or public.eh_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.destaque := false;
  elsif new.destaque is distinct from old.destaque then
    new.destaque := old.destaque;
  end if;

  return new;
end;
$$;

revoke all on function public.proteger_destaque() from public, anon, authenticated;

drop trigger if exists trg_veiculos_proteger_destaque on public.veiculos;
create trigger trg_veiculos_proteger_destaque
  before insert or update of destaque on public.veiculos
  for each row
  execute function public.proteger_destaque();

-- ----------------------------------------------------------------------------
-- 4.2 perfis
-- Cada um lê/altera/apaga só o próprio perfil; admin lê/altera/apaga todos.
-- O DELETE do próprio perfil sustenta a exclusão de conta pelo app
-- (favoritos/recentes somem em cascade). NÃO há leitura pública da
-- tabela: cpf_hash, nascimento etc. ficam privados.
-- Para mostrar nome/instagram do vendedor na página do carro, use a view
-- public.vendedores_publicos logo abaixo.
-- ----------------------------------------------------------------------------
drop policy if exists "perfis_select_proprio" on public.perfis;
create policy "perfis_select_proprio"
  on public.perfis
  for select
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists "perfis_select_admin" on public.perfis;
create policy "perfis_select_admin"
  on public.perfis
  for select
  to authenticated
  using ((select public.eh_admin()));

-- Insert manual só do próprio id (normalmente quem cria é o trigger da
-- seção 5; esta política é uma rede de segurança para o front-end).
drop policy if exists "perfis_insert_proprio" on public.perfis;
create policy "perfis_insert_proprio"
  on public.perfis
  for insert
  to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "perfis_update_proprio" on public.perfis;
create policy "perfis_update_proprio"
  on public.perfis
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "perfis_update_admin" on public.perfis;
create policy "perfis_update_admin"
  on public.perfis
  for update
  to authenticated
  using ((select public.eh_admin()))
  with check ((select public.eh_admin()));

drop policy if exists "perfis_delete_proprio" on public.perfis;
create policy "perfis_delete_proprio"
  on public.perfis
  for delete
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists "perfis_delete_admin" on public.perfis;
create policy "perfis_delete_admin"
  on public.perfis
  for delete
  to authenticated
  using ((select public.eh_admin()));

-- Trava contra autopromoção: sem isto, qualquer usuário logado poderia
-- fazer UPDATE no próprio perfil com is_admin = true (a política acima
-- permite alterar a própria linha inteira). Só admin, service_role ou o
-- SQL Editor (postgres) conseguem mudar is_admin; para os demais o valor
-- é silenciosamente mantido.
-- IMPORTANTE: esta função NÃO é security definer de propósito, para
-- current_user refletir quem está fazendo a operação.
create or replace function public.proteger_is_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin')
     or public.eh_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_admin := false;
  elsif new.is_admin is distinct from old.is_admin then
    new.is_admin := old.is_admin;
  end if;

  return new;
end;
$$;

revoke all on function public.proteger_is_admin() from public, anon, authenticated;
revoke all on function public.atualizar_atualizado_em() from public, anon, authenticated;

drop trigger if exists trg_perfis_proteger_is_admin on public.perfis;
create trigger trg_perfis_proteger_is_admin
  before insert or update of is_admin on public.perfis
  for each row
  execute function public.proteger_is_admin();

-- View pública mínima do vendedor: SOMENTE id, nome e instagram.
-- ATENÇÃO: view no PostgreSQL roda com os direitos do DONO da view
-- (security_invoker desligado, que é o padrão), ou seja, ela NÃO sofre o
-- RLS de public.perfis — é exatamente por isso que ela só pode expor
-- estas três colunas. Nunca adicione cpf_*, nascimento ou is_admin aqui.
-- O REVOKE abaixo garante que ninguém escreve através da view (view
-- simples seria atualizável se houvesse privilégio de UPDATE).
create or replace view public.vendedores_publicos as
  select id, nome, instagram
    from public.perfis;

revoke all on table public.vendedores_publicos from public, anon, authenticated;
grant select on table public.vendedores_publicos to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4.3 favoritos e recentes: cada usuário só enxerga/mexe nos próprios.
-- ----------------------------------------------------------------------------
drop policy if exists "favoritos_proprio" on public.favoritos;
create policy "favoritos_proprio"
  on public.favoritos
  for all
  to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

drop policy if exists "recentes_proprio" on public.recentes;
create policy "recentes_proprio"
  on public.recentes
  for all
  to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 4.4 interesses
-- Usuário logado registra interesse em nome próprio (ou sem comprador_id).
-- Leitura: admin, vendedor do veículo ou o próprio comprador.
-- Exclusão: admin ou vendedor do veículo. Sem UPDATE (registro é imutável).
-- Nos carros da vitrine (vendedor_id nulo), só admin e comprador leem.
-- ----------------------------------------------------------------------------
drop policy if exists "interesses_insert_autenticado" on public.interesses;
create policy "interesses_insert_autenticado"
  on public.interesses
  for insert
  to authenticated
  with check (
    comprador_id is null
    or comprador_id = (select auth.uid())
  );

drop policy if exists "interesses_select_envolvidos" on public.interesses;
create policy "interesses_select_envolvidos"
  on public.interesses
  for select
  to authenticated
  using (
    (select public.eh_admin())
    or comprador_id = (select auth.uid())
    or exists (
      select 1
        from public.veiculos v
       where v.id = interesses.veiculo_id
         and v.vendedor_id = (select auth.uid())
    )
  );

drop policy if exists "interesses_delete_vendedor_ou_admin" on public.interesses;
create policy "interesses_delete_vendedor_ou_admin"
  on public.interesses
  for delete
  to authenticated
  using (
    (select public.eh_admin())
    or exists (
      select 1
        from public.veiculos v
       where v.id = interesses.veiculo_id
         and v.vendedor_id = (select auth.uid())
    )
  );


-- ============================================================================
-- 5. Trigger: criar perfil automaticamente no cadastro (auth.users)
-- ============================================================================
-- Lê os metadados enviados no signUp (raw_user_meta_data). SECURITY DEFINER
-- porque, no momento do cadastro, o usuário ainda não tem sessão para
-- inserir em public.perfis via RLS. search_path fixo vazio + nomes
-- qualificados evitam sequestro de função/objeto.
create or replace function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nascimento date;
begin
  -- Nascimento inválido/ausente vira NULL em vez de derrubar o cadastro.
  begin
    v_nascimento := nullif(new.raw_user_meta_data ->> 'nascimento', '')::date;
  exception
    when others then
      v_nascimento := null;
  end;

  insert into public.perfis (
    id,
    nome,
    cpf_mascarado,
    cpf_hash,
    nascimento,
    consentimento_lgpd_em,
    instagram
  )
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'nome'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Usuário'
    ),
    nullif(new.raw_user_meta_data ->> 'cpf_mascarado', ''),
    nullif(new.raw_user_meta_data ->> 'cpf_hash', ''),
    v_nascimento,
    case
      when lower(coalesce(new.raw_user_meta_data ->> 'consentimento', '')) = 'true'
        then now()
      else null
    end,
    nullif(new.raw_user_meta_data ->> 'instagram', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Função de trigger não deve ser chamável via API/RPC.
revoke all on function public.criar_perfil_novo_usuario() from public, anon, authenticated;

drop trigger if exists trg_criar_perfil_novo_usuario on auth.users;
create trigger trg_criar_perfil_novo_usuario
  after insert on auth.users
  for each row
  execute function public.criar_perfil_novo_usuario();

-- Observação: se o cpf_hash enviado já existir em outro perfil, a
-- violação da restrição UNIQUE aborta o cadastro inteiro (comportamento
-- desejado para impedir CPF duplicado, mas a mensagem de erro do Auth é
-- genérica — o front-end deve tratar "Database error saving new user"
-- como possível CPF já cadastrado).


-- ============================================================================
-- 6. Storage: bucket público de fotos dos carros
-- ============================================================================
-- Convenção de caminho: '<uid-do-usuario>/<arquivo>' — cada usuário só
-- envia/altera/apaga dentro da própria pasta (primeiro segmento do caminho
-- igual ao auth.uid()). A URL pública do arquivo vai em veiculos.foto_url
-- e veiculos.fotos.
insert into storage.buckets (id, name, public)
values ('fotos-carros', 'fotos-carros', true)
on conflict (id) do update
  set name = excluded.name,
      public = excluded.public;

-- Leitura pública: qualquer um baixa e lista os arquivos do bucket.
-- (Bucket público já serve o download sem login; esta política também
-- permite LISTAR os arquivos via API. Se um dia quiser impedir a listagem
-- mantendo o download público, remova esta política.)
drop policy if exists "fotos_carros_select_publico" on storage.objects;
create policy "fotos_carros_select_publico"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'fotos-carros');

-- Upload só na própria pasta.
drop policy if exists "fotos_carros_insert_propria_pasta" on storage.objects;
create policy "fotos_carros_insert_propria_pasta"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'fotos-carros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Alteração (ex.: substituir foto) só na própria pasta, sem poder mover
-- o arquivo para a pasta de outra pessoa.
drop policy if exists "fotos_carros_update_propria_pasta" on storage.objects;
create policy "fotos_carros_update_propria_pasta"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'fotos-carros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'fotos-carros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Exclusão: dono da pasta ou admin (admin apaga foto de qualquer anúncio).
drop policy if exists "fotos_carros_delete_propria_pasta" on storage.objects;
create policy "fotos_carros_delete_propria_pasta"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'fotos-carros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos_carros_delete_admin" on storage.objects;
create policy "fotos_carros_delete_admin"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'fotos-carros'
    and (select public.eh_admin())
  );


-- ============================================================================
-- 7. Seed: os 13 carros da vitrine inicial (mesmos do app.js)
-- ============================================================================
-- vendedor_id nulo (vitrine da loja), cidade São José dos Campos/SP,
-- whatsapp nulo, destaque nos 6 mais baratos (Uno, Gol, Onix, HB20, Argo
-- e Civic). IDs fixos ...0001 a ...0013 na ordem do array CARROS.
-- ON CONFLICT DO NOTHING: rodar de novo não duplica nem sobrescreve
-- alterações feitas depois no painel. Para recarregar um carro do seed,
-- apague a linha dele e execute este arquivo outra vez.
insert into public.veiculos (
  id, vendedor_id, marca, modelo, versao, ano, km, cambio, combustivel,
  preco, descricao, equipamentos, foto_url, fotos, whatsapp, cidade, uf,
  destaque, status
)
values
  ('00000000-0000-4000-8000-000000000001', null, 'Fiat', 'Uno Way 1.0', 'Way', 2013, 142000, 'Manual', 'Flex',
   18900, 'Popular econômico, ideal para o dia a dia e primeiro carro.',
   array['Ar-condicionado', 'Direção hidráulica', 'Vidros elétricos', 'Trava elétrica'],
   'https://buycarbr.github.io/assets/cars/uno.jpg',
   array['https://buycarbr.github.io/assets/cars/uno.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000002', null, 'Volkswagen', 'Gol 1.0 MPI', 'Trendline', 2016, 118500, 'Manual', 'Flex',
   32900, 'Hatch confiável, manutenção acessível e ótimo consumo.',
   array['Ar-condicionado', 'Direção elétrica', 'Airbag duplo', 'Freios ABS'],
   'https://buycarbr.github.io/assets/cars/gol.jpg',
   array['https://buycarbr.github.io/assets/cars/gol.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000003', null, 'Chevrolet', 'Onix LT 1.4', 'LT', 2019, 86400, 'Manual', 'Flex',
   52900, 'Um dos hatches mais vendidos do Brasil, completo e espaçoso.',
   array['Central multimídia', 'Ar-condicionado', 'Vidros elétricos', 'Sensor de ré'],
   'https://buycarbr.github.io/assets/cars/onix.jpg',
   array['https://buycarbr.github.io/assets/cars/onix.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000004', null, 'Hyundai', 'HB20 Comfort 1.6', 'Comfort', 2020, 72300, 'Automático', 'Flex',
   58900, 'Automático, confortável e com garantia de fábrica estendida.',
   array['Câmbio automático', 'Central multimídia', 'Câmera de ré', 'Piloto automático'],
   'https://buycarbr.github.io/assets/cars/hb20.jpg',
   array['https://buycarbr.github.io/assets/cars/hb20.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000005', null, 'Fiat', 'Argo Drive 1.3', 'Drive', 2021, 54100, 'Manual', 'Flex',
   62900, 'Design moderno, boa dirigibilidade e baixo consumo.',
   array['Central multimídia', 'Ar-condicionado digital', 'Rodas de liga leve', 'Controle de tração'],
   'https://buycarbr.github.io/assets/cars/argo.jpg',
   array['https://buycarbr.github.io/assets/cars/argo.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000006', null, 'Honda', 'Civic EXL 2.0', 'EXL', 2019, 68900, 'Automático', 'Flex',
   109900, 'Sedã premium, silencioso e muito bem equipado.',
   array['Bancos de couro', 'Teto solar', 'Piloto automático adaptativo', 'Ar digital dual zone'],
   'https://buycarbr.github.io/assets/cars/civic.jpg',
   array['https://buycarbr.github.io/assets/cars/civic.jpg'],
   null, 'São José dos Campos', 'SP', true, 'ativo'),

  ('00000000-0000-4000-8000-000000000007', null, 'Toyota', 'Corolla XEi 2.0', 'XEi', 2020, 61200, 'Automático', 'Flex',
   118900, 'Referência em conforto, revenda e confiabilidade.',
   array['Bancos de couro', 'Central multimídia', 'Chave presencial', '7 airbags'],
   'https://buycarbr.github.io/assets/cars/corolla.jpg',
   array['https://buycarbr.github.io/assets/cars/corolla.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000008', null, 'Volkswagen', 'T-Cross Highline 1.4 TSI', 'Highline', 2022, 39800, 'Automático', 'Flex',
   124900, 'SUV compacto turbo, tecnológico e espaçoso.',
   array['Painel digital', 'Teto solar panorâmico', 'Carregador sem fio', 'Frenagem autônoma'],
   'https://buycarbr.github.io/assets/cars/tcross.jpg',
   array['https://buycarbr.github.io/assets/cars/tcross.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000009', null, 'Jeep', 'Compass Longitude 1.3 Turbo', 'Longitude', 2021, 47600, 'Automático', 'Flex',
   139900, 'SUV médio com presença, conforto e ótimo desempenho.',
   array['Bancos de couro', 'Central multimídia 10"', 'Ar dual zone', 'Sensor de estacionamento'],
   'https://buycarbr.github.io/assets/cars/compass.jpg',
   array['https://buycarbr.github.io/assets/cars/compass.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000010', null, 'Toyota', 'Hilux SRX 2.8 Diesel 4x4', 'SRX', 2021, 82300, 'Automático', 'Diesel',
   249900, 'Picape diesel 4x4, força e durabilidade reconhecidas.',
   array['Tração 4x4', 'Bancos de couro', 'Capota marítima', 'Câmera 360°'],
   'https://buycarbr.github.io/assets/cars/hilux.jpg',
   array['https://buycarbr.github.io/assets/cars/hilux.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000011', null, 'BMW', '320i M Sport 2.0 Turbo', 'M Sport', 2022, 28400, 'Automático', 'Gasolina',
   289900, 'Esportividade e luxo alemão em um sedã premium.',
   array['Pacote M Sport', 'Teto solar', 'Painel digital', 'Som premium'],
   'https://buycarbr.github.io/assets/cars/bmw320.jpg',
   array['https://buycarbr.github.io/assets/cars/bmw320.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000012', null, 'Audi', 'Q5 Prestige 2.0 TFSI', 'Prestige', 2022, 31200, 'Automático', 'Gasolina',
   339900, 'SUV premium com tração integral quattro e acabamento refinado.',
   array['Tração quattro', 'Bancos de couro', 'Teto panorâmico', 'Virtual cockpit'],
   'https://buycarbr.github.io/assets/cars/q5.jpg',
   array['https://buycarbr.github.io/assets/cars/q5.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo'),

  ('00000000-0000-4000-8000-000000000013', null, 'Porsche', '911 Carrera 3.0', 'Carrera', 2021, 15700, 'Automático', 'Gasolina',
   749900, 'O esportivo definitivo. Ícone de desempenho e design.',
   array['Motor boxer biturbo', 'Launch control', 'Suspensão ativa PASM', 'Interior em couro'],
   'https://buycarbr.github.io/assets/cars/porsche911.jpg',
   array['https://buycarbr.github.io/assets/cars/porsche911.jpg'],
   null, 'São José dos Campos', 'SP', false, 'ativo')
on conflict (id) do nothing;


-- ============================================================================
-- 8. Pós-execução (instruções — nada aqui roda automaticamente)
-- ============================================================================
-- 1) Marcar o primeiro admin: primeiro crie a conta normalmente pelo site
--    (o trigger cria o perfil), depois rode no SQL Editor trocando o e-mail:
--
--      update public.perfis
--         set is_admin = true
--       where id = (select id from auth.users where email = 'seu-email@exemplo.com');
--
--    Confira com:  select id, nome, is_admin from public.perfis;
--
-- 2) Conferir o bucket de fotos: no painel do Supabase, menu Storage —
--    deve existir o bucket "fotos-carros" marcado como Public. Ou rode:
--
--      select id, name, public from storage.buckets where id = 'fotos-carros';
--
-- 3) Conferir o seed (esperado: 13 carros, 6 com destaque):
--
--      select count(*) as carros,
--             count(*) filter (where destaque) as destaques
--        from public.veiculos
--       where id::text like '00000000-0000-4000-8000-%';
--
-- 4) Lembretes de segurança:
--    - No front-end use SOMENTE a chave anon/publishable. A chave
--      service_role ignora todo o RLS e nunca pode ir para o navegador.
--    - cpf_hash/cpf_mascarado só são legíveis pelo dono do perfil e pelo
--      admin; para exibir vendedor use public.vendedores_publicos.
--    - Fotos enviadas pelos usuários devem ir para
--      'fotos-carros/<uid-do-usuario>/<arquivo>' (pasta própria), senão o
--      upload é recusado pelas políticas da seção 6.
-- ============================================================================
