// BUY CAR — Edge Function "excluir-minha-conta"
// Apaga de verdade a conta do próprio usuário: dados nas tabelas,
// fotos no Storage e o usuário do Auth (metadados inclusive).
// Administrador não se exclui por aqui (não deixar o sistema sem admin).
// Deploy: supabase functions deploy excluir-minha-conta
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGEM_PERMITIDA = "https://buycarbr.github.io";

function cors(req: Request): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { erro: "Método não permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";
  const anon = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: dadosUsuario, error: erroUsuario } = await anon.auth.getUser();
  const usuario = dadosUsuario?.user;
  if (erroUsuario || !usuario) return json(req, { erro: "Entre na sua conta para continuar." }, 401);

  const service = createClient(url, serviceKey);
  const { data: perfil } = await service
    .from("perfis").select("is_admin").eq("id", usuario.id).maybeSingle();
  if (perfil?.is_admin) {
    return json(req, {
      erro: "Conta de administrador não é excluída por aqui, para não deixar o BUY CAR sem administração.",
    }, 403);
  }

  try {
    // Fotos do usuário no Storage (pasta própria)
    const { data: arquivos } = await service.storage
      .from("fotos-carros").list(usuario.id, { limit: 1000 });
    if (arquivos?.length) {
      const { error } = await service.storage.from("fotos-carros")
        .remove(arquivos.map((a) => `${usuario.id}/${a.name}`));
      if (error) throw error;
    }
    // Interesses recebidos nos carros do usuário, depois os carros
    const { data: meusCarros } = await service
      .from("veiculos").select("id").eq("vendedor_id", usuario.id);
    const ids = (meusCarros || []).map((v: { id: string }) => v.id);
    const passos: Array<Promise<{ error: unknown }>> = [
      service.from("favoritos").delete().eq("usuario_id", usuario.id),
      service.from("recentes").delete().eq("usuario_id", usuario.id),
      service.from("interesses").delete().eq("comprador_id", usuario.id),
    ];
    if (ids.length) {
      passos.push(service.from("interesses").delete().in("veiculo_id", ids));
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
  } catch (e) {
    console.log(JSON.stringify({ evento: "excluir_minha_conta_erro", usuario_id: usuario.id }));
    return json(req, { erro: "Não conseguimos excluir sua conta agora. Tente novamente em instantes." }, 500);
  }
});
