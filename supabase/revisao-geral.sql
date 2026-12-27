-- ============================================================================
-- BUY CAR — revisão geral final (segurança e coerência de papéis)
-- Como usar: depois de schema.sql, google.sql e cadastro-completo.sql.
-- IDEMPOTENTE. Não apaga dados.
--
-- 1. Anunciar/editar/excluir carro e enviar foto: somente administrador
--    (cliente comum apenas compra; a UI já escondia, agora o banco impõe).
-- 2. Interesses: só com consentimento, comprador = usuário logado,
--    carro ativo e de outra pessoa/equipe; comprador pode apagar o seu
--    (revogar consentimento).
-- 3. View pública de vendedores: só quem tem anúncio ativo; telefone só
--    com "mostrar meu contato".
-- 4. Perfis: admin não altera/apaga perfil direto pela API (gestão passa
--    pela Edge Function admin, com travas); formatos básicos validados.
-- 5. Bucket de fotos com limite de tamanho e tipos de imagem.
-- ============================================================================

-- 1. Veículos: escrita só admin ---------------------------------------------
drop policy if exists "veiculos_insert_autenticado" on public.veiculos;
drop policy if exists "veiculos_insert_admin" on public.veiculos;
create policy "veiculos_insert_admin"
  on public.veiculos for insert to authenticated
  with check ((select public.eh_admin()));

drop policy if exists "veiculos_update_dono_ou_admin" on public.veiculos;
drop policy if exists "veiculos_update_admin" on public.veiculos;
create policy "veiculos_update_admin"
  on public.veiculos for update to authenticated
  using ((select public.eh_admin()))
  with check ((select public.eh_admin()));

drop policy if exists "veiculos_delete_dono_ou_admin" on public.veiculos;
drop policy if exists "veiculos_delete_admin" on public.veiculos;
create policy "veiculos_delete_admin"
  on public.veiculos for delete to authenticated
  using ((select public.eh_admin()));

-- Fotos: upload/alteração/exclusão só admin, na própria pasta
drop policy if exists "fotos_carros_insert_propria_pasta" on storage.objects;
drop policy if exists "fotos_carros_insert_admin" on storage.objects;
create policy "fotos_carros_insert_admin"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'fotos-carros'
    and (select public.eh_admin())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos_carros_update_propria_pasta" on storage.objects;
drop policy if exists "fotos_carros_update_admin" on storage.objects;
create policy "fotos_carros_update_admin"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'fotos-carros'
    and (select public.eh_admin())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'fotos-carros'
    and (select public.eh_admin())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "fotos_carros_delete_propria_pasta" on storage.objects;
-- fotos_carros_delete_admin (schema.sql) continua valendo.

update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/avif']
 where id = 'fotos-carros';

-- 2. Interesses com consentimento e comprador identificado ------------------
drop policy if exists "interesses_insert_autenticado" on public.interesses;
drop policy if exists "interesses_insert_comprador" on public.interesses;
create policy "interesses_insert_comprador"
  on public.interesses for insert to authenticated
  with check (
    comprador_id = (select auth.uid())
    and consentimento_contato = true
    and exists (
      select 1 from public.veiculos v
       where v.id = interesses.veiculo_id
         and v.status = 'ativo'
         and v.vendedor_id is distinct from (select auth.uid())
    )
  );

drop policy if exists "interesses_delete_vendedor_ou_admin" on public.interesses;
drop policy if exists "interesses_delete_envolvidos" on public.interesses;
create policy "interesses_delete_envolvidos"
  on public.interesses for delete to authenticated
  using (
    (select public.eh_admin())
    or comprador_id = (select auth.uid())
    or exists (
      select 1 from public.veiculos v
       where v.id = interesses.veiculo_id
         and v.vendedor_id = (select auth.uid())
    )
  );

-- 3. View pública: só vendedores com anúncio ativo ---------------------------
create or replace view public.vendedores_publicos as
  select p.id,
         p.nome,
         p.instagram,
         case when p.mostrar_contato then p.telefone end as telefone
    from public.perfis p
   where exists (
     select 1 from public.veiculos v
      where v.vendedor_id = p.id and v.status = 'ativo'
   );

revoke all on table public.vendedores_publicos from public, anon, authenticated;
grant select on table public.vendedores_publicos to anon, authenticated;

-- 4. Perfis: sem escrita direta de admin; formatos básicos -------------------
drop policy if exists "perfis_update_admin" on public.perfis;
drop policy if exists "perfis_delete_admin" on public.perfis;
-- perfis_select_admin continua (leitura para a Administração);
-- promover/banir/excluir passa pela Edge Function admin (service_role).

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'perfis_cpf_mascarado_formato'
                    and conrelid = 'public.perfis'::regclass) then
    alter table public.perfis
      add constraint perfis_cpf_mascarado_formato
      check (cpf_mascarado is null or cpf_mascarado ~ '^\*\*\*\.[0-9]{3}\.\*\*\*-\*\*$')
      not valid;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'perfis_cpf_hash_formato'
                    and conrelid = 'public.perfis'::regclass) then
    alter table public.perfis
      add constraint perfis_cpf_hash_formato
      check (cpf_hash is null or cpf_hash ~ '^[0-9a-f]{64}$')
      not valid;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'perfis_telefone_formato'
                    and conrelid = 'public.perfis'::regclass) then
    alter table public.perfis
      add constraint perfis_telefone_formato
      check (telefone is null or telefone ~ '^[0-9]{10,11}$')
      not valid;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'perfis_cep_formato'
                    and conrelid = 'public.perfis'::regclass) then
    alter table public.perfis
      add constraint perfis_cep_formato
      check (cep is null or cep ~ '^[0-9]{8}$')
      not valid;
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'perfis_maior_de_idade'
                    and conrelid = 'public.perfis'::regclass) then
    alter table public.perfis
      add constraint perfis_maior_de_idade
      check (nascimento is null
             or nascimento <= (current_date - interval '18 years')::date)
      not valid;
  end if;
end
$$;

-- 5. Descrição da vitrine sem promessa específica não comprovada -------------
update public.veiculos
   set descricao = 'Automático e confortável.'
 where id = '00000000-0000-4000-8000-000000000004'
   and descricao ilike '%garantia de fábrica estendida%';
