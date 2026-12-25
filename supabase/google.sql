-- ============================================================================
-- BUY CAR — ajuste para login com Google (Supabase Auth / OAuth)
-- ============================================================================
-- Como usar: cole este arquivo inteiro no SQL Editor do Supabase e execute
-- (depois de já ter executado o schema.sql). IDEMPOTENTE: pode rodar de novo.
--
-- O que muda:
--   1. O trigger que cria o perfil passa a ler o nome também dos metadados
--      do Google (full_name / name), além do campo "nome" do cadastro por
--      e-mail. Usuário Google nasce sem CPF/nascimento/consentimento — o
--      front-end pede esses dados na tela "Complete seu cadastro" e grava
--      em public.perfis (a política perfis_update_proprio já permite).
--   2. Backfill: perfis já criados via Google com nome genérico (prefixo do
--      e-mail ou 'Usuário') ganham o nome vindo do Google.
--   3. Backfill: usuários do Auth sem linha em perfis ganham o perfil
--      (sem duplicar CPF: quem colidir no cpf_hash é ignorado).
-- ============================================================================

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

-- Backfill do nome para quem já entrou com Google antes deste ajuste.
update public.perfis p
   set nome = coalesce(
         nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
         nullif(trim(u.raw_user_meta_data ->> 'name'), '')
       )
  from auth.users u
 where u.id = p.id
   and (p.nome = 'Usuário' or p.nome = split_part(coalesce(u.email, ''), '@', 1))
   and coalesce(
         nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
         nullif(trim(u.raw_user_meta_data ->> 'name'), '')
       ) is not null;

-- Backfill de perfis faltantes (ex.: usuário criado antes do trigger).
insert into public.perfis (id, nome, cpf_mascarado, cpf_hash, nascimento, consentimento_lgpd_em, instagram)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'nome'), ''),
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Usuário'
  ),
  nullif(u.raw_user_meta_data ->> 'cpf_mascarado', ''),
  nullif(u.raw_user_meta_data ->> 'cpf_hash', ''),
  null,
  case
    when lower(coalesce(u.raw_user_meta_data ->> 'consentimento', '')) = 'true' then now()
    else null
  end,
  nullif(u.raw_user_meta_data ->> 'instagram', '')
from auth.users u
where not exists (select 1 from public.perfis p where p.id = u.id)
  and (
    nullif(u.raw_user_meta_data ->> 'cpf_hash', '') is null
    or not exists (
      select 1 from public.perfis p
       where p.cpf_hash = nullif(u.raw_user_meta_data ->> 'cpf_hash', '')
    )
  )
on conflict (id) do nothing;
