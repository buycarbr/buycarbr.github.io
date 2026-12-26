# BUY CAR

Marketplace automotivo inteligente em português brasileiro. Escolha seu orçamento
e descubra carros disponíveis para compra.

**Site:** https://buycarbr.github.io/

## Versão atual

Versão de produção, instalável como PWA (site instalável) e hospedada
gratuitamente no GitHub Pages, com backend gratuito no Supabase:

- Vitrine pública de carros anunciados, com fotos, cidade/UF e destaques
- Contas reais (cadastro com nome, CPF validado pelo cálculo, nascimento,
  e-mail e senha; confirmação e recuperação de senha por e-mail) e
  **login com Google**: quem entra pelo Google completa CPF, nascimento e
  consentimento LGPD na tela "Complete seu cadastro"
  (navegar e favoritar já fica liberado)
- Simulação de orçamento com seletor arrastável (R$ 10.000 a R$ 500.000) após
  o login, filtrando os carros automaticamente
- Busca com filtros e ordenação, detalhes com galeria de fotos, favoritos,
  vistos recentemente e estimativa de financiamento
- Opção "Anunciar carro" só para administradores (menu e Administração →
  Carros); cliente comum não anuncia pelo site. Quem já tem carros
  cadastrados gerencia em "Meus carros" (editar, pausar, reativar,
  marcar vendido e excluir)
- Interesses de compradores registrados e visíveis para o vendedor
- Área do administrador (`#/admin`, só para `perfis.is_admin = true`): resumo
  com total de pessoas com acesso criado, gestão de usuários (promover/remover
  administrador, redefinir senha por link de e-mail ou senha temporária,
  banir/desbanir, excluir) e gestão de todos os carros (adicionar, editar,
  pausar, vendido, remover)
- Funciona offline depois da primeira visita (app shell em cache)

O CPF completo nunca é gravado: o banco guarda só a versão mascarada e um
resumo criptográfico (hash) para evitar contas duplicadas.

## Configuração

1. Crie o projeto no [Supabase](https://supabase.com) e aplique o schema do
   banco (tabelas `perfis`, `veiculos`, `favoritos`, `recentes`, `interesses`,
   view `vendedores_publicos` e bucket público `fotos-carros`).
2. Em `config.js`, preencha `SUPABASE_URL` (Project URL) e
   `SUPABASE_ANON_KEY` (chave pública anon). A chave anon é pública por
   design; a proteção dos dados vem das políticas de segurança (RLS).
   Nunca coloque a chave `service_role` no frontend.
3. No Supabase Auth, configure a URL do site e os redirects de e-mail para
   `https://buycarbr.github.io/`. Para o login com Google, crie as
   credenciais OAuth no Google Cloud, ative o provedor Google no Supabase
   Auth e execute `supabase/google.sql` no SQL Editor (trigger lê o nome
   dos metadados do Google; idempotente).
4. Publique a Edge Function de administração (a chave `service_role` é
   injetada automaticamente no ambiente da função; nenhum segredo manual):

   ```bash
   supabase functions deploy admin --project-ref <ref-do-projeto>
   ```

5. Depois que o administrador criar a conta pelo site, marque-o como admin
   no SQL Editor do Supabase:

   ```sql
   update public.perfis set is_admin = true
   where id = (select id from auth.users where email = '<e-mail do admin>');
   ```

Sem a configuração preenchida, o site mostra uma tela elegante de
“preparando a vitrine” em vez de quebrar.

## Estrutura

Site estático: `index.html`, `styles.css`, `config.js`, `app.js`,
`manifest.webmanifest`, `sw.js` (service worker) e `offline.html`.
A biblioteca do Supabase é carregada do CDN oficial
(`@supabase/supabase-js@2` via jsDelivr).

Fotos da vitrine inicial: Wikimedia Commons, com autores e licenças em
[CREDITOS.md](CREDITOS.md).
