// ============================================================================
// BUY CAR — Edge Function de administração ("admin")
// ============================================================================
// Endpoint único (POST) com ações administrativas sobre usuários do
// Supabase Auth + tabelas public.*. Corpo JSON: { "acao": "...", ... }.
//
// Ações:
//   resumo           -> totais + 10 usuários mais recentes
//   listar_usuarios  -> { busca?, pagina?, por_pagina? } paginado
//   definir_admin    -> { usuario_id, admin: boolean }
//   redefinir_senha  -> { usuario_id, modo: "email" | "temporaria" }
//   banir/desbanir   -> { usuario_id }
//   excluir_usuario  -> { usuario_id } (apaga dados + conta do Auth)
//
// SEGURANÇA (o ponto central desta função):
//   * A chave service_role ignora todo o RLS e só existe aqui, no servidor,
//     via variável de ambiente automática do Supabase. Ela NUNCA é devolvida
//     em resposta, log ou mensagem de erro.
//   * Toda chamada exige Authorization: Bearer <jwt de usuário logado>.
//     O JWT é validado no Auth (auth.getUser) e, em seguida, conferimos
//     public.perfis.is_admin = true do chamador com o client service_role.
//     Sem token válido -> 401; logado mas não-admin -> 403.
//   * CORS restrito à origem oficial do site (ver ORIGEM_PERMITIDA abaixo).
//     CORS não é autenticação: mesmo que outra origem consiga disparar a
//     requisição, sem JWT de admin nada é executado.
//   * Travas contra "trancar a porta por dentro": ninguém bane/exclui a si
//     mesmo, ninguém redefine a própria senha por aqui, e nenhuma operação
//     pode deixar o sistema com zero admins (reserva transacional no banco).
//   * Ações destrutivas/sensíveis exigem reautenticação: senha da conta
//     (identidade e-mail/senha) ou digitar o próprio e-mail (conta Google).
//   * Logs estruturados registram ação e IDs, nunca senha, CPF ou e-mail.
//   * Erros inesperados viram 500 genérico em PT-BR; o detalhe fica só no
//     log do servidor.
//
// Deploy (referência): supabase functions deploy admin
// As variáveis SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY
// são injetadas automaticamente pelo Supabase em toda Edge Function.
// ============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";

// Origem oficial do front-end (GitHub Pages). Só ela recebe o cabeçalho
// Access-Control-Allow-Origin. Para outra origem respondemos normalmente
// (sem liberar o CORS): o navegador bloqueia a leitura da resposta e, de
// qualquer forma, a autenticação de admin continua sendo exigida.
const ORIGEM_PERMITIDA = "https://buycarbr.github.io";

// Destino do link de recuperação de senha. Apontamos para a RAIZ do site
// (e não para "#/nova-senha") porque o app.js detecta "type=recovery" no
// hash que o Supabase acrescenta ao link do e-mail e redireciona sozinho
// para a tela de nova senha — é o mesmo redirectTo que o próprio front-end
// usa em resetPasswordForEmail (location.origin + location.pathname).
// Um redirectTo com "#/nova-senha" colidiria com o hash de tokens que o
// Supabase anexa, quebrando a detecção.
const REDIRECT_RECUPERACAO_SENHA = "https://buycarbr.github.io/";

// Sem os tipos gerados do banco (Database), o client fica sem schema
// tipado — é o retorno real de createClient(url, chave) sem generics.
// deno-lint-ignore no-explicit-any
type ClienteSupabase = SupabaseClient<any, "public", "public", any, any>;
type Corpo = Record<string, unknown>;

interface Contexto {
  anon: ClienteSupabase;
  service: ClienteSupabase;
  chamador: User;
  corpo: Corpo;
}

interface PerfilResumo {
  id: string;
  nome: string | null;
  cpf_mascarado: string | null;
  is_admin: boolean;
  criado_em: string | null;
}

// Erro esperado, com status HTTP e mensagem segura para mostrar ao admin.
class ErroHttp extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

// ----------------------------------------------------------------------------
// CORS + respostas JSON
// ----------------------------------------------------------------------------
function cabecalhosCors(req: Request): Record<string, string> {
  const origem = req.headers.get("Origin");
  const cabecalhos: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  // Reflete SOMENTE a origem oficial; qualquer outra fica sem liberação.
  if (origem === ORIGEM_PERMITIDA) {
    cabecalhos["Access-Control-Allow-Origin"] = ORIGEM_PERMITIDA;
  }
  return cabecalhos;
}

function jsonResponse(
  req: Request,
  corpo: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      ...cabecalhosCors(req),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function erroResponse(req: Request, status: number, mensagem: string) {
  return jsonResponse(req, { erro: mensagem }, status);
}

// Log estruturado sem dados sensíveis (sem senha, CPF ou e-mail).
function registrar(evento: string, dados: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ evento, ...dados }));
}

// ----------------------------------------------------------------------------
// Validações de entrada
// ----------------------------------------------------------------------------
const REGEX_UUID =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function exigirUsuarioId(corpo: Corpo): string {
  const valor = corpo.usuario_id;
  if (typeof valor !== "string" || !REGEX_UUID.test(valor)) {
    throw new ErroHttp(400, "usuario_id inválido: informe um UUID válido.");
  }
  return valor;
}

function inteiroOpcional(
  valor: unknown,
  campo: string,
  padrao: number,
): number {
  if (valor === undefined || valor === null) return padrao;
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < 1) {
    throw new ErroHttp(400, `${campo} deve ser um número inteiro positivo.`);
  }
  return valor;
}

// ----------------------------------------------------------------------------
// Coleta de usuários do Auth e de perfis (paginada)
// ----------------------------------------------------------------------------
// auth.admin.listUsers não garante ordem e pagina em até 1000 por chamada;
// coletamos tudo e ordenamos/filtramos em memória. Adequado para a escala
// atual do BUY CAR; se a base crescer muito (dezenas de milhares), migrar
// listagem/busca para uma função SQL dedicada.
async function coletarTodosUsuariosAuth(
  service: ClienteSupabase,
): Promise<User[]> {
  const usuarios: User[] = [];
  const porPagina = 1000;
  for (let pagina = 1; ; pagina++) {
    const { data, error } = await service.auth.admin.listUsers({
      page: pagina,
      perPage: porPagina,
    });
    if (error) throw error;
    usuarios.push(...data.users);
    if (data.users.length < porPagina) break;
  }
  return usuarios;
}

async function coletarPerfis(
  service: ClienteSupabase,
): Promise<Map<string, PerfilResumo>> {
  const perfis = new Map<string, PerfilResumo>();
  const tamanhoPagina = 1000;
  for (let inicio = 0; ; inicio += tamanhoPagina) {
    const { data, error } = await service
      .from("perfis")
      .select("id, nome, cpf_mascarado, is_admin, criado_em")
      .order("id", { ascending: true })
      .range(inicio, inicio + tamanhoPagina - 1);
    if (error) throw error;
    for (const linha of (data ?? []) as PerfilResumo[]) {
      perfis.set(linha.id, linha);
    }
    if (!data || data.length < tamanhoPagina) break;
  }
  return perfis;
}

async function buscarPerfil(
  service: ClienteSupabase,
  usuarioId: string,
): Promise<PerfilResumo | null> {
  const { data, error } = await service
    .from("perfis")
    .select("id, nome, cpf_mascarado, is_admin, criado_em")
    .eq("id", usuarioId)
    .maybeSingle();
  if (error) throw error;
  return (data as PerfilResumo | null) ?? null;
}

async function contarAdmins(service: ClienteSupabase): Promise<number> {
  const { count, error } = await service
    .from("perfis")
    .select("*", { count: "exact", head: true })
    .eq("is_admin", true);
  if (error) throw error;
  return count ?? 0;
}

async function contarLinhas(
  service: ClienteSupabase,
  tabela: string,
  filtro?: { coluna: string; valor: string },
): Promise<number> {
  let consulta = service
    .from(tabela)
    .select("*", { count: "exact", head: true });
  if (filtro) consulta = consulta.eq(filtro.coluna, filtro.valor);
  const { count, error } = await consulta;
  if (error) throw error;
  return count ?? 0;
}

// Busca o usuário-alvo no Auth; 404 em PT-BR se não existir.
async function buscarUsuarioAuth(
  service: ClienteSupabase,
  usuarioId: string,
): Promise<User> {
  const { data, error } = await service.auth.admin.getUserById(usuarioId);
  if (error || !data?.user) {
    throw new ErroHttp(404, "Usuário não encontrado.");
  }
  return data.user;
}

// Nome de exibição: perfil manda; senão metadados do cadastro; senão null.
function nomeDoUsuario(
  usuario: User,
  perfil: PerfilResumo | undefined | null,
): string | null {
  if (perfil?.nome) return perfil.nome;
  const meta = usuario.user_metadata?.nome;
  return typeof meta === "string" && meta.trim() ? meta.trim() : null;
}

// ----------------------------------------------------------------------------
// Reautenticação e reserva anti-zero-admin
// ----------------------------------------------------------------------------
async function exigirReautenticacao(ctx: Contexto) {
  const temSenha = Array.isArray(ctx.chamador.identities) &&
    ctx.chamador.identities.some((i) => i.provider === "email");
  if (temSenha) {
    const senha = ctx.corpo.confirmacao_senha;
    if (!ctx.chamador.email || typeof senha !== "string" || !senha) {
      throw new ErroHttp(
        401,
        "Confirme sua senha para continuar com esta ação.",
      );
    }
    const { error } = await ctx.anon.auth.signInWithPassword({
      email: ctx.chamador.email,
      password: senha,
    });
    if (error) {
      throw new ErroHttp(401, "Senha de confirmação incorreta.");
    }
    return;
  }
  const emailDigitado = typeof ctx.corpo.confirmacao_email === "string"
    ? ctx.corpo.confirmacao_email.trim().toLowerCase()
    : "";
  if (!ctx.chamador.email ||
      emailDigitado !== ctx.chamador.email.toLowerCase()) {
    throw new ErroHttp(
      401,
      "Digite o e-mail da sua conta para confirmar esta ação.",
    );
  }
}

async function reservarOperacaoAdmin(
  ctx: Contexto,
  alvoId: string,
  operacao: string,
): Promise<string> {
  const { data, error } = await ctx.service.rpc("reservar_operacao_admin", {
    p_alvo_id: alvoId,
    p_operacao: operacao,
  });
  if (error) {
    const m = String(error.message || "");
    if (m.includes("ultimo_admin")) {
      throw new ErroHttp(
        400,
        "Não é possível deixar o sistema sem administrador.",
      );
    }
    if (m.includes("operacao_admin_em_andamento")) {
      throw new ErroHttp(
        409,
        "Outra ação administrativa está em andamento. Aguarde alguns instantes e tente de novo.",
      );
    }
    throw error;
  }
  return String(data);
}

async function liberarOperacaoAdmin(ctx: Contexto, token: string) {
  const { error } = await ctx.service.rpc("liberar_operacao_admin", {
    p_token: token,
  });
  if (error) {
    console.error(JSON.stringify({
      evento: "admin.reserva.liberar_falha",
    }));
  }
}

// Apaga fotos recursivamente, paginando listagens (sem teto de 1000).
async function apagarFotosDoUsuario(
  service: ClienteSupabase,
  usuarioId: string,
) {
  const pilha = [usuarioId];
  while (pilha.length) {
    const pasta = pilha.pop()!;
    for (let offset = 0;; offset += 1000) {
      const { data: itens, error } = await service.storage
        .from("fotos-carros")
        .list(pasta, { limit: 1000, offset });
      if (error) throw error;
      if (!itens?.length) break;
      const arquivos: string[] = [];
      for (const item of itens) {
        const caminho = `${pasta}/${item.name}`;
        // Pasta no Storage vem sem metadata/id; arquivo tem metadata.
        if (!item.id && !item.metadata) pilha.push(caminho);
        else arquivos.push(caminho);
      }
      for (let i = 0; i < arquivos.length; i += 1000) {
        const { error: erroRemover } = await service.storage
          .from("fotos-carros")
          .remove(arquivos.slice(i, i + 1000));
        if (erroRemover) throw erroRemover;
      }
      if (itens.length < 1000) break;
    }
  }
}

// ----------------------------------------------------------------------------
// Ação: resumo
// ----------------------------------------------------------------------------
async function acaoResumo(ctx: Contexto) {
  const [usuarios, totalAdmins, ativo, pausado, vendido, totalInteresses] =
    await Promise.all([
      coletarTodosUsuariosAuth(ctx.service),
      contarAdmins(ctx.service),
      contarLinhas(ctx.service, "veiculos", {
        coluna: "status",
        valor: "ativo",
      }),
      contarLinhas(ctx.service, "veiculos", {
        coluna: "status",
        valor: "pausado",
      }),
      contarLinhas(ctx.service, "veiculos", {
        coluna: "status",
        valor: "vendido",
      }),
      contarLinhas(ctx.service, "interesses"),
    ]);

  // listUsers não garante ordem: ordena por created_at desc e pega 10.
  const recentesAuth = [...usuarios]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 10);

  // Junta o nome de public.perfis só dos 10 recentes.
  const perfis = new Map<string, PerfilResumo>();
  if (recentesAuth.length > 0) {
    const { data, error } = await ctx.service
      .from("perfis")
      .select("id, nome, cpf_mascarado, is_admin, criado_em")
      .in("id", recentesAuth.map((u) => u.id));
    if (error) throw error;
    for (const linha of (data ?? []) as PerfilResumo[]) {
      perfis.set(linha.id, linha);
    }
  }

  return {
    total_usuarios: usuarios.length,
    total_admins: totalAdmins,
    carros: {
      ativo,
      pausado,
      vendido,
      total: ativo + pausado + vendido,
    },
    total_interesses: totalInteresses,
    recentes: recentesAuth.map((u) => ({
      id: u.id,
      nome: nomeDoUsuario(u, perfis.get(u.id)),
      email: u.email ?? null,
      criado_em: u.created_at,
    })),
  };
}

// ----------------------------------------------------------------------------
// Ação: listar_usuarios
// ----------------------------------------------------------------------------
async function acaoListarUsuarios(ctx: Contexto) {
  const { corpo } = ctx;

  let busca = "";
  if (corpo.busca !== undefined && corpo.busca !== null) {
    if (typeof corpo.busca !== "string") {
      throw new ErroHttp(400, "busca deve ser um texto.");
    }
    busca = corpo.busca.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  const pagina = inteiroOpcional(corpo.pagina, "pagina", 1);
  const porPagina = Math.min(
    inteiroOpcional(corpo.por_pagina, "por_pagina", 20),
    100,
  );

  const [usuariosAuth, perfis] = await Promise.all([
    coletarTodosUsuariosAuth(ctx.service),
    coletarPerfis(ctx.service),
  ]);

  const agora = Date.now();
  const todos = usuariosAuth.map((u) => {
    const perfil = perfis.get(u.id);
    return {
      id: u.id,
      nome: nomeDoUsuario(u, perfil),
      email: u.email ?? null,
      cpf_mascarado: perfil?.cpf_mascarado ?? null,
      is_admin: perfil?.is_admin ?? false,
      criado_em: u.created_at,
      ultimo_login: u.last_sign_in_at ?? null,
      email_confirmado: u.email_confirmed_at != null,
      banido: u.banned_until != null &&
        new Date(u.banned_until).getTime() > agora,
    };
  });

  const filtrados = busca
    ? todos.filter((u) =>
      (u.nome ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(busca) ||
      (u.email ?? "").toLowerCase().includes(busca) ||
      (u.cpf_mascarado ?? "").includes(busca)
    )
    : todos;

  filtrados.sort((a, b) => b.criado_em.localeCompare(a.criado_em));

  const inicio = (pagina - 1) * porPagina;
  return {
    usuarios: filtrados.slice(inicio, inicio + porPagina),
    total: filtrados.length,
    pagina,
    por_pagina: porPagina,
  };
}

// ----------------------------------------------------------------------------
// Ação: definir_admin
// ----------------------------------------------------------------------------
async function acaoDefinirAdmin(ctx: Contexto) {
  await exigirReautenticacao(ctx);
  const usuarioId = exigirUsuarioId(ctx.corpo);
  const admin = ctx.corpo.admin;
  if (typeof admin !== "boolean") {
    throw new ErroHttp(400, "admin deve ser true ou false.");
  }

  // Confirma que a conta existe no Auth (senão o insert em perfis falharia
  // na chave estrangeira e viraria um 500 confuso).
  const alvo = await buscarUsuarioAuth(ctx.service, usuarioId);
  const perfilAtual = await buscarPerfil(ctx.service, usuarioId);

  // Nome de reserva para o caso de o perfil ainda não existir
  // (perfis.nome é NOT NULL). A escrita e a trava anti-zero-admin
  // acontecem numa transação só, em definir_admin_seguro (M7).
  const nomeReserva = nomeDoUsuario(alvo, perfilAtual) ??
    (alvo.email ? alvo.email.split("@")[0] : null) ??
    "Usuário";
  const { error } = await ctx.service.rpc("definir_admin_seguro", {
    p_alvo_id: usuarioId,
    p_admin: admin,
    p_nome_reserva: nomeReserva,
  });
  if (error) {
    const m = String(error.message || "");
    if (m.includes("ultimo_admin")) {
      throw new ErroHttp(
        400,
        "Não é possível remover o último administrador do sistema.",
      );
    }
    if (m.includes("operacao_admin_em_andamento")) {
      throw new ErroHttp(
        409,
        "Outra ação administrativa está em andamento. Aguarde alguns instantes e tente de novo.",
      );
    }
    throw error;
  }

  registrar("admin.definir_admin", {
    chamador_id: ctx.chamador.id,
    alvo_id: usuarioId,
    is_admin: admin,
  });
  return {
    ok: true,
    usuario_id: usuarioId,
    is_admin: admin,
    alterado_por: ctx.chamador.id,
  };
}

// ----------------------------------------------------------------------------
// Ação: redefinir_senha
// ----------------------------------------------------------------------------
// Senha temporária forte: 20 caracteres, com maiúsculas, minúsculas,
// dígitos e símbolo, sem caracteres ambíguos (0/O, 1/l/I). Sorteio com
// crypto.getRandomValues + rejeição para não enviesar os índices.
function gerarSenhaTemporaria(): string {
  const conjuntos = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ", // sem I, O
    "abcdefghijkmnpqrstuvwxyz", // sem l, o
    "23456789", // sem 0, 1
    "!@#$%&*+-=?",
  ];
  const todos = conjuntos.join("");
  const sortear = (alfabeto: string): string => {
    const limite = Math.floor(256 / alfabeto.length) * alfabeto.length;
    const byte = new Uint8Array(1);
    do {
      crypto.getRandomValues(byte);
    } while (byte[0] >= limite);
    return alfabeto[byte[0] % alfabeto.length];
  };

  const caracteres: string[] = conjuntos.map(sortear); // 1 de cada tipo
  while (caracteres.length < 20) caracteres.push(sortear(todos));

  // Embaralha (Fisher-Yates com aleatoriedade criptográfica) para os
  // caracteres garantidos não ficarem sempre nas primeiras posições.
  for (let i = caracteres.length - 1; i > 0; i--) {
    const byte = new Uint32Array(1);
    crypto.getRandomValues(byte);
    const j = byte[0] % (i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
  }
  return caracteres.join("");
}

function mascararEmail(email: string): string {
  const [local, dominio] = email.split("@");
  if (!dominio) return "***";
  const visivel = local.slice(0, 1);
  return `${visivel}***@${dominio}`;
}

async function acaoRedefinirSenha(ctx: Contexto) {
  await exigirReautenticacao(ctx);
  const usuarioId = exigirUsuarioId(ctx.corpo);
  const modo = ctx.corpo.modo;
  if (modo !== "email" && modo !== "temporaria") {
    throw new ErroHttp(400, 'modo deve ser "email" ou "temporaria".');
  }
  if (usuarioId === ctx.chamador.id) {
    throw new ErroHttp(
      400,
      "Você não pode redefinir a própria senha por aqui. Use a recuperação de senha do site.",
    );
  }

  const alvo = await buscarUsuarioAuth(ctx.service, usuarioId);

  if (modo === "email") {
    if (!alvo.email) {
      throw new ErroHttp(400, "Este usuário não tem e-mail cadastrado.");
    }
    // Client anon (sem sessão): dispara o e-mail padrão de recuperação do
    // Supabase Auth, igual ao fluxo "esqueci minha senha" do site.
    const { error } = await ctx.anon.auth.resetPasswordForEmail(alvo.email, {
      redirectTo: REDIRECT_RECUPERACAO_SENHA,
    });
    if (error) throw error;
    registrar("admin.redefinir_senha", {
      chamador_id: ctx.chamador.id,
      alvo_id: usuarioId,
      modo,
    });
    return { ok: true, modo: "email", email_mascarado: mascararEmail(alvo.email) };
  }

  // modo "temporaria": define a senha direto no Auth e devolve UMA vez na
  // resposta para o admin repassar ao usuário por canal seguro. A senha
  // nunca é logada nem salva em tabela. Observação: o Supabase não tem
  // "forçar troca no próximo login" nativo — oriente o usuário a trocar a
  // senha assim que entrar.
  const senhaTemporaria = gerarSenhaTemporaria();
  const { error } = await ctx.service.auth.admin.updateUserById(usuarioId, {
    password: senhaTemporaria,
  });
  if (error) throw error;
  registrar("admin.redefinir_senha", {
    chamador_id: ctx.chamador.id,
    alvo_id: usuarioId,
    modo,
  });
  return { ok: true, modo: "temporaria", senha_temporaria: senhaTemporaria };
}

// ----------------------------------------------------------------------------
// Ações: banir / desbanir
// ----------------------------------------------------------------------------
async function acaoBanirOuDesbanir(ctx: Contexto, banir: boolean) {
  if (banir) await exigirReautenticacao(ctx);
  const usuarioId = exigirUsuarioId(ctx.corpo);

  if (banir && usuarioId === ctx.chamador.id) {
    throw new ErroHttp(400, "Você não pode banir a si mesmo.");
  }
  await buscarUsuarioAuth(ctx.service, usuarioId);
  const tokenReserva = banir
    ? await reservarOperacaoAdmin(ctx, usuarioId, "banir")
    : null;
  try {
    // ban_duration: "876000h" ≈ 100 anos (banimento permanente na prática);
    // "none" remove o banimento. Usuário banido não consegue entrar, mas os
    // dados e anúncios dele permanecem — para apagar tudo, use excluir_usuario.
    const { error } = await ctx.service.auth.admin.updateUserById(usuarioId, {
      ban_duration: banir ? "876000h" : "none",
    });
    if (error) throw error;
  } finally {
    if (tokenReserva) await liberarOperacaoAdmin(ctx, tokenReserva);
  }

  registrar(banir ? "admin.banir" : "admin.desbanir", {
    chamador_id: ctx.chamador.id,
    alvo_id: usuarioId,
  });
  return { ok: true, usuario_id: usuarioId, banido: banir };
}

// ----------------------------------------------------------------------------
// Ação: excluir_usuario
// ----------------------------------------------------------------------------
async function acaoExcluirUsuario(ctx: Contexto) {
  await exigirReautenticacao(ctx);
  const usuarioId = exigirUsuarioId(ctx.corpo);

  if (usuarioId === ctx.chamador.id) {
    throw new ErroHttp(400, "Você não pode excluir a própria conta por aqui.");
  }
  await buscarUsuarioAuth(ctx.service, usuarioId);
  const tokenReserva = await reservarOperacaoAdmin(
    ctx,
    usuarioId,
    "excluir_usuario",
  );
  try {
    return await excluirUsuarioReservado(ctx, usuarioId);
  } finally {
    await liberarOperacaoAdmin(ctx, tokenReserva);
  }
}

async function excluirUsuarioReservado(ctx: Contexto, usuarioId: string) {

  // Apaga os dados em ordem segura (filhos antes dos pais), mesmo havendo
  // ON DELETE CASCADE/SET NULL no schema: assim o comportamento é explícito
  // e não depende de cada FK. Se uma etapa falhar, a operação pode ser
  // repetida — os deletes já feitos viram no-op na nova tentativa.
  // Fotos do bucket também saem (listagem paginada/recursiva).
  const apagar = async (
    etapa: string,
    operacao: PromiseLike<{ error: unknown }>,
  ) => {
    const { error } = await operacao;
    if (error) {
      console.error(
        JSON.stringify({
          evento: "admin.excluir_usuario.falha",
          etapa,
          alvo_id: usuarioId,
          detalhe: error instanceof Error ? error.message : String(error),
        }),
      );
      throw new ErroHttp(
        500,
        `Não foi possível concluir a exclusão (etapa: ${etapa}). Tente novamente.`,
      );
    }
  };

  // 0) Fotos no Storage (idempotente: repetir a exclusão é seguro).
  await apagar(
    "fotos",
    apagarFotosDoUsuario(ctx.service, usuarioId)
      .then(() => ({ error: null }))
      .catch((error) => ({ error })),
  );

  // 1) Interesses que o alvo fez como comprador.
  await apagar(
    "interesses do comprador",
    ctx.service.from("interesses").delete().eq("comprador_id", usuarioId),
  );

  // 2) Interesses recebidos nos veículos do alvo.
  const { data: veiculos, error: erroVeiculos } = await ctx.service
    .from("veiculos")
    .select("id")
    .eq("vendedor_id", usuarioId);
  if (erroVeiculos) throw erroVeiculos;
  const idsVeiculos = ((veiculos ?? []) as { id: string }[]).map((v) => v.id);
  for (let i = 0; i < idsVeiculos.length; i += 500) {
    await apagar(
      "interesses dos veículos",
      ctx.service
        .from("interesses")
        .delete()
        .in("veiculo_id", idsVeiculos.slice(i, i + 500)),
    );
  }

  // 3) Favoritos e recentes do alvo.
  await apagar(
    "favoritos",
    ctx.service.from("favoritos").delete().eq("usuario_id", usuarioId),
  );
  await apagar(
    "recentes",
    ctx.service.from("recentes").delete().eq("usuario_id", usuarioId),
  );

  // 4) Veículos do alvo (cascade limpa favoritos/recentes de terceiros
  //    nesses carros) e, por fim, o perfil.
  await apagar(
    "veículos",
    ctx.service.from("veiculos").delete().eq("vendedor_id", usuarioId),
  );
  await apagar(
    "perfil",
    ctx.service.from("perfis").delete().eq("id", usuarioId),
  );

  // 5) Conta do Auth. Se falhar, os dados já foram apagados, mas o login
  //    continua existindo: avisamos claramente e a ação pode ser repetida.
  const { error: erroAuth } = await ctx.service.auth.admin.deleteUser(
    usuarioId,
  );
  if (erroAuth) {
    console.error(
      JSON.stringify({
        evento: "admin.excluir_usuario.falha_auth",
        alvo_id: usuarioId,
        detalhe: erroAuth.message,
      }),
    );
    throw new ErroHttp(
      500,
      "Os dados do usuário foram apagados, mas a conta de acesso não pôde ser removida. Tente excluir novamente.",
    );
  }

  registrar("admin.excluir_usuario", {
    chamador_id: ctx.chamador.id,
    alvo_id: usuarioId,
    veiculos_apagados: idsVeiculos.length,
  });
  return { ok: true, usuario_id: usuarioId };
}

// ----------------------------------------------------------------------------
// Handler principal
// ----------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  // Preflight do navegador: sem autenticação (o navegador não manda o JWT
  // no OPTIONS); a liberação de origem é decidida em cabecalhosCors.
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cabecalhosCors(req) });
  }
  if (req.method !== "POST") {
    return erroResponse(req, 405, "Método não permitido. Use POST.");
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const chaveAnon = Deno.env.get("SUPABASE_ANON_KEY");
    const chaveServiceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !chaveAnon || !chaveServiceRole) {
      console.error("Variáveis de ambiente do Supabase ausentes.");
      return erroResponse(req, 500, "Serviço de administração indisponível.");
    }

    const opcoesCliente = {
      auth: { autoRefreshToken: false, persistSession: false },
    };
    const anon = createClient(url, chaveAnon, opcoesCliente);
    const service = createClient(url, chaveServiceRole, opcoesCliente);

    // 1) Autenticação: exige Bearer <jwt> válido de um usuário logado.
    const cabecalhoAuth = req.headers.get("Authorization") ?? "";
    const jwt = cabecalhoAuth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (!jwt) {
      return erroResponse(req, 401, "Faça login para continuar.");
    }
    const { data: dadosUsuario, error: erroAuth } = await anon.auth.getUser(
      jwt,
    );
    if (erroAuth || !dadosUsuario?.user) {
      return erroResponse(req, 401, "Sessão inválida ou expirada. Faça login novamente.");
    }
    const chamador = dadosUsuario.user;

    // 2) Autorização: só quem tem perfis.is_admin = true usa esta função.
    //    A conferência é feita com service_role (ignora RLS), nunca com
    //    dados vindos do corpo da requisição.
    const perfilChamador = await buscarPerfil(service, chamador.id);
    if (!perfilChamador?.is_admin) {
      return erroResponse(
        req,
        403,
        "Acesso restrito a administradores.",
      );
    }

    // 3) Corpo JSON { acao, ... }.
    let corpo: Corpo;
    try {
      const bruto: unknown = await req.json();
      if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
        throw new Error("corpo não é objeto");
      }
      corpo = bruto as Corpo;
    } catch {
      return erroResponse(req, 400, "Corpo da requisição inválido: envie um JSON válido.");
    }

    const ctx: Contexto = { anon, service, chamador, corpo };
    let resultado: unknown;
    switch (corpo.acao) {
      case "resumo":
        resultado = await acaoResumo(ctx);
        break;
      case "listar_usuarios":
        resultado = await acaoListarUsuarios(ctx);
        break;
      case "definir_admin":
        resultado = await acaoDefinirAdmin(ctx);
        break;
      case "redefinir_senha":
        resultado = await acaoRedefinirSenha(ctx);
        break;
      case "banir":
        resultado = await acaoBanirOuDesbanir(ctx, true);
        break;
      case "desbanir":
        resultado = await acaoBanirOuDesbanir(ctx, false);
        break;
      case "excluir_usuario":
        resultado = await acaoExcluirUsuario(ctx);
        break;
      default:
        return erroResponse(req, 400, "Ação desconhecida.");
    }

    return jsonResponse(req, resultado);
  } catch (erro) {
    if (erro instanceof ErroHttp) {
      return erroResponse(req, erro.status, erro.message);
    }
    // Erro inesperado: detalhe só no log do servidor, resposta genérica.
    console.error(
      JSON.stringify({
        evento: "admin.erro_inesperado",
        detalhe: erro instanceof Error ? erro.message : String(erro),
      }),
    );
    return erroResponse(
      req,
      500,
      "Erro interno ao executar a ação. Tente novamente.",
    );
  }
});
