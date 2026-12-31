'use strict';
/* BUY CAR — marketplace automotivo (produção).
   Contas, veículos, favoritos e interesses ficam no Supabase
   (Auth + Postgres + Storage). Configuração em config.js. */

/* ---------- configuração e cliente ---------- */
const CONFIG = window.BUYCAR_CONFIG || {};
const CONFIG_OK = Boolean(
  CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY &&
  !String(CONFIG.SUPABASE_URL).includes('COLE_AQUI') &&
  !String(CONFIG.SUPABASE_ANON_KEY).includes('COLE_AQUI') &&
  window.supabase && typeof window.supabase.createClient === 'function'
);
const sb = CONFIG_OK ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;

/* Canal oficial de contato: o WhatsApp geral do config.js (o mesmo do
   "Fale conosco"). Sem e-mail placeholder: só publicamos canal que existe. */
const linkWhatsAppGeral = mensagem => {
  const numero = digitosTelefone(CONFIG.WHATSAPP_CONTATO);
  return telefoneValido(numero)
    ? 'https://wa.me/55' + numero + '?text=' + encodeURIComponent(mensagem || 'Olá! Vim pelo BUY CAR e quero mais informações.')
    : '';
};

const CAMBIOS = ['Manual', 'Automático', 'CVT', 'Automatizado'];
const COMBUSTIVEIS = ['Flex', 'Gasolina', 'Álcool (Etanol)', 'Diesel', 'Elétrico', 'Híbrido', 'GNV'];
const CARROCERIAS = ['Hatchback', 'Sedã', 'SUV', 'Picape', 'Cupê', 'Conversível', 'Perua', 'Minivan', 'Utilitário'];
const GENEROS = ['Feminino', 'Masculino', 'Outro', 'Prefiro não informar'];
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

/* ---------- estado ---------- */
let usuario = null;          // usuário do Supabase Auth
let perfil = null;           // linha de public.perfis
let veiculos = [];           // veículos ativos (vitrine/busca)
let veiculosTotal = 0;       // total ativo no banco (pode passar do limite carregado)
const LIMITE_VITRINE = 1000;
let favoritosSet = new Set();
let carregando = true;
let erroCarga = null;
let recuperandoSenha = false;
/* Papel da conta: administrador não usa as áreas de cliente
   (encontrar meu carro, favoritos, simulação de orçamento). */
let voltarPara = null;       // rota para retornar após o login
const ehAdmin = () => Boolean(usuario && perfil && perfil.is_admin);

const $ = s => document.querySelector(s);
const app = $('#app');
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const kmFmt = v => Number(v || 0).toLocaleString('pt-BR') + ' km';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const nomeCarro = c => [c.marca, c.modelo].filter(Boolean).join(' ');
const fotosCarro = c => {
  const lista = Array.isArray(c.fotos) ? c.fotos.filter(Boolean) : [];
  if (lista.length) return lista;
  return c.foto_url ? [c.foto_url] : [];
};
const cidadeUf = c => [c.cidade, c.uf].filter(Boolean).join('/');
const dataFmt = iso => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('pt-BR');
};

/* armazenamento local: só preferências do aparelho (ex.: dispensar convite de instalação) */
const store = {
  get(k, padrao) { try { const v = localStorage.getItem('buycar:' + k); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; } },
  set(k, v) { try { localStorage.setItem('buycar:' + k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
};

/* ---------- utilidades de interface ---------- */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}
let focoAntesModal = null;
function abrirModal() {
  focoAntesModal = document.activeElement;
  $('#modal').hidden = false;
  document.body.classList.add('modal-aberto');
  const caixa = document.querySelector('.modal-caixa');
  const primeiro = caixa.querySelector('input, select, textarea, button:not(#modal-fechar)') || $('#modal-fechar');
  if (primeiro) primeiro.focus();
}
function fecharModal() {
  $('#modal').hidden = true;
  document.body.classList.remove('modal-aberto');
  document.querySelector('.modal-caixa').classList.remove('modal-larga');
  if (focoAntesModal && document.contains(focoAntesModal)) focoAntesModal.focus();
  focoAntesModal = null;
}
function modal(titulo, corpoHtml) {
  $('#modal-titulo').textContent = titulo;
  $('#modal-corpo').innerHTML = corpoHtml;
  $('#modal-fechar').textContent = 'Entendi';
  abrirModal();
}
/* Confirmação com ação: corpoHtml pode trazer campos; aoConfirmar retorna
   false para manter o modal aberto (ex.: validação). */
function modalConfirmar(titulo, corpoHtml, textoBotao, aoConfirmar) {
  $('#modal-titulo').textContent = titulo;
  const corpo = $('#modal-corpo');
  corpo.innerHTML = corpoHtml +
    '<div class="acoes"><button class="btn btn-perigo" type="button" id="modal-confirmar">' + esc(textoBotao) + '</button></div>';
  $('#modal-fechar').textContent = 'Cancelar';
  abrirModal();
  $('#modal-confirmar').addEventListener('click', async () => {
    const btn = $('#modal-confirmar');
    btn.disabled = true;
    const ok = await aoConfirmar();
    btn.disabled = false;
    if (ok !== false) fecharModal();
  });
}
$('#modal-fechar').addEventListener('click', fecharModal);
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });
document.addEventListener('keydown', e => {
  if ($('#modal').hidden) return;
  if (e.key === 'Escape') { fecharModal(); return; }
  if (e.key !== 'Tab') return;
  const focaveis = [...document.querySelector('.modal-caixa')
    .querySelectorAll('a[href], button:not([disabled]), input, select, textarea')]
    .filter(el => el.offsetParent !== null);
  if (!focaveis.length) return;
  const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
  if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
});

function htmlCarregando(texto) {
  return '<div class="estado" role="status"><div class="skeleton-linha"></div><div class="skeleton-linha curta"></div>' +
    '<p>' + esc(texto || 'Carregando carros...') + '</p></div>';
}
function htmlErroCarga() {
  return '<div class="estado" role="alert"><h2>Não conseguimos carregar agora</h2>' +
    '<p>Verifique sua conexão e tente novamente em instantes.</p>' +
    '<button class="btn btn-primario" type="button" id="btn-tentar-de-novo">Tentar de novo</button></div>';
}
function ligarTentarDeNovo() {
  const b = $('#btn-tentar-de-novo');
  if (b) b.addEventListener('click', async () => { await carregarDados(); render(); });
}
function exigirLogin(mensagem) {
  toast(mensagem || 'Entre na sua conta para continuar.');
  voltarPara = location.hash;
  location.hash = '#/conta';
}

/* Tradução dos erros mais comuns do Supabase Auth/banco. */
function traduzErro(erro) {
  const m = String((erro && erro.message) || erro || '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('email not confirmed')) return 'Seu e-mail ainda não foi confirmado. Confira sua caixa de entrada (e o spam) e clique no link de confirmação.';
  if (m.includes('user already registered') || m.includes('already registered') || m.includes('already exists'))
    return 'Este e-mail ou CPF já pode estar cadastrado. Tente entrar ou recuperar sua senha.';
  if (m.includes('password should be at least') || m.includes('password is too short') || m.includes('weak password'))
    return 'A senha é muito curta. Use pelo menos 8 caracteres.';
  if (m.includes('rate limit') || m.includes('too many requests') || m.includes('over_email_send_rate_limit'))
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'E-mail inválido. Confira o endereço digitado.';
  if (m.includes('não conferem com o cpf')) return 'Os dados não conferem com o CPF informado. Confira nome, nascimento e CPF.';
  if (m.includes('duplicate key') || m.includes('unique constraint') || m.includes('cpf'))
    return 'Este CPF ou e-mail já pode estar cadastrado. Tente entrar ou recuperar sua senha.';
  if (m.includes('access_denied') || m.includes('access denied') || m.includes('user cancelled') || m.includes('user canceled'))
    return 'A entrada com Google foi cancelada. Você pode tentar de novo ou entrar com e-mail e senha.';
  if (m.includes('provider is not enabled') || m.includes('unsupported provider') || m.includes('provider not enabled'))
    return 'O login com Google ainda não está disponível. Entre com e-mail e senha por enquanto.';
  if (m.includes('identity already exists') || m.includes('already linked'))
    return 'Esta conta do Google já está ligada a outro acesso. Entre com e-mail e senha ou fale com o suporte.';
  if (m.includes('database error saving new user'))
    return 'Não conseguimos concluir o cadastro. Este CPF ou e-mail já pode estar cadastrado; tente entrar ou recuperar sua senha.';
  if (m.includes('oauth') || m.includes('invalid grant') || m.includes('bad_oauth'))
    return 'Não conseguimos concluir a entrada com Google. Tente de novo ou entre com e-mail e senha.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Falha de conexão. Verifique sua internet e tente de novo.';
  if (m.includes('interesse_duplicado_24h'))
    return 'Você já registrou interesse neste carro nas últimas 24 horas. O vendedor já recebeu seus dados.';
  if (m.includes('interesse_limite_diario'))
    return 'Você atingiu o limite de 10 interesses em 24 horas. Tente novamente amanhã.';
  if (m.includes('interesse_sem_perfil') || m.includes('interesse_sem_comprador'))
    return 'Complete seu cadastro para enviar o interesse.';
  if (m.includes('foto_url_nao_permitida'))
    return 'As fotos precisam ser enviadas pelo formulário do anúncio.';
  if (m.includes('row-level security') || m.includes('permission denied'))
    return 'Você não tem permissão para esta ação. Entre novamente e tente outra vez.';
  return 'Algo não saiu como esperado. Tente novamente em instantes.';
}

/* ---------- CPF (validação pelo cálculo; CPF completo nunca é gravado) ---------- */
function cpfValido(cpf) {
  const d = String(cpf).replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += +d[i] * (t + 1 - i);
    let resto = (soma * 10) % 11; if (resto === 10) resto = 0;
    if (resto !== +d[t]) return false;
  }
  return true;
}
function mascaraCpf(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}
/* O CPF é enviado uma única vez à Edge Function cpf-hash, que devolve
   só a máscara e um HMAC com segredo do servidor (formato v2). Com a
   conferência cadastral ligada no servidor, nome e nascimento vão
   junto para cruzar com o titular do CPF; se não conferir, o cadastro
   para aqui, sem revelar qual campo divergiu. Se a conferência estiver
   indisponível (sem chave/cota), segue só pelo cálculo. O CPF completo
   não é gravado em tabela, metadado ou log. */
/* Cache da conferência por nome+CPF+nascimento (sessão): a conferência
   ao vivo no campo e a final no envio reaproveitam o resultado, para
   não gastar duas consultas da cota gratuita (50/mês). */
const cacheConferenciaCpf = new Map();
const chaveConferencia = (digitos, nome, nascimento) =>
  digitos + '|' + String(nome || '').trim().toLowerCase().replace(/\s+/g, ' ') +
  '|' + (nascimento || '');
async function chamarCpfHash(digitos, nome, nascimento) {
  const { data, error } = await sb.functions.invoke('cpf-hash', {
    body: {
      cpf: String(digitos).replace(/\D/g, ''),
      nome: nome || '',
      nascimento: nascimento || ''
    }
  });
  if (error) {
    let mensagem = data && data.erro;
    if (!mensagem && error.context && typeof error.context.json === 'function') {
      try {
        const corpo = await error.context.json();
        mensagem = corpo && (corpo.erro || corpo.error || corpo.message);
      } catch (e) { /* usa a mensagem genérica abaixo */ }
    }
    throw new Error(mensagem ||
      'Não conseguimos validar o CPF agora. Tente novamente em instantes.');
  }
  return data;
}
async function obterCpfDoServidor(digitos, nome, nascimento) {
  digitos = String(digitos).replace(/\D/g, '');
  const chave = chaveConferencia(digitos, nome, nascimento);
  let data = cacheConferenciaCpf.get(chave);
  if (!data) {
    data = await chamarCpfHash(digitos, nome, nascimento);
    // Só resultado definitivo entra no cache: "indisponivel" pode ser
    // falha transitória/cota e o envio final deve reconferir.
    if (data && data.confere !== 'indisponivel')
      cacheConferenciaCpf.set(chave, data);
  }
  if (data && data.confere === false)
    throw new Error(data.motivo === 'nascimento'
      ? 'A data de nascimento não condiz com o CPF informado.'
      : data.motivo === 'nome'
        ? 'O CPF não condiz com o nome informado.'
        : 'Os dados não conferem com o CPF informado. Confira nome, nascimento e CPF.');
  if (!data || !/^v2:[0-9a-f]{64}$/.test(data.cpf_hash || '') || !data.cpf_mascarado)
    throw new Error('Não conseguimos validar o CPF agora. Tente novamente em instantes.');
  return { cpf_hash: data.cpf_hash, cpf_mascarado: data.cpf_mascarado };
}

/* Conferência ao vivo nome × CPF × nascimento no campo (v42/v43):
   com CPF completo e válido + nome completo, consulta o servidor com
   debounce e cache, enviando também o nascimento sempre que ele
   estiver preenchido e válido, e revalidando ao mudá-lo. O cache é
   por nome+CPF+nascimento: resultado sem nascimento nunca vale para
   o par com nascimento, nem o contrário. Divergência barra já no
   campo ("O CPF não condiz com o nome informado." / "A data de
   nascimento não condiz com o CPF informado.") e desabilita o envio;
   indisponível não trava (segue o check dos dígitos). Nunca consulta
   a cada tecla. */
function ligarConferenciaCpf(nomeEl, cpfEl, nascEl) {
  if (!nomeEl || !cpfEl || cpfEl.dataset.conferenciaLigada) return;
  cpfEl.dataset.conferenciaLigada = '1';
  const campo = cpfEl.closest('.campo');
  const check = campo && campo.querySelector('.check-verde');
  const campoNasc = nascEl && nascEl.closest('.campo');
  const checkNasc = campoNasc && campoNasc.querySelector('.check-verde');
  const nascimentoValido = () => nascEl && maiorDeIdade(nascEl.value)
    ? nascEl.value : '';
  const status = document.createElement('p');
  status.className = 'cpf-status';
  status.setAttribute('aria-live', 'polite');
  cpfEl.insertAdjacentElement('afterend', status);
  const form = cpfEl.closest('form');
  let timer = null, sequencia = 0, bloqueado = false;
  const botoesEnvio = () => form
    ? [...form.querySelectorAll('button[type=submit]')] : [];
  const aplicar = (estado, mensagem, motivo) => {
    status.textContent = mensagem || '';
    status.className = 'cpf-status' + (estado ? ' cpf-status-' + estado : '');
    cpfEl.classList.toggle('campo-invalido', estado === 'erro');
    if (check) check.hidden = estado === 'erro' || estado === 'conferindo' ||
      !cpfValido(cpfEl.value);
    if (nascEl) {
      const nascErro = estado === 'erro' && motivo === 'nascimento';
      nascEl.classList.toggle('campo-invalido', nascErro);
      if (checkNasc) checkNasc.hidden = nascErro || !maiorDeIdade(nascEl.value);
    }
    const novoBloqueio = estado === 'erro' || estado === 'conferindo';
    if (novoBloqueio !== bloqueado) {
      bloqueado = novoBloqueio;
      botoesEnvio().forEach(b => { b.disabled = bloqueado; });
    }
  };
  const conferir = async () => {
    const digitos = cpfEl.value.replace(/\D/g, '');
    const nome = nomeEl.value.trim().replace(/\s+/g, ' ');
    const nascimento = nascimentoValido();
    if (!cpfValido(digitos) || nome.split(/\s+/).filter(Boolean).length < 2) {
      aplicar('', ''); return;
    }
    const chave = chaveConferencia(digitos, nome, nascimento);
    let data = cacheConferenciaCpf.get(chave);
    if (!data) {
      const minha = ++sequencia;
      aplicar('conferindo', 'Conferindo…');
      try { data = await chamarCpfHash(digitos, nome, nascimento); }
      catch (e) { data = { confere: 'indisponivel' }; }
      if (data && data.confere !== 'indisponivel')
        cacheConferenciaCpf.set(chave, data);
      if (minha !== sequencia) return; // campo mudou durante a consulta
      if (chaveConferencia(cpfEl.value.replace(/\D/g, ''),
          nomeEl.value.trim().replace(/\s+/g, ' '),
          nascimentoValido()) !== chave) return;
    }
    if (data && data.confere === false) {
      aplicar('erro', data.motivo === 'nome'
        ? 'O CPF não condiz com o nome informado.'
        : data.motivo === 'nascimento'
          ? 'A data de nascimento não condiz com o CPF informado.'
          : 'Os dados não conferem com o CPF informado. Confira nome, nascimento e CPF.',
        data.motivo);
    } else {
      aplicar('', ''); // confere ou indisponível: check dos dígitos segue
    }
  };
  const agendar = () => {
    sequencia++; // invalida consulta em voo de um estado anterior dos campos
    clearTimeout(timer);
    const digitos = cpfEl.value.replace(/\D/g, '');
    const nomeOk = nomeEl.value.trim().split(/\s+/).filter(Boolean).length >= 2;
    if (!cpfValido(digitos) || !nomeOk) { aplicar('', ''); return; }
    const chave = chaveConferencia(digitos,
      nomeEl.value.trim().replace(/\s+/g, ' '),
      nascimentoValido());
    if (cacheConferenciaCpf.has(chave)) { conferir(); return; }
    aplicar('conferindo', 'Conferindo…');
    timer = setTimeout(conferir, 600);
  };
  [nomeEl, cpfEl, nascEl].forEach(el => {
    if (!el) return;
    el.addEventListener('input', agendar);
    el.addEventListener('change', agendar);
  });
  agendar();
}

/* Telefone/WhatsApp: máscara (11) 98765-4321, guardado só com dígitos (DDD + número). */
function mascaraTelefone(v) {
  let d = String(v).replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d ? '(' + d : '';
  if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
  if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
  return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
}
const digitosTelefone = v => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d;
};
const telefoneValido = v => { const d = digitosTelefone(v); return d.length === 10 || d.length === 11; };

/* CEP: máscara 00000-000; busca gratuita no ViaCEP preenche o endereço. */
function mascaraCep(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
}
const cepValido = v => String(v || '').replace(/\D/g, '').length === 8;

/* Idade a partir da data de nascimento (cadastro só para maiores de 18). */
function idadeDe(nasc) {
  if (!nasc) return null;
  const d = new Date(String(nasc).slice(0, 10) + 'T12:00:00');
  if (isNaN(d)) return null;
  const hoje = new Date();
  let idade = hoje.getFullYear() - d.getFullYear();
  const m = hoje.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && hoje.getDate() < d.getDate())) idade--;
  return idade;
}
const maiorDeIdade = nasc => { const i = idadeDe(nasc); return i !== null && i >= 18 && i <= 120; };

/* Combustível em nome único para filtro/detalhe (aceita grafias antigas). */
function combustivelCanonico(v) {
  const s = String(v || '').toLowerCase();
  if (!s) return '';
  if (s.includes('flex')) return 'Flex';
  if (s.includes('gasolina')) return 'Gasolina';
  if (s.includes('álcool') || s.includes('alcool') || s.includes('etanol')) return 'Álcool (Etanol)';
  if (s.includes('diesel')) return 'Diesel';
  if (s.includes('elétr') || s.includes('eletr')) return 'Elétrico';
  if (s.includes('híbr') || s.includes('hibr')) return 'Híbrido';
  if (s.includes('gnv')) return 'GNV';
  return String(v);
}
/* Regra do filtro "0 Km": quilometragem de até 100 km (carro novo de
   concessionária/vitrine). Acima disso é "Usado". */
const ehZeroKm = c => Number(c.km || 0) <= 100;
/* No filtro de câmbio, "Automático" reúne Automático, CVT e Automatizado. */
const cambioGrupo = c => (String(c.cambio || '').toLowerCase().includes('manual') ? 'Manual' : 'Automático');

/* ---------- campo de senha com olhinho ---------- */
const OLHO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const OLHO_FECHADO_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.6 10.6 0 0 1 12 19c-7 0-11-7-11-7a17.6 17.6 0 0 1 4.06-4.94M9.9 4.24A9.5 9.5 0 0 1 12 5c7 0 11 7 11 7a17.7 17.7 0 0 1-2.16 3.19M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
function campoSenha(id, rotulo, autocomplete, extra) {
  return '<div class="campo"><label for="' + id + '">' + rotulo + '</label>' +
    '<div class="senha-wrap">' +
    '<input type="password" id="' + id + '" autocomplete="' + autocomplete + '" ' + (extra || '') + ' required>' +
    '<button class="olho" type="button" data-olho="' + id + '" aria-label="Mostrar senha" aria-pressed="false">' + OLHO_SVG + '</button>' +
    '</div></div>';
}
function ligarOlhinhos(raiz) {
  raiz.querySelectorAll('[data-olho]').forEach(b => b.addEventListener('click', () => {
    const campo = document.getElementById(b.dataset.olho);
    if (!campo) return;
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    b.innerHTML = mostrar ? OLHO_FECHADO_SVG : OLHO_SVG;
    b.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
    b.setAttribute('aria-pressed', String(mostrar));
  }));
}

/* ---------- cadastro completo: campos compartilhados ----------
   Usado no cadastro por e-mail, em "Complete seu cadastro" (Google) e
   em Minha conta → Editar dados. Seções "Meus dados" e "Meu endereço
   e contato", obrigatórios com asterisco e check verde quando válido.
   O CPF completo não é gravado: o servidor devolve só máscara + HMAC. */
const checkVerde = '<span class="check-verde" hidden aria-hidden="true">✓</span>';
function campoCadastro(p, chave, rotulo, inputHtml, obrigatorio) {
  return '<div class="campo"><label for="' + p + '-' + chave + '">' + rotulo +
    (obrigatorio ? ' <span class="obrigatorio" aria-hidden="true">*</span>' : '') + checkVerde +
    '</label>' + inputHtml + '</div>';
}
function htmlCamposCadastro(p, d, opcoes) {
  d = d || {}; opcoes = opcoes || {};
  const sel = (valor, opcao) => String(valor || '') === opcao ? ' selected' : '';
  /* Endereço salvo com CEP válido já nasce travado no HTML (rua,
     bairro, cidade readonly; UF disabled), sem depender do JS de
     trava rodar depois — é a primeira camada da trava do CEP. */
  const cepSalvoValido = cepValido(d.cep);
  const travaSalva = valor => cepSalvoValido && valor
    ? ' readonly class="campo-bloqueado" aria-readonly="true" title="Preenchido pelo CEP. Altere o CEP para corrigir."'
    : '';
  const travaSalvaUf = cepSalvoValido && d.uf
    ? ' disabled class="campo-bloqueado" aria-readonly="true" title="Preenchido pelo CEP. Altere o CEP para corrigir."'
    : '';
  return '<fieldset class="cadastro-secao"><legend>Meus dados</legend>' +
    '<p class="nota">Campos com asterisco (*) são obrigatórios.</p><div class="form-grade cadastro-grade">' +
    campoCadastro(p, 'nome', 'Nome completo',
      '<input type="text" id="' + p + '-nome" autocomplete="name" data-check="nome" value="' + esc(d.nome || '') + '" required>', true) +
    (opcoes.emailFixo
      ? '<div class="campo"><label for="' + p + '-email">E-mail</label>' +
        '<input type="email" id="' + p + '-email" value="' + esc(opcoes.emailFixo) + '" readonly></div>'
      : campoCadastro(p, 'email', 'E-mail',
        '<input type="email" id="' + p + '-email" autocomplete="email" data-check="email" value="' + esc(d.email || '') + '" required>', true)) +
    campoCadastro(p, 'genero', 'Gênero',
      '<select id="' + p + '-genero"><option value="">Selecione...</option>' +
      GENEROS.map(g => '<option' + sel(d.genero, g) + '>' + g + '</option>').join('') + '</select>', false) +
    campoCadastro(p, 'nasc', 'Data de nascimento',
      '<input type="date" id="' + p + '-nasc" autocomplete="bday" data-check="nascimento" value="' +
      esc(d.nascimento ? String(d.nascimento).slice(0, 10) : '') + '" required>', true) +
    (opcoes.cpfMascarado
      ? '<div class="campo"><label>CPF</label><p class="cpf-fixo">' + esc(opcoes.cpfMascarado) +
        ' <span class="selo selo-ok">CPF válido pelo cálculo</span></p></div>'
      : campoCadastro(p, 'cpf', 'CPF',
        '<input type="text" id="' + p + '-cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" data-check="cpf" required>', true)) +
    '</div><p class="nota">Ao prosseguir, você declara ter ciência de que este cadastro é somente para maiores de 18 anos.</p></fieldset>' +
    '<fieldset class="cadastro-secao"><legend>Meu endereço e contato</legend>' +
    '<p class="nota">Campos com asterisco (*) são obrigatórios. Digite o CEP que preenchemos o endereço para você.</p>' +
    '<div class="form-grade cadastro-grade">' +
    campoCadastro(p, 'cep', 'CEP',
      '<input type="text" id="' + p + '-cep" inputmode="numeric" autocomplete="postal-code" placeholder="00000-000" data-check="cep" value="' +
      esc(d.cep ? mascaraCep(d.cep) : '') + '" required>', true) +
    campoCadastro(p, 'logradouro', 'Endereço',
      '<input type="text" id="' + p + '-logradouro" autocomplete="off" data-check="texto" value="' + esc(d.logradouro || '') + '"' + travaSalva(d.logradouro) + ' required>', true) +
    campoCadastro(p, 'numero', 'Número',
      '<input type="text" id="' + p + '-numero" autocomplete="off" data-check="texto" value="' + esc(d.numero || '') + '" required>', true) +
    campoCadastro(p, 'complemento', 'Complemento',
      '<input type="text" id="' + p + '-complemento" autocomplete="off" value="' + esc(d.complemento || '') + '">', false) +
    campoCadastro(p, 'bairro', 'Bairro',
      '<input type="text" id="' + p + '-bairro" autocomplete="off" data-check="texto" value="' + esc(d.bairro || '') + '"' + travaSalva(d.bairro) + ' required>', true) +
    campoCadastro(p, 'cidade', 'Cidade',
      '<input type="text" id="' + p + '-cidade" autocomplete="off" data-check="texto" value="' + esc(d.cidade || '') + '"' + travaSalva(d.cidade) + ' required>', true) +
    campoCadastro(p, 'uf', 'UF',
      '<select id="' + p + '-uf" data-check="texto"' + travaSalvaUf + ' required><option value="">Selecione...</option>' +
      UFS.map(u => '<option' + sel(d.uf, u) + '>' + u + '</option>').join('') + '</select>', true) +
    campoCadastro(p, 'celular', 'Celular / WhatsApp',
      '<input type="tel" id="' + p + '-celular" inputmode="tel" autocomplete="tel" placeholder="(11) 98765-4321" data-check="telefone" value="' +
      esc(d.telefone ? mascaraTelefone(d.telefone) : '') + '" required>', true) +
    '</div><p class="nota" id="' + p + '-cep-nota" aria-live="polite"></p>' +
    '<div class="campo"><label class="check"><input type="checkbox" id="' + p + '-mostrar-contato"' +
    (d.mostrar_contato ? ' checked' : '') +
    '><span>Mostrar meu contato em todos os anúncios</span></label></div></fieldset>';
}
function campoValidoCheck(el) {
  const tipo = el.dataset.check, v = el.value.trim();
  if (tipo === 'nome') return v.split(/\s+/).filter(Boolean).length >= 2;
  if (tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  if (tipo === 'cpf') return cpfValido(v);
  if (tipo === 'telefone') return telefoneValido(v);
  if (tipo === 'cep') return cepValido(v);
  if (tipo === 'nascimento') return maiorDeIdade(v);
  if (tipo === 'texto') return v.length >= 1;
  return false;
}
function ligarCamposCadastro(p) {
  const raiz = app;
  raiz.querySelectorAll('[data-check]').forEach(el => {
    if (!el.id.startsWith(p + '-')) return;
    const atualizar = () => {
      const campo = el.closest('.campo');
      const check = campo && campo.querySelector('.check-verde');
      if (check) check.hidden = !campoValidoCheck(el);
    };
    el.addEventListener('input', atualizar);
    el.addEventListener('change', atualizar);
    atualizar();
  });
  const cpf = document.getElementById(p + '-cpf');
  if (cpf) cpf.addEventListener('input', e => { e.target.value = mascaraCpf(e.target.value); });
  ligarConferenciaCpf(document.getElementById(p + '-nome'), cpf,
    document.getElementById(p + '-nasc'));
  const celular = document.getElementById(p + '-celular');
  if (celular) celular.addEventListener('input', e => { e.target.value = mascaraTelefone(e.target.value); });
  const cep = document.getElementById(p + '-cep');
  if (cep) {
    /* Após o ViaCEP preencher, rua, bairro, cidade e UF ficam
       bloqueados de verdade (readonly/disabled, não só visual):
       vieram do CEP, não se edita na mão. Apagar/alterar o CEP,
       CEP não encontrado ou falha na busca destravam para
       preenchimento manual. */
    const camposDoCep = ['logradouro', 'bairro', 'cidade', 'uf'];
    /* Valores vindos do CEP enquanto travados: se algo (autofill do
       navegador, digitação com readonly removido) tentar mudar um
       campo travado, o valor do CEP é restaurado e a trava refeita. */
    let valoresTravados = {};
    const travarCampo = (el, chave) => {
      if (!el || !el.value) return; // campo vazio (CEP genérico) segue editável
      if (el.tagName === 'SELECT') el.disabled = true; else el.readOnly = true;
      el.classList.add('campo-bloqueado');
      el.setAttribute('aria-readonly', 'true');
      el.title = 'Preenchido pelo CEP. Altere o CEP para corrigir.';
      valoresTravados[chave] = el.value;
    };
    const destravarCampos = () => {
      valoresTravados = {};
      camposDoCep.forEach(chave => {
        const el = document.getElementById(p + '-' + chave);
        if (!el) return;
        el.disabled = false; el.readOnly = false;
        el.classList.remove('campo-bloqueado');
        el.removeAttribute('aria-readonly');
        el.removeAttribute('title');
      });
    };
    const travarCampos = () => camposDoCep.forEach(chave =>
      travarCampo(document.getElementById(p + '-' + chave), chave));
    camposDoCep.forEach(chave => {
      const el = document.getElementById(p + '-' + chave);
      if (!el) return;
      let protegendo = false;
      const proteger = () => {
        if (protegendo || !(chave in valoresTravados)) return;
        if (el.value !== valoresTravados[chave]) {
          el.value = valoresTravados[chave];
          protegendo = true;
          el.dispatchEvent(new Event('input', { bubbles: true })); // atualiza o check verde
          protegendo = false;
        }
        travarCampo(el, chave);
      };
      el.addEventListener('input', proteger);
      el.addEventListener('change', proteger);
      el.addEventListener('focus', proteger);
    });
    let ultimoCepBuscado = '';
    /* Endereço já salvo com CEP válido (Minha conta): abre travado. */
    if (cepValido(cep.value)) {
      ultimoCepBuscado = cep.value.replace(/\D/g, '');
      travarCampos();
      const notaInicial = document.getElementById(p + '-cep-nota');
      const algumTravado = camposDoCep.some(chave => {
        const el = document.getElementById(p + '-' + chave);
        return el && (el.readOnly || el.disabled);
      });
      if (notaInicial && algumTravado)
        notaInicial.textContent = 'Endereço pelo CEP: rua, bairro, cidade e UF bloqueados. Para corrigir, altere o CEP.';
    }
    const aoDigitarCep = async e => {
      e.target.value = mascaraCep(e.target.value);
      const digitos = e.target.value.replace(/\D/g, '');
      const nota = document.getElementById(p + '-cep-nota');
      if (digitos.length !== 8) {
        ultimoCepBuscado = '';
        destravarCampos();
        if (nota) nota.textContent = '';
        return;
      }
      if (digitos === ultimoCepBuscado) return;
      ultimoCepBuscado = digitos;
      destravarCampos();
      if (nota) nota.textContent = 'Buscando endereço pelo CEP...';
      try {
        const controleCep = new AbortController();
        const timerCep = setTimeout(() => controleCep.abort(), 5000);
        let resp;
        try {
          resp = await fetch('https://viacep.com.br/ws/' + digitos + '/json/',
            { signal: controleCep.signal });
        } finally {
          clearTimeout(timerCep);
        }
        const dados = await resp.json();
        if (cep.value.replace(/\D/g, '') !== digitos) return; // CEP mudou no meio da busca
        if (!dados || dados.erro) {
          ultimoCepBuscado = '';
          destravarCampos();
          if (nota) nota.textContent = 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.';
          return;
        }
        const preencher = (chave, valor) => {
          const el = document.getElementById(p + '-' + chave);
          if (el && valor) { el.value = valor; el.dispatchEvent(new Event('input', { bubbles: true })); }
        };
        preencher('logradouro', dados.logradouro);
        preencher('bairro', dados.bairro);
        preencher('cidade', dados.localidade);
        preencher('uf', dados.uf);
        travarCampos();
        if (nota) nota.textContent = dados.logradouro
          ? 'Endereço preenchido pelo CEP. Rua, bairro, cidade e UF ficam bloqueados — para corrigir, altere o CEP. Confira e informe o número.'
          : 'CEP localizado: cidade e UF bloqueadas. Complete rua e bairro manualmente e informe o número.';
        const numero = document.getElementById(p + '-numero');
        if (numero && !numero.value) numero.focus();
      } catch (erroCep) {
        ultimoCepBuscado = '';
        destravarCampos();
        if (nota) nota.textContent = 'Não conseguimos buscar o CEP agora. Preencha o endereço manualmente.';
      }
    };
    cep.addEventListener('input', aoDigitarCep);
    /* Preenchimento automático do navegador pode trocar o CEP sem
       disparar "input": o "change" garante a busca e a trava. */
    cep.addEventListener('change', aoDigitarCep);
  }
}
/* Lê e valida os campos; devolve { dados, cpfDigitos, email } ou { erro }. */
function lerCamposCadastro(p, opcoes) {
  opcoes = opcoes || {};
  const valor = chave => {
    const el = document.getElementById(p + '-' + chave);
    return el ? el.value.trim() : '';
  };
  const nome = valor('nome').replace(/\s+/g, ' ');
  if (nome.split(/\s+/).filter(Boolean).length < 2) return { erro: 'Informe seu nome completo.' };
  const email = opcoes.emailFixo || valor('email').toLowerCase();
  if (!opcoes.emailFixo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'E-mail inválido. Confira o endereço digitado.' };
  const nascimento = valor('nasc');
  if (!nascimento || isNaN(new Date(nascimento))) return { erro: 'Informe uma data de nascimento válida.' };
  if (!maiorDeIdade(nascimento)) return { erro: 'O cadastro no BUY CAR é somente para maiores de 18 anos.' };
  let cpfDigitos = null;
  if (!opcoes.cpfMascarado) {
    cpfDigitos = valor('cpf').replace(/\D/g, '');
    if (!cpfValido(cpfDigitos)) return { erro: 'CPF inválido. Confira os números digitados.' };
  }
  const cep = valor('cep').replace(/\D/g, '');
  if (!cepValido(cep)) return { erro: 'Informe um CEP válido, com 8 números.' };
  const logradouro = valor('logradouro'), numero = valor('numero');
  const bairro = valor('bairro'), cidade = valor('cidade'), uf = valor('uf');
  if (!logradouro) return { erro: 'Informe seu endereço.' };
  if (!numero) return { erro: 'Informe o número do endereço.' };
  if (!bairro) return { erro: 'Informe seu bairro.' };
  if (!cidade) return { erro: 'Informe sua cidade.' };
  if (!uf) return { erro: 'Selecione a UF.' };
  const telefone = digitosTelefone(valor('celular'));
  if (!telefoneValido(telefone)) return { erro: 'Celular inválido. Use DDD + número, ex.: (11) 98765-4321.' };
  const mostrar = document.getElementById(p + '-mostrar-contato');
  return {
    email,
    cpfDigitos,
    dados: {
      nome,
      genero: valor('genero') || null,
      nascimento,
      telefone,
      cep,
      logradouro,
      numero,
      complemento: valor('complemento') || null,
      bairro,
      cidade,
      uf,
      mostrar_contato: Boolean(mostrar && mostrar.checked)
    }
  };
}
/* Se a migração cadastro-completo.sql ainda não foi aplicada, grava sem
   as colunas novas em vez de quebrar o cadastro (e avisa no console). */
const erroColunaInexistente = e =>
  /column|schema cache|PGRST204/i.test(String((e && (e.message || e.code)) || e || ''));
async function gravarComFallback(executar, dados, chavesNovas) {
  let resp = await executar(dados);
  if (resp && resp.error && erroColunaInexistente(resp.error)) {
    const reduzido = Object.assign({}, dados);
    chavesNovas.forEach(k => delete reduzido[k]);
    console.warn('BUY CAR: colunas novas ainda não existem no banco; gravando sem elas.', chavesNovas);
    resp = await executar(reduzido);
  }
  return resp;
}
const COLUNAS_PERFIL_NOVAS = ['genero', 'telefone', 'cep', 'logradouro', 'numero',
  'complemento', 'bairro', 'cidade', 'uf', 'mostrar_contato'];

/* ---------- dados ---------- */
const COLUNAS_VEICULO = 'id,vendedor_id,marca,modelo,versao,ano,ano_modelo,km,' +
  'cambio,combustivel,preco,descricao,equipamentos,foto_url,fotos,whatsapp,' +
  'cidade,uf,destaque,status,cor,carroceria,final_placa,aceita_troca,criado_em';
async function carregarVeiculos() {
  const { data, error, count } = await sb.from('veiculos')
    .select(COLUNAS_VEICULO, { count: 'exact' })
    .eq('status', 'ativo')
    .order('destaque', { ascending: false })
    .order('preco', { ascending: true })
    .range(0, LIMITE_VITRINE - 1);
  if (error) throw error;
  veiculos = data || [];
  veiculosTotal = typeof count === 'number' ? count : veiculos.length;
}
const avisoVitrineTruncada = () => veiculosTotal > veiculos.length
  ? ' Mostrando os primeiros ' + veiculos.length.toLocaleString('pt-BR') +
    ' de ' + veiculosTotal.toLocaleString('pt-BR') +
    ' carros ativos; refine pelos filtros.'
  : '';
async function carregarPerfilEFavoritos() {
  perfil = null; favoritosSet = new Set();
  if (!usuario) return;
  const [respPerfil, respFavs] = await Promise.all([
    sb.from('perfis').select('*').eq('id', usuario.id).maybeSingle(),
    sb.from('favoritos').select('veiculo_id').eq('usuario_id', usuario.id)
  ]);
  if (respPerfil.error) throw respPerfil.error;
  perfil = respPerfil.data || null;
  if (!respFavs.error) favoritosSet = new Set((respFavs.data || []).map(f => f.veiculo_id));
}
async function carregarDados() {
  if (!CONFIG_OK) { carregando = false; return; }
  carregando = true; erroCarga = null;
  try {
    await carregarVeiculos();
    await carregarPerfilEFavoritos();
  } catch (e) {
    erroCarga = e;
  }
  carregando = false;
}
async function alternarFavorito(id, botao) {
  if (!usuario) { pedirCadastroRapido({ tipo: 'favorito', veiculoId: id }); return; }
  if (!cadastroCompleto()) {
    toast('Complete seu cadastro para favoritar e falar com vendedores.');
    voltarPara = location.hash;
    location.hash = '#/completar-cadastro';
    return;
  }
  if (botao) botao.disabled = true;
  const jaFav = favoritosSet.has(id);
  try {
    const resp = jaFav
      ? await sb.from('favoritos').delete().eq('usuario_id', usuario.id).eq('veiculo_id', id)
      : await sb.from('favoritos').insert({ usuario_id: usuario.id, veiculo_id: id });
    if (resp.error) throw resp.error;
    if (jaFav) { favoritosSet.delete(id); toast('Removido dos favoritos.'); }
    else { favoritosSet.add(id); toast('Adicionado aos favoritos ❤'); }
    if (botao) {
      const fav = favoritosSet.has(id);
      botao.setAttribute('aria-pressed', String(fav));
      botao.textContent = fav ? '❤ Favoritado' : '♡ Favoritar';
    }
    if (location.hash.startsWith('#/favoritos')) render();
  } catch (e) {
    toast(traduzErro(e));
  } finally {
    if (botao) botao.disabled = false;
  }
}
function ligarFavoritos(raiz) {
  raiz.querySelectorAll('[data-fav]').forEach(b =>
    b.addEventListener('click', () => alternarFavorito(b.dataset.fav, b)));
}

/* ---------- card de veículo ---------- */
/* "Conversar" no card: abre o WhatsApp respondendo ao anúncio —
   número do vendedor se houver, senão o geral do config.js.
   Sem número válido, o botão não aparece (nada de botão morto). */
const ICONE_WHATSAPP = '<svg viewBox="0 0 32 32" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.4.7 4.7 2 6.7L4.6 27l5.6-1.3c1.7 1 3.7 1.5 5.8 1.5 6.6 0 12-5.3 12-11.9S22.6 3 16 3zm5.9 16.9c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2z"/></svg>';
function linkConversarCarro(c) {
  const doVendedor = digitosTelefone(c.whatsapp);
  const numero = telefoneValido(doVendedor) ? doVendedor : digitosTelefone(CONFIG.WHATSAPP_CONTATO);
  if (!telefoneValido(numero)) return '';
  const nomeCompleto = [c.marca, c.modelo, c.versao].filter(Boolean).join(' ');
  const linkDetalhe = location.origin + location.pathname + '#/carro/' + c.id;
  const mensagem = 'Olá! Vi o anúncio do ' + nomeCompleto + ' (' + c.ano + ') por ' +
    brl(c.preco) + ' no BUY CAR e quero mais informações. ' + linkDetalhe;
  return 'https://wa.me/55' + numero + '?text=' + encodeURIComponent(mensagem);
}
function cardCarro(c, orcamento) {
  const fav = favoritosSet.has(c.id);
  const foto = fotosCarro(c)[0];
  const local = cidadeUf(c);
  return '<article class="card">' +
    '<a href="#/carro/' + c.id + '" aria-label="Ver detalhes de ' + esc(nomeCarro(c)) + '">' +
    (foto
      ? '<img src="' + esc(foto) + '" alt="' + esc(nomeCarro(c)) + ' ' + esc(c.ano) + '" width="800" height="500" loading="lazy" decoding="async">'
      : '<div class="sem-foto" aria-hidden="true">BUY CAR</div>') +
    '</a><div class="card-corpo">' +
    (c.destaque ? '<span class="selo">Destaque</span> ' : '') +
    '<h3>' + esc(nomeCarro(c)) + '</h3>' +
    '<p class="meta">' + [c.ano, kmFmt(c.km), c.cambio, c.combustivel].filter(Boolean).map(esc).join(' · ') +
    (local ? '<br>' + esc(local) : '') + '</p>' +
    '<p class="preco">' + brl(c.preco) + '</p>' +
    '<div class="acoes"><a class="btn btn-primario' + (ehAdmin() ? ' btn-admin-card' : '') + '" href="#/carro/' + c.id +
    '" aria-label="Ver detalhes de ' + esc(nomeCarro(c)) + '">Ver detalhes</a>' +
    (ehAdmin() ? ''
      : '<button class="btn" type="button" data-fav="' + c.id + '" aria-pressed="' + fav +
        '" aria-label="' + (fav ? 'Remover ' : 'Favoritar ') + esc(nomeCarro(c)) + '">' +
        (fav ? '❤ Favoritado' : '♡ Favoritar') + '</button>' +
        (linkConversarCarro(c)
          ? '<a class="btn btn-conversar" href="' + esc(linkConversarCarro(c)) + '" target="_blank" rel="noopener" ' +
            'aria-label="Conversar no WhatsApp sobre o anúncio do ' + esc(nomeCarro(c)) + '">' +
            ICONE_WHATSAPP + '<span>Conversar</span></a>'
          : '')) + '</div>' +
    '</div></article>';
}

/* ---------- simulador de orçamento (sem login também) ----------
   Estado inicial SEM PREÇO: nenhum valor estabelecido
   (orcamento = null), slider no início com "Arraste para definir" e
   a grade mostrando TODOS os carros disponíveis (respeitando os
   filtros laterais). Ao arrastar o deslize, tocar num atalho ou usar
   "+ R$ 5 mil", o valor passa a existir e filtra na hora — nunca um
   carro acima do valor definido. "Reiniciar" (e "Limpar orçamento")
   volta ao sem-preço, mostrando todos os carros de novo. */
let orcamento = null;
let orcamentoAplicado = null; // filtra automaticamente ao definir o valor
function htmlSimulador() {
  const definido = orcamento != null;
  return '<section class="simulador" aria-labelledby="sim-titulo">' +
    '<h2 id="sim-titulo">Defina o valor máximo para o seu próximo carro</h2>' +
    '<p class="valor-orcamento' + (definido ? '' : ' neutro') + '" id="valor-orcamento" aria-live="polite">' +
    (definido ? brl(orcamento) : 'Arraste para definir') + '</p>' +
    '<input type="range" id="slider-orcamento" min="10000" max="500000" step="1000" value="' +
    (definido ? orcamento : 10000) + '" aria-label="Valor máximo em reais, de 10 mil a 500 mil">' +
    '<p class="orcamento-contagem" id="orcamento-contagem" aria-live="polite"></p>' +
    '<div class="atalhos" role="group" aria-label="Atalhos de valor">' +
    [30000, 50000, 80000, 120000, 200000, 350000, 500000].map(v =>
      '<button type="button" data-atalho="' + v + '">até ' + brl(v) + '</button>').join('') +
    '</div><div class="ajuste-fino">' +
    '<button class="btn" type="button" id="orc-menos" aria-label="Diminuir 5 mil reais"' +
    (definido ? '' : ' disabled') + '>− R$ 5 mil</button>' +
    '<button class="btn" type="button" id="orc-mais" aria-label="Aumentar 5 mil reais">+ R$ 5 mil</button>' +
    '<button class="btn btn-fantasma" type="button" id="orc-reset">Reiniciar</button></div>' +
    '</section>';
}
function htmlSemCarrosNoOrcamento() {
  const menor = veiculos.length ? Math.min(...veiculos.map(c => Number(c.preco))) : null;
  return '<div class="estado convite-orcamento">' +
    '<h3>Nenhum carro até ' + brl(orcamentoAplicado) + ' por enquanto</h3>' +
    (menor != null
      ? '<p>As opções começam em <strong>' + brl(menor) + '</strong>. ' +
        'Arraste um pouco mais para ver.</p>'
      : '') +
    '</div>';
}
/* Atualiza o visual do simulador a partir do estado (neutro ou com
   valor). Usado ao montar a tela e ao limpar o orçamento pelo chip. */
function atualizarSimuladorUI() {
  const slider = $('#slider-orcamento'); if (!slider) return;
  const valor = $('#valor-orcamento');
  const contagem = $('#orcamento-contagem');
  const menos = $('#orc-menos');
  if (orcamento == null) {
    slider.value = 10000;
    slider.style.setProperty('--fill', '0%');
    slider.setAttribute('aria-valuetext', 'Valor ainda não definido. Arraste para definir o valor máximo.');
    if (valor) { valor.textContent = 'Arraste para definir'; valor.classList.add('neutro'); }
    if (contagem) contagem.textContent = '';
    if (menos) menos.disabled = true;
    return;
  }
  orcamento = Math.min(500000, Math.max(10000, Math.round(orcamento / 1000) * 1000));
  slider.value = orcamento;
  slider.style.setProperty('--fill', ((orcamento - 10000) / 490000 * 100) + '%');
  slider.setAttribute('aria-valuetext', brl(orcamento));
  if (valor) { valor.textContent = brl(orcamento); valor.classList.remove('neutro'); }
  if (menos) menos.disabled = false;
  if (contagem) {
    if (carregando) contagem.textContent = 'Carregando os carros disponíveis...';
    else if (erroCarga || !veiculos.length) contagem.textContent = '';
    else {
      const dentro = veiculos.filter(c => Number(c.preco) <= orcamento).length;
      const menor = Math.min(...veiculos.map(c => Number(c.preco)));
      contagem.textContent = dentro
        ? dentro + (dentro === 1 ? ' carro dentro' : ' carros dentro') +
          ' do seu orçamento (até ' + brl(orcamento) + ').'
        : 'Nenhum carro até ' + brl(orcamento) + ' por enquanto — as opções começam em ' +
          brl(menor) + '. Arraste um pouco mais para ver.';
    }
  }
}
function ligarSimulador(aoAplicar) {
  const slider = $('#slider-orcamento'); if (!slider) return;
  const definir = v => {
    orcamento = v;
    orcamentoAplicado = orcamento;
    atualizarSimuladorUI();
    if (aoAplicar) aoAplicar();
  };
  slider.addEventListener('input', () => definir(+slider.value));
  document.querySelectorAll('[data-atalho]').forEach(b =>
    b.addEventListener('click', () => definir(+b.dataset.atalho)));
  $('#orc-menos').addEventListener('click', () => {
    if (orcamento == null) return;
    definir(orcamento - 5000);
  });
  $('#orc-mais').addEventListener('click', () =>
    definir((orcamento == null ? 10000 : orcamento) + 5000));
  $('#orc-reset').addEventListener('click', () => {
    orcamento = null;
    orcamentoAplicado = null;
    atualizarSimuladorUI();
    if (aoAplicar) aoAplicar();
  });
  atualizarSimuladorUI();
}

/* ---------- telas: início, busca, detalhe, favoritos ---------- */
function telaInicio() {
  let vitrine;
  if (carregando) {
    vitrine = htmlCarregando('Carregando carros...');
  } else if (erroCarga) {
    vitrine = htmlErroCarga();
  } else if (!veiculos.length) {
    vitrine = '<div class="estado"><h2>Os primeiros carros estão a caminho</h2>' +
      '<p>Estamos preparando a vitrine com os primeiros carros. Volte em breve para conferir as novidades.</p>' +
      '<p><a class="btn btn-primario" href="' + (ehAdmin() ? '#/admin?aba=carros' : '#/buscar') + '">' +
      (ehAdmin() ? 'Gerenciar carros' : 'Encontrar meu carro') + '</a></p></div>';
  } else {
    if (ehAdmin()) {
      const destaques = veiculos.filter(c => c.destaque);
      const lista = (destaques.length ? destaques : [...veiculos].sort((a, b) => a.preco - b.preco)).slice(0, 6);
      vitrine = '<div class="grade grade-destaques">' + lista.map(c => cardCarro(c)).join('') + '</div>' +
        '<p style="margin-top:1.2rem"><a class="btn" href="#/admin?aba=carros">' +
        'Gerenciar carros na Administração</a></p>';
    } else {
      /* Cliente (logado ou visitante): painel de filtros visível na
         lateral esquerda, ao lado da grade — o mesmo painel e o mesmo
         estado da busca, para filtrar sem sair da home. */
      vitrine = '<div class="busca-layout home-layout">' + htmlPainelFiltros() +
        '<div class="busca-resultados"><div id="orcamento-aplicado"></div>' +
        '<p class="sub" id="resultado-info" aria-live="polite"></p>' +
        '<div class="grade" id="resultados-home"></div></div></div>';
    }
  }
  const admin = ehAdmin();
  app.innerHTML =
    '<section class="hero' + (admin ? '' : ' hero-sem-acoes') + '">' +
    '<h1>Encontre o carro ideal para você.</h1>' +
    /* Sem botão no hero do cliente (pedido do João): a listagem com
       filtros laterais já está na própria home, logo abaixo do
       simulador; o menu "Encontrar meu carro" segue como navegação. */
    (admin
      ? '<div class="acoes">' +
        '<a class="btn btn-primario btn-grande" href="#vitrine">Ver carros disponíveis</a>' +
        '<a class="btn btn-grande" href="#/admin">Administração</a></div>'
      : '') +
    '</section>' +
    (!admin ? htmlSimulador() : '') +
    '<section class="secao" id="vitrine"><h2>Carros disponíveis para compra</h2>' +
    vitrine + '</section>';
  const aplicarHome = () => {
    const grade = $('#resultados-home'); if (!grade) return;
    const chip = $('#orcamento-aplicado');
    if (chip) {
      chip.innerHTML = orcamentoAplicado != null
        ? '<p class="orcamento-aplicado">Orçamento aplicado: <strong>até ' + brl(orcamentoAplicado) + '</strong> ' +
          '<button class="btn btn-fantasma" type="button" id="limpar-orcamento">Limpar orçamento</button></p>'
        : '';
      const limpar = $('#limpar-orcamento');
      if (limpar) limpar.addEventListener('click', () => {
        orcamento = null; orcamentoAplicado = null;
        atualizarSimuladorUI(); aplicarHome();
      });
    }
    const info = $('#resultado-info');
    /* Sem preço estabelecido: todos os carros disponíveis (só os
       filtros laterais valem); com preço, filtra pelo orçamento. */
    const lista = ordenarVeiculos(filtrarVeiculos());
    if (info) info.textContent = (lista.length
      ? lista.length + (lista.length === 1 ? ' carro encontrado.' : ' carros encontrados.')
      : '') + avisoVitrineTruncada();
    if (lista.length) {
      grade.innerHTML = lista.map(c => cardCarro(c, orcamentoAplicado)).join('');
    } else if (orcamentoAplicado != null &&
        !veiculos.some(c => Number(c.preco) <= orcamentoAplicado)) {
      grade.innerHTML = htmlSemCarrosNoOrcamento();
    } else {
      grade.innerHTML = '<div class="estado convite-orcamento">' +
        '<h3>Nenhum carro encontrado com esses filtros</h3>' +
        '<p>Tente ' + (orcamentoAplicado != null ? 'ampliar o orçamento ou ' : '') +
        'limpar os filtros.</p></div>';
    }
    ligarFavoritos(grade);
  };
  if (!admin && veiculos.length && !carregando && !erroCarga) {
    ligarPainelFiltros(aplicarHome);
    ligarSimulador(aplicarHome);
    aplicarHome();
  } else {
    ligarSimulador(null);
  }
  ligarFavoritos(app); ligarTentarDeNovo();
}

/* Filtros da busca (mantidos ao sair e voltar para a tela).
   Contagens são do estoque ativo inteiro, para o cliente saber o que
   existe antes de combinar filtros. */
const filtrosBusca = {
  marcas: new Set(), anosEspecificos: new Set(), condicao: new Set(),
  cambios: new Set(), combustiveis: new Set(),
  anoMin: '', anoMax: '', kmMin: '', kmMax: '', ordem: 'preco-asc'
};
function limparFiltrosBusca() {
  filtrosBusca.marcas.clear(); filtrosBusca.anosEspecificos.clear();
  filtrosBusca.condicao.clear(); filtrosBusca.cambios.clear();
  filtrosBusca.combustiveis.clear();
  filtrosBusca.anoMin = filtrosBusca.anoMax = '';
  filtrosBusca.kmMin = filtrosBusca.kmMax = '';
}
const iniciaisMarca = marca => String(marca || '?').split(/\s+/)
  .map(parte => parte[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
/* Logotipos das montadoras (assets/marcas/, fontes e licenças em
   CREDITOS.md) para identificar a marca no filtro. A chave é o nome
   normalizado (sem acento, espaço ou hífen); marca fora do mapa
   continua com o círculo de iniciais. */
const LOGOS_MARCAS = {
  audi: 'audi', bmw: 'bmw', chevrolet: 'chevrolet', fiat: 'fiat',
  ford: 'ford', honda: 'honda', hyundai: 'hyundai', jeep: 'jeep',
  mitsubishi: 'mitsubishi', porsche: 'porsche', toyota: 'toyota',
  volkswagen: 'volkswagen', vw: 'volkswagen', renault: 'renault',
  nissan: 'nissan', peugeot: 'peugeot', citroen: 'citroen', kia: 'kia',
  mercedes: 'mercedes-benz', mercedesbenz: 'mercedes-benz',
  volvo: 'volvo', landrover: 'land-rover', ram: 'ram', byd: 'byd',
  gwm: 'gwm', greatwall: 'gwm', greatwallmotors: 'gwm',
  chery: 'chery', caoachery: 'chery', suzuki: 'suzuki',
  subaru: 'subaru', mini: 'mini', alfaromeo: 'alfa-romeo',
  lexus: 'lexus', tesla: 'tesla', iveco: 'iveco'
};
const logoMarca = marca => {
  const chave = String(marca || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return LOGOS_MARCAS[chave] || null;
};
const LOGOS_ALTAS = new Set(['porsche', 'alfa-romeo', 'citroen', 'renault']);
const htmlCirculoMarca = marca => {
  const logo = logoMarca(marca);
  return logo
    ? '<span class="marca-circulo com-logo' + (LOGOS_ALTAS.has(logo) ? ' logo-alta' : '') + '" aria-hidden="true">' +
      '<img src="assets/marcas/' + logo + '.png?v=46" alt="" loading="lazy"></span>'
    : '<span class="marca-circulo" aria-hidden="true">' + esc(iniciaisMarca(marca)) + '</span>';
};
/* Estado dos filtros tem algum critério ativo? (ordenação não conta) */
function filtrosAtivos() {
  const f = filtrosBusca;
  return Boolean(f.marcas.size || f.anosEspecificos.size || f.condicao.size ||
    f.cambios.size || f.combustiveis.size ||
    f.anoMin !== '' || f.anoMax !== '' || f.kmMin !== '' || f.kmMax !== '');
}
function filtrarVeiculos() {
  const f = filtrosBusca;
  return veiculos.filter(c => {
    if (f.marcas.size && !f.marcas.has(c.marca)) return false;
    if (f.anoMin && c.ano < +f.anoMin) return false;
    if (f.anoMax && c.ano > +f.anoMax) return false;
    if (f.anosEspecificos.size && !f.anosEspecificos.has(String(c.ano))) return false;
    if (f.condicao.size && !f.condicao.has(ehZeroKm(c) ? 'zero' : 'usado')) return false;
    if (f.kmMin !== '' && Number(c.km) < +f.kmMin) return false;
    if (f.kmMax !== '' && Number(c.km) > +f.kmMax) return false;
    if (f.cambios.size && !f.cambios.has(cambioGrupo(c))) return false;
    if (f.combustiveis.size && !f.combustiveis.has(combustivelCanonico(c.combustivel))) return false;
    if (orcamentoAplicado != null && Number(c.preco) > orcamentoAplicado) return false;
    return true;
  });
}
function ordenarVeiculos(lista) {
  const f = filtrosBusca;
  return lista.sort((a, b) => f.ordem === 'preco-asc' ? a.preco - b.preco
    : f.ordem === 'preco-desc' ? b.preco - a.preco
    : f.ordem === 'ano-desc' ? b.ano - a.ano : a.km - b.km);
}
/* Painel de filtros compartilhado entre a home e a busca: mesmo
   visual, mesmo estado (filtrosBusca). No desktop fica visível na
   lateral esquerda; no mobile/tablet vira botão "Filtros" recolhível. */
function htmlPainelFiltros() {
  const contar = fn => veiculos.filter(fn).length;
  const marcas = [...new Set(veiculos.map(c => c.marca).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const anos = [...new Set(veiculos.map(c => c.ano).filter(Boolean))].sort((a, b) => b - a);
  const checkboxFiltro = (grupo, valor, rotulo, total) =>
    '<label class="filtro-check"><input type="checkbox" data-filtro-grupo="' + grupo +
    '" value="' + esc(valor) + '"' + (filtrosBusca[grupo].has(valor) ? ' checked' : '') +
    '><span>' + esc(rotulo) + '</span><span class="filtro-contagem">(' +
    Number(total).toLocaleString('pt-BR') + ')</span></label>';
  return '<button class="btn btn-primario btn-filtros-mobile" type="button" id="btn-filtros-mobile" aria-expanded="false" aria-controls="filtros-painel">Filtros</button>' +
    '<aside class="filtros-painel" id="filtros-painel" aria-label="Filtros de busca">' +
    '<div class="filtros-topo"><h2>Filtros</h2>' +
    '<button class="btn btn-fantasma" type="button" id="limpar-filtros">Limpar filtros</button></div>' +
    '<section class="filtro-secao"><h3>Marca</h3>' +
    '<div class="campo"><label class="sr-only" for="f-busca-marca">Buscar por marca</label>' +
    '<input type="text" id="f-busca-marca" placeholder="Buscar por marca" autocomplete="off"></div>' +
    '<div class="grade-marcas" id="grade-marcas" role="group" aria-label="Marcas">' +
    marcas.map(m =>
      '<button type="button" class="marca-opcao' + (filtrosBusca.marcas.has(m) ? ' selecionada' : '') +
      '" data-marca="' + esc(m) + '" aria-pressed="' + filtrosBusca.marcas.has(m) + '">' +
      htmlCirculoMarca(m) +
      '<span class="marca-nome">' + esc(m) + '</span>' +
      '<span class="filtro-contagem">(' + contar(c => c.marca === m).toLocaleString('pt-BR') + ')</span></button>'
    ).join('') + '</div></section>' +
    '<section class="filtro-secao"><h3>Ano</h3><p class="nota">Escolher um intervalo</p>' +
    '<div class="filtro-dupla">' +
    '<div class="campo"><label for="f-ano-min">Ano mínimo</label>' +
    '<input type="number" id="f-ano-min" inputmode="numeric" placeholder="Ex.: 2018" value="' + esc(filtrosBusca.anoMin) + '"></div>' +
    '<div class="campo"><label for="f-ano-max">Ano máximo</label>' +
    '<input type="number" id="f-ano-max" inputmode="numeric" placeholder="Ex.: 2024" value="' + esc(filtrosBusca.anoMax) + '"></div></div>' +
    '<p class="nota">Ou escolha um ano específico</p><div class="grade-anos" id="grade-anos" role="group" aria-label="Anos específicos">' +
    anos.map(a =>
      '<button type="button" class="ano-opcao' + (filtrosBusca.anosEspecificos.has(String(a)) ? ' selecionada' : '') +
      '" data-ano="' + a + '" aria-pressed="' + filtrosBusca.anosEspecificos.has(String(a)) + '">' + a + '</button>'
    ).join('') + '</div></section>' +
    '<section class="filtro-secao"><h3>Usado e 0 Km</h3>' +
    checkboxFiltro('condicao', 'usado', 'Usado', contar(c => !ehZeroKm(c))) +
    checkboxFiltro('condicao', 'zero', '0 Km (Novo)', contar(c => ehZeroKm(c))) +
    '<p class="nota">Consideramos 0 Km o carro com até 100 km rodados.</p></section>' +
    '<section class="filtro-secao"><h3>Quilometragem</h3><div class="filtro-dupla">' +
    '<div class="campo"><label for="f-km-min">Km mínimo</label>' +
    '<input type="number" id="f-km-min" min="0" step="1000" placeholder="Ex.: 0" value="' + esc(filtrosBusca.kmMin) + '"></div>' +
    '<div class="campo"><label for="f-km-max">Km máximo</label>' +
    '<input type="number" id="f-km-max" min="0" step="1000" placeholder="Ex.: 80000" value="' + esc(filtrosBusca.kmMax) + '"></div>' +
    '</div></section>' +
    '<section class="filtro-secao"><h3>Características</h3><h4>Câmbio</h4>' +
    checkboxFiltro('cambios', 'Automático', 'Automático', contar(c => cambioGrupo(c) === 'Automático')) +
    checkboxFiltro('cambios', 'Manual', 'Manual', contar(c => cambioGrupo(c) === 'Manual')) +
    '<h4>Combustível</h4>' +
    COMBUSTIVEIS.map(comb =>
      checkboxFiltro('combustiveis', comb, comb, contar(c => combustivelCanonico(c.combustivel) === comb))
    ).join('') + '</section>' +
    '</aside>';
}
function ligarPainelFiltros(aplicar) {
  app.querySelectorAll('[data-marca]').forEach(b => b.addEventListener('click', () => {
    const marca = b.dataset.marca;
    if (filtrosBusca.marcas.has(marca)) filtrosBusca.marcas.delete(marca);
    else filtrosBusca.marcas.add(marca);
    b.classList.toggle('selecionada', filtrosBusca.marcas.has(marca));
    b.setAttribute('aria-pressed', String(filtrosBusca.marcas.has(marca)));
    aplicar();
  }));
  const buscaMarca = $('#f-busca-marca');
  if (buscaMarca) buscaMarca.addEventListener('input', () => {
    const termo = normalizarBuscaAdmin(buscaMarca.value.trim());
    app.querySelectorAll('[data-marca]').forEach(b => {
      b.hidden = Boolean(termo) && !normalizarBuscaAdmin(b.dataset.marca).includes(termo);
    });
  });
  app.querySelectorAll('[data-ano]').forEach(b => b.addEventListener('click', () => {
    const ano = b.dataset.ano;
    if (filtrosBusca.anosEspecificos.has(ano)) filtrosBusca.anosEspecificos.delete(ano);
    else filtrosBusca.anosEspecificos.add(ano);
    b.classList.toggle('selecionada', filtrosBusca.anosEspecificos.has(ano));
    b.setAttribute('aria-pressed', String(filtrosBusca.anosEspecificos.has(ano)));
    aplicar();
  }));
  app.querySelectorAll('[data-filtro-grupo]').forEach(el => el.addEventListener('change', () => {
    const grupo = filtrosBusca[el.dataset.filtroGrupo];
    if (el.checked) grupo.add(el.value); else grupo.delete(el.value);
    aplicar();
  }));
  const ligarNumero = (id, chave) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => { filtrosBusca[chave] = el.value; aplicar(); });
  };
  ligarNumero('f-ano-min', 'anoMin'); ligarNumero('f-ano-max', 'anoMax');
  ligarNumero('f-km-min', 'kmMin'); ligarNumero('f-km-max', 'kmMax');
  const limpar = $('#limpar-filtros');
  if (limpar) limpar.addEventListener('click', () => {
    limparFiltrosBusca();
    /* Limpa no lugar, sem recarregar a tela: mantém rolagem e o
       painel aberto no mobile. */
    app.querySelectorAll('[data-marca].selecionada, [data-ano].selecionada').forEach(b => {
      b.classList.remove('selecionada'); b.setAttribute('aria-pressed', 'false');
    });
    app.querySelectorAll('[data-filtro-grupo]:checked').forEach(el => { el.checked = false; });
    ['f-ano-min', 'f-ano-max', 'f-km-min', 'f-km-max', 'f-busca-marca'].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = '';
    });
    app.querySelectorAll('[data-marca]').forEach(b => { b.hidden = false; });
    aplicar();
  });
  const btnMobile = $('#btn-filtros-mobile');
  if (btnMobile) btnMobile.addEventListener('click', () => {
    const painel = $('#filtros-painel');
    const abrir = !painel.classList.contains('aberto');
    painel.classList.toggle('aberto', abrir);
    btnMobile.setAttribute('aria-expanded', String(abrir));
    btnMobile.textContent = abrir ? 'Ocultar filtros' : 'Filtros';
  });
}
function telaBuscar(params) {
  const orcParam = params.get('orcamento');
  if (orcParam) {
    orcamento = Math.min(500000, Math.max(10000, +orcParam || 10000));
    orcamentoAplicado = orcamento;
  }
  /* Sem parâmetro, mantém o orçamento já aplicado no seletor (o chip
     "Limpar orçamento" continua visível para desfazer). */
  const marcaParam = params.get('marca');
  if (marcaParam) filtrosBusca.marcas = new Set([marcaParam]);
  app.innerHTML =
    '<h1>Encontrar meu carro</h1>' + htmlSimulador() +
    '<div class="busca-layout">' + htmlPainelFiltros() +
    '<div class="busca-resultados"><div id="orcamento-aplicado"></div>' +
    '<div class="resultados-topo"><p class="sub" id="resultado-info" aria-live="polite"></p>' +
    '<div class="campo campo-ordem"><label for="f-ordem">Ordenar por</label><select id="f-ordem">' +
    [['preco-asc', 'Menor preço'], ['preco-desc', 'Maior preço'],
     ['ano-desc', 'Ano mais recente'], ['km-asc', 'Menor quilometragem']]
      .map(([v, r]) => '<option value="' + v + '"' +
        (filtrosBusca.ordem === v ? ' selected' : '') + '>' + r + '</option>').join('') +
    '</select></div></div>' +
    '<div class="grade" id="resultados"></div></div></div>';
  const aplicar = () => {
    const chip = $('#orcamento-aplicado');
    if (chip) {
      chip.innerHTML = orcamentoAplicado != null
        ? '<p class="orcamento-aplicado">Orçamento aplicado: <strong>até ' + brl(orcamentoAplicado) + '</strong> ' +
          '<button class="btn btn-fantasma" type="button" id="limpar-orcamento">Limpar orçamento</button></p>'
        : '';
      const limpar = $('#limpar-orcamento');
      if (limpar) limpar.addEventListener('click', () => {
        orcamento = null; orcamentoAplicado = null;
        if (location.hash.includes('orcamento=')) history.replaceState(null, '', '#/buscar');
        atualizarSimuladorUI(); aplicar();
      });
    }
    if (carregando) { $('#resultados').innerHTML = htmlCarregando('Carregando carros...'); return; }
    if (erroCarga) { $('#resultados').innerHTML = htmlErroCarga(); ligarTentarDeNovo(); return; }
    /* Sem preço estabelecido: todos os carros disponíveis (só os
       filtros laterais valem); com preço, filtra pelo orçamento. */
    const lista = ordenarVeiculos(filtrarVeiculos());
    $('#resultado-info').textContent = (lista.length
      ? lista.length + (lista.length === 1 ? ' carro encontrado.' : ' carros encontrados.')
      : '') + avisoVitrineTruncada();
    if (lista.length) {
      $('#resultados').innerHTML = lista.map(c => cardCarro(c, orcamentoAplicado)).join('');
    } else if (orcamentoAplicado != null &&
        !veiculos.some(c => Number(c.preco) <= orcamentoAplicado)) {
      $('#resultados').innerHTML = htmlSemCarrosNoOrcamento();
    } else {
      $('#resultados').innerHTML = '<div class="estado convite-orcamento">' +
        '<h3>Nenhum carro encontrado com esses filtros</h3>' +
        '<p>Tente ' + (orcamentoAplicado != null ? 'ampliar o orçamento ou ' : '') +
        'limpar os filtros.</p></div>';
    }
    ligarFavoritos($('#resultados'));
  };
  ligarSimulador(aplicar);
  ligarPainelFiltros(aplicar);
  $('#f-ordem').addEventListener('change', e => { filtrosBusca.ordem = e.target.value; aplicar(); });
  aplicar();
}

async function registrarInteresse(carro, dados) {
  const registro = {
    veiculo_id: carro.id,
    comprador_id: usuario ? usuario.id : null,
    /* Nome/contato oficiais vêm do perfil; o banco sobrescreve de novo
       no trigger anti-spam, então texto livre não vira identidade. */
    nome: (perfil && perfil.nome) || dados.nome,
    contato: (perfil && perfil.telefone) || dados.contato,
    mensagem: dados.mensagem ? String(dados.mensagem).slice(0, 1000) : null,
    consentimento_contato: Boolean(dados.consentimentoContato)
  };
  const resp = await sb.from('interesses').insert(registro);
  if (resp.error) throw resp.error;
}
function abrirWhatsApp(carro, mensagem) {
  const digitos = digitosTelefone(carro.whatsapp);
  if (!digitos) return false;
  const texto = mensagem ||
    ('Olá! Vi o ' + nomeCarro(carro) + ' ' + carro.ano + ' por ' + brl(carro.preco) +
     ' no BUY CAR e tenho interesse. Ainda está disponível?');
  window.open('https://wa.me/55' + digitos + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
  return true;
}

/* ---------- "Fale conosco" flutuante (WhatsApp) ----------
   Botão fixo nas páginas públicas: um toque abre o WhatsApp com a
   mensagem pronta. O número geral vem de WHATSAPP_CONTATO no
   config.js; enquanto estiver vazio, o botão não aparece (nada de
   botão morto). No detalhe de um carro com WhatsApp do vendedor, o
   botão fala com o vendedor citando o carro. Para o administrador
   logado o botão some: é canal do cliente comprador. */
function atualizarFaleConosco() {
  const botao = $('#fale-conosco');
  if (!botao) return;
  let numero = digitosTelefone(CONFIG.WHATSAPP_CONTATO);
  let mensagem = 'Olá! Vim pelo BUY CAR e quero mais informações.';
  const detalhe = location.hash.match(/^#\/carro\/([^?]+)/);
  if (detalhe) {
    const carro = veiculos.find(c => String(c.id) === decodeURIComponent(detalhe[1]));
    const doVendedor = carro ? digitosTelefone(carro.whatsapp) : '';
    if (carro && (doVendedor.length === 10 || doVendedor.length === 11)) {
      numero = doVendedor;
      mensagem = 'Olá! Vi o ' + nomeCarro(carro) + ' ' + carro.ano + ' por ' +
        brl(carro.preco) + ' no BUY CAR e quero mais informações.';
    }
  }
  const mostrar = !ehAdmin() && (numero.length === 10 || numero.length === 11);
  botao.hidden = !mostrar;
  if (mostrar) botao.href = 'https://wa.me/55' + numero + '?text=' + encodeURIComponent(mensagem);
}

function telaDetalhe(id) {
  if (carregando) { app.innerHTML = htmlCarregando('Carregando carro...'); return; }
  if (erroCarga) { app.innerHTML = htmlErroCarga(); ligarTentarDeNovo(); return; }
  const c = veiculos.find(x => String(x.id) === String(id));
  if (!c) {
    app.innerHTML = '<h1>Carro não encontrado</h1><p>Este anúncio pode ter sido vendido ou pausado pelo vendedor.</p>' +
      '<p><a class="btn btn-primario" href="' + (ehAdmin() ? '#/admin?aba=carros' : '#/buscar') + '">' +
      (ehAdmin() ? 'Gerenciar carros' : 'Ver carros disponíveis') + '</a></p>';
    return;
  }
  if (usuario && !ehAdmin()) {
    sb.from('recentes').upsert(
      { usuario_id: usuario.id, veiculo_id: c.id, visto_em: new Date().toISOString() },
      { onConflict: 'usuario_id,veiculo_id' }
    ).then(() => {}, () => {});
  }
  const fotos = fotosCarro(c);
  const fav = favoritosSet.has(c.id);
  const local = cidadeUf(c);
  const equipamentos = Array.isArray(c.equipamentos) ? c.equipamentos.filter(Boolean) : [];
  app.innerHTML =
    '<p><a href="' + (ehAdmin() ? '#/' : '#/buscar') + '">' +
    (ehAdmin() ? '← Voltar para o início' : '← Voltar para a busca') +
    '</a></p><div class="detalhe"><div class="galeria">' +
    (fotos.length
      ? '<img id="foto-principal" src="' + esc(fotos[0]) + '" alt="' + esc(nomeCarro(c)) + ' ' + esc(c.ano) + '" width="1200" height="750" decoding="async">' +
        (fotos.length > 1
          ? '<div class="miniaturas" role="group" aria-label="Fotos do carro">' +
            fotos.map((f, i) => '<button type="button" data-foto="' + i + '" aria-label="Ver foto ' + (i + 1) + ' de ' + fotos.length + '" aria-pressed="' + (i === 0) + '"' +
              (i === 0 ? ' class="ativa"' : '') + '><img src="' + esc(f) + '" alt="" loading="lazy"></button>').join('') + '</div>'
          : '')
      : '<div class="sem-foto grande" aria-hidden="true">BUY CAR</div>') +
    '</div><div>' +
    (c.destaque ? '<span class="selo">Destaque</span> ' : '') +
    '<h1>' + esc(nomeCarro(c)) + '</h1>' +
    (c.versao ? '<p class="detalhe-versao">' + esc(c.versao) + '</p>' : '') +
    '<p class="preco">' + brl(c.preco) + '</p>' +
    (c.descricao ? '<p>' + esc(c.descricao) + '</p>' : '') +
    '<div class="specs">' +
    (c.cidade ? '<div><span>Cidade</span>' + '<strong>' + esc(c.cidade + (c.uf ? ' - ' + c.uf : '')) + '</strong></div>' : '') +
    '<div><span>Ano</span>' + '<strong>' + esc(c.ano) + (c.ano_modelo ? '/' + esc(c.ano_modelo) : '') + '</strong></div>' +
    '<div><span>KM</span>' + '<strong>' + Number(c.km || 0).toLocaleString('pt-BR') + '</strong></div>' +
    (c.cambio ? '<div><span>Câmbio</span>' + '<strong>' + esc(c.cambio) + '</strong></div>' : '') +
    (c.carroceria ? '<div><span>Carroceria</span>' + '<strong>' + esc(c.carroceria) + '</strong></div>' : '') +
    (c.combustivel ? '<div><span>Combustível</span>' + '<strong>' + esc(combustivelCanonico(c.combustivel) === 'Flex' ? 'Gasolina e álcool' : combustivelCanonico(c.combustivel)) + '</strong></div>' : '') +
    (c.final_placa != null && c.final_placa !== '' ? '<div><span>Final de placa</span>' + '<strong>' + esc(c.final_placa) + '</strong></div>' : '') +
    (c.cor ? '<div><span>Cor</span>' + '<strong>' + esc(c.cor) + '</strong></div>' : '') +
    (c.aceita_troca != null ? '<div><span>Aceita troca</span>' + '<strong>' + (c.aceita_troca ? 'Sim' : 'Não') + '</strong></div>' : '') +
    '<div><span>Vendedor</span><strong><span id="vendedor-nome">' +
    (c.vendedor_id ? 'Carregando...' : 'Equipe BUY CAR') + '</span></strong></div>' +
    '</div>' +
    (equipamentos.length
      ? '<h2>Itens e equipamentos</h2><ul>' + equipamentos.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>'
      : '') +
    '<div class="acoes">' +
    (ehAdmin()
      ? '<a class="btn btn-primario" href="#/admin?aba=carros">Gerenciar na Administração</a>' +
        '<a class="btn" href="#/editar/' + c.id + '">Editar anúncio</a>'
      : '<button class="btn" type="button" data-fav="' + c.id + '" aria-pressed="' + fav + '">' +
        (fav ? '❤ Favoritado' : '♡ Adicionar aos favoritos') + '</button>') +
    '<button class="btn" type="button" id="btn-compartilhar">Compartilhar veículo</button>' +
    (ehAdmin() ? ''
      : '<button class="btn btn-primario" type="button" id="btn-interesse">Tenho interesse</button>' +
        '<button class="btn" type="button" id="btn-vendedor">Falar com vendedor</button>') + '</div>' +
    '<div id="area-interesse"></div>' +
    '</div></div>' +
    (ehAdmin() ? '' :
    '<section class="secao simulador" aria-labelledby="fin-titulo"><h2 id="fin-titulo">Simulação de financiamento</h2>' +
    ('<p class="sub">Estimativa com taxa ilustrativa de 1,49% ao mês, sem compromisso e sem incluir IOF, seguros e tarifas. Após o contato, o vendedor fará a análise e apresentará as condições reais.</p>' +
        '<div class="filtros" style="margin-top:0">' +
        '<div class="campo"><label for="fin-entrada">Entrada (R$)</label>' +
        '<input type="number" id="fin-entrada" min="0" step="1000" value="' + Math.round(Number(c.preco) * 0.3 / 1000) * 1000 + '"></div>' +
        '<div class="campo"><label for="fin-meses">Parcelas (meses)</label><select id="fin-meses">' +
        [12, 24, 36, 48, 60].map(m => '<option ' + (m === 48 ? 'selected' : '') + '>' + m + '</option>').join('') +
        '</select></div></div>' +
        '<p class="valor-orcamento" id="fin-resultado" aria-live="polite"></p>' +
        '<p class="nota" id="fin-detalhe" style="text-align:center"></p>') +
    '</section>');
  ligarFavoritos(app);
  app.querySelectorAll('[data-foto]').forEach(b => b.addEventListener('click', () => {
    const principal = $('#foto-principal');
    principal.src = fotos[+b.dataset.foto];
    principal.alt = nomeCarro(c) + ' ' + c.ano + ' — foto ' + (+b.dataset.foto + 1) + ' de ' + fotos.length;
    app.querySelectorAll('[data-foto]').forEach(x => {
      x.classList.toggle('ativa', x === b);
      x.setAttribute('aria-pressed', String(x === b));
    });
  }));
  if (c.vendedor_id) {
    /* A view só devolve o telefone se o vendedor marcou "Mostrar meu
       contato em todos os anúncios". Se a migração ainda não foi
       aplicada, tenta sem a coluna nova. */
    const mostrarVendedor = data => {
      const el = $('#vendedor-nome');
      if (!el) return;
      if (data && data.nome) {
        el.innerHTML = esc(data.nome) + (data.instagram
          ? ' · <a href="https://instagram.com/' + esc(String(data.instagram).replace(/^@/, '')) +
            '" target="_blank" rel="noopener">@' + esc(String(data.instagram).replace(/^@/, '')) + '</a>'
          : '') + (data.telefone
          ? ' · <a href="https://wa.me/55' + esc(digitosTelefone(data.telefone)) +
            '" target="_blank" rel="noopener">' + esc(mascaraTelefone(data.telefone)) + '</a>'
          : '');
      } else el.textContent = 'Vendedor particular';
    };
    sb.from('vendedores_publicos').select('id,nome,instagram,telefone').eq('id', c.vendedor_id).maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          return sb.from('vendedores_publicos').select('id,nome,instagram').eq('id', c.vendedor_id).maybeSingle()
            .then(({ data: dadosAntigos }) => mostrarVendedor(dadosAntigos), () => mostrarVendedor(null));
        }
        mostrarVendedor(data);
      }, () => mostrarVendedor(null));
  }
  $('#btn-compartilhar').addEventListener('click', async () => {
    const dados = {
      title: 'BUY CAR — ' + nomeCarro(c),
      text: nomeCarro(c) + ' ' + c.ano + ' por ' + brl(c.preco) + ' no BUY CAR',
      url: location.href
    };
    try {
      if (navigator.share) await navigator.share(dados);
      else { await navigator.clipboard.writeText(dados.text + ' ' + dados.url); toast('Link copiado para compartilhar.'); }
    } catch (e) { /* compartilhamento cancelado */ }
  });
  const mostrarFormularioInteresse = () => {
    const area = $('#area-interesse');
    area.innerHTML =
      '<form class="interesse-form" id="form-interesse"><h2>Tenho interesse neste carro</h2>' +
      '<p class="nota">Envie seus dados para ' + (c.vendedor_id ? 'o vendedor' : 'a equipe BUY CAR') + '. ' +
      (c.whatsapp ? 'Ao enviar, abrimos também a conversa no WhatsApp do anúncio.' : 'Recebemos seu interesse e entramos em contato.') +
      '</p>' +
      '<div class="campo"><label for="int-nome">Seu nome</label>' +
      '<input type="text" id="int-nome" maxlength="120" autocomplete="name" value="' + esc((perfil && perfil.nome) || '') + '" required></div>' +
      '<div class="campo"><label for="int-contato">Seu WhatsApp ou e-mail</label>' +
      '<input type="text" id="int-contato" maxlength="254" autocomplete="tel" value="' +
      esc((perfil && perfil.telefone && mascaraTelefone(perfil.telefone)) || usuario.email || '') + '" required></div>' +
      '<div class="campo"><label for="int-mensagem">Mensagem</label>' +
      '<textarea id="int-mensagem" rows="3" maxlength="1000">Olá! Tenho interesse no ' + esc(nomeCarro(c)) + ' ' + esc(c.ano) +
      ' anunciado por ' + brl(c.preco) + '. Ainda está disponível?</textarea></div>' +
      '<div class="campo"><label class="check"><input type="checkbox" id="int-consentimento" required>' +
      '<span>Autorizo o vendedor a entrar em contato comigo sobre este veículo.</span></label></div>' +
      '<p class="erro" id="int-erro" role="alert"></p>' +
      '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Enviar interesse</button></form>';
    area.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    $('#form-interesse').addEventListener('submit', async e => {
      e.preventDefault();
      const nome = $('#int-nome').value.trim();
      const contato = $('#int-contato').value.trim();
      const mensagem = $('#int-mensagem').value.trim();
      if (!nome || !contato) { $('#int-erro').textContent = 'Informe seu nome e um contato para o vendedor responder.'; return; }
      if (!$('#int-consentimento').checked) {
        $('#int-erro').textContent = 'É preciso autorizar o vendedor a entrar em contato para enviar o interesse.';
        return;
      }
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Enviando...';
      try {
        await registrarInteresse(c, { nome, contato, mensagem, consentimentoContato: true });
        toast('Interesse enviado. Boa sorte!');
        area.innerHTML = '<p class="orcamento-aplicado">Interesse registrado. ' +
          (c.vendedor_id ? 'O vendedor' : 'A equipe BUY CAR') + ' já pode ver seus dados e entrar em contato.</p>';
        if (c.whatsapp) abrirWhatsApp(c, mensagem);
        else if (linkWhatsAppGeral(mensagem)) window.open(linkWhatsAppGeral(mensagem), '_blank', 'noopener');
      } catch (erro) {
        $('#int-erro').textContent = traduzErro(erro);
        btn.disabled = false; btn.textContent = 'Enviar interesse';
      }
    });
  };
  const pedirInteresse = () => {
    if (!usuario) { pedirCadastroRapido({ tipo: 'interesse', veiculoId: c.id }); return; }
    if (!cadastroCompleto()) {
      toast('Complete seu cadastro para falar com o vendedor.');
      voltarPara = location.hash;
      location.hash = '#/completar-cadastro';
      return;
    }
    mostrarFormularioInteresse();
  };
  const btnInteresse = $('#btn-interesse');
  if (btnInteresse) btnInteresse.addEventListener('click', pedirInteresse);
  const btnVendedor = $('#btn-vendedor');
  if (btnVendedor) btnVendedor.addEventListener('click', () => {
    if (c.whatsapp && abrirWhatsApp(c)) return;
    pedirInteresse();
  });
  if (!ehAdmin() && $('#fin-entrada')) {
    const calc = () => {
      const entrada = Math.min(Number(c.preco), Math.max(0, +$('#fin-entrada').value || 0));
      const meses = +$('#fin-meses').value, taxa = 0.0149, principal = Number(c.preco) - entrada;
      const parcela = principal > 0 ? principal * taxa / (1 - Math.pow(1 + taxa, -meses)) : 0;
      $('#fin-resultado').textContent = brl(Math.round(parcela)) + '/mês';
      $('#fin-detalhe').textContent = 'Entrada de ' + brl(entrada) + ' + ' + meses +
        ' parcelas estimadas de ' + brl(Math.round(parcela)) +
        '. Total estimado: ' + brl(Math.round(entrada + parcela * meses)) +
        '.';
    };
    $('#fin-entrada').addEventListener('input', calc);
    $('#fin-meses').addEventListener('change', calc);
    calc();
  }
}

async function telaFavoritos() {
  if (!usuario) {
    app.innerHTML = '<h1>Favoritos</h1><p>Entre na sua conta para ver seus carros favoritos em qualquer aparelho.</p>' +
      '<p><a class="btn btn-primario" href="#/conta">Login</a></p>';
    return;
  }
  if (carregando) { app.innerHTML = '<h1>Meus favoritos</h1>' + htmlCarregando(); return; }
  if (erroCarga) { app.innerHTML = '<h1>Meus favoritos</h1>' + htmlErroCarga(); ligarTentarDeNovo(); return; }
  let lista = veiculos.filter(c => favoritosSet.has(c.id));
  if (favoritosSet.size > lista.length) {
    const { data } = await sb.from('veiculos').select('*').in('id', [...favoritosSet]);
    if (data) lista = data;
  }
  app.innerHTML = '<h1>Meus favoritos</h1>' +
    (lista.length
      ? '<div class="grade">' + lista.map(c => cardCarro(c)).join('') + '</div>' +
        (lista.some(c => c.status !== 'ativo')
          ? '<p class="nota">Carros pausados ou vendidos continuam aqui para você acompanhar.</p>' : '')
      : '<div class="estado"><h2>Nenhum favorito por aqui ainda</h2>' +
        '<p>Toque em “Favoritar” nos carros que você gostar para encontrá-los aqui.</p>' +
        '<p><a class="btn btn-primario" href="#/buscar">Ver carros disponíveis</a></p></div>');
  ligarFavoritos(app);
}

/* ---------- confirmação de e-mail do cadastro ----------
   Quando o e-mail já tem conta confirmada (ex.: entrou antes com
   Google), o Supabase responde "sucesso" sem enviar e-mail nenhum
   (proteção contra enumeração): o usuário volta sem identities.
   Nesse caso avisamos que a conta já existe, em vez de mandar a
   pessoa esperar um e-mail que nunca chega. */
const contaJaExiste = data => Boolean(data && data.user &&
  Array.isArray(data.user.identities) && data.user.identities.length === 0);
const MAX_REENVIOS_CONFIRMACAO = 3;
function ligarReenvioConfirmacao(email, btnId, avisoId) {
  const btn = document.getElementById(btnId);
  const aviso = document.getElementById(avisoId);
  if (!btn) return;
  let reenvios = 0;
  btn.addEventListener('click', async () => {
    if (reenvios >= MAX_REENVIOS_CONFIRMACAO) return;
    btn.disabled = true;
    btn.textContent = 'Reenviando...';
    const { error } = await sb.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: location.origin + location.pathname }
    });
    if (error) {
      if (aviso) aviso.textContent = traduzErro(error);
      btn.disabled = reenvios >= MAX_REENVIOS_CONFIRMACAO;
      btn.textContent = 'Reenviar e-mail de confirmação';
      return;
    }
    reenvios++;
    if (aviso) aviso.textContent = 'E-mail reenviado para ' + email +
      '. Confira a caixa de entrada e também o spam.' +
      (reenvios >= MAX_REENVIOS_CONFIRMACAO
        ? ' Limite de reenvios atingido: aguarde alguns minutos antes de tentar de novo.'
        : '');
    btn.disabled = reenvios >= MAX_REENVIOS_CONFIRMACAO;
    btn.textContent = reenvios >= MAX_REENVIOS_CONFIRMACAO
      ? 'Limite de reenvios atingido'
      : 'Reenviar e-mail de confirmação';
  });
}
const htmlBotaoReenvio = (btnId, avisoId) =>
  '<p><button class="btn btn-grande" type="button" id="' + btnId +
  '" style="width:100%">Reenviar e-mail de confirmação</button></p>' +
  '<p class="nota" id="' + avisoId + '" role="status" aria-live="polite"></p>';

/* ---------- cadastro rápido ao mostrar interesse ----------
   Visitante navega, simula e filtra sem conta. Só ao favoritar ou
   mostrar interesse/falar com o vendedor pedimos um cadastro rápido,
   com autorização expressa para o vendedor entrar em contato. A ação
   fica guardada no aparelho e é concluída após cadastro, login,
   retorno do Google ou confirmação de e-mail. */
function guardarAcaoPendente(acao) {
  store.set('acao-pendente', Object.assign({}, acao, { criadoEm: Date.now() }));
}
async function executarAcaoPendente() {
  const pendente = store.get('acao-pendente', null);
  if (!pendente || !pendente.veiculoId) return;
  if (ehAdmin()) { store.set('acao-pendente', null); return; }
  if (!usuario) return;
  if (pendente.criadoEm && Date.now() - pendente.criadoEm > 24 * 60 * 60 * 1000) {
    store.set('acao-pendente', null);
    return;
  }
  if (pendente.emailEsperado && usuario.email &&
      pendente.emailEsperado !== usuario.email.toLowerCase()) return;
  const carro = veiculos.find(c => String(c.id) === String(pendente.veiculoId));
  if (!carro) {
    store.set('acao-pendente', null);
    toast('Este carro não está mais disponível.');
    return;
  }
  if (!cadastroCompleto()) { oferecerCompletarCadastro(); return; }
  try {
    if (pendente.tipo === 'favorito') {
      if (!favoritosSet.has(carro.id)) {
        const { error } = await sb.from('favoritos')
          .insert({ usuario_id: usuario.id, veiculo_id: carro.id });
        if (error) throw error;
        favoritosSet.add(carro.id);
      }
      toast('Adicionado aos favoritos ❤');
    } else if (pendente.tipo === 'interesse') {
      await registrarInteresse(carro, {
        nome: (perfil && perfil.nome) || usuario.email,
        contato: (perfil && perfil.telefone && mascaraTelefone(perfil.telefone)) || usuario.email,
        mensagem: 'Olá! Tenho interesse no ' + nomeCarro(carro) + ' ' + carro.ano +
          ' anunciado por ' + brl(carro.preco) + '. Ainda está disponível?',
        consentimentoContato: Boolean(pendente.consentimentoContato)
      });
      toast('Interesse enviado ao vendedor. Boa sorte!');
    }
    store.set('acao-pendente', null);
    if (location.hash.startsWith('#/conta') || location.hash.startsWith('#/cadastrar') ||
        location.hash === '#/' || location.hash === '') {
      location.hash = '#/carro/' + carro.id;
    }
    render();
  } catch (e) {
    toast(traduzErro(e));
  }
}
function pedirCadastroRapido(acao) {
  const carro = veiculos.find(c => String(c.id) === String(acao.veiculoId));
  const nomeVeiculo = carro ? nomeCarro(carro) + ' ' + carro.ano : 'este carro';
  $('#modal-titulo').textContent = 'Cadastro rápido';
  const corpo = $('#modal-corpo');
  corpo.innerHTML =
    '<p class="nota">' + (acao.tipo === 'favorito'
      ? 'Para favoritar o ' + esc(nomeVeiculo) + ' e ver seus favoritos em qualquer aparelho, crie sua conta rapidinho.'
      : 'Para mostrar interesse no ' + esc(nomeVeiculo) + ' e falar com o vendedor, crie sua conta rapidinho.') +
    ' Você continua navegando sem conta quando quiser.</p>' +
    '<form id="form-rapido" novalidate>' +
    '<div class="campo"><label for="rap-nome">Nome completo <span class="obrigatorio" aria-hidden="true">*</span>' + checkVerde + '</label>' +
    '<input type="text" id="rap-nome" autocomplete="name" data-check="nome" required></div>' +
    '<div class="campo"><label for="rap-email">E-mail <span class="obrigatorio" aria-hidden="true">*</span>' + checkVerde + '</label>' +
    '<input type="email" id="rap-email" autocomplete="email" data-check="email" required></div>' +
    '<div class="campo"><label for="rap-celular">Celular / WhatsApp <span class="obrigatorio" aria-hidden="true">*</span>' + checkVerde + '</label>' +
    '<input type="tel" id="rap-celular" inputmode="tel" autocomplete="tel" placeholder="(11) 98765-4321" data-check="telefone" required></div>' +
    '<div class="campo"><label for="rap-cpf">CPF <span class="obrigatorio" aria-hidden="true">*</span>' + checkVerde + '</label>' +
    '<input type="text" id="rap-cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" data-check="cpf" required></div>' +
    '<div class="campo"><label for="rap-nasc">Data de nascimento <span class="obrigatorio" aria-hidden="true">*</span>' + checkVerde + '</label>' +
    '<input type="date" id="rap-nasc" autocomplete="bday" data-check="nascimento" required></div>' +
    campoSenha('rap-senha', 'Senha', 'new-password', 'minlength="8"') +
    (acao.tipo === 'interesse'
      ? '<div class="campo"><label class="check"><input type="checkbox" id="rap-consentimento-contato" required>' +
        '<span>Autorizo o vendedor a entrar em contato comigo sobre este veículo.</span></label></div>'
      : '') +
    '<div class="campo"><label class="check"><input type="checkbox" id="rap-consentimento" required>' +
    '<span>Li e aceito os <a href="#/termos" target="_blank" rel="noopener">Termos de uso</a> e autorizo o tratamento dos meus dados para criar e manter minha conta, conforme a ' +
    '<a href="#/privacidade" target="_blank" rel="noopener">Política de privacidade</a> e a LGPD.</span></label></div>' +
    '<p class="erro" id="rap-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Cadastrar e continuar</button></form>' +
    '<div class="divisor-ou" aria-hidden="true"><span>ou</span></div>' +
    '<button class="btn btn-google" type="button" id="btn-google-rapido">' + GOOGLE_SVG +
    '<span>Continuar com Google</span></button>' +
    '<p class="nota" style="text-align:center">Já tem conta? <a href="#/conta" id="rap-ja-tenho">Entrar</a></p>';
  const fechar = $('#modal-fechar');
  fechar.textContent = 'Agora não';
  document.querySelector('.modal-caixa').classList.add('modal-larga');
  abrirModal();
  fechar.onclick = fecharModal;
  ligarOlhinhos(corpo);
  corpo.querySelectorAll('[data-check]').forEach(el => {
    const atualizar = () => {
      const campo = el.closest('.campo');
      const check = campo && campo.querySelector('.check-verde');
      if (check) check.hidden = !campoValidoCheck(el);
    };
    el.addEventListener('input', atualizar);
  });
  $('#rap-cpf').addEventListener('input', e => { e.target.value = mascaraCpf(e.target.value); });
  ligarConferenciaCpf($('#rap-nome'), $('#rap-cpf'), $('#rap-nasc'));
  $('#rap-celular').addEventListener('input', e => { e.target.value = mascaraTelefone(e.target.value); });
  const consentimentosOk = () => {
    const erro = $('#rap-erro');
    const contatoEl = $('#rap-consentimento-contato');
    if (acao.tipo === 'interesse' && !(contatoEl && contatoEl.checked)) {
      erro.textContent = 'É preciso autorizar o vendedor a entrar em contato para continuar.';
      return false;
    }
    if (!$('#rap-consentimento').checked) {
      erro.textContent = 'É preciso autorizar o tratamento dos dados para criar a conta.';
      return false;
    }
    return true;
  };
  $('#rap-ja-tenho').addEventListener('click', () => {
    const contatoEl = $('#rap-consentimento-contato');
    guardarAcaoPendente(Object.assign({}, acao, {
      consentimentoContato: Boolean(contatoEl && contatoEl.checked)
    }));
    voltarPara = '#/carro/' + acao.veiculoId;
    fecharModal();
  });
  $('#btn-google-rapido').addEventListener('click', async () => {
    $('#rap-erro').textContent = '';
    if (!consentimentosOk()) return;
    guardarAcaoPendente(Object.assign({}, acao, { consentimentoContato: acao.tipo === 'interesse' }));
    const btn = $('#btn-google-rapido');
    btn.disabled = true;
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname }
      });
      if (error) throw error;
    } catch (e) {
      btn.disabled = false;
      $('#rap-erro').textContent = traduzErro(e);
    }
  });
  $('#form-rapido').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#rap-erro'); erro.textContent = '';
    const nome = $('#rap-nome').value.trim().replace(/\s+/g, ' ');
    const email = $('#rap-email').value.trim().toLowerCase();
    const telefone = digitosTelefone($('#rap-celular').value);
    const cpf = $('#rap-cpf').value.replace(/\D/g, '');
    const nasc = $('#rap-nasc').value;
    const senha = $('#rap-senha').value;
    if (nome.split(/\s+/).filter(Boolean).length < 2) return erro.textContent = 'Informe seu nome completo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro.textContent = 'E-mail inválido. Confira o endereço digitado.';
    if (!telefoneValido(telefone)) return erro.textContent = 'Celular inválido. Use DDD + número, ex.: (11) 98765-4321.';
    if (!cpfValido(cpf)) return erro.textContent = 'CPF inválido. Confira os números digitados.';
    if (!maiorDeIdade(nasc)) return erro.textContent = 'O cadastro no BUY CAR é somente para maiores de 18 anos.';
    if (senha.length < 8) return erro.textContent = 'A senha precisa ter pelo menos 8 caracteres.';
    if (!consentimentosOk()) return;
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Criando conta...';
    try {
      guardarAcaoPendente(Object.assign({}, acao, { consentimentoContato: acao.tipo === 'interesse', emailEsperado: email }));
      const { data, error } = await sb.auth.signUp({
        email,
        password: senha,
        options: {
          data: {
            nome,
            ...(await obterCpfDoServidor(cpf, nome, nasc)),
            nascimento: nasc,
            consentimento: 'true',
            telefone
          },
          emailRedirectTo: location.origin + location.pathname
        }
      });
      if (error) throw error;
      if (data && data.session && data.user) {
        usuario = data.user;
        await carregarPerfilEFavoritos();
        atualizarMenu();
        fecharModal();
        toast('Conta criada. Bem-vindo, ' + nome.split(' ')[0] + '!');
        await executarAcaoPendente();
        render();
      } else if (contaJaExiste(data)) {
        corpo.innerHTML =
          '<h3>Este e-mail já tem conta</h3>' +
          '<p>Este e-mail já tem conta no BUY CAR. Faça login ou use Continuar com Google ' +
          'e concluímos automaticamente o que você pediu neste carro.</p>' +
          '<p><a class="btn btn-primario btn-grande" href="#/conta" id="rap-entrar-existente" ' +
          'style="width:100%;text-align:center">Entrar na minha conta</a></p>' +
          '<div class="divisor-ou" aria-hidden="true"><span>ou</span></div>' +
          '<button class="btn btn-google" type="button" id="btn-google-existente">' + GOOGLE_SVG +
          '<span>Continuar com Google</span></button>' +
          '<p class="erro" id="rap-existente-erro" role="alert"></p>';
        fechar.textContent = 'Agora não';
        $('#rap-entrar-existente').addEventListener('click', fecharModal);
        $('#btn-google-existente').addEventListener('click', async () => {
          const btnGoogle = $('#btn-google-existente');
          btnGoogle.disabled = true;
          try {
            const { error: erroGoogle } = await sb.auth.signInWithOAuth({
              provider: 'google',
              options: { redirectTo: location.origin + location.pathname }
            });
            if (erroGoogle) throw erroGoogle;
          } catch (e) {
            btnGoogle.disabled = false;
            $('#rap-existente-erro').textContent = traduzErro(e);
          }
        });
      } else {
        corpo.innerHTML =
          '<h3>Confira seu e-mail</h3>' +
          '<p>Enviamos um link de confirmação para <strong>' + esc(email) + '</strong>. ' +
          'Confira também o spam. Ao confirmar e entrar, concluímos automaticamente o que você pediu neste carro.</p>' +
          htmlBotaoReenvio('rap-reenviar', 'rap-reenvio-aviso');
        fechar.textContent = 'Entendi';
        ligarReenvioConfirmacao(email, 'rap-reenviar', 'rap-reenvio-aviso');
      }
    } catch (erroCadastro) {
      erro.textContent = traduzErro(erroCadastro);
      btn.disabled = false; btn.textContent = 'Cadastrar e continuar';
    }
  });
  const primeiro = $('#rap-nome');
  if (primeiro) primeiro.focus();
}

/* ---------- autenticação ---------- */
/* ---------- login com Google (OAuth) ---------- */
/* "G" oficial do Google, nas quatro cores da marca. */
const GOOGLE_SVG = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">' +
  '<path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/>' +
  '<path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>' +
  '<path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>' +
  '<path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>';
function htmlBotaoGoogle(sufixo) {
  const id = sufixo ? 'btn-google-' + sufixo : 'btn-google';
  const erroId = sufixo ? 'google-erro-' + sufixo : 'google-erro';
  return '<div class="divisor-ou" aria-hidden="true"><span>ou</span></div>' +
    '<button class="btn btn-google" type="button" id="' + id + '">' + GOOGLE_SVG +
    '<span>Continuar com Google</span></button>' +
    '<p class="erro" id="' + erroId + '" role="alert"></p>';
}
function ligarBotaoGoogle(sufixo) {
  /* destino pós-login sobrevive ao redirect do Google */
  const btn = document.getElementById(sufixo ? 'btn-google-' + sufixo : 'btn-google');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const erroEl = document.getElementById(sufixo ? 'google-erro-' + sufixo : 'google-erro');
    if (erroEl) erroEl.textContent = '';
    btn.disabled = true;
    try { if (voltarPara) sessionStorage.setItem('buycar-voltar-para', voltarPara); } catch (e) {}
    const rotulo = btn.querySelector('span');
    if (rotulo) rotulo.textContent = 'Abrindo o Google...';
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname }
      });
      if (error) throw error;
      /* Em caso de sucesso o navegador sai para o Google e volta com a sessão. */
    } catch (e) {
      btn.disabled = false;
      if (rotulo) rotulo.textContent = 'Continuar com Google';
      if (erroEl) erroEl.textContent = traduzErro(e);
      else toast(traduzErro(e));
    }
  });
}
const provedorGoogle = () => Boolean(usuario && (
  (usuario.app_metadata && usuario.app_metadata.provider === 'google') ||
  (Array.isArray(usuario.identities) && usuario.identities.some(i => i && i.provider === 'google'))
));
/* Cadastro completo = CPF + nascimento + consentimento LGPD registrados.
   Quem entra com Google começa sem esses dados; navegar e favoritar é
   liberado; completar deixa a conta em dia. */
function cadastroCompleto() {
  return Boolean(perfil && perfil.cpf_mascarado && perfil.nascimento && perfil.consentimento_lgpd_em);
}
function oferecerCompletarCadastro() {
  if (!usuario || cadastroCompleto()) return false;
  if (location.hash.startsWith('#/completar-cadastro')) return false;
  try {
    const chave = 'buycar:completar-oferecido:' + usuario.id;
    if (sessionStorage.getItem(chave)) return false;
    sessionStorage.setItem(chave, '1');
  } catch (e) { /* sem sessionStorage: oferece mesmo assim */ }
  location.hash = '#/completar-cadastro';
  return true;
}

function telaCompletarCadastro() {
  if (!usuario) { exigirLogin('Entre na sua conta para completar seu cadastro.'); return; }
  if (cadastroCompleto() && perfil && perfil.telefone && perfil.cep) {
    toast('Seu cadastro já está completo.');
    location.hash = voltarPara && !voltarPara.startsWith('#/completar') ? voltarPara : '#/conta';
    voltarPara = null;
    return;
  }
  const meta = usuario.user_metadata || {};
  const dadosIniciais = Object.assign({}, perfil || {}, {
    nome: (perfil && perfil.nome) || meta.full_name || meta.name || ''
  });
  const jaTemCpf = Boolean(perfil && perfil.cpf_mascarado);
  const jaConsentiu = Boolean(perfil && perfil.consentimento_lgpd_em);
  app.innerHTML =
    '<div class="form-caixa form-caixa-larga"><h1>Complete seu cadastro</h1>' +
    '<p class="nota">Confirme seus dados para manter sua conta segura. ' +
    'Você pode navegar e favoritar normalmente e completar depois, se preferir.</p>' +
    '<h2>Editar dados</h2>' +
    '<form id="form-completar" novalidate>' +
    htmlCamposCadastro('comp', dadosIniciais, {
      emailFixo: usuario.email,
      cpfMascarado: jaTemCpf ? perfil.cpf_mascarado : null
    }) +
    (jaConsentiu ? '' :
      '<div class="campo"><label class="check"><input type="checkbox" id="comp-consentimento" required>' +
      '<span>Li e aceito os <a href="#/termos" target="_blank" rel="noopener">Termos de uso</a> e autorizo o tratamento dos meus dados para criar e manter minha conta, conforme a ' +
      '<a href="#/privacidade" target="_blank" rel="noopener">Política de privacidade</a> e a LGPD.</span></label></div>') +
    '<p class="erro" id="comp-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Salvar e continuar</button></form>' +
    '<p class="nota" style="text-align:center"><a href="#/" id="comp-depois">Fazer depois</a></p></div>';
  ligarCamposCadastro('comp');
  $('#form-completar').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#comp-erro'); erro.textContent = '';
    const leitura = lerCamposCadastro('comp', {
      emailFixo: usuario.email,
      cpfMascarado: jaTemCpf ? perfil.cpf_mascarado : null
    });
    if (leitura.erro) return erro.textContent = leitura.erro;
    if (!jaConsentiu && !$('#comp-consentimento').checked)
      return erro.textContent = 'É preciso autorizar o tratamento dos dados para completar o cadastro.';
    const dados = Object.assign({}, leitura.dados, {
      consentimento_lgpd_em: (perfil && perfil.consentimento_lgpd_em) || new Date().toISOString()
    });
    if (!jaTemCpf) {
      try {
        Object.assign(dados, await obterCpfDoServidor(leitura.cpfDigitos, dados.nome, dados.nascimento));
      } catch (e) { erro.textContent = traduzErro(e); return; }
    }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Salvando...';
    try {
      const resp = await gravarComFallback(
        d => perfil
          ? sb.from('perfis').update(d).eq('id', usuario.id)
          : sb.from('perfis').insert(Object.assign({ id: usuario.id }, d)),
        dados, COLUNAS_PERFIL_NOVAS);
      if (resp.error) throw resp.error;
      await carregarPerfilEFavoritos();
      atualizarMenu();
      toast('Cadastro completo. Obrigado, ' + dados.nome.split(' ')[0] + '!');
      const destino = voltarPara && !voltarPara.startsWith('#/completar') &&
        !voltarPara.startsWith('#/conta') ? voltarPara : '#/conta';
      voltarPara = null;
      location.hash = destino;
      render();
    } catch (erroSalvar) {
      erro.textContent = traduzErro(erroSalvar);
      btn.disabled = false; btn.textContent = 'Salvar e continuar';
    }
  });
}

/* Tela de Login com abas: "Já tenho conta" (entrar) e
   "Primeiro acesso" (criar conta com cadastro completo). */
function telaLogin(abaInicial) {
  if (usuario) { location.hash = '#/conta'; return; }
  const aba = abaInicial === 'primeiro' ? 'primeiro' : 'entrar';
  app.innerHTML =
    '<div class="form-caixa form-caixa-larga"><h1>Login</h1>' +
    '<p class="nota">Navegue, simule o orçamento e filtre os carros sem conta. ' +
    'O login só é pedido para favoritar ou falar com o vendedor.</p>' +
    '<div class="abas" role="tablist" aria-label="Acesso à conta">' +
    '<button type="button" class="aba' + (aba === 'entrar' ? ' ativa' : '') +
    '" role="tab" aria-selected="' + (aba === 'entrar') + '" data-aba-login="entrar">Já tenho conta</button>' +
    '<button type="button" class="aba' + (aba === 'primeiro' ? ' ativa' : '') +
    '" role="tab" aria-selected="' + (aba === 'primeiro') + '" data-aba-login="primeiro">Primeiro acesso</button></div>' +
    '<section id="painel-entrar"' + (aba === 'entrar' ? '' : ' hidden') + '>' +
    '<form id="form-login">' +
    '<div class="campo"><label for="login-email">E-mail</label>' +
    '<input type="email" id="login-email" autocomplete="email" required></div>' +
    campoSenha('login-senha', 'Senha', 'current-password') +
    '<p class="erro" id="login-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Entrar</button></form>' +
    htmlBotaoGoogle() +
    '<p class="nota" style="text-align:center"><a href="#/recuperar">Esqueci minha senha</a></p></section>' +
    '<section id="painel-primeiro"' + (aba === 'primeiro' ? '' : ' hidden') + '>' +
    '<form id="form-cadastro" novalidate>' +
    htmlCamposCadastro('cad', {}, {}) +
    '<fieldset class="cadastro-secao"><legend>Senha de acesso</legend><div class="form-grade cadastro-grade">' +
    campoSenha('cad-senha', 'Senha', 'new-password', 'minlength="8"') +
    campoSenha('cad-senha2', 'Confirmar senha', 'new-password') +
    '</div></fieldset>' +
    '<div class="campo"><label class="check"><input type="checkbox" id="cad-consentimento" required>' +
    '<span>Li e aceito os <a href="#/termos" target="_blank" rel="noopener">Termos de uso</a> e autorizo o tratamento dos meus dados para criar e manter minha conta, conforme a ' +
    '<a href="#/privacidade" target="_blank" rel="noopener">Política de privacidade</a> e a LGPD.</span></label></div>' +
    '<p class="erro" id="cad-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Criar minha conta</button></form>' +
    htmlBotaoGoogle('cad') +
    '</section></div>';
  app.querySelectorAll('[data-aba-login]').forEach(b => b.addEventListener('click', () => {
    const destino = b.dataset.abaLogin;
    app.querySelectorAll('[data-aba-login]').forEach(x => {
      x.classList.toggle('ativa', x === b);
      x.setAttribute('aria-selected', String(x === b));
    });
    $('#painel-entrar').hidden = destino !== 'entrar';
    $('#painel-primeiro').hidden = destino !== 'primeiro';
    history.replaceState(null, '', destino === 'primeiro' ? '#/cadastrar' : '#/conta');
  }));
  ligarOlhinhos(app);
  ligarBotaoGoogle();
  ligarBotaoGoogle('cad');
  ligarCamposCadastro('cad');
  $('#form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const erroEl = $('#login-erro'); erroEl.textContent = '';
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Entrando...';
    const { data, error } = await sb.auth.signInWithPassword({
      email: $('#login-email').value.trim().toLowerCase(),
      password: $('#login-senha').value
    });
    btn.disabled = false; btn.textContent = 'Entrar';
    if (error) {
      erroEl.textContent = traduzErro(error);
      if (/email not confirmed/i.test(error.message || '')) {
        erroEl.innerHTML = esc(traduzErro(error)) +
          ' <button class="btn" type="button" id="login-reenviar">Reenviar e-mail de confirmação</button>';
        ligarReenvioConfirmacao($('#login-email').value.trim().toLowerCase(), 'login-reenviar', 'login-erro');
      }
      return;
    }
    usuario = data.user;
    await carregarPerfilEFavoritos();
    atualizarMenu();
    const nome = perfil && perfil.nome ? perfil.nome.split(' ')[0] : '';
    toast(nome ? 'Bem-vindo de volta, ' + nome + '!' : 'Você entrou no BUY CAR.');
    const destino = voltarPara && !voltarPara.startsWith('#/conta') ? voltarPara : '#/';
    voltarPara = null;
    location.hash = destino;
    render();
    await executarAcaoPendente();
  });
  $('#form-cadastro').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#cad-erro'); erro.textContent = '';
    const leitura = lerCamposCadastro('cad', {});
    if (leitura.erro) return erro.textContent = leitura.erro;
    const senha = $('#cad-senha').value;
    if (senha.length < 8) return erro.textContent = 'A senha precisa ter pelo menos 8 caracteres.';
    if (senha !== $('#cad-senha2').value) return erro.textContent = 'As senhas não conferem.';
    if (!$('#cad-consentimento').checked)
      return erro.textContent = 'É preciso autorizar o tratamento dos dados para criar a conta.';
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Criando conta...';
    try {
      /* O CPF completo não é gravado: vão só a máscara e o HMAC do servidor. */
      const dados = leitura.dados;
      const { data, error } = await sb.auth.signUp({
        email: leitura.email,
        password: senha,
        options: {
          data: {
            nome: dados.nome,
            ...(await obterCpfDoServidor(leitura.cpfDigitos, dados.nome, dados.nascimento)),
            nascimento: dados.nascimento,
            consentimento: 'true',
            genero: dados.genero || '',
            telefone: dados.telefone,
            cep: dados.cep,
            logradouro: dados.logradouro,
            numero: dados.numero,
            complemento: dados.complemento || '',
            bairro: dados.bairro,
            cidade: dados.cidade,
            uf: dados.uf,
            mostrar_contato: dados.mostrar_contato ? 'true' : 'false'
          },
          emailRedirectTo: location.origin + location.pathname
        }
      });
      if (error) throw error;
      if (data && data.session && data.user) {
        usuario = data.user;
        await carregarPerfilEFavoritos();
        atualizarMenu();
        toast('Conta criada. Bem-vindo, ' + dados.nome.split(' ')[0] + '!');
        location.hash = '#/conta';
        render();
        await executarAcaoPendente();
      } else if (contaJaExiste(data)) {
        app.innerHTML =
          '<div class="form-caixa"><h1>Este e-mail já tem conta</h1>' +
          '<p>Este e-mail já tem conta no BUY CAR. Faça login ou use Continuar com Google.</p>' +
          '<p><a class="btn btn-primario btn-grande" href="#/conta" style="width:100%;text-align:center">Entrar na minha conta</a></p>' +
          htmlBotaoGoogle('existente') + '</div>';
        ligarBotaoGoogle('existente');
      } else {
        app.innerHTML =
          '<div class="form-caixa"><h1>Confira seu e-mail</h1>' +
          '<p>Enviamos um link de confirmação para <strong>' + esc(leitura.email) + '</strong>.</p>' +
          '<p>Abra o e-mail (confira também o spam) e clique no link para ativar sua conta. Depois, é só entrar.</p>' +
          '<p><a class="btn btn-primario btn-grande" href="#/conta" style="width:100%;text-align:center">Ir para o login</a></p>' +
          htmlBotaoReenvio('cad-reenviar', 'cad-reenvio-aviso') + '</div>';
        ligarReenvioConfirmacao(leitura.email, 'cad-reenviar', 'cad-reenvio-aviso');
      }
    } catch (erroCadastro) {
      erro.textContent = traduzErro(erroCadastro);
      btn.disabled = false; btn.textContent = 'Criar minha conta';
    }
  });
}
function telaCadastrar() { telaLogin('primeiro'); }

function telaRecuperar() {
  app.innerHTML =
    '<div class="form-caixa"><h1>Recuperar senha</h1>' +
    '<p class="nota">Informe o e-mail da sua conta e enviamos um link para você criar uma nova senha.</p>' +
    '<form id="form-recuperar">' +
    '<div class="campo"><label for="rec-email">E-mail</label>' +
    '<input type="email" id="rec-email" autocomplete="email" required></div>' +
    '<p class="erro" id="rec-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Enviar link de recuperação</button></form>' +
    '<p class="nota" style="text-align:center">Lembrou a senha? <a href="#/conta">Entrar</a></p></div>';
  $('#form-recuperar').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#rec-erro'); erro.textContent = '';
    const email = $('#rec-email').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { erro.textContent = 'E-mail inválido.'; return; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Enviando...';
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin + location.pathname
    });
    btn.disabled = false; btn.textContent = 'Enviar link de recuperação';
    if (error) { erro.textContent = traduzErro(error); return; }
    app.innerHTML =
      '<div class="form-caixa"><h1>Confira seu e-mail</h1>' +
      '<p>Se houver uma conta com <strong>' + esc(email) + '</strong>, enviamos um link para criar uma nova senha.</p>' +
      '<p>Confira também a caixa de spam. O link tem validade limitada.</p>' +
      '<p><a class="btn btn-primario btn-grande" href="#/conta" style="width:100%;text-align:center">Voltar para o login</a></p></div>';
  });
}

function telaNovaSenha() {
  app.innerHTML =
    '<div class="form-caixa"><h1>Criar nova senha</h1>' +
    '<p class="nota">Escolha uma nova senha para a sua conta BUY CAR.</p>' +
    '<form id="form-nova-senha" novalidate>' +
    campoSenha('nova-senha', 'Nova senha', 'new-password', 'minlength="8"') +
    campoSenha('nova-senha2', 'Confirmar nova senha', 'new-password') +
    '<p class="erro" id="nova-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit" style="width:100%">Salvar nova senha</button></form></div>';
  ligarOlhinhos(app);
  $('#form-nova-senha').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#nova-erro'); erro.textContent = '';
    const senha = $('#nova-senha').value;
    if (senha.length < 8) { erro.textContent = 'A senha precisa ter pelo menos 8 caracteres.'; return; }
    if (senha !== $('#nova-senha2').value) { erro.textContent = 'As senhas não conferem.'; return; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Salvando...';
    const { error } = await sb.auth.updateUser({ password: senha });
    btn.disabled = false; btn.textContent = 'Salvar nova senha';
    if (error) { erro.textContent = traduzErro(error); return; }
    recuperandoSenha = false;
    toast('Senha alterada. Você já está na sua conta.');
    location.hash = '#/conta';
    render();
  });
}

async function sair() {
  if (!sb) return;
  const { error } = await sb.auth.signOut();
  if (error) { toast(traduzErro(error)); return; }
  /* Limpa todo o estado do usuário em memória (perfil, favoritos,
     orçamento aplicado e retornos pendentes). Os recentes não ficam
     guardados em memória: são buscados na conta a cada abertura. */
  usuario = null; perfil = null; favoritosSet = new Set();
  orcamento = null; orcamentoAplicado = null; voltarPara = null; recuperandoSenha = false;
  store.set('acao-pendente', null);
  atualizarMenu();
  location.hash = '#/';
  render();
  toast('Você saiu da sua conta.');
}


/* ---------- reautenticação (ações destrutivas) ----------
   Conta com senha confirma a senha; conta Google (sem senha do site)
   digita o próprio e-mail. O servidor confere de novo na Edge Function. */
const contaTemSenha = () => Boolean(usuario && Array.isArray(usuario.identities) &&
  usuario.identities.some(i => i && i.provider === 'email'));
function htmlCampoReautenticacao(prefixo) {
  return contaTemSenha()
    ? '<div class="campo"><label for="' + prefixo + '-senha">Confirme sua senha</label>' +
      '<input type="password" id="' + prefixo + '-senha" autocomplete="current-password"></div>'
    : '<div class="campo"><label for="' + prefixo + '-email">Digite o e-mail da sua conta para confirmar</label>' +
      '<input type="email" id="' + prefixo + '-email" autocomplete="email" placeholder="' +
      esc(usuario && usuario.email ? usuario.email : '') + '"></div>';
}
function lerReautenticacao(prefixo) {
  if (contaTemSenha()) {
    const el = document.getElementById(prefixo + '-senha');
    const senha = el ? el.value : '';
    return senha ? { confirmacao_senha: senha } : null;
  }
  const el = document.getElementById(prefixo + '-email');
  const email = el ? el.value.trim().toLowerCase() : '';
  return email && usuario && email === String(usuario.email || '').toLowerCase()
    ? { confirmacao_email: email } : null;
}
const erroReautenticacao = () => contaTemSenha()
  ? 'Confirme sua senha para continuar.'
  : 'Digite o e-mail da sua conta para confirmar.';

/* ---------- minha conta ---------- */
function telaConta() {
  if (!usuario) return telaLogin();
  const nome = (perfil && perfil.nome) || usuario.email;
  const emailConfirmado = Boolean(usuario.email_confirmed_at);
  const favs = veiculos.filter(c => favoritosSet.has(c.id));
  const jaTemCpf = Boolean(perfil && perfil.cpf_mascarado);
  app.innerHTML =
    '<h1>Minha conta</h1>' +
    '<p class="sub">Confirme seus dados para manter sua conta segura.</p>' +
    '<section class="painel-card conta-resumo"><h2>' + esc(nome) + '</h2>' +
    '<p class="meta">' + esc(usuario.email) + '</p>' +
    '<p>E-mail <span class="selo' + (emailConfirmado ? ' selo-ok' : '') + '">' +
    (emailConfirmado ? 'E-mail confirmado' : 'Confirmação pendente') + '</span>' +
    (ehAdmin() ? ' <span class="selo">Administrador</span>' : '') + '</p>' +
    (emailConfirmado ? '' : '<p class="nota">Confira sua caixa de entrada e clique no link de confirmação que enviamos.</p>') +
    (cadastroCompleto() ? ''
      : '<p class="aviso-cadastro">⚠ Complete seu cadastro para favoritar e falar com vendedores. ' +
        'Faltam CPF, nascimento e consentimento.</p>' +
        '<p><a class="btn btn-primario" href="#/completar-cadastro">Complete seu cadastro</a></p>') +
    '<div class="acoes">' +
    (ehAdmin()
      ? '<a class="btn btn-primario" href="#/admin">Administração</a>'
      : '<a class="btn btn-primario" href="#/buscar">Encontrar meu carro</a>') +
    (ehAdmin() ? '<a class="btn" href="#/meus-carros">Meus carros</a>' : '') +
    '<button class="btn btn-fantasma" type="button" id="btn-sair">Sair</button></div></section>' +
    '<div class="abas" role="tablist" aria-label="Minha conta">' +
    '<button type="button" class="aba ativa" role="tab" aria-selected="true" data-aba-conta="editar">Editar dados</button>' +
    '<button type="button" class="aba" role="tab" aria-selected="false" data-aba-conta="personalizacao">Personalização e dados</button></div>' +
    '<section id="painel-editar" class="painel-card">' +
    '<form id="form-perfil" novalidate>' +
    htmlCamposCadastro('perfil', perfil || {}, {
      emailFixo: usuario.email,
      cpfMascarado: jaTemCpf ? perfil.cpf_mascarado : null
    }) +
    '<p class="erro" id="perfil-erro" role="alert"></p>' +
    '<button class="btn btn-primario btn-grande" type="submit">Salvar dados</button></form></section>' +
    '<section id="painel-personalizacao" class="painel-card" hidden>' +
    '<h2>Personalização e dados</h2>' +
    '<form id="form-personalizacao">' +
    '<div class="campo"><label for="perfil-instagram">Instagram (opcional)</label>' +
    '<input type="text" id="perfil-instagram" placeholder="@seuusuario" value="' +
    esc(perfil && perfil.instagram ? '@' + String(perfil.instagram).replace(/^@/, '') : '') + '"></div>' +
    '<div class="campo"><label class="check"><input type="checkbox" id="personalizacao-mostrar-contato"' +
    (perfil && perfil.mostrar_contato ? ' checked' : '') +
    '><span>Mostrar meu contato em todos os anúncios</span></label></div>' +
    '<p class="erro" id="personalizacao-erro" role="alert"></p>' +
    '<button class="btn btn-primario" type="submit">Salvar personalização</button></form>' +
    '<div class="acoes"><button class="btn" type="button" id="btn-instagram-painel">Conectar Instagram</button></div>' +
    '<p class="nota">Seus dados pessoais ficam protegidos: o CPF completo nunca é gravado, ' +
    'só a versão mascarada. Veja a <a href="#/privacidade">Política de privacidade</a>.</p></section>' +
    '<div class="painel-grid">' +
    (ehAdmin() ? '' :
    '<section class="painel-card"><h2>Favoritos</h2>' +
    (favs.length
      ? favs.map(c => '<p><a href="#/carro/' + c.id + '">' + esc(nomeCarro(c)) + '</a> — ' + brl(c.preco) + '</p>').join('')
      : '<p class="nota">Nenhum favorito ainda.</p>') +
    '<p><a class="btn" href="#/favoritos">Ver favoritos</a></p></section>' +
    '<section class="painel-card"><h2>Vistos recentemente</h2><div id="conta-recentes"><p class="nota">Carregando...</p></div></section>') +
    '<section class="painel-card" id="conta-interesses-card"><h2>Interesses recebidos</h2><div id="conta-interesses"><p class="nota">Carregando...</p></div></section>' +
    (ehAdmin() ? '' :
    '<section class="painel-card"><h2>Interesses enviados</h2><div id="conta-interesses-enviados"><p class="nota">Carregando...</p></div></section>') +
    '</div>' +
    '<section class="painel-card" style="margin-top:1.2rem"><h2>Excluir minha conta</h2>' +
    '<p class="nota">Ao excluir, seus dados e anúncios serão apagados e o acesso encerrado. Essa ação não pode ser desfeita.</p>' +
    '<button class="btn btn-perigo" type="button" id="btn-excluir-conta">Excluir minha conta</button></section>';
  $('#btn-sair').addEventListener('click', sair);
  app.querySelectorAll('[data-aba-conta]').forEach(b => b.addEventListener('click', () => {
    app.querySelectorAll('[data-aba-conta]').forEach(x => {
      x.classList.toggle('ativa', x === b);
      x.setAttribute('aria-selected', String(x === b));
    });
    $('#painel-editar').hidden = b.dataset.abaConta !== 'editar';
    $('#painel-personalizacao').hidden = b.dataset.abaConta !== 'personalizacao';
  }));
  $('#btn-instagram-painel').addEventListener('click', () => {
    modal('Instagram', '<p>A conexão com o Instagram está em breve, pelo mecanismo oficial da Meta. ' +
      'Por enquanto, você pode informar seu @ no perfil para os compradores te encontrarem.</p>');
  });
  ligarCamposCadastro('perfil');
  $('#form-perfil').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#perfil-erro'); erro.textContent = '';
    const leitura = lerCamposCadastro('perfil', {
      emailFixo: usuario.email,
      cpfMascarado: jaTemCpf ? perfil.cpf_mascarado : null
    });
    if (leitura.erro) { erro.textContent = leitura.erro; return; }
    const dados = Object.assign({}, leitura.dados);
    if (!jaTemCpf && leitura.cpfDigitos) {
      try {
        Object.assign(dados, await obterCpfDoServidor(leitura.cpfDigitos, dados.nome, dados.nascimento));
      } catch (e) { erro.textContent = traduzErro(e); return; }
      if (!dados.consentimento_lgpd_em && !(perfil && perfil.consentimento_lgpd_em))
        dados.consentimento_lgpd_em = new Date().toISOString();
    }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Salvando...';
    const resp = await gravarComFallback(
      d => sb.from('perfis').upsert(Object.assign({ id: usuario.id }, d)), dados, COLUNAS_PERFIL_NOVAS);
    btn.disabled = false; btn.textContent = 'Salvar dados';
    if (resp.error) { erro.textContent = traduzErro(resp.error); return; }
    await carregarPerfilEFavoritos();
    toast('Dados atualizados.');
    render();
  });
  $('#form-personalizacao').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#personalizacao-erro'); erro.textContent = '';
    const instagram = $('#perfil-instagram').value.trim().replace(/^@/, '') || null;
    if (instagram && !/^[A-Za-z0-9._]{1,30}$/.test(instagram)) {
      erro.textContent = 'Instagram inválido. Use só letras, números, ponto e sublinhado.';
      return;
    }
    const dados = { instagram, mostrar_contato: $('#personalizacao-mostrar-contato').checked };
    const resp = await gravarComFallback(
      d => sb.from('perfis').upsert(Object.assign({ id: usuario.id }, d)), dados, ['mostrar_contato']);
    if (resp.error) { erro.textContent = traduzErro(resp.error); return; }
    if (perfil) Object.assign(perfil, dados);
    toast('Personalização salva.');
  });
  $('#btn-excluir-conta').addEventListener('click', () => {
    modalConfirmar('Excluir minha conta',
      '<p>Seus dados e anúncios serão apagados e o acesso encerrado. Essa ação <strong>não pode ser desfeita</strong>.</p>' +
      '<div class="campo"><label for="excluir-confirmacao">Digite EXCLUIR para confirmar</label>' +
      '<input type="text" id="excluir-confirmacao" autocomplete="off"></div>' +
      htmlCampoReautenticacao('excluir-reauth') +
      '<p class="erro" id="excluir-erro" role="alert"></p>',
      'Excluir definitivamente',
      async () => {
        if ($('#excluir-confirmacao').value.trim() !== 'EXCLUIR') {
          $('#excluir-erro').textContent = 'Digite EXCLUIR para confirmar.';
          return false;
        }
        if (ehAdmin()) {
          $('#excluir-erro').textContent = 'Conta de administrador não é excluída por aqui, para não deixar o BUY CAR sem administração. Fale com a equipe.';
          return false;
        }
        const confirmacao = lerReautenticacao('excluir-reauth');
        if (!confirmacao) {
          $('#excluir-erro').textContent = erroReautenticacao();
          return false;
        }
        try {
          const { data, error } = await sb.functions.invoke('excluir-minha-conta',
            { body: confirmacao });
          if (error) throw error;
          if (data && data.erro) throw new Error(data.erro);
        } catch (e) {
          $('#excluir-erro').textContent = 'Não conseguimos excluir agora. ' + traduzErro(e) +
            ' Se o problema continuar, fale com a equipe pelo WhatsApp.';
          return false;
        }
        await sb.auth.signOut();
        usuario = null; perfil = null; favoritosSet = new Set();
        atualizarMenu();
        toast('Sua conta e seus dados foram apagados.');
        location.hash = '#/';
        await carregarDados();
        render();
        return true;
      });
  });
  carregarRecentesEInteresses();
  carregarInteressesEnviados();
}
async function carregarRecentesEInteresses() {
  const elRecentes = $('#conta-recentes');
  const elInteresses = $('#conta-interesses');
  if (!usuario) return;
  if (elRecentes) try {
    const { data: recentes } = await sb.from('recentes').select('veiculo_id,visto_em')
      .eq('usuario_id', usuario.id).order('visto_em', { ascending: false }).limit(6);
    const ids = (recentes || []).map(r => r.veiculo_id);
    let lista = ids.map(id => veiculos.find(c => String(c.id) === String(id))).filter(Boolean);
    if (ids.length && lista.length < ids.length) {
      const { data } = await sb.from('veiculos').select('*').in('id', ids);
      const porId = new Map((data || []).map(c => [String(c.id), c]));
      lista = ids.map(id => porId.get(String(id))).filter(Boolean);
    }
    if ($('#conta-recentes')) {
      $('#conta-recentes').innerHTML = lista.length
        ? lista.map(c => '<p><a href="#/carro/' + c.id + '">' + esc(nomeCarro(c)) + '</a> — ' + brl(c.preco) + '</p>').join('')
        : '<p class="nota">Nenhum carro visto ainda.</p>';
    }
  } catch (e) {
    if ($('#conta-recentes')) $('#conta-recentes').innerHTML = '<p class="nota">Não conseguimos carregar agora.</p>';
  }
  try {
    const { data: meus } = await sb.from('veiculos').select('id,marca,modelo')
      .eq('vendedor_id', usuario.id);
    const meusIds = (meus || []).map(v => v.id);
    if (!meusIds.length) {
      const card = $('#conta-interesses-card');
      if (card && !ehAdmin()) card.hidden = true;
      else if ($('#conta-interesses'))
        $('#conta-interesses').innerHTML = '<p class="nota">Nenhum interesse recebido ainda.</p>';
      return;
    }
    const { data: interesses, error } = await sb.from('interesses').select('*')
      .in('veiculo_id', meusIds).order('criado_em', { ascending: false }).limit(20);
    if (error) throw error;
    const nomePorId = new Map((meus || []).map(v => [String(v.id), nomeCarro(v)]));
    if ($('#conta-interesses')) {
      $('#conta-interesses').innerHTML = (interesses && interesses.length)
        ? interesses.map(i =>
            '<div class="interesse-item"><p><strong>' + esc(i.nome) + '</strong> · ' +
            esc(nomePorId.get(String(i.veiculo_id)) || 'Seu carro') +
            (i.criado_em ? ' · ' + dataFmt(i.criado_em) : '') + '</p>' +
            '<p class="meta">Contato: ' + esc(i.contato) +
            (i.consentimento_contato ? ' · autorizou contato do vendedor' : '') + '</p>' +
            (i.mensagem ? '<p>' + esc(i.mensagem) + '</p>' : '') + '</div>').join('')
        : '<p class="nota">Nenhum interesse recebido ainda.</p>';
    }
  } catch (e) {
    if ($('#conta-interesses')) $('#conta-interesses').innerHTML = '<p class="nota">Não conseguimos carregar agora.</p>';
  }
}

async function carregarInteressesEnviados() {
  const el = $('#conta-interesses-enviados');
  if (!el || !usuario) return;
  try {
    const { data, error } = await sb.from('interesses').select('*')
      .eq('comprador_id', usuario.id).order('criado_em', { ascending: false }).limit(20);
    if (error) throw error;
    if (!$('#conta-interesses-enviados')) return;
    $('#conta-interesses-enviados').innerHTML = (data && data.length)
      ? data.map(i => {
          const carro = veiculos.find(c => String(c.id) === String(i.veiculo_id));
          return '<div class="interesse-item"><p><strong>' +
            esc(carro ? nomeCarro(carro) : 'Carro') + '</strong>' +
            (i.criado_em ? ' · ' + dataFmt(i.criado_em) : '') + '</p>' +
            '<button class="btn btn-perigo" type="button" data-revogar-interesse="' + esc(i.id) +
            '">Revogar e apagar</button></div>';
        }).join('')
      : '<p class="nota">Nenhum interesse enviado ainda.</p>';
    document.querySelectorAll('[data-revogar-interesse]').forEach(b =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        const { data: apagados, error } = await sb.from('interesses')
          .delete().eq('id', b.dataset.revogarInteresse).select('id');
        if (error || !apagados || !apagados.length) {
          toast('Não conseguimos apagar agora. Tente de novo.');
          b.disabled = false;
          return;
        }
        toast('Interesse apagado e consentimento revogado.');
        carregarInteressesEnviados();
      }));
  } catch (e) {
    if ($('#conta-interesses-enviados'))
      $('#conta-interesses-enviados').innerHTML = '<p class="nota">Não conseguimos carregar agora.</p>';
  }
}

/* ---------- painel de carros ---------- */
const ROTULO_STATUS = { ativo: 'Ativo', pausado: 'Pausado', vendido: 'Vendido' };
function itemMeuCarro(c) {
  const foto = fotosCarro(c)[0];
  return '<article class="item-carro">' +
    (foto ? '<img src="' + esc(foto) + '" alt="' + esc(nomeCarro(c)) + '" loading="lazy">'
          : '<div class="sem-foto" aria-hidden="true">BUY CAR</div>') +
    '<div class="item-carro-corpo">' +
    '<span class="selo badge-status status-' + esc(c.status) + '">' + esc(ROTULO_STATUS[c.status] || c.status) + '</span>' +
    (c.destaque ? ' <span class="selo">Destaque</span>' : '') +
    '<h3>' + esc(nomeCarro(c)) + '</h3>' +
    '<p class="meta">' + esc(c.ano) + ' · ' + kmFmt(c.km) + (cidadeUf(c) ? ' · ' + esc(cidadeUf(c)) : '') + '</p>' +
    '<p class="preco">' + brl(c.preco) + '</p>' +
    '<div class="acoes">' +
    '<a class="btn" href="#/editar/' + c.id + '">Editar</a>' +
    (c.status === 'ativo'
      ? '<button class="btn" type="button" data-acao="pausar" data-id="' + c.id + '">Pausar</button>' +
        '<button class="btn" type="button" data-acao="vendido" data-id="' + c.id + '">Marcar vendido</button>'
      : '<button class="btn" type="button" data-acao="reativar" data-id="' + c.id + '">Reativar</button>') +
    '<button class="btn btn-perigo" type="button" data-acao="excluir" data-id="' + c.id + '">Excluir</button>' +
    '</div></div></article>';
}
function ligarAcoesMeusCarros(raiz, recarregar) {
  raiz.querySelectorAll('[data-acao]').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.id, acao = b.dataset.acao;
    if (acao === 'excluir') {
      modalConfirmar('Excluir anúncio',
        '<p>Tem certeza? O anúncio será apagado definitivamente e sairá da vitrine.</p>',
        'Excluir anúncio',
        async () => {
          const { data: apagados, error } = await sb.from('veiculos').delete().eq('id', id).select('id');
          if (error || !apagados || !apagados.length) {
            toast(error ? traduzErro(error) : 'Você não tem permissão para excluir este anúncio.');
            return false;
          }
          toast('Anúncio excluído.');
          await carregarDados();
          recarregar();
          return true;
        });
      return;
    }
    const novoStatus = acao === 'pausar' ? 'pausado' : acao === 'vendido' ? 'vendido' : 'ativo';
    b.disabled = true;
    const { data: alterados, error } = await sb.from('veiculos')
      .update({ status: novoStatus, atualizado_em: new Date().toISOString() }).eq('id', id).select('id');
    if (error || !alterados || !alterados.length) {
      toast(error ? traduzErro(error) : 'Você não tem permissão para alterar este anúncio.');
      b.disabled = false;
      return;
    }
    toast(novoStatus === 'ativo' ? 'Anúncio reativado.' :
          novoStatus === 'pausado' ? 'Anúncio pausado.' : 'Carro marcado como vendido. Parabéns!');
    await carregarDados();
    recarregar();
  }));
}
async function telaMeusCarros() {
  if (!usuario) { exigirLogin('Entre na sua conta para ver os carros.'); return; }
  if (!ehAdmin()) {
    toast('O cadastro de carros é feito pela equipe BUY CAR.');
    location.hash = '#/';
    return;
  }
  app.innerHTML = '<h1>Meus carros</h1>' + htmlCarregando('Carregando anúncios...');
  try {
    const { data: todos, error } = await sb.from('veiculos').select('*')
      .order('criado_em', { ascending: false });
    if (error) throw error;
    app.innerHTML =
      '<h1>Meus carros</h1>' +
      '<p class="sub">Todos os anúncios da plataforma, incluindo a vitrine inicial.</p>' +
      '<p><a class="btn btn-primario btn-grande" href="#/anunciar">Adicionar carro</a> ' +
      '<a class="btn btn-grande" href="#/admin?aba=carros">Administração</a></p>' +
      (todos && todos.length
        ? '<div class="lista-meus">' + todos.map(itemMeuCarro).join('') + '</div>'
        : '<div class="estado"><h2>Nenhum carro cadastrado ainda</h2>' +
          '<p>Adicione o primeiro carro para ele aparecer na vitrine.</p></div>');
    ligarAcoesMeusCarros(app, telaMeusCarros);
  } catch (e) {
    app.innerHTML = '<h1>Meus carros</h1>' + htmlErroCarga();
    const b = $('#btn-tentar-de-novo');
    if (b) b.addEventListener('click', telaMeusCarros);
  }
}

/* ---------- administração (somente administradores) ---------- */
const adminEstado = {
  aba: 'resumo', busca: '', pagina: 1, porPagina: 20,
  usuarios: [], totalUsuarios: 0, carros: null, buscaCarro: ''
};

/* Chama a Edge Function "admin" (o JWT da sessão vai automático) e
   devolve os dados ou lança Error com mensagem em PT-BR. O erro pode
   vir no campo error do invoke (com o corpo JSON em error.context)
   e/ou no campo erro dos dados. */
async function chamarAdmin(body) {
  if (!sb) throw new Error('Serviço indisponível no momento. Tente novamente em instantes.');
  let resp;
  try {
    resp = await sb.functions.invoke('admin', { body });
  } catch (e) {
    throw new Error(traduzErro(e));
  }
  const data = resp && resp.data;
  const error = resp && resp.error;
  if (error) {
    let mensagem = data && data.erro;
    if (!mensagem && error.context && typeof error.context.json === 'function') {
      try {
        const corpo = await error.context.json();
        mensagem = corpo && (corpo.erro || corpo.error || corpo.message);
      } catch (e) { /* corpo do erro não é JSON: usa a tradução abaixo */ }
    }
    throw new Error(mensagem || traduzErro(error));
  }
  if (data && data.erro) throw new Error(data.erro);
  return data || {};
}

function telaAdminAcessoRestrito() {
  app.innerHTML =
    '<div class="estado admin-restrito"><span class="selo">Administração</span>' +
    '<h1>Acesso restrito</h1>' +
    '<p>Esta área é exclusiva para administradores do BUY CAR. ' +
    'Se você acredita que deveria ter acesso, fale com a equipe responsável pela plataforma.</p>' +
    '<div class="acoes" style="justify-content:center">' +
    '<a class="btn btn-primario" href="#/">Voltar ao início</a>' +
    '<a class="btn" href="#/conta">Minha conta</a></div></div>';
}

async function telaAdmin(params) {
  if (!usuario) { exigirLogin('Entre na sua conta para acessar a administração.'); return; }
  /* O perfil pode ainda estar carregando na primeira renderização:
     recarrega antes de negar, para não barrar o admin recém-logado. */
  if (!perfil) {
    app.innerHTML = '<h1>Administração</h1>' + htmlCarregando('Carregando sua conta...');
    await carregarPerfilEFavoritos();
    atualizarMenu();
    if (!location.hash.startsWith('#/admin')) return;
    if (!usuario) { exigirLogin('Entre na sua conta para acessar a administração.'); return; }
  }
  if (!perfil || !perfil.is_admin) { telaAdminAcessoRestrito(); return; }
  adminEstado.aba = ['resumo', 'usuarios', 'carros', 'interesses'].includes(params && params.get('aba'))
    ? params.get('aba') : 'resumo';
  adminEstado.busca = '';
  adminEstado.pagina = 1;
  adminEstado.carros = null;
  adminEstado.buscaCarro = '';
  app.innerHTML =
    '<h1>Administração</h1>' +
    '<p class="sub">Gerencie pessoas com acesso, anúncios e acompanhe os números do BUY CAR.</p>' +
    '<div class="admin-abas" role="tablist" aria-label="Seções da administração">' +
    '<button class="btn admin-aba ativa" type="button" role="tab" aria-selected="true" data-admin-aba="resumo">Resumo</button>' +
    '<button class="btn admin-aba" type="button" role="tab" aria-selected="false" data-admin-aba="usuarios">Usuários</button>' +
    '<button class="btn admin-aba" type="button" role="tab" aria-selected="false" data-admin-aba="carros">Carros</button>' +
    '<button class="btn admin-aba" type="button" role="tab" aria-selected="false" data-admin-aba="interesses">Interesses</button>' +
    '</div>' +
    '<section class="admin-secao" id="admin-secao-resumo" aria-label="Resumo">' +
    '<div id="admin-resumo-conteudo">' + htmlCarregando('Carregando o resumo...') + '</div></section>' +
    '<section class="admin-secao" id="admin-secao-usuarios" aria-label="Usuários" hidden>' +
    '<form class="admin-busca" id="admin-busca-usuarios">' +
    '<div class="campo"><label for="admin-busca-texto">Buscar por nome ou e-mail</label>' +
    '<input type="text" id="admin-busca-texto" placeholder="Ex.: Maria ou maria@email.com" autocomplete="off"></div>' +
    '<button class="btn btn-primario" type="submit">Buscar</button></form>' +
    '<div id="admin-usuarios-lista">' + htmlCarregando('Carregando usuários...') + '</div>' +
    '<div class="admin-paginacao" id="admin-usuarios-paginacao"></div></section>' +
    '<section class="admin-secao" id="admin-secao-carros" aria-label="Carros" hidden>' +
    '<div class="admin-carros-topo">' +
    '<div class="campo"><label for="admin-busca-carro">Buscar por marca ou modelo</label>' +
    '<input type="text" id="admin-busca-carro" placeholder="Ex.: Fiat Argo" autocomplete="off"></div>' +
    '<a class="btn btn-primario" href="#/anunciar">Adicionar carro</a></div>' +
    '<div id="admin-carros-lista">' + htmlCarregando('Carregando todos os anúncios...') + '</div></section>' +
    '<section class="admin-secao" id="admin-secao-interesses" aria-label="Interesses" hidden>' +
    '<p class="sub">Interesses de compradores em todos os carros, incluindo a vitrine da equipe.</p>' +
    '<div id="admin-interesses-lista">' + htmlCarregando('Carregando interesses...') + '</div></section>';
  const mostrarAba = aba => {
    adminEstado.aba = aba;
    app.querySelectorAll('[data-admin-aba]').forEach(b => {
      const ativa = b.dataset.adminAba === aba;
      b.classList.toggle('ativa', ativa);
      b.setAttribute('aria-selected', String(ativa));
    });
    ['resumo', 'usuarios', 'carros', 'interesses'].forEach(nome => {
      const secao = $('#admin-secao-' + nome);
      if (secao) secao.hidden = nome !== aba;
    });
    if (aba === 'carros' && adminEstado.carros === null) carregarCarrosAdmin();
    if (aba === 'interesses') carregarInteressesAdmin();
  };
  app.querySelectorAll('[data-admin-aba]').forEach(b =>
    b.addEventListener('click', () => mostrarAba(b.dataset.adminAba)));
  $('#admin-busca-usuarios').addEventListener('submit', e => {
    e.preventDefault();
    adminEstado.busca = $('#admin-busca-texto').value.trim();
    adminEstado.pagina = 1;
    carregarUsuariosAdmin();
  });
  $('#admin-busca-carro').addEventListener('input', e => {
    adminEstado.buscaCarro = e.target.value;
    if (adminEstado.carros) desenharCarrosAdmin();
  });
  if (adminEstado.aba !== 'resumo') mostrarAba(adminEstado.aba);
  carregarResumoAdmin();
  carregarUsuariosAdmin();
}

async function carregarResumoAdmin() {
  const el = $('#admin-resumo-conteudo');
  if (!el) return;
  el.innerHTML = htmlCarregando('Carregando o resumo...');
  try {
    const r = await chamarAdmin({ acao: 'resumo' });
    const atual = $('#admin-resumo-conteudo');
    if (!atual) return;
    const carros = r.carros || {};
    const numero = v => Number(v || 0).toLocaleString('pt-BR');
    const cartoes = [
      [r.total_usuarios, 'Pessoas com acesso criado'],
      [r.total_admins, 'Administradores'],
      [carros.ativo, 'Carros ativos'],
      [carros.pausado, 'Carros pausados'],
      [carros.vendido, 'Carros vendidos'],
      [r.total_interesses, 'Interesses recebidos']
    ];
    const recentes = Array.isArray(r.recentes) ? r.recentes : [];
    atual.innerHTML =
      '<div class="admin-resumo-grade">' +
      cartoes.map(c =>
        '<div class="admin-cartao"><p class="admin-cartao-numero">' + numero(c[0]) + '</p>' +
        '<p class="admin-cartao-rotulo">' + esc(c[1]) + '</p></div>').join('') +
      '</div>' +
      '<section class="secao"><h2>Cadastros recentes</h2>' +
      (recentes.length
        ? '<ul class="admin-recentes">' + recentes.map(u =>
            '<li><div><strong>' + esc(u.nome || 'Sem nome') + '</strong><br>' +
            '<span class="admin-recente-email">' + esc(u.email || '—') + '</span></div>' +
            '<span class="admin-recente-data">' + esc(dataFmt(u.criado_em) || '—') + '</span></li>').join('') + '</ul>'
        : '<p class="nota">Nenhum cadastro recente.</p>') +
      '</section>';
  } catch (e) {
    const atual = $('#admin-resumo-conteudo');
    if (!atual) return;
    atual.innerHTML =
      '<div class="estado" role="alert"><h2>Não conseguimos carregar o resumo</h2>' +
      '<p>' + esc(e.message || traduzErro(e)) + '</p>' +
      '<button class="btn btn-primario" type="button" id="admin-resumo-tentar">Tentar de novo</button></div>';
    const b = $('#admin-resumo-tentar');
    if (b) b.addEventListener('click', carregarResumoAdmin);
  }
}

let tokenUsuariosAdmin = 0;
async function carregarUsuariosAdmin() {
  const meuToken = ++tokenUsuariosAdmin;
  const el = $('#admin-usuarios-lista');
  if (!el) return;
  el.innerHTML = htmlCarregando('Carregando usuários...');
  const pag = $('#admin-usuarios-paginacao');
  if (pag) pag.innerHTML = '';
  try {
    const r = await chamarAdmin({
      acao: 'listar_usuarios',
      busca: adminEstado.busca,
      pagina: adminEstado.pagina,
      por_pagina: adminEstado.porPagina
    });
    if (meuToken !== tokenUsuariosAdmin) return;
    adminEstado.usuarios = Array.isArray(r.usuarios) ? r.usuarios : [];
    adminEstado.totalUsuarios = Number(r.total || 0);
    if (r.pagina) adminEstado.pagina = Number(r.pagina);
    if (r.por_pagina) adminEstado.porPagina = Number(r.por_pagina);
    /* Página esvaziada (ex.: exclusão do último item): volta uma página. */
    if (!adminEstado.usuarios.length && adminEstado.pagina > 1 && adminEstado.totalUsuarios > 0) {
      adminEstado.pagina--;
      return carregarUsuariosAdmin();
    }
    desenharUsuariosAdmin();
  } catch (e) {
    const atual = $('#admin-usuarios-lista');
    if (!atual) return;
    atual.innerHTML =
      '<div class="estado" role="alert"><h2>Não conseguimos carregar os usuários</h2>' +
      '<p>' + esc(e.message || traduzErro(e)) + '</p>' +
      '<button class="btn btn-primario" type="button" id="admin-usuarios-tentar">Tentar de novo</button></div>';
    const b = $('#admin-usuarios-tentar');
    if (b) b.addEventListener('click', carregarUsuariosAdmin);
  }
}

function linhaUsuarioAdmin(u) {
  const souEu = Boolean(usuario && String(u.id) === String(usuario.id));
  const selos =
    (u.is_admin ? '<span class="selo admin-selo-admin">Admin</span>' : '') +
    (u.banido ? '<span class="selo admin-selo-banido">Banido</span>' : '') +
    (souEu ? '<span class="selo selo-ok">Você</span>' : '');
  const acoes = souEu
    ? '<span class="admin-nota-voce">Você — ações sobre a própria conta não ficam disponíveis aqui.</span>'
    : '<div class="admin-acoes-usuario">' +
      '<button class="btn admin-btn-acao" type="button" data-admin-acao="admin" data-usuario-id="' + esc(u.id) + '">' +
      (u.is_admin ? 'Remover admin' : 'Tornar admin') + '</button>' +
      '<button class="btn admin-btn-acao" type="button" data-admin-acao="senha" data-usuario-id="' + esc(u.id) + '">Redefinir senha</button>' +
      '<button class="btn admin-btn-acao' + (u.banido ? '' : ' btn-perigo') + '" type="button" data-admin-acao="' +
      (u.banido ? 'desbanir' : 'banir') + '" data-usuario-id="' + esc(u.id) + '">' +
      (u.banido ? 'Desbanir' : 'Banir') + '</button>' +
      '<button class="btn btn-perigo admin-btn-acao" type="button" data-admin-acao="excluir" data-usuario-id="' + esc(u.id) + '">Excluir</button>' +
      '</div>';
  return '<tr>' +
    '<td data-rotulo="Nome"><div class="admin-usuario-nome"><strong>' + esc(u.nome || 'Sem nome') + '</strong>' + selos + '</div></td>' +
    '<td data-rotulo="E-mail" class="admin-celula-email">' + esc(u.email || '—') + '</td>' +
    '<td data-rotulo="CPF">' + esc(u.cpf_mascarado || '—') + '</td>' +
    '<td data-rotulo="Cadastro">' + esc(dataFmt(u.criado_em) || '—') + '</td>' +
    '<td data-rotulo="Último acesso">' + esc(u.ultimo_login ? (dataFmt(u.ultimo_login) || '—') : 'Nunca') + '</td>' +
    '<td data-rotulo="E-mail confirmado">' +
    (u.email_confirmado ? '<span class="selo selo-ok">Sim</span>' : '<span class="selo">Não</span>') + '</td>' +
    '<td data-rotulo="Ações" class="admin-celula-acoes">' + acoes + '</td></tr>';
}

function desenharUsuariosAdmin() {
  const el = $('#admin-usuarios-lista');
  if (!el) return;
  if (!adminEstado.usuarios.length) {
    el.innerHTML =
      '<div class="estado"><h2>Nenhum usuário encontrado</h2><p>' +
      (adminEstado.busca
        ? 'Nenhum cadastro corresponde à busca. Tente outro nome ou e-mail.'
        : 'Ainda não há pessoas com acesso criado.') +
      '</p></div>';
  } else {
    el.innerHTML =
      '<div class="admin-tabela-wrap"><table class="admin-tabela"><thead><tr>' +
      '<th scope="col">Nome</th><th scope="col">E-mail</th><th scope="col">CPF</th><th scope="col">Cadastro</th><th scope="col">Último acesso</th>' +
      '<th scope="col">E-mail confirmado</th><th scope="col">Ações</th></tr></thead><tbody>' +
      adminEstado.usuarios.map(linhaUsuarioAdmin).join('') +
      '</tbody></table></div>';
  }
  const totalPaginas = Math.max(1, Math.ceil(adminEstado.totalUsuarios / adminEstado.porPagina));
  const pag = $('#admin-usuarios-paginacao');
  if (pag) {
    pag.innerHTML =
      '<button class="btn" type="button" id="admin-pagina-anterior"' +
      (adminEstado.pagina <= 1 ? ' disabled' : '') + '>Anterior</button>' +
      '<span class="admin-paginacao-info">Página ' + adminEstado.pagina + ' de ' + totalPaginas +
      ' · ' + adminEstado.totalUsuarios + (adminEstado.totalUsuarios === 1 ? ' usuário' : ' usuários') + '</span>' +
      '<button class="btn" type="button" id="admin-pagina-proxima"' +
      (adminEstado.pagina >= totalPaginas ? ' disabled' : '') + '>Próxima</button>';
    const anterior = $('#admin-pagina-anterior');
    const proxima = $('#admin-pagina-proxima');
    if (anterior) anterior.addEventListener('click', () => {
      if (adminEstado.pagina > 1) { adminEstado.pagina--; carregarUsuariosAdmin(); }
    });
    if (proxima) proxima.addEventListener('click', () => {
      if (adminEstado.pagina < totalPaginas) { adminEstado.pagina++; carregarUsuariosAdmin(); }
    });
  }
  el.querySelectorAll('[data-admin-acao]').forEach(b =>
    b.addEventListener('click', () => acaoUsuarioAdmin(b)));
}

function recarregarResumoEUsuariosAdmin() {
  return Promise.all([carregarResumoAdmin(), carregarUsuariosAdmin()]);
}

async function acaoUsuarioAdmin(botao) {
  const u = adminEstado.usuarios.find(x => String(x.id) === String(botao.dataset.usuarioId));
  if (!u) return;
  const acao = botao.dataset.adminAcao;
  if (acao === 'senha') { abrirModalSenhaAdmin(u); return; }
  if (acao === 'excluir') { abrirModalExcluirUsuarioAdmin(u); return; }
  if (!botao.dataset.confirmado) {
    const rotulos = {
      admin: u.is_admin ? 'Remover a permissão de administrador de ' : 'Tornar administrador ',
      banir: 'Banir ',
      desbanir: 'Desbanir '
    };
    modalConfirmar('Confirmar ação',
      '<p>' + esc((rotulos[acao] || 'Continuar com ') + (u.nome || u.email) + '?') + '</p>' +
      (acao === 'desbanir' ? '' : htmlCampoReautenticacao('admin-reauth')) +
      '<p class="erro" id="admin-reauth-erro" role="alert"></p>',
      'Confirmar',
      async () => {
        if (acao !== 'desbanir') {
          const confirmacao = lerReautenticacao('admin-reauth');
          if (!confirmacao) {
            $('#admin-reauth-erro').textContent = erroReautenticacao();
            return false;
          }
          botao._confirmacaoAdmin = confirmacao;
        }
        botao.dataset.confirmado = '1';
        await acaoUsuarioAdmin(botao);
        delete botao.dataset.confirmado;
        delete botao._confirmacaoAdmin;
        return true;
      });
    return;
  }
  const botoes = [...document.querySelectorAll('[data-admin-acao]')];
  botoes.forEach(b => { b.disabled = true; });
  try {
    if (acao === 'admin') {
      await chamarAdmin(Object.assign({ acao: 'definir_admin', usuario_id: u.id, admin: !u.is_admin }, botao._confirmacaoAdmin || {}));
      toast(u.is_admin
        ? 'Permissão de administrador removida de ' + (u.nome || u.email) + '.'
        : (u.nome || u.email) + ' agora é administrador.');
    } else if (acao === 'banir' || acao === 'desbanir') {
      await chamarAdmin(Object.assign({ acao, usuario_id: u.id }, botao._confirmacaoAdmin || {}));
      toast(acao === 'banir'
        ? (u.nome || u.email) + ' foi banido e não consegue mais entrar.'
        : (u.nome || u.email) + ' foi desbanido e já pode entrar novamente.');
    }
    await recarregarResumoEUsuariosAdmin();
  } catch (e) {
    toast(e.message || traduzErro(e));
    botoes.forEach(b => { b.disabled = false; });
  }
}

function abrirModalSenhaAdmin(u) {
  modal('Redefinir senha',
    '<p>Como você quer redefinir a senha de <strong>' + esc(u.nome || u.email || 'usuário') + '</strong>' +
    (u.email ? ' (' + esc(u.email) + ')' : '') + '?</p>' +
    '<div class="acoes" style="flex-direction:column;align-items:stretch">' +
    '<button class="btn btn-primario" type="button" id="admin-senha-email">Enviar link por e-mail</button>' +
    '<button class="btn" type="button" id="admin-senha-temporaria">Gerar senha temporária</button></div>' +
    '<p class="nota">O link vai para o e-mail cadastrado e a própria pessoa cria a nova senha. ' +
    'A senha temporária aparece uma única vez aqui, para você repassar.</p>' +
    htmlCampoReautenticacao('admin-senha-reauth') +
    '<p class="erro" id="admin-senha-erro" role="alert"></p>');
  $('#modal-fechar').textContent = 'Cancelar';
  const executar = async modo => {
    const btnEmail = $('#admin-senha-email');
    const btnTemp = $('#admin-senha-temporaria');
    if (btnEmail) btnEmail.disabled = true;
    if (btnTemp) btnTemp.disabled = true;
    const confirmacao = lerReautenticacao('admin-senha-reauth');
    if (!confirmacao) {
      const erro = $('#admin-senha-erro');
      if (erro) erro.textContent = erroReautenticacao();
      if (btnEmail) btnEmail.disabled = false;
      if (btnTemp) btnTemp.disabled = false;
      return;
    }
    try {
      const r = await chamarAdmin(Object.assign(
        { acao: 'redefinir_senha', usuario_id: u.id, modo }, confirmacao));
      if (modo === 'temporaria') {
        if (!r.senha_temporaria)
          throw new Error('A senha temporária não foi retornada. Tente novamente.');
        await recarregarResumoEUsuariosAdmin();
        mostrarSenhaTemporariaAdmin(u, r.senha_temporaria);
      } else {
        fecharModal();
        toast('Link de redefinição enviado para ' + (u.email || 'o e-mail cadastrado') + '.');
        await recarregarResumoEUsuariosAdmin();
      }
    } catch (e) {
      const erro = $('#admin-senha-erro');
      if (erro) erro.textContent = e.message || traduzErro(e);
      if (btnEmail) btnEmail.disabled = false;
      if (btnTemp) btnTemp.disabled = false;
    }
  };
  $('#admin-senha-email').addEventListener('click', () => executar('email'));
  $('#admin-senha-temporaria').addEventListener('click', () => executar('temporaria'));
}

function mostrarSenhaTemporariaAdmin(u, senha) {
  modal('Senha temporária',
    '<p>Senha temporária de <strong>' + esc(u.nome || u.email || 'usuário') + '</strong>:</p>' +
    '<div class="campo"><label for="admin-senha-temporaria-valor">Senha temporária</label>' +
    '<input type="text" id="admin-senha-temporaria-valor" class="admin-senha-temp" readonly value="' + esc(senha) + '"></div>' +
    '<p class="admin-aviso">Repasse esta senha para a pessoa e peça para ela trocar no primeiro acesso. ' +
    'Ela é exibida <strong>uma única vez</strong> e não poderá ser consultada depois.</p>' +
    '<div class="acoes"><button class="btn btn-primario" type="button" id="admin-copiar-senha">Copiar</button></div>');
  const campo = $('#admin-senha-temporaria-valor');
  if (campo) { campo.focus(); campo.select(); }
  $('#admin-copiar-senha').addEventListener('click', async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText)
        await navigator.clipboard.writeText(senha);
      else { campo.focus(); campo.select(); document.execCommand('copy'); }
      toast('Senha temporária copiada.');
    } catch (e) {
      if (campo) { campo.focus(); campo.select(); }
      toast('Não conseguimos copiar automaticamente. Selecione a senha e copie manualmente.');
    }
  });
}

function abrirModalExcluirUsuarioAdmin(u) {
  modalConfirmar('Excluir usuário',
    '<p>Excluir <strong>' + esc(u.nome || 'Sem nome') + '</strong>' +
    (u.email ? ' (' + esc(u.email) + ')' : '') +
    ' apaga a conta e o acesso dessa pessoa. Essa ação <strong>não pode ser desfeita</strong>.</p>' +
    '<div class="campo"><label for="admin-excluir-confirmacao">Digite EXCLUIR para confirmar</label>' +
    '<input type="text" id="admin-excluir-confirmacao" autocomplete="off"></div>' +
    htmlCampoReautenticacao('admin-excluir-reauth') +
    '<p class="erro" id="admin-excluir-erro" role="alert"></p>',
    'Excluir definitivamente',
    async () => {
      if ($('#admin-excluir-confirmacao').value.trim() !== 'EXCLUIR') {
        $('#admin-excluir-erro').textContent = 'Digite EXCLUIR para confirmar.';
        return false;
      }
      const confirmacao = lerReautenticacao('admin-excluir-reauth');
      if (!confirmacao) {
        $('#admin-excluir-erro').textContent = erroReautenticacao();
        return false;
      }
      try {
        await chamarAdmin(Object.assign(
          { acao: 'excluir_usuario', usuario_id: u.id }, confirmacao));
      } catch (e) {
        $('#admin-excluir-erro').textContent = e.message || traduzErro(e);
        return false;
      }
      toast('Usuário excluído.');
      await recarregarResumoEUsuariosAdmin();
      return true;
    });
  const campo = $('#admin-excluir-confirmacao');
  if (campo) campo.focus();
}

async function carregarInteressesAdmin() {
  const el = $('#admin-interesses-lista');
  if (!el) return;
  el.innerHTML = htmlCarregando('Carregando interesses...');
  try {
    const [{ data: interesses, error }, { data: carros }] = await Promise.all([
      sb.from('interesses').select('*').order('criado_em', { ascending: false }).limit(100),
      sb.from('veiculos').select('id,marca,modelo,ano,preco,vendedor_id')
    ]);
    if (error) throw error;
    if (!$('#admin-interesses-lista')) return;
    const porId = new Map((carros || []).map(c => [String(c.id), c]));
    $('#admin-interesses-lista').innerHTML = (interesses && interesses.length)
      ? '<div class="painel-card">' + interesses.map(i => {
          const carro = porId.get(String(i.veiculo_id));
          return '<div class="interesse-item"><p><strong>' + esc(i.nome) + '</strong> · ' +
            esc(carro ? nomeCarro(carro) + ' ' + carro.ano : 'Carro removido') +
            (carro && !carro.vendedor_id ? ' · vitrine da equipe' : '') +
            (i.criado_em ? ' · ' + dataFmt(i.criado_em) : '') + '</p>' +
            '<p class="meta">Contato: ' + esc(i.contato) +
            (i.consentimento_contato ? ' · autorizou contato' : ' · sem autorização registrada') + '</p>' +
            (i.mensagem ? '<p>' + esc(i.mensagem) + '</p>' : '') + '</div>';
        }).join('') + '</div>'
      : '<div class="estado"><h2>Nenhum interesse recebido ainda</h2>' +
        '<p>Quando um comprador mostrar interesse em um carro, ele aparece aqui.</p></div>';
  } catch (e) {
    if ($('#admin-interesses-lista'))
      $('#admin-interesses-lista').innerHTML =
        '<div class="estado" role="alert"><h2>Não conseguimos carregar os interesses</h2><p>' +
        esc(traduzErro(e)) + '</p></div>';
  }
}

async function carregarCarrosAdmin() {
  const el = $('#admin-carros-lista');
  if (!el) return;
  el.innerHTML = htmlCarregando('Carregando todos os anúncios...');
  try {
    const { data, error } = await sb.from('veiculos').select('*')
      .order('criado_em', { ascending: false });
    if (error) throw error;
    adminEstado.carros = data || [];
    desenharCarrosAdmin();
  } catch (e) {
    adminEstado.carros = null;
    const atual = $('#admin-carros-lista');
    if (!atual) return;
    atual.innerHTML =
      '<div class="estado" role="alert"><h2>Não conseguimos carregar os anúncios</h2>' +
      '<p>' + esc(traduzErro(e)) + '</p>' +
      '<button class="btn btn-primario" type="button" id="admin-carros-tentar">Tentar de novo</button></div>';
    const b = $('#admin-carros-tentar');
    if (b) b.addEventListener('click', carregarCarrosAdmin);
  }
}
const normalizarBuscaAdmin = s =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function desenharCarrosAdmin() {
  const el = $('#admin-carros-lista');
  if (!el || !adminEstado.carros) return;
  if (!adminEstado.carros.length) {
    el.innerHTML =
      '<div class="estado"><h2>Nenhum veículo cadastrado ainda</h2>' +
      '<p>Adicione o primeiro carro para ele aparecer na vitrine.</p>' +
      '<p><a class="btn btn-primario" href="#/anunciar">Adicionar carro</a></p></div>';
    return;
  }
  const termo = normalizarBuscaAdmin(adminEstado.buscaCarro.trim());
  const lista = adminEstado.carros.filter(c =>
    !termo || normalizarBuscaAdmin(nomeCarro(c)).includes(termo));
  el.innerHTML =
    '<p class="sub" aria-live="polite">' + lista.length +
    (lista.length === 1 ? ' anúncio' : ' anúncios') +
    (termo ? ' para “' + esc(adminEstado.buscaCarro.trim()) + '”' : ' no total') + '.</p>' +
    (lista.length
      ? '<div class="lista-meus">' + lista.map(itemMeuCarro).join('') + '</div>'
      : '<div class="estado"><h2>Nenhum carro encontrado</h2><p>Tente outra marca ou modelo.</p></div>');
  ligarAcoesMeusCarros(el, async () => {
    await carregarCarrosAdmin();
    carregarResumoAdmin();
  });
}

function campoTexto(id, rotulo, valor, extra) {
  return '<div class="campo"><label for="' + id + '">' + rotulo + '</label>' +
    '<input type="text" id="' + id + '" value="' + esc(valor == null ? '' : valor) + '" ' + (extra || '') + '></div>';
}
function campoNumero(id, rotulo, valor, extra) {
  return '<div class="campo"><label for="' + id + '">' + rotulo + '</label>' +
    '<input type="number" id="' + id + '" value="' + esc(valor == null ? '' : valor) + '" ' + (extra || '') + '></div>';
}
function campoSelect(id, rotulo, opcoes, valor) {
  return '<div class="campo"><label for="' + id + '">' + rotulo + '</label><select id="' + id + '">' +
    opcoes.map(o => {
      const v = typeof o === 'string' ? o : o.valor;
      const r = typeof o === 'string' ? o : o.rotulo;
      return '<option value="' + esc(v) + '"' + (String(v) === String(valor == null ? '' : valor) ? ' selected' : '') + '>' + esc(r) + '</option>';
    }).join('') + '</select></div>';
}


/* Recomprime a foto no aparelho antes do upload: redimensiona para no
   máximo 1600px e regrava em JPEG via canvas, o que remove EXIF/GPS e
   outros metadados do arquivo original. */
async function recomprimirFoto(arquivo) {
  const bitmap = await createImageBitmap(arquivo);
  try {
    const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const largura = Math.max(1, Math.round(bitmap.width * escala));
    const altura = Math.max(1, Math.round(bitmap.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, largura, altura);
    ctx.drawImage(bitmap, 0, 0, largura, altura);
    const blob = await new Promise(resolve =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('foto_invalida');
    const base = arquivo.name.replace(/\.[^.]+$/, '') || 'foto';
    return new File([blob], base + '.jpg', { type: 'image/jpeg' });
  } finally {
    if (bitmap.close) bitmap.close();
  }
}

/* Formulário de anúncio (criar e editar). */
function telaFormularioCarro(carro) {
  const editando = Boolean(carro && carro.id);
  const c = carro || {};
  const anoAtual = new Date().getFullYear();
  let fotosExistentes = editando ? fotosCarro(c).slice() : [];
  let arquivosNovos = [];
  app.innerHTML =
    '<h1>' + (editando ? 'Editar anúncio' : 'Adicionar carro') + '</h1>' +
    '<p class="sub">Preencha os dados do veículo. O carro aparece na vitrine assim que for publicado.</p>' +
    '<form id="form-carro" class="form-anuncio" novalidate><div class="form-grade">' +
    campoTexto('an-marca', 'Marca', c.marca, 'required maxlength="80" placeholder="Ex.: Fiat"') +
    campoTexto('an-modelo', 'Modelo', c.modelo, 'required maxlength="100" placeholder="Ex.: Argo Drive 1.3"') +
    campoTexto('an-versao', 'Versão', c.versao, 'maxlength="120" placeholder="Ex.: Drive"') +
    campoNumero('an-ano', 'Ano de fabricação', c.ano, 'required min="1950" max="' + (anoAtual + 1) + '" placeholder="Ex.: 2021"') +
    campoNumero('an-ano-modelo', 'Ano do modelo', c.ano_modelo, 'min="1950" max="' + (anoAtual + 1) + '" placeholder="Ex.: 2022"') +
    campoNumero('an-km', 'Quilometragem (km)', c.km, 'required min="0" step="1" placeholder="Ex.: 54100"') +
    campoSelect('an-cambio', 'Câmbio', CAMBIOS, c.cambio || 'Manual') +
    campoSelect('an-combustivel', 'Combustível', COMBUSTIVEIS, combustivelCanonico(c.combustivel) || 'Flex') +
    campoTexto('an-cor', 'Cor', c.cor, 'maxlength="40" placeholder="Ex.: Preto"') +
    campoSelect('an-carroceria', 'Carroceria',
      [{ valor: '', rotulo: 'Selecione' }].concat(CARROCERIAS), c.carroceria || '') +
    campoTexto('an-final-placa', 'Final de placa', c.final_placa, 'inputmode="numeric" maxlength="1" placeholder="Ex.: 8"') +
    campoSelect('an-aceita-troca', 'Aceita troca',
      [{ valor: '', rotulo: 'Não informado' }, { valor: 'sim', rotulo: 'Sim' }, { valor: 'nao', rotulo: 'Não' }],
      c.aceita_troca == null ? '' : c.aceita_troca ? 'sim' : 'nao') +
    campoNumero('an-preco', 'Preço (R$)', c.preco, 'required min="1" step="1" placeholder="Ex.: 62900"') +
    campoTexto('an-cidade', 'Cidade', c.cidade, 'maxlength="80" placeholder="Ex.: São José dos Campos"') +
    campoSelect('an-uf', 'UF', [{ valor: '', rotulo: 'Selecione' }].concat(UFS), c.uf || '') +
    '<div class="campo"><label for="an-whatsapp">WhatsApp público do anúncio</label>' +
    '<input type="tel" id="an-whatsapp" inputmode="tel" autocomplete="tel" placeholder="(11) 98765-4321" value="' +
    esc(c.whatsapp ? mascaraTelefone(c.whatsapp) : '') + '"></div>' +
    campoSelect('an-status', 'Status do anúncio',
      [{ valor: 'ativo', rotulo: 'Ativo (na vitrine)' },
       { valor: 'pausado', rotulo: 'Pausado (fora da vitrine)' },
       { valor: 'vendido', rotulo: 'Vendido' }], c.status || 'ativo') +
    '</div>' +
    '<div class="campo"><label for="an-descricao">Descrição</label>' +
    '<textarea id="an-descricao" rows="4" maxlength="5000" placeholder="Conte o estado do carro, revisões, pneus, documentação...">' +
    esc(c.descricao || '') + '</textarea></div>' +
    '<div class="campo"><label for="an-equipamentos">Equipamentos (separados por vírgula)</label>' +
    '<input type="text" id="an-equipamentos" placeholder="Ar-condicionado, direção elétrica, vidros elétricos" value="' +
    esc(Array.isArray(c.equipamentos) ? c.equipamentos.join(', ') : '') + '"></div>' +
    '<div class="campo"><label for="an-fotos">Fotos do carro (até 6)</label>' +
    '<input type="file" id="an-fotos" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple>' +
    '<p class="nota">A primeira foto é a capa do anúncio. As fotos são ' +
    'redimensionadas e têm os metadados (como localização) removidos antes do envio.</p>' +
    '<div class="upload-preview" id="an-preview"></div></div>' +
    (perfil && perfil.is_admin
      ? '<div class="campo"><label class="check"><input type="checkbox" id="an-destaque"' +
        (c.destaque ? ' checked' : '') + '><span>Destaque na vitrine (administrador)</span></label></div>'
      : '') +
    '<p class="erro" id="an-erro" role="alert"></p>' +
    '<div class="acoes"><button class="btn btn-primario btn-grande" type="submit">' +
    (editando ? 'Salvar alterações' : 'Publicar carro') + '</button>' +
    '<a class="btn btn-grande" href="' + (ehAdmin() ? '#/admin?aba=carros' : '#/meus-carros') + '">Cancelar</a></div></form>';
  const preview = $('#an-preview');
  const desenharPreview = () => {
    preview.innerHTML =
      fotosExistentes.map((f, i) =>
        '<figure><img src="' + esc(f) + '" alt="Foto atual ' + (i + 1) + '">' +
        '<button type="button" data-remover-existente="' + i + '" aria-label="Remover foto ' + (i + 1) + '">✕</button></figure>').join('') +
      arquivosNovos.map((a, i) =>
        '<figure><img src="' + a.url + '" alt="Nova foto ' + (i + 1) + '">' +
        '<button type="button" data-remover-novo="' + i + '" aria-label="Remover nova foto ' + (i + 1) + '">✕</button></figure>').join('');
    preview.querySelectorAll('[data-remover-existente]').forEach(b =>
      b.addEventListener('click', () => { fotosExistentes.splice(+b.dataset.removerExistente, 1); desenharPreview(); }));
    preview.querySelectorAll('[data-remover-novo]').forEach(b =>
      b.addEventListener('click', () => { arquivosNovos.splice(+b.dataset.removerNovo, 1); desenharPreview(); }));
  };
  desenharPreview();
  $('#an-fotos').addEventListener('change', e => {
    const erro = $('#an-erro'); erro.textContent = '';
    for (const arquivo of e.target.files) {
      if (fotosExistentes.length + arquivosNovos.length >= 6) {
        erro.textContent = 'Você pode enviar até 6 fotos por anúncio.';
        break;
      }
      if (!arquivo.type.startsWith('image/')) {
        erro.textContent = 'Envie apenas arquivos de imagem.';
        continue;
      }
      if (arquivo.size > 15 * 1024 * 1024) {
        erro.textContent = 'Cada foto original pode ter no máximo 15 MB.';
        continue;
      }
      arquivosNovos.push({ arquivo, url: URL.createObjectURL(arquivo) });
    }
    e.target.value = '';
    desenharPreview();
  });
  $('#an-whatsapp').addEventListener('input', e => { e.target.value = mascaraTelefone(e.target.value); });
  $('#form-carro').addEventListener('submit', async e => {
    e.preventDefault();
    const erro = $('#an-erro'); erro.textContent = '';
    const marca = $('#an-marca').value.trim();
    const modelo = $('#an-modelo').value.trim();
    const ano = +$('#an-ano').value;
    const km = +$('#an-km').value;
    const preco = +$('#an-preco').value;
    const whatsapp = digitosTelefone($('#an-whatsapp').value);
    if (!marca) return erro.textContent = 'Informe a marca do carro.';
    if (!modelo) return erro.textContent = 'Informe o modelo do carro.';
    if (!ano || ano < 1950 || ano > anoAtual + 1) return erro.textContent = 'Informe um ano válido.';
    const anoModelo = $('#an-ano-modelo').value ? +$('#an-ano-modelo').value : null;
    if (anoModelo && (anoModelo < 1950 || anoModelo > anoAtual + 1))
      return erro.textContent = 'Informe um ano do modelo válido.';
    const finalPlaca = $('#an-final-placa').value.trim();
    if (finalPlaca && !/^\d$/.test(finalPlaca))
      return erro.textContent = 'Final de placa deve ser um único número, de 0 a 9.';
    if (isNaN(km) || km < 0) return erro.textContent = 'Informe a quilometragem.';
    if (!preco || preco <= 0) return erro.textContent = 'Informe o preço de venda.';
    if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 11))
      return erro.textContent = 'WhatsApp inválido. Use DDD + número, ex.: (11) 98765-4321.';
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Salvando...';
    try {
      const urlsNovas = [];
      for (let i = 0; i < arquivosNovos.length; i++) {
        let arquivo;
        try {
          arquivo = await recomprimirFoto(arquivosNovos[i].arquivo);
        } catch (e) {
          throw new Error('Não conseguimos processar uma das fotos. Envie JPG, PNG ou WebP.');
        }
        if (arquivo.size > 5 * 1024 * 1024)
          throw new Error('Uma das fotos ficou grande demais após o processamento. Envie uma foto menor.');
        const nomeSeguro = arquivo.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-60);
        const caminho = usuario.id + '/' + Date.now() + '-' + i + '-' + nomeSeguro;
        const { error: erroUpload } = await sb.storage.from('fotos-carros')
          .upload(caminho, arquivo, { upsert: false, contentType: 'image/jpeg' });
        if (erroUpload) throw erroUpload;
        const { data: publico } = sb.storage.from('fotos-carros').getPublicUrl(caminho);
        urlsNovas.push(publico.publicUrl);
      }
      const fotos = fotosExistentes.concat(urlsNovas).slice(0, 6);
      const dados = {
        marca,
        modelo,
        versao: $('#an-versao').value.trim() || null,
        ano,
        ano_modelo: anoModelo,
        cor: $('#an-cor').value.trim() || null,
        carroceria: $('#an-carroceria').value || null,
        final_placa: finalPlaca || null,
        aceita_troca: $('#an-aceita-troca').value === '' ? null
          : $('#an-aceita-troca').value === 'sim',
        km,
        cambio: $('#an-cambio').value,
        combustivel: $('#an-combustivel').value,
        preco,
        descricao: $('#an-descricao').value.trim() || null,
        equipamentos: $('#an-equipamentos').value.split(',').map(s => s.trim()).filter(Boolean),
        foto_url: fotos[0] || null,
        fotos,
        whatsapp: whatsapp || null,
        cidade: $('#an-cidade').value.trim() || null,
        uf: $('#an-uf').value || null,
        status: $('#an-status').value,
        atualizado_em: new Date().toISOString()
      };
      const campoDestaque = $('#an-destaque');
      if (campoDestaque) dados.destaque = campoDestaque.checked;
      if (!editando) dados.vendedor_id = usuario.id;
      const resp = await gravarComFallback(
        d => editando
          ? sb.from('veiculos').update(d).eq('id', c.id).select('id')
          : sb.from('veiculos').insert(d).select('id'),
        dados, ['ano_modelo', 'cor', 'carroceria', 'final_placa', 'aceita_troca']);
      if (resp.error) throw resp.error;
      if (!resp.data || !resp.data.length)
        throw new Error('Você não tem permissão para salvar este anúncio.');
      toast(editando ? 'Anúncio atualizado.' : 'Carro publicado na vitrine.');
      await carregarDados();
      location.hash = ehAdmin() ? '#/admin?aba=carros' : '#/meus-carros';
      render();
    } catch (erroSalvar) {
      erro.textContent = traduzErro(erroSalvar);
      btn.disabled = false;
      btn.textContent = editando ? 'Salvar alterações' : 'Publicar carro';
    }
  });
}
function telaAnunciar() {
  /* Cadastro de carros é só da Administração: cliente comum que
     acessar a rota direto volta para a home com um aviso. */
  if (!ehAdmin()) {
    toast('O cadastro de carros é feito pela equipe BUY CAR.');
    location.hash = '#/';
    return;
  }
  if (!cadastroCompleto()) {
    toast('Complete seu cadastro para adicionar um carro.');
    voltarPara = '#/anunciar';
    location.hash = '#/completar-cadastro';
    return;
  }
  telaFormularioCarro(null);
}
async function telaEditar(id) {
  if (!usuario) { exigirLogin('Entre na sua conta para editar seus anúncios.'); return; }
  app.innerHTML = htmlCarregando('Carregando anúncio...');
  const { data, error } = await sb.from('veiculos').select('*').eq('id', id).maybeSingle();
  if (error || !data) {
    app.innerHTML = '<h1>Anúncio não encontrado</h1><p><a class="btn btn-primario" href="#/meus-carros">Voltar para meus carros</a></p>';
    return;
  }
  if (!ehAdmin()) {
    app.innerHTML = '<h1>Sem permissão</h1><p>Este anúncio pertence a outro vendedor.</p>' +
      '<p><a class="btn btn-primario" href="#/meus-carros">Voltar para meus carros</a></p>';
    return;
  }
  telaFormularioCarro(data);
}

/* ---------- páginas institucionais ---------- */
function paginasInstitucionais() { return {
  sobre: ['Sobre nós',
    '<p>O BUY CAR é um marketplace automotivo brasileiro feito para você encontrar o carro certo sem perder tempo: ' +
    'defina quanto pretende investir, compare as opções dentro do seu orçamento e fale direto com o vendedor.</p>' +
    '<p>Você simula orçamento e financiamento, favorita os carros de que gostou e mostra interesse ' +
    'direto para o vendedor, pelo WhatsApp.</p>' +
    (ehAdmin()
      ? '<p><a class="btn btn-primario" href="#/admin">Administração</a></p>'
      : '<p><a class="btn btn-primario" href="#/buscar">Encontrar meu carro</a></p>') + ''],
  contato: ['Contato',
    '<p>Fale com a equipe BUY CAR pelo WhatsApp: toque no botão <strong>Fale conosco</strong> ' +
    'no canto da tela ou ' +
    (linkWhatsAppGeral() ? '<a href="' + linkWhatsAppGeral() + '" target="_blank" rel="noopener">abra a conversa agora</a>' : 'use o botão de WhatsApp') +
    '.</p>' +
    '<p>Para falar sobre um carro específico, use <strong>Conversar</strong> no anúncio ou ' +
    '<strong>Tenho interesse</strong> na página do carro: sua mensagem chega a quem anunciou ' +
    'ou à equipe BUY CAR, nos carros da vitrine.</p>'],
  privacidade: ['Política de privacidade',
    '<p>Esta política explica, conforme a Lei Geral de Proteção de Dados (LGPD), quais dados o BUY CAR coleta, ' +
    'para quê, com quem compartilha e quais são os seus direitos.</p>' +
    '<h2>Dados que coletamos</h2><ul>' +
    '<li><strong>Cadastro:</strong> nome completo, gênero (opcional), data de nascimento, endereço, celular/WhatsApp, e-mail e senha (guardada como resumo criptográfico pelo serviço de autenticação, nunca em texto puro).</li>' +
    '<li><strong>CPF:</strong> usamos o CPF para conferir os dígitos verificadores, evitar contas duplicadas e, ' +
    'quando a conferência cadastral estiver ativa, cruzar nome e data de nascimento com os dados do titular do CPF ' +
    'em um serviço de consulta cadastral, só para confirmar que o CPF é seu. ' +
    'Ele é enviado uma única vez ao nosso servidor para gerar um código de conferência com segredo (HMAC); ' +
    'não gravamos o CPF completo: guardamos somente a versão mascarada (ex.: ***.456.***-**) e esse código.</li>' +
    '<li><strong>Perfil e anúncios:</strong> Instagram (se você informar), dados e fotos dos veículos anunciados, ' +
    'cidade/UF e WhatsApp de contato do vendedor.</li>' +
    '<li><strong>Uso da plataforma:</strong> favoritos, carros vistos recentemente e interesses enviados/recebidos.</li>' +
    '<li><strong>Login com Google:</strong> se você entrar com Google, recebemos seu nome e e-mail da conta Google.</li>' +
    '<li><strong>CEP:</strong> ao digitar o CEP no cadastro, ele é consultado no serviço ViaCEP para preencher o endereço.</li></ul>' +
    '<h2>Finalidades</h2><p>Criar e proteger sua conta, exibir anúncios, permitir o contato entre comprador e vendedor, ' +
    'evitar fraudes e contas duplicadas e melhorar o serviço.</p>' +
    '<h2>Compartilhamento</h2><p>Seu nome e Instagram (se informado) aparecem publicamente na página dos seus anúncios. ' +
    'Seu contato só aparece nos anúncios se você marcar “Mostrar meu contato em todos os anúncios”. ' +
    'Ao mostrar interesse em um carro, com a sua autorização expressa, seu nome, contato e mensagem são compartilhados com o vendedor daquele anúncio; ' +
    'ao falar pelo WhatsApp, a conversa acontece no WhatsApp, sob as regras daquela plataforma. ' +
    'Usamos provedores de infraestrutura (GitHub Pages para hospedagem, Supabase para banco de dados e autenticação, ' +
    'ViaCEP para consulta de CEP, serviço de conferência cadastral de CPF e WhatsApp/Meta para as conversas), que tratam os dados apenas para operar o BUY CAR, ' +
    'podendo haver transferência internacional conforme as políticas desses provedores. ' +
    'Administradores da plataforma acessam nome, e-mail, CPF mascarado e datas de cadastro/acesso para gerenciar contas e anúncios. ' +
    'Não comercializamos seus dados pessoais.</p>' +
    '<h2>Cookies e armazenamento local</h2><p>Guardamos no seu navegador apenas o necessário: sessão de login, ' +
    'preferências do aparelho (como dispensar o convite de instalação), uma ação pendente temporária ' +
    '(favorito/interesse aguardando login) e o cache do aplicativo instalável.</p>' +
    '<h2>Retenção e exclusão</h2><p>Mantemos seus dados enquanto sua conta existir. Você pode excluir sua conta a qualquer ' +
    'momento em “Minha conta”: seus dados, anúncios, favoritos e interesses são apagados e o acesso é encerrado.</p>' +
    '<h2>Seus direitos</h2><p>Conforme a LGPD, você pode pedir acesso, correção, portabilidade e exclusão dos seus dados, ' +
    'além de revogar o consentimento. Para exercer esses direitos, fale com a equipe pelo ' +
    (linkWhatsAppGeral('Olá! Quero exercer meus direitos sobre meus dados no BUY CAR (LGPD).')
      ? '<a href="' + linkWhatsAppGeral('Olá! Quero exercer meus direitos sobre meus dados no BUY CAR (LGPD).') + '" target="_blank" rel="noopener">WhatsApp da equipe BUY CAR</a>'
      : 'WhatsApp da equipe BUY CAR') +
    '.</p><p class="nota">Política vigente desde 28 de dezembro de 2026.</p>'],
  termos: ['Termos de uso',
    '<p>Ao usar o BUY CAR, você concorda com estes termos.</p>' +
    '<h2>O que é o BUY CAR</h2><p>O BUY CAR é um marketplace automotivo: os carros da vitrine são cadastrados pela ' +
    'equipe BUY CAR e, quando houver vendedores autorizados, cada anúncio identifica quem vende. ' +
    'Não intermediamos pagamentos: a negociação acontece diretamente entre comprador e quem anunciou.</p>' +
    '<h2>Responsabilidade do vendedor</h2><p>Quem anuncia é responsável pela veracidade das informações (preço, ano, ' +
    'quilometragem, estado e documentação do veículo), pelas fotos publicadas e por manter o anúncio atualizado, ' +
    'pausando ou marcando como vendido quando o carro sair.</p>' +
    '<h2>Responsabilidade do comprador</h2><p>Confira pessoalmente o veículo, a documentação e a identidade do vendedor ' +
    'antes de qualquer pagamento. Nunca deposite valores antecipados sem verificar o carro e o vendedor.</p>' +
    '<h2>Anúncios e proibições</h2><p>É proibido anunciar veículos que você não tem direito de vender, usar fotos de ' +
    'terceiros sem autorização, publicar informações falsas, spam, conteúdo ofensivo ou ilegal. Anúncios que violem ' +
    'estes termos podem ser removidos e a conta, encerrada.</p>' +
    '<h2>Simulações</h2><p>O seletor de orçamento indica quanto você pretende investir; não é leilão nem negociação de preço. ' +
    'A simulação de financiamento é uma estimativa sem compromisso, com taxa ilustrativa, e não constitui proposta de crédito: ' +
    'após o contato, quem faz a análise e apresenta as condições reais é o vendedor.</p>' +
    '<h2>Conta</h2><p>Você é responsável por manter sua senha em sigilo e pelas atividades da sua conta. ' +
    'O cadastro é destinado a maiores de 18 anos.</p>' +
    '<h2>Alterações</h2><p>Estes termos podem ser atualizados; a versão vigente estará sempre nesta página. ' +
    'Termos vigentes desde 27 de dezembro de 2026, sob as leis brasileiras.</p>']
, creditos: ['Créditos das fotos e logos',
    '<p>As fotos da vitrine inicial e os logotipos das marcas no filtro vêm do ' +
    '<a href="https://commons.wikimedia.org/" target="_blank" rel="noopener">Wikimedia Commons</a>, ' +
    'com autores e licenças registrados no arquivo CREDITOS.md do projeto. ' +
    'Adaptações de imagens em licença CC BY-SA seguem a mesma licença da obra original. ' +
    'Logotipos são usados apenas para identificar a marca no filtro, sem sugerir parceria com as montadoras.</p>' +
    '<p>As fotos da vitrine inicial são ilustrativas do modelo anunciado.</p>']
  };
}
function telaPagina(chave) {
  const pagina = paginasInstitucionais()[chave];
  app.innerHTML = '<article style="max-width:720px"><h1>' + pagina[0] + '</h1>' + pagina[1] + '</article>';
}
function telaConfiguracaoPendente() {
  app.innerHTML =
    '<section class="hero"><span class="selo">BUY CAR</span>' +
    '<h1>Estamos preparando a vitrine.</h1>' +
    '<p>Voltamos em instantes com os carros disponíveis para compra. ' +
    'Enquanto isso, conheça mais sobre o BUY CAR.</p>' +
    '<div class="acoes"><a class="btn btn-primario btn-grande" href="#/sobre">Sobre nós</a>' +
    '<a class="btn btn-grande" href="#/contato">Contato</a></div></section>';
}

/* ---------- instalação (PWA) ---------- */
let promptInstalacao = null;
const jaInstalado = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
function atualizarBotoesInstalar() {
  const mostrar = !jaInstalado();
  ['btn-instalar-topo'].forEach(id => {
    const b = document.getElementById(id); if (b) b.hidden = !mostrar;
  });
  const banner = $('#install-banner');
  if (banner) banner.hidden = !mostrar || store.get('install-dispensado', false);
  document.body.classList.toggle('banner-instalacao', Boolean(banner && !banner.hidden));
}
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); promptInstalacao = e; atualizarBotoesInstalar();
});
window.addEventListener('appinstalled', () => {
  promptInstalacao = null; atualizarBotoesInstalar(); toast('BUY CAR instalado. Bom proveito!');
});
async function instalar() {
  if (promptInstalacao) {
    promptInstalacao.prompt();
    const escolha = await promptInstalacao.userChoice;
    if (escolha.outcome === 'accepted') promptInstalacao = null;
    atualizarBotoesInstalar();
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  modal('Instalar o BUY CAR', ios
    ? '<p>No iPhone, toque em <strong>Compartilhar</strong> no Safari e depois em <strong>Adicionar à Tela de Início</strong>.</p>'
    : '<p>No Android, abra o menu <strong>⋮</strong> do Chrome e toque em <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</p>' +
      '<p>No computador, use o ícone de instalação na barra de endereço do navegador.</p>');
}
['btn-instalar-topo', 'install-banner-btn'].forEach(id => {
  const b = document.getElementById(id); if (b) b.addEventListener('click', instalar);
});
$('#menu-sair').addEventListener('click', sair);
$('#install-banner-fechar').addEventListener('click', () => {
  store.set('install-dispensado', true); atualizarBotoesInstalar();
});

/* ---------- roteador e inicialização ---------- */
function atualizarMenu() {
  const admin = ehAdmin();
  /* Classe no body: o CSS reordena o menu do admin (Início +
     Administração | Meus carros + Minha conta + Sair + Instalar). */
  document.body.classList.toggle('eh-admin', admin);
  $('#menu-conta').innerHTML = usuario
    ? '<span class="rotulo-longo">Minha conta</span><span class="rotulo-curto">Conta</span>'
    : '<span class="rotulo-longo">Login</span><span class="rotulo-curto">Login</span>';
  /* Áreas de cliente comprador: fora do menu do administrador.
     "Anunciar carro" é só do administrador: cliente comum e
     deslogado não veem a opção nem acessam a rota. */
  const menuEncontrar = $('#menu-encontrar');
  if (menuEncontrar) menuEncontrar.hidden = admin;
  const menuFavoritos = $('#menu-favoritos');
  if (menuFavoritos) menuFavoritos.hidden = admin;
  const menuAnunciar = $('#menu-anunciar');
  if (menuAnunciar) menuAnunciar.hidden = !admin;
  $('#menu-meus-carros').hidden = !admin;
  const menuSair = $('#menu-sair');
  if (menuSair) menuSair.hidden = !usuario;
  const menuAdmin = $('#menu-admin');
  if (menuAdmin) menuAdmin.hidden = !admin;
  atualizarFaleConosco();
}
function render() {
  atualizarMenu(); atualizarBotoesInstalar();
  const hash = location.hash.replace(/^#/, '') || '/';
  const partes = hash.split('?');
  const caminho = partes[0];
  const params = new URLSearchParams(partes[1] || '');
  if (recuperandoSenha && caminho !== '/nova-senha') { telaNovaSenha(); window.scrollTo(0, 0); return; }
  /* Admin não usa as áreas de cliente: link direto cai na Administração. */
  if (ehAdmin() && (caminho === '/buscar' || caminho === '/favoritos')) {
    toast('Essa área é dos clientes compradores. Você está na conta de administrador.');
    location.hash = '#/admin';
    return;
  }
  if (!CONFIG_OK && !paginasInstitucionais()[caminho.slice(1)]) { telaConfiguracaoPendente(); window.scrollTo(0, 0); return; }
  if (caminho === 'vitrine') {
    const el = $('#vitrine');
    if (el) { el.scrollIntoView({ behavior: 'smooth' }); return; }
    telaInicio();
  }
  else if (caminho === '/' || caminho === '') telaInicio();
  else if (caminho === '/buscar') telaBuscar(params);
  else if (caminho.startsWith('/carro/')) telaDetalhe(decodeURIComponent(caminho.split('/')[2] || ''));
  else if (caminho === '/favoritos') telaFavoritos();
  else if (caminho === '/conta') telaConta();
  else if (caminho === '/cadastrar') telaCadastrar();
  else if (caminho === '/completar-cadastro') telaCompletarCadastro();
  else if (caminho === '/recuperar') telaRecuperar();
  else if (caminho === '/nova-senha') telaNovaSenha();
  else if (caminho === '/meus-carros') telaMeusCarros();
  else if (caminho === '/admin') telaAdmin(params);
  else if (caminho === '/anunciar') telaAnunciar();
  else if (caminho.startsWith('/editar/')) telaEditar(decodeURIComponent(caminho.split('/')[2] || ''));
  else if (paginasInstitucionais()[caminho.slice(1)]) telaPagina(caminho.slice(1));
  else app.innerHTML = '<h1>Página não encontrada</h1><p><a class="btn btn-primario" href="#/">Voltar ao início</a></p>';
  const titulos = {
    '/': 'BUY CAR — Encontre o carro ideal para você',
    '/buscar': 'Encontrar meu carro — BUY CAR',
    '/favoritos': 'Favoritos — BUY CAR',
    '/conta': usuario ? 'Minha conta — BUY CAR' : 'Login — BUY CAR',
    '/cadastrar': 'Primeiro acesso — BUY CAR',
    '/admin': 'Administração — BUY CAR',
    '/meus-carros': 'Meus carros — BUY CAR',
    '/anunciar': 'Adicionar carro — BUY CAR'
  };
  document.title = caminho.startsWith('/carro/')
    ? 'Detalhes do carro — BUY CAR'
    : titulos[caminho] || 'BUY CAR';
  document.querySelectorAll('.menu a').forEach(a => {
    if (a.getAttribute('href') === '#' + caminho) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

async function iniciar() {
  app.innerHTML = htmlCarregando('Carregando carros...');
  atualizarMenu(); atualizarBotoesInstalar();
  if (!CONFIG_OK) { carregando = false; render(); return; }
  /* Links de e-mail (confirmação/recuperação) chegam no hash da URL. */
  const hashInicial = location.hash || '';
  const veioDeEmail = hashInicial.includes('access_token=');
  /* Retorno do Google (ou de outro provedor) com erro: o fragmento vem como
     #error=access_denied&error_description=... e não é uma rota do app. */
  const paramsHash = new URLSearchParams(hashInicial.replace(/^#\/?/, ''));
  const erroOAuth = paramsHash.get('error') || paramsHash.get('error_code');
  if (hashInicial.includes('type=recovery')) recuperandoSenha = true;
  sb.auth.onAuthStateChange((evento, sessao) => {
    if (evento === 'PASSWORD_RECOVERY') recuperandoSenha = true;
    usuario = sessao && sessao.user ? sessao.user : null;
    /* Adia as consultas para fora do callback de autenticação. */
    setTimeout(async () => {
      await carregarPerfilEFavoritos();
      atualizarMenu();
      const emFormulario = ['#/anunciar', '#/editar/', '#/cadastrar'].some(r => location.hash.startsWith(r));
      if (recuperandoSenha) { render(); return; }
      if (evento === 'SIGNED_IN' && usuario && store.get('acao-pendente', null)) {
        render();
        await executarAcaoPendente();
        return;
      }
      if (evento === 'SIGNED_IN' && usuario && provedorGoogle() && oferecerCompletarCadastro()) {
        render();
        return;
      }
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') {
        if (!emFormulario) render();
      }
    }, 0);
  });
  try {
    const { data } = await sb.auth.getSession();
    usuario = data && data.session ? data.session.user : null;
  } catch (e) { usuario = null; }
  await carregarDados();
  if (erroOAuth && !recuperandoSenha) {
    history.replaceState(null, '', location.pathname + '#/conta');
    toast(traduzErro({ message: erroOAuth + ' ' + (paramsHash.get('error_description') || '') }));
  } else if (veioDeEmail && !recuperandoSenha) {
    if (usuario && provedorGoogle()) {
      const nome = perfil && perfil.nome ? perfil.nome.split(' ')[0] : '';
      toast(nome ? 'Bem-vindo, ' + nome + '!' : 'Você entrou no BUY CAR.');
      if (!oferecerCompletarCadastro()) {
        history.replaceState(null, '', location.pathname + '#/');
      }
    } else {
      history.replaceState(null, '', location.pathname + '#/');
      if (usuario) toast('E-mail confirmado. Bem-vindo ao BUY CAR!');
    }
  }
  if (recuperandoSenha) history.replaceState(null, '', location.pathname + '#/nova-senha');
  render();
  if (usuario && !recuperandoSenha) await executarAcaoPendente();
}
try {
  const destinoSalvo = sessionStorage.getItem('buycar-voltar-para');
  if (destinoSalvo) { voltarPara = destinoSalvo; sessionStorage.removeItem('buycar-voltar-para'); }
} catch (e) {}
iniciar();

/* ---------- service worker ----------
   Atualização sem ficar preso em versão velha: o navegador busca o
   sw.js sempre da rede (updateViaCache 'none'), checamos atualização
   ao abrir e ao voltar para a aba, e quando um SW novo assume o
   controle recarregamos uma única vez (com trava anti-loop de 60s;
   na primeira instalação não recarrega). */
if ('serviceWorker' in navigator) {
  const tinhaControlador = Boolean(navigator.serviceWorker.controller);
  let recarregando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControlador || recarregando) return;
    if (/^#\/(cadastrar|completar-cadastro|anunciar|editar\/|conta)/.test(location.hash)) return;
    const agora = Date.now();
    const ultimo = Number(sessionStorage.getItem('buycar-sw-reload') || 0);
    if (agora - ultimo < 60000) return;
    sessionStorage.setItem('buycar-sw-reload', String(agora));
    recarregando = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(registro => {
        registro.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') registro.update().catch(() => {});
        });
      })
      .catch(() => { /* offline indisponível neste navegador */ });
  });
}
