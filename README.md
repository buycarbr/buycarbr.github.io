# BUY CAR

Marketplace automotivo inteligente em português brasileiro. Escolha seu orçamento
e descubra carros disponíveis para compra.

**Site:** https://buycarbr.github.io/

## Versão atual

Versão de produção, instalável como PWA (site instalável) e hospedada no GitHub Pages, com backend no Supabase:

- Vitrine pública de carros anunciados, com fotos, cidade/UF e destaques,
  em tema claro neutro com azul-marinho e azul de ação, para transmitir credibilidade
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

O CPF completo nunca é gravado: ele é enviado uma única vez à Edge
Function `cpf-hash`, que devolve só a versão mascarada e um HMAC com
segredo do servidor (formato versionado `v2:...`) para evitar contas
duplicadas. Hashes legados continuam reconhecidos na conferência de
duplicidade. Com a conferência cadastral ligada (ver abaixo), a função
também cruza nome + data de nascimento com o titular do CPF antes de
entregar o hash; se não conferir, o cadastro para sem revelar qual
campo divergiu.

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
   `supabase/cadastro-completo.sql`, `supabase/revisao-geral.sql` e
   `supabase/seguranca-v40.sql` (papéis no banco, interesses com
   consentimento e anti-spam, view pública de vendedores, colunas de
   endereço/telefone no perfil, especificações do veículo e da vitrine
   inicial, campos sensíveis protegidos, URLs de fotos restritas e
   trava contra zero admins; idempotentes).
4. Publique a Edge Function de administração (a chave `service_role` é
   injetada automaticamente no ambiente da função; nenhum segredo manual):

   ```bash
   supabase secrets set CPF_HMAC_SECRET=<segredo-aleatorio-longo> --project-ref <ref-do-projeto>
   supabase functions deploy cpf-hash --project-ref <ref-do-projeto> --use-api --no-verify-jwt
   supabase functions deploy admin --project-ref <ref-do-projeto> --use-api
   supabase functions deploy excluir-minha-conta --project-ref <ref-do-projeto> --use-api
   ```

   A `cpf-hash` é chamada antes do cadastro (sem sessão), por isso o
   `--no-verify-jwt` (também versionado em `supabase/config.toml`); a
   proteção dela é validação do CPF, CORS da origem oficial, HMAC com
   segredo e limite de tentativas no banco. Nunca coloque o valor de
   `CPF_HMAC_SECRET` no repositório.

5. Depois que o administrador criar a conta pelo site, marque-o como admin
   no SQL Editor do Supabase:

   ```sql
   update public.perfis set is_admin = true
   where id = (select id from auth.users where email = '<e-mail do admin>');
   ```

Sem a configuração preenchida, o site mostra uma tela elegante de
“preparando a vitrine” em vez de quebrar.

## Conferência cadastral de CPF (CPFHub.io, opcional — v41)

Sem chave configurada, nada muda: o cadastro confere só os dígitos
verificadores e a unicidade do CPF. Para ligar a conferência de
titularidade (nome + nascimento × CPF) no plano gratuito da
[CPFHub.io](https://www.cpfhub.io) — **50 consultas/mês**, sem cartão:

1. Crie a conta gratuita em cpfhub.io e gere a chave de API no painel.
2. Configure o segredo no Supabase (nunca no repositório nem no chat):

   ```bash
   supabase secrets set CPFHUB_API_KEY=<chave> --project-ref <ref-do-projeto>
   ```

3. Pronto: a função `cpf-hash` já está publicada e passa a exigir
   nome + nascimento, consultar `GET https://api.cpfhub.io/cpf/{cpf}`
   (header `x-api-key`) e só entregar o hash se conferir. Nome e
   nascimento do titular nunca são devolvidos ao cliente nem logados.

Comportamento: cota estourada, erro ou timeout da API ⇒ resposta
`indisponivel` e o cadastro segue só pelo cálculo (registrado no log
da função como `cpfhub_indisponivel`). CPF não encontrado ou dados
divergentes ⇒ cadastro bloqueado com mensagem genérica. Para desligar,
remova o segredo (`supabase secrets unset CPFHUB_API_KEY`).

Limites honestos: é um serviço terceiro não-oficial (a origem dos
dados não é a Receita Federal direto) e 50/mês é pouco — serve como
camada extra no estágio atual. O caminho oficial, quando houver CNPJ
e certificado digital, é o **Datavalid/Serpro** (validação cadastral
paga por consulta, a partir de ~R$ 0,80 na primeira faixa), trocando
só a consulta dentro da mesma função.

## Estrutura

Site estático: `index.html`, `styles.css`, `config.js`, `app.js`,
`manifest.webmanifest`, `sw.js` (service worker) e `offline.html`.
A biblioteca do Supabase é hospedada no próprio repositório, com versão
fixada (`vendor/supabase-js-2.121.0.js`, licença em
`vendor/LICENSE.supabase-js`), e a página traz uma CSP restritiva
(Supabase, ViaCEP e assets locais). O precache do service worker guarda
só o shell essencial; fotos e logos entram no cache sob demanda.

Fotos da vitrine inicial e logotipos das marcas no filtro de busca
(`assets/marcas/`): Wikimedia Commons, com autores e licenças em
[CREDITOS.md](CREDITOS.md).


## Segurança — configurações do painel e decisões registradas (v40)

Configurações que vivem no painel do Supabase Auth (não são versionadas
pelo repositório; conferir após qualquer troca de projeto):

- **Senha mínima de 8 caracteres** em Authentication → Providers →
  Email (o front já exige 8; o painel precisa acompanhar).
- **Leaked password protection** (proteção contra senhas vazadas)
  ativada, quando disponível no plano.
- **Rate limits** de Auth revisados (cadastro, login, recuperação e
  envio de e-mails) e confirmação de e-mail ligada.
- **Captcha (pendente)**: ativar Turnstile/hCaptcha no Auth exige criar
  conta no provedor do captcha e guardar as chaves; ficou documentado
  como pendente por depender de conta de terceiro. Enquanto isso, o
  anti-spam de interesses (máx. 10/24h por comprador, sem duplicar o
  mesmo carro em 24h) e o limite da função `cpf-hash` já estão no banco.
- SMTP próprio e domínio próprio continuam para a fase com CNPJ/domínio;
  hoje vale o SMTP padrão do Supabase, com cota baixa.

Decisões conscientes mantidas:

- **M4 (enumeração de e-mail)**: a tela avisa quando o e-mail já tem
  conta, para ninguém esperar confirmação que nunca chega. É uma troca
  de UX conhecida; o conflito de CPF, em compensação, responde de forma
  genérica.
- **B1 (contato público)**: WhatsApp do anúncio e telefone de quem marcou
  "mostrar meu contato" são públicos por desenho do canal de vendas.
  Se aparecer spam/raspagem, revelar só após login/interesse.
- **Fotos ilustrativas da vitrine**: permanecem enquanto as parcerias
  para anúncios reais estão em andamento (decisão do João em
  2026-12-28). Fotos novas enviadas pelo admin são recomprimidas no
  aparelho (máx. 1600px, JPEG) e perdem EXIF/GPS antes do upload.
- Ações destrutivas (excluir conta, banir, excluir usuário, redefinir
  senha e mudar admin) exigem reautenticação no servidor: senha da
  conta ou, para conta Google, digitar o próprio e-mail. Ativar
  verificação em duas etapas na conta Google do admin e manter um
  segundo admin de reserva continuam recomendados.
