# BUY CAR

Marketplace automotivo inteligente em português brasileiro. Escolha seu orçamento
e descubra carros disponíveis para compra.

**Site:** https://buycarbr.github.io/

## Versão atual

Versão de produção, instalável como PWA (site instalável) e hospedada no GitHub Pages, com backend no Supabase:

- Vitrine pública de carros anunciados, com fotos, cidade/UF e destaques,
  em tema claro (cinza suave) com roxo escuro de destaque
- **Navegar sem login**: visitante usa o seletor de orçamento, os filtros
  e abre os detalhes livremente; só ao favoritar ou mostrar interesse é
  pedido um **cadastro rápido**, com autorização expressa para o vendedor
  entrar em contato (a ação é concluída após cadastro/login/Google)
- Contas reais com **cadastro completo** (nome, gênero, CPF validado pelo
  cálculo, nascimento, endereço com busca por CEP, celular/WhatsApp e
  opção de mostrar o contato nos anúncios; confirmação e recuperação de
  senha por e-mail) e **login com Google**: quem entra pelo Google
  completa os dados na tela "Complete seu cadastro". O menu traz
  **Login**, com abas "Já tenho conta" e "Primeiro acesso"
- Simulação de orçamento com seletor arrastável (R$ 10.000 a R$ 500.000),
  filtrando os carros automaticamente, com ou sem conta. A tela abre
  sem preço estabelecido ("Arraste para definir") mostrando todos os
  carros disponíveis; arrastar, tocar num atalho ou usar
  "+ R$ 5 mil" define o valor máximo e mostra só os carros dentro dele,
  e "Reiniciar" volta ao sem-preço com todos os carros
- Painel de filtros ricos visível na lateral esquerda da home e da
  busca (mesmo painel e estado compartilhado; no mobile vira botão
  "Filtros" recolhível): marca com logotipos, busca e contagens, ano em
  intervalo ou específico, usado/0 Km — 0 Km é até 100 km rodados —,
  quilometragem mínima/máxima, câmbio e combustível com contagens.
  Um caminho só para ver/filtrar carros: a listagem com filtros fica
  na própria home e o menu "Encontrar meu carro" leva à busca. Busca com
  ordenação; detalhe com galeria e grade de especificações (cidade, ano,
  KM, câmbio, carroceria, combustível, final de placa, cor, aceita
  troca), favoritos, vistos recentemente e estimativa de financiamento
- Opção "Anunciar carro" só para administradores (menu e Administração →
  Carros); cliente comum não anuncia pelo site. Quem já tem carros
  cadastrados gerencia em "Meus carros" (editar, pausar, reativar,
  marcar vendido e excluir)
- Interesses de compradores registrados e visíveis para o vendedor e,
  nos carros da vitrine, na aba Interesses da Administração
- Botão flutuante **"Fale conosco"** (WhatsApp): aparece quando
  `WHATSAPP_CONTATO` está preenchido em `config.js` (só dígitos com DDD);
  no detalhe de carro com WhatsApp do vendedor, fala com o vendedor
  citando o carro. Vazio = botão oculto
- Área do administrador (`#/admin`, só para `perfis.is_admin = true`): resumo
  com total de pessoas com acesso criado, gestão de usuários (promover/remover
  administrador, redefinir senha por link de e-mail ou senha temporária,
  banir/desbanir, excluir) e gestão de todos os carros (adicionar, editar,
  pausar, vendido, remover)
- Instalável como PWA; sem conexão, mostra o app em cache e pede para
  tentar de novo (os carros vêm sempre da rede)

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
   dos metadados do Google; idempotente). Execute também
   `supabase/cadastro-completo.sql` e `supabase/revisao-geral.sql`
   (papéis no banco, interesses com consentimento e view pública de
   vendedores; colunas de endereço/telefone no
   perfil, especificações do veículo, consentimento de contato nos
   interesses e especificações da vitrine inicial; idempotente).
4. Publique a Edge Function de administração (a chave `service_role` é
   injetada automaticamente no ambiente da função; nenhum segredo manual):

   ```bash
   supabase functions deploy admin --project-ref <ref-do-projeto>
   supabase functions deploy excluir-minha-conta --project-ref <ref-do-projeto>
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

Fotos da vitrine inicial e logotipos das marcas no filtro de busca
(`assets/marcas/`): Wikimedia Commons, com autores e licenças em
[CREDITOS.md](CREDITOS.md).
