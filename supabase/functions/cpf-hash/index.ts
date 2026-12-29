// BUY CAR — Edge Function "cpf-hash"
// Recebe o CPF só para calcular, no servidor, um HMAC com segredo
// (formato versionado "v2:<hex>") e a máscara. O CPF completo não é
// gravado nem logado. Compatibilidade: também confere o hash legado
// SHA-256 público para não deixar o mesmo CPF entrar de novo enquanto
// existirem perfis antigos; conflito devolve resposta genérica.
// Deploy: supabase functions deploy cpf-hash --no-verify-jwt
// Segredo obrigatório: CPF_HMAC_SECRET (supabase secrets set).
// Conferência cadastral opcional (v41/v42): se CPFHUB_API_KEY estiver
// configurado, exige nome (nascimento opcional: se vier, confere
// também; sem ele, confere só o nome — usado na conferência ao vivo
// do campo), consulta a CPFHub.io
// (plano gratuito, 50/mês) e só entrega o hash se conferir. Sem a
// chave, com cota estourada ou erro, responde "indisponivel" e o
// cadastro segue só pelo cálculo. Nome/nascimento do titular nunca
// são devolvidos ao cliente nem logados; idem o CPF completo.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGEM_PERMITIDA = "https://buycarbr.github.io";
const ERRO_GENERICO =
  "Não conseguimos concluir o cadastro. Este CPF ou e-mail já pode estar cadastrado; tente entrar ou recuperar sua senha.";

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

function cpfValido(digitos: string): boolean {
  if (!/^\d{11}$/.test(digitos) || /^(\d)\1{10}$/.test(digitos)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(digitos[i]) * (t + 1 - i);
    let resto = (soma * 10) % 11;
    if (resto === 10) resto = 0;
    if (resto !== Number(digitos[t])) return false;
  }
  return true;
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmacHex(segredo: string, texto: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(
    await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto)),
  );
}
async function sha256Hex(texto: string): Promise<string> {
  return hex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)),
  );
}

/* ---------- conferência cadastral (CPFHub.io, opcional) ---------- */
const PARTICULAS = new Set(["DE", "DA", "DO", "DAS", "DOS", "E"]);
function tokensNome(nome: string): string[] {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/)
    .filter((t) => t && !PARTICULAS.has(t));
}
/* Comparação endurecida (v44): sobrenomes em comum NÃO bastam.
   - Primeiro nome precisa casar exatamente (Maria ≠ João barra).
   - Último sobrenome precisa casar exatamente.
   - Pelo menos metade das partes significativas do nome digitado
     precisa casar, com tolerância a nome do meio omitido/abreviado
     (inicial): "João Barbosa" e "João V. Barbosa" conferem para
     "João Víctor Fróes Faria Barbosa"; já outra pessoa da mesma
     família, com os mesmos sobrenomes, não confere. */
const SUFIXOS = new Set(["FILHO", "FILHA", "JUNIOR", "NETO", "NETA",
  "SOBRINHO", "SOBRINHA", "SEGUNDO", "TERCEIRO"]);
function nomesConferem(informado: string, titular: string): boolean {
  let a = tokensNome(informado), b = tokensNome(titular);
  // Sufixo geracional omitido de um lado não barra o titular:
  // "João Silva" confere com "João Silva Filho" (e vice-versa).
  if (a.length > 2 && SUFIXOS.has(a[a.length - 1])) a = a.slice(0, -1);
  if (b.length > 2 && SUFIXOS.has(b[b.length - 1])) b = b.slice(0, -1);
  if (a.length < 2 || b.length < 2) return false;
  if (a[0] !== b[0]) return false;
  if (a[a.length - 1] !== b[b.length - 1]) return false;
  const usados = new Set<number>();
  let casados = 0;
  for (const t of a) {
    const i = b.findIndex((u, idx) => !usados.has(idx) &&
      (u === t || (t.length === 1 && u.startsWith(t)) ||
       (u.length === 1 && t.startsWith(u))));
    if (i >= 0) { usados.add(i); casados++; }
  }
  return casados * 2 >= a.length;
}
function nascimentoIso(valor: unknown): string | null {
  const v = String(valor ?? "").trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
  const iso = m ? `${m[1]}-${m[2]}-${m[3]}`
    : (m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))
    ? `${m[3]}-${m[2]}-${m[1]}` : null;
  if (!iso) return null;
  // Data precisa existir no calendário (31/02 não vale).
  const d = new Date(iso + "T12:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
    ? iso : null;
}
type Conferencia = "confere" | "nao_confere_nome" |
  "nao_confere_nascimento" | "indisponivel";
async function conferirTitular(
  chave: string, digitos: string, nome: string,
  nascimento: string | null,
): Promise<Conferencia> {
  try {
    const resp = await fetch(`https://api.cpfhub.io/cpf/${digitos}`, {
      headers: { "x-api-key": chave, "Accept": "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (resp.status === 404) return "nao_confere_nome";
    if (!resp.ok) {
      // 401/403 chave, 402/429 cota: cadastro segue pelo cálculo.
      console.error(JSON.stringify(
        { evento: "cpfhub_indisponivel", status: resp.status }));
      return "indisponivel";
    }
    const dados = await resp.json().catch(() => null) as
      Record<string, unknown> | null;
    const titular = dados?.name ?? dados?.nome ??
      (dados?.data as Record<string, unknown> | undefined)?.name;
    const nascTitular = nascimentoIso(dados?.birthDate ??
      dados?.data_nascimento ??
      (dados?.data as Record<string, unknown> | undefined)?.birthDate);
    if (typeof titular !== "string") {
      console.error(JSON.stringify({ evento: "cpfhub_resposta_inesperada" }));
      return "indisponivel";
    }
    if (!nomesConferem(nome, titular)) return "nao_confere_nome";
    if (nascimento) {
      if (!nascTitular) return "indisponivel";
      if (nascTitular !== nascimento) return "nao_confere_nascimento";
    }
    return "confere";
  } catch {
    console.error(JSON.stringify({ evento: "cpfhub_indisponivel", status: 0 }));
    return "indisponivel";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { erro: "Método não permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const segredo = Deno.env.get("CPF_HMAC_SECRET");
  if (!url || !anonKey || !serviceKey || !segredo) {
    console.error(JSON.stringify({ evento: "cpf_hash_config_ausente" }));
    return json(req, { erro: "Serviço indisponível no momento." }, 500);
  }

  let corpo: Record<string, unknown>;
  try {
    const bruto: unknown = await req.json();
    if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
      throw new Error("corpo inválido");
    }
    corpo = bruto as Record<string, unknown>;
  } catch {
    return json(req, { erro: "Requisição inválida." }, 400);
  }

  const digitos = String(corpo.cpf ?? "").replace(/\D/g, "");
  if (!cpfValido(digitos)) {
    return json(req, { erro: "CPF inválido. Confira os números digitados." }, 400);
  }
  const nome = String(corpo.nome ?? "").trim().slice(0, 120);
  const nascimento = nascimentoIso(corpo.nascimento);
  const chaveCpfHub = Deno.env.get("CPFHUB_API_KEY");
  if (chaveCpfHub && tokensNome(nome).length < 2) {
    // Com a conferência ligada, o nome é obrigatório (nascimento é
    // opcional na conferência ao vivo; no envio final o front sempre
    // manda os dois). Sem nome daria para pular a conferência.
    return json(req, {
      erro: "Informe nome completo para conferir o CPF.",
    }, 400);
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Freio por origem (chave opaca derivada do IP, sem guardar o IP).
  const ip = (req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0] ||
    req.headers.get("x-real-ip") ||
    "desconhecido").trim();
  const chaveTentativa = await hmacHex(segredo, "buycar-cpf-ip:" + ip);
  const { data: permitido, error: erroLimite } = await service.rpc(
    "registrar_tentativa_cpf_hash",
    { p_chave: chaveTentativa },
  );
  if (erroLimite) {
    console.error(JSON.stringify({ evento: "cpf_hash_limite_erro" }));
    return json(req, { erro: "Serviço indisponível no momento." }, 500);
  }
  if (!permitido) {
    return json(req, {
      erro: "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.",
    }, 429);
  }

  // Quem já está logado (completar cadastro) não conflita consigo mesmo.
  let chamadorId: string | null = null;
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (jwt && jwt.split(".").length === 3) {
    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data } = await anon.auth.getUser(jwt);
    chamadorId = data?.user?.id ?? null;
  }

  const hashV2 = "v2:" + await hmacHex(segredo, "buycar-cpf-v2:" + digitos);
  const hashLegado = await sha256Hex("buycar-cpf:" + digitos);
  const { data: existentes, error: erroBusca } = await service
    .from("perfis")
    .select("id")
    .in("cpf_hash", [hashV2, hashLegado])
    .limit(2);
  if (erroBusca) {
    console.error(JSON.stringify({ evento: "cpf_hash_busca_erro" }));
    return json(req, { erro: "Serviço indisponível no momento." }, 500);
  }
  if ((existentes ?? []).some((p: { id: string }) => p.id !== chamadorId)) {
    // Genérico de propósito: não confirma de quem é nem se é CPF/e-mail.
    return json(req, { erro: ERRO_GENERICO }, 409);
  }

  let confere: boolean | "indisponivel" = "indisponivel";
  if (chaveCpfHub) {
    const resultado = await conferirTitular(
      chaveCpfHub, digitos, nome, nascimento);
    if (resultado === "nao_confere_nome" ||
        resultado === "nao_confere_nascimento") {
      // Sem hash: o cadastro não anda. O motivo permite a mensagem
      // "o CPF não condiz com o nome" já no campo (pedido do João);
      // nenhum dado do titular é devolvido.
      return json(req, {
        confere: false,
        motivo: resultado === "nao_confere_nome" ? "nome" : "nascimento",
      });
    }
    confere = resultado === "confere" ? true : "indisponivel";
  }
  return json(req, {
    confere,
    cpf_hash: hashV2,
    cpf_mascarado: "***." + digitos.slice(3, 6) + ".***-**",
  });
});
