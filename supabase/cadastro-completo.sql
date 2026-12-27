-- ============================================================================
-- BUY CAR — cadastro completo, detalhe rico e consentimento de contato
-- ============================================================================
-- Como usar: cole este arquivo inteiro no SQL Editor do Supabase e execute
-- (depois de schema.sql e google.sql). IDEMPOTENTE: pode rodar de novo sem
-- erro e sem sobrescrever dados já preenchidos.
--
-- O que muda:
--   1. public.perfis ganha gênero, telefone, endereço completo (CEP,
--      logradouro, número, complemento, bairro, cidade, UF) e a opção
--      "mostrar meu contato em todos os anúncios".
--   2. public.veiculos ganha cor, carroceria, final de placa, aceita
--      troca e ano do modelo (detalhe estilo grade de especificações).
--   3. public.interesses ganha consentimento_contato: a autorização
--      expressa do comprador para o vendedor entrar em contato.
--   4. O trigger de cadastro passa a gravar os novos campos vindos dos
--      metadados do signUp (cadastro completo e cadastro rápido).
--   5. Os 13 carros da vitrine inicial ganham cor/carroceria/ano do
--      modelo/final de placa/aceita troca plausíveis (só onde estiver
--      vazio — nada que o admin já editou é sobrescrito).
--
-- RLS: nenhuma política nova é necessária. perfis já é legível/alterável
-- só pelo dono e pelo admin; veiculos continua público só nos ativos;
-- interesses continua restrito aos envolvidos. A view
-- vendedores_publicos passa a expor o telefone SOMENTE de quem marcou
-- "mostrar meu contato em todos os anúncios" (endereço nunca).
-- ============================================================================


-- ============================================================================
-- 1. Novas colunas
-- ============================================================================
alter table public.perfis
  add column if not exists genero          text,
  add column if not exists telefone        text,
  add column if not exists cep             text,
  add column if not exists logradouro      text,
  add column if not exists numero          text,
  add column if not exists complemento     text,
  add column if not exists bairro          text,
  add column if not exists cidade          text,
  add column if not exists uf              text,
  add column if not exists mostrar_contato boolean not null default false;

alter table public.veiculos
  add column if not exists cor          text,
  add column if not exists carroceria   text,
  add column if not exists final_placa  text,
  add column if not exists aceita_troca boolean,
  add column if not exists ano_modelo   int;

alter table public.interesses
  add column if not exists consentimento_contato boolean not null default false;

-- Final de placa: um único dígito (quando informado).
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'veiculos_final_placa_digito'
       and conrelid = 'public.veiculos'::regclass
  ) then
    alter table public.veiculos
      add constraint veiculos_final_placa_digito
      check (final_placa is null or final_placa ~ '^[0-9]$');
  end if;
end
$$;


-- ============================================================================
-- 2. Trigger de cadastro: grava também os campos do cadastro completo
-- ============================================================================
-- Metadados esperados no signUp (options.data), todos opcionais exceto
-- nome: cpf_mascarado, cpf_hash, nascimento, consentimento, instagram,
-- genero, telefone, cep, logradouro, numero, complemento, bairro,
-- cidade, uf, mostrar_contato ('true'/'false').
-- NUNCA envie o CPF completo: só máscara + hash.
create or replace function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nascimento date;
begin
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
    instagram,
    genero,
    telefone,
    cep,
    logradouro,
    numero,
    complemento,
    bairro,
    cidade,
    uf,
    mostrar_contato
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
    nullif(new.raw_user_meta_data ->> 'instagram', ''),
    nullif(new.raw_user_meta_data ->> 'genero', ''),
    nullif(new.raw_user_meta_data ->> 'telefone', ''),
    nullif(new.raw_user_meta_data ->> 'cep', ''),
    nullif(new.raw_user_meta_data ->> 'logradouro', ''),
    nullif(new.raw_user_meta_data ->> 'numero', ''),
    nullif(new.raw_user_meta_data ->> 'complemento', ''),
    nullif(new.raw_user_meta_data ->> 'bairro', ''),
    nullif(new.raw_user_meta_data ->> 'cidade', ''),
    nullif(new.raw_user_meta_data ->> 'uf', ''),
    lower(coalesce(new.raw_user_meta_data ->> 'mostrar_contato', '')) = 'true'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.criar_perfil_novo_usuario() from public, anon, authenticated;

drop trigger if exists trg_criar_perfil_novo_usuario on auth.users;
create trigger trg_criar_perfil_novo_usuario
  after insert on auth.users
  for each row
  execute function public.criar_perfil_novo_usuario();


-- ============================================================================
-- 3. Vitrine inicial: especificações plausíveis dos 13 carros
-- ============================================================================
-- coalesce: só preenche o que estiver vazio; edições do admin ficam.
update public.veiculos v
   set cor          = coalesce(v.cor, d.cor),
       carroceria   = coalesce(v.carroceria, d.carroceria),
       ano_modelo   = coalesce(v.ano_modelo, d.ano_modelo),
       final_placa  = coalesce(v.final_placa, d.final_placa),
       aceita_troca = coalesce(v.aceita_troca, d.aceita_troca)
  from (values
    ('00000000-0000-4000-8000-000000000001'::uuid, 'Branco',   'Hatchback', 2013, '3', true),   -- Uno Way
    ('00000000-0000-4000-8000-000000000002'::uuid, 'Prata',    'Hatchback', 2017, '7', true),   -- Gol
    ('00000000-0000-4000-8000-000000000003'::uuid, 'Preto',    'Hatchback', 2019, '2', true),   -- Onix
    ('00000000-0000-4000-8000-000000000004'::uuid, 'Branco',   'Hatchback', 2020, '5', true),   -- HB20
    ('00000000-0000-4000-8000-000000000005'::uuid, 'Vermelho', 'Hatchback', 2021, '8', true),   -- Argo
    ('00000000-0000-4000-8000-000000000006'::uuid, 'Preto',    'Sedã',      2019, '4', false),  -- Civic
    ('00000000-0000-4000-8000-000000000007'::uuid, 'Prata',    'Sedã',      2021, '6', false),  -- Corolla
    ('00000000-0000-4000-8000-000000000008'::uuid, 'Cinza',    'SUV',       2022, '1', true),   -- T-Cross
    ('00000000-0000-4000-8000-000000000009'::uuid, 'Preto',    'SUV',       2021, '9', false),  -- Compass
    ('00000000-0000-4000-8000-000000000010'::uuid, 'Branco',   'Picape',    2021, '0', false),  -- Hilux
    ('00000000-0000-4000-8000-000000000011'::uuid, 'Azul',     'Sedã',      2022, '3', false),  -- BMW 320i
    ('00000000-0000-4000-8000-000000000012'::uuid, 'Cinza',    'SUV',       2022, '7', false),  -- Audi Q5
    ('00000000-0000-4000-8000-000000000013'::uuid, 'Amarelo',  'Cupê',      2021, '1', false)   -- Porsche 911
  ) as d(id, cor, carroceria, ano_modelo, final_placa, aceita_troca)
 where v.id = d.id;


-- ============================================================================
-- 4. View pública do vendedor: telefone só com autorização do dono
-- ============================================================================
create or replace view public.vendedores_publicos as
  select id,
         nome,
         instagram,
         case when mostrar_contato then telefone end as telefone
    from public.perfis;

revoke all on table public.vendedores_publicos from public, anon, authenticated;
grant select on table public.vendedores_publicos to anon, authenticated;


-- ============================================================================
-- 5. Conferência (opcional)
-- ============================================================================
-- select marca, modelo, ano, ano_modelo, cor, carroceria, final_placa,
--        aceita_troca
--   from public.veiculos
--  where id::text like '00000000-0000-4000-8000-%'
--  order by preco;
