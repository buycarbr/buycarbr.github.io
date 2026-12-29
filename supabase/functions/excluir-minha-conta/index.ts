// BUY CAR — Edge Function "excluir-minha-conta"
// Apaga de verdade a conta do próprio usuário: dados nas tabelas,
// fotos no Storage e o usuário do Auth (metadados inclusive).
// Administrador não se exclui por aqui (não deixar o sistema sem admin).
// Exige reautenticação: senha (identidade e-mail/senha) ou digitar o
// próprio e-mail (conta Google). Idempotente: repetir após falha no
// meio conclui o que faltou; fotos são listadas com paginação e
// recursão, sem teto de 1000 arquivos.
// Deploy: supabase functions deploy excluir-minha-conta
import { createClient } from "npm:@supabase/supabase-js@2";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type ClienteSupabase = SupabaseClient<any, "public", "public", any, any>;

const ORIGEM_PERMITIDA = "https://buycarbr.github.io";

function cors(req: Request): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (req.headers.get("Origin") === ORIGEM_PERMITIDA) {
    h["Access-Control-Allow-Origin"] = ORIGEM_PERMITIDA;
  }
  return h;
}
const json = (req: Request, corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json; charset=utf-8" },
  });

// Apaga fotos recursivamente, paginando cada pasta de 1000 em 1000.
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { erro: "Método não permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";
  const anon = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: dadosUsuario, error: erroUsuario } = await anon.auth.getUser();
  const usuario = dadosUsuario?.user;
  if (erroUsuario || !usuario) {
    return json(req, { erro: "Entre na sua conta para continuar." }, 401);
  }

  let corpo: Record<string, unknown> = {};
  try {
    const bruto: unknown = await req.json();
    if (bruto && typeof bruto === "object" && !Array.isArray(bruto)) {
      corpo = bruto as Record<string, unknown>;
    }
  } catch {
    return json(req, { erro: "Requisição inválida." }, 400);
  }

  // Reautenticação antes de qualquer exclusão.
  const temSenha = Array.isArray(usuario.identities) &&
    usuario.identities.some((i) => i.provider === "email");
  if (temSenha) {
    const senha = corpo.confirmacao_senha;
    if (!usuario.email || typeof senha !== "string" || !senha) {
      return json(req, { erro: "Confirme sua senha para excluir a conta." }, 401);
    }
    const anonSemSessao = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await anonSemSessao.auth.signInWithPassword({
      email: usuario.email,
      password: senha,
    });
    if (error) return json(req, { erro: "Senha de confirmação incorreta." }, 401);
  } else {
    const emailDigitado = typeof corpo.confirmacao_email === "string"
      ? corpo.confirmacao_email.trim().toLowerCase()
      : "";
    if (!usuario.email || emailDigitado !== usuario.email.toLowerCase()) {
      return json(req, {
        erro: "Digite o e-mail da sua conta para confirmar a exclusão.",
      }, 401);
    }
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: perfil } = await service
    .from("perfis").select("is_admin").eq("id", usuario.id).maybeSingle();
  if (perfil?.is_admin) {
    return json(req, {
      erro: "Conta de administrador não é excluída por aqui, para não deixar o BUY CAR sem administração.",
    }, 403);
  }

  try {
    await apagarFotosDoUsuario(service, usuario.id);

    const { data: meusCarros, error: erroCarros } = await service
      .from("veiculos").select("id").eq("vendedor_id", usuario.id);
    if (erroCarros) throw erroCarros;
    const ids = (meusCarros || []).map((v: { id: string }) => v.id);

    const passos: Array<PromiseLike<{ error: unknown }>> = [
      service.from("favoritos").delete().eq("usuario_id", usuario.id),
      service.from("recentes").delete().eq("usuario_id", usuario.id),
      service.from("interesses").delete().eq("comprador_id", usuario.id),
    ];
    for (let i = 0; i < ids.length; i += 500) {
      passos.push(
        service.from("interesses").delete().in("veiculo_id", ids.slice(i, i + 500)),
      );
    }
    for (const passo of passos) {
      const { error } = await passo;
      if (error) throw error;
    }
    for (const tabela of ["veiculos", "perfis"] as const) {
      const coluna = tabela === "veiculos" ? "vendedor_id" : "id";
      const { error } = await service.from(tabela).delete().eq(coluna, usuario.id);
      if (error) throw error;
    }
    const { error: erroAuth } = await service.auth.admin.deleteUser(usuario.id);
    if (erroAuth) throw erroAuth;
    return json(req, { ok: true });
  } catch (_e) {
    console.log(JSON.stringify({
      evento: "excluir_minha_conta_erro",
      usuario_id: usuario.id,
    }));
    return json(req, {
      erro: "Não conseguimos excluir sua conta agora. Tente novamente em instantes.",
    }, 500);
  }
});
