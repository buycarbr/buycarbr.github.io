-- ============================================================================
-- BUY CAR — correções de coerência da vitrine inicial (13 carros)
-- ============================================================================
-- Como usar: cole este arquivo inteiro no SQL Editor do Supabase e execute
-- (depois de schema.sql, google.sql e cadastro-completo.sql). IDEMPOTENTE.
--
-- Conferência foto a foto (assets/cars/*.jpg): a cor gravada divergia da
-- foto em 8 dos 13 carros, e o Fiat Argo estava com combustível "Gasolina"
-- (o card mostrava Flex) e cidade São José do Rio Preto. Este arquivo
-- FORÇA cor, combustível e cidade/UF coerentes apenas nos 13 carros da
-- vitrine inicial (ids fixos 00000000-0000-4000-8000-...), sem tocar em
-- anúncios de usuários/admin fora dessa lista.
-- ============================================================================

update public.veiculos v
   set cor         = d.cor,
       combustivel = d.combustivel,
       cidade      = 'São José dos Campos',
       uf          = 'SP'
  from (values
    ('00000000-0000-4000-8000-000000000001'::uuid, 'Branco', 'Flex'),     -- Uno Way (foto: branco)
    ('00000000-0000-4000-8000-000000000002'::uuid, 'Cinza',  'Flex'),     -- Gol (foto: cinza)
    ('00000000-0000-4000-8000-000000000003'::uuid, 'Branco', 'Flex'),     -- Onix (foto: branco)
    ('00000000-0000-4000-8000-000000000004'::uuid, 'Preto',  'Flex'),     -- HB20 (foto: preto)
    ('00000000-0000-4000-8000-000000000005'::uuid, 'Branco', 'Flex'),     -- Argo (foto: branco; era Vermelho/Gasolina/Rio Preto)
    ('00000000-0000-4000-8000-000000000006'::uuid, 'Branco', 'Flex'),     -- Civic (foto: branco)
    ('00000000-0000-4000-8000-000000000007'::uuid, 'Prata',  'Flex'),     -- Corolla (foto: prata)
    ('00000000-0000-4000-8000-000000000008'::uuid, 'Cinza',  'Flex'),     -- T-Cross (foto: cinza)
    ('00000000-0000-4000-8000-000000000009'::uuid, 'Branco', 'Flex'),     -- Compass (foto: branco)
    ('00000000-0000-4000-8000-000000000010'::uuid, 'Cinza',  'Diesel'),   -- Hilux (foto: cinza escuro)
    ('00000000-0000-4000-8000-000000000011'::uuid, 'Cinza',  'Gasolina'), -- BMW 320i (foto: cinza-azulado escuro)
    ('00000000-0000-4000-8000-000000000012'::uuid, 'Cinza',  'Gasolina'), -- Audi Q5 (foto: cinza)
    ('00000000-0000-4000-8000-000000000013'::uuid, 'Branco', 'Gasolina')  -- Porsche 911 (foto: branco)
  ) as d(id, cor, combustivel)
 where v.id = d.id;

-- Conferência (opcional):
-- select marca, modelo, cor, combustivel, cidade, uf
--   from public.veiculos
--  where id::text like '00000000-0000-4000-8000-%'
--  order by preco;
