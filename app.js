'use strict';
/* BUY CAR — versão pública de demonstração (PWA estática, sem backend).
   Contas e favoritos ficam apenas neste aparelho (localStorage). */

const CARROS = [
  {id:'uno',marca:'Fiat',modelo:'Uno Way 1.0',ano:2013,versao:'Way',km:142000,cambio:'Manual',combustivel:'Flex',preco:18900,img:'assets/cars/uno.jpg',desc:'Popular econômico, ideal para o dia a dia e primeiro carro.',itens:['Ar-condicionado','Direção hidráulica','Vidros elétricos','Trava elétrica']},
  {id:'gol',marca:'Volkswagen',modelo:'Gol 1.0 MPI',ano:2016,versao:'Trendline',km:118500,cambio:'Manual',combustivel:'Flex',preco:32900,img:'assets/cars/gol.jpg',desc:'Hatch confiável, manutenção acessível e ótimo consumo.',itens:['Ar-condicionado','Direção elétrica','Airbag duplo','Freios ABS']},
  {id:'onix',marca:'Chevrolet',modelo:'Onix LT 1.4',ano:2019,versao:'LT',km:86400,cambio:'Manual',combustivel:'Flex',preco:52900,img:'assets/cars/onix.jpg',desc:'Um dos hatches mais vendidos do Brasil, completo e espaçoso.',itens:['Central multimídia','Ar-condicionado','Vidros elétricos','Sensor de ré']},
  {id:'hb20',marca:'Hyundai',modelo:'HB20 Comfort 1.6',ano:2020,versao:'Comfort',km:72300,cambio:'Automático',combustivel:'Flex',preco:58900,img:'assets/cars/hb20.jpg',desc:'Automático, confortável e com garantia de fábrica estendida.',itens:['Câmbio automático','Central multimídia','Câmera de ré','Piloto automático']},
  {id:'argo',marca:'Fiat',modelo:'Argo Drive 1.3',ano:2021,versao:'Drive',km:54100,cambio:'Manual',combustivel:'Flex',preco:62900,img:'assets/cars/argo.jpg',desc:'Design moderno, boa dirigibilidade e baixo consumo.',itens:['Central multimídia','Ar-condicionado digital','Rodas de liga leve','Controle de tração']},
  {id:'civic',marca:'Honda',modelo:'Civic EXL 2.0',ano:2019,versao:'EXL',km:68900,cambio:'Automático',combustivel:'Flex',preco:109900,img:'assets/cars/civic.jpg',desc:'Sedã premium, silencioso e muito bem equipado.',itens:['Bancos de couro','Teto solar','Piloto automático adaptativo','Ar digital dual zone']},
  {id:'corolla',marca:'Toyota',modelo:'Corolla XEi 2.0',ano:2020,versao:'XEi',km:61200,cambio:'Automático',combustivel:'Flex',preco:118900,img:'assets/cars/corolla.jpg',desc:'Referência em conforto, revenda e confiabilidade.',itens:['Bancos de couro','Central multimídia','Chave presencial','7 airbags']},
  {id:'tcross',marca:'Volkswagen',modelo:'T-Cross Highline 1.4 TSI',ano:2022,versao:'Highline',km:39800,cambio:'Automático',combustivel:'Flex',preco:124900,img:'assets/cars/tcross.jpg',desc:'SUV compacto turbo, tecnológico e espaçoso.',itens:['Painel digital','Teto solar panorâmico','Carregador sem fio','Frenagem autônoma']},
  {id:'compass',marca:'Jeep',modelo:'Compass Longitude 1.3 Turbo',ano:2021,versao:'Longitude',km:47600,cambio:'Automático',combustivel:'Flex',preco:139900,img:'assets/cars/compass.jpg',desc:'SUV médio com presença, conforto e ótimo desempenho.',itens:['Bancos de couro','Central multimídia 10"','Ar dual zone','Sensor de estacionamento']},
  {id:'hilux',marca:'Toyota',modelo:'Hilux SRX 2.8 Diesel 4x4',ano:2021,versao:'SRX',km:82300,cambio:'Automático',combustivel:'Diesel',preco:249900,img:'assets/cars/hilux.jpg',desc:'Picape diesel 4x4, força e durabilidade reconhecidas.',itens:['Tração 4x4','Bancos de couro','Capota marítima','Câmera 360°']},
  {id:'bmw320',marca:'BMW',modelo:'320i M Sport 2.0 Turbo',ano:2022,versao:'M Sport',km:28400,cambio:'Automático',combustivel:'Gasolina',preco:289900,img:'assets/cars/bmw320.jpg',desc:'Esportividade e luxo alemão em um sedã premium.',itens:['Pacote M Sport','Teto solar','Painel digital','Som premium']},
  {id:'q5',marca:'Audi',modelo:'Q5 Prestige 2.0 TFSI',ano:2022,versao:'Prestige',km:31200,cambio:'Automático',combustivel:'Gasolina',preco:339900,img:'assets/cars/q5.jpg',desc:'SUV premium com tração integral quattro e acabamento refinado.',itens:['Tração quattro','Bancos de couro','Teto panorâmico','Virtual cockpit']},
  {id:'porsche911',marca:'Porsche',modelo:'911 Carrera 3.0',ano:2021,versao:'Carrera',km:15700,cambio:'Automático',combustivel:'Gasolina',preco:749900,img:'assets/cars/porsche911.jpg',desc:'O esportivo definitivo. Ícone de desempenho e design.',itens:['Motor boxer biturbo','Launch control','Suspensão ativa PASM','Interior em couro']}
];
const MARCAS = [...new Set(CARROS.map(c=>c.marca))];

const $ = s => document.querySelector(s);
const app = $('#app');
const brl = v => v.toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const kmFmt = v => v.toLocaleString('pt-BR') + ' km';
const esc = s => String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

/* ---------- armazenamento local ---------- */
const store = {
  get(k,padrao){ try{ const v=localStorage.getItem('buycar:'+k); return v?JSON.parse(v):padrao; }catch(e){ return padrao; } },
  set(k,v){ try{ localStorage.setItem('buycar:'+k,JSON.stringify(v)); }catch(e){} }
};
let sessao = store.get('sessao',null); // {tipo:'demo'} ou {tipo:'conta', email}
function usuarioAtual(){
  if(!sessao) return null;
  if(sessao.tipo==='demo') return {demo:true,nome:'Visitante (demonstração)',email:'demonstracao@buycar'};
  return store.get('usuarios',[]).find(u=>u.email===sessao.email) || null;
}
function chaveFav(){ const u=usuarioAtual(); return u ? 'favoritos:'+u.email : null; }
function favoritos(){ const k=chaveFav(); return k ? store.get(k,[]) : []; }
function alternarFavorito(id){
  const u=usuarioAtual();
  if(!u){ toast('Entre ou use a demonstração para favoritar.'); location.hash='#/conta'; return false; }
  const k=chaveFav(); let favs=favoritos();
  if(favs.includes(id)){ favs=favs.filter(f=>f!==id); toast('Removido dos favoritos.'); }
  else { favs.push(id); toast('Adicionado aos favoritos ❤'); }
  store.set(k,favs); return true;
}
function registrarRecente(id){
  const u=usuarioAtual(); if(!u) return;
  const k='recentes:'+u.email;
  let r=store.get(k,[]).filter(x=>x!==id); r.unshift(id); store.set(k,r.slice(0,6));
}

/* ---------- utilidades de interface ---------- */
let toastTimer=null;
function toast(msg){
  const t=$('#toast'); t.textContent=msg; t.hidden=false;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{t.hidden=true;},3400);
}
function modal(titulo,corpoHtml){
  $('#modal-titulo').textContent=titulo;
  $('#modal-corpo').innerHTML=corpoHtml;
  $('#modal').hidden=false;
  $('#modal-fechar').focus();
}
$('#modal-fechar').addEventListener('click',()=>{ $('#modal').hidden=true; });
$('#modal').addEventListener('click',e=>{ if(e.target.id==='modal') $('#modal').hidden=true; });

function cardCarro(c,orcamento){
  const fav = favoritos().includes(c.id);
  const dentro = orcamento!=null && c.preco<=orcamento;
  return `<article class="card">
    <a href="#/carro/${c.id}" aria-label="Ver detalhes de ${esc(c.marca)} ${esc(c.modelo)}"><img src="${c.img}" alt="${esc(c.marca)} ${esc(c.modelo)} ${c.ano} (foto do modelo)" loading="lazy"></a>
    <div class="card-corpo">
      <span class="selo">Demonstração</span>${dentro?' <span class="selo selo-ok">Dentro do orçamento</span>':''}
      <h3>${esc(c.marca)} ${esc(c.modelo)}</h3>
      <p class="meta">${c.ano} · ${kmFmt(c.km)} · ${esc(c.cambio)} · ${esc(c.combustivel)}</p>
      <p class="preco">${brl(c.preco)}</p>
      <div class="acoes">
        <a class="btn btn-roxo" href="#/carro/${c.id}">Ver detalhes</a>
        <button class="btn" type="button" data-fav="${c.id}" aria-pressed="${fav}">${fav?'❤ Favoritado':'♡ Favoritar'}</button>
      </div>
    </div>
  </article>`;
}
function ligarFavoritos(raiz){
  raiz.querySelectorAll('[data-fav]').forEach(b=>b.addEventListener('click',()=>{
    if(alternarFavorito(b.dataset.fav)) render();
  }));
}

/* ---------- simulador de orçamento (só logado) ---------- */
let orcamento = 10000;
let orcamentoAplicado = null; // só filtra depois de clicar em Encontrar meu carro (ou mexer no slider na busca)
function htmlSimulador(){
  return `<section class="simulador" aria-labelledby="sim-titulo">
    <h2 id="sim-titulo">Qual é o seu orçamento para o próximo carro?</h2>
    <p class="sub">Arraste para selecionar quanto pretende investir no seu próximo veículo.</p>
    <p class="valor-orcamento" id="valor-orcamento" aria-live="polite">${brl(orcamento)}</p>
    <input type="range" id="slider-orcamento" min="10000" max="500000" step="1000" value="${orcamento}"
      aria-label="Orçamento em reais, de 10 mil a 500 mil">
    <div class="atalhos" role="group" aria-label="Atalhos de valor">
      ${[30000,50000,80000,120000,200000,350000,500000].map(v=>`<button type="button" data-atalho="${v}">até ${brl(v)}</button>`).join('')}
    </div>
    <div class="ajuste-fino">
      <button class="btn" type="button" id="orc-menos" aria-label="Diminuir 5 mil reais">− R$ 5 mil</button>
      <input type="number" id="orc-numero" min="10000" max="500000" step="1000" value="${orcamento}" aria-label="Valor exato do orçamento em reais">
      <button class="btn" type="button" id="orc-mais" aria-label="Aumentar 5 mil reais">+ R$ 5 mil</button>
      <button class="btn btn-fantasma" type="button" id="orc-reset">Reiniciar</button>
    </div>
    <p style="text-align:center"><button class="btn btn-roxo btn-grande" type="button" id="btn-encontrar">Encontrar meu carro</button></p>
    <p class="nota" style="text-align:center">O seletor indica seu orçamento de compra — não é leilão nem lance.</p>
  </section>`;
}
function ligarSimulador(){
  const slider=$('#slider-orcamento'); if(!slider) return;
  const mostrar=()=>{
    orcamento=Math.min(500000,Math.max(10000,Math.round(orcamento/1000)*1000));
    slider.value=orcamento;
    slider.style.setProperty('--fill',((orcamento-10000)/490000*100)+'%');
    $('#valor-orcamento').textContent=brl(orcamento);
    $('#orc-numero').value=orcamento;
  };
  slider.addEventListener('input',()=>{ orcamento=+slider.value; mostrar(); });
  document.querySelectorAll('[data-atalho]').forEach(b=>b.addEventListener('click',()=>{ orcamento=+b.dataset.atalho; mostrar(); }));
  $('#orc-menos').addEventListener('click',()=>{ orcamento-=5000; mostrar(); });
  $('#orc-mais').addEventListener('click',()=>{ orcamento+=5000; mostrar(); });
  $('#orc-reset').addEventListener('click',()=>{ orcamento=10000; mostrar(); });
  $('#orc-numero').addEventListener('change',e=>{ orcamento=+e.target.value||10000; mostrar(); });
  $('#btn-encontrar').addEventListener('click',()=>{
    orcamentoAplicado=orcamento;
    if(location.hash.startsWith('#/buscar')){
      location.hash='#/buscar?orcamento='+orcamento;
      render();
    }else{
      location.hash='#/buscar?orcamento='+orcamento;
    }
  });
  mostrar();
}

/* ---------- telas ---------- */
function telaInicio(){
  const u=usuarioAtual();
  const destaques=[...CARROS].sort((a,b)=>a.preco-b.preco).slice(0,6);
  app.innerHTML=`
  <section class="hero">
    <span class="selo">13 carros disponíveis · a partir de R$ 18.900</span>
    <h1>Encontre o carro ideal para você.</h1>
    <p>Seu próximo carro está mais perto do que você imagina. Escolha seu orçamento e descubra as melhores opções.</p>
    <div class="acoes">
      <a class="btn btn-roxo btn-grande" href="#vitrine">Ver carros disponíveis</a>
      ${u?'<a class="btn btn-grande" href="#/buscar">Encontrar meu carro</a>':'<a class="btn btn-grande" href="#/conta">Encontrar meu carro</a>'}
    </div>
  </section>
  ${u?htmlSimulador():''}
  <section class="secao" id="vitrine">
    <h2>Carros disponíveis para compra</h2>
    <p class="sub">Veículos em destaque desta versão de demonstração.</p>
    <div class="grade">${destaques.map(c=>cardCarro(c)).join('')}</div>
    <p style="margin-top:1.2rem"><a class="btn" href="#/buscar">Ver todos os 13 carros</a></p>
  </section>
  <section class="secao">
    <h2>Como funciona</h2>
    <div class="passos">
      <div class="passo"><p class="num">1</p><h3>Defina seu orçamento</h3><p>Entre na sua conta e arraste o seletor até quanto pretende investir.</p></div>
      <div class="passo"><p class="num">2</p><h3>Compare as opções</h3><p>Veja os carros dentro do orçamento, filtre e ordene do seu jeito.</p></div>
      <div class="passo"><p class="num">3</p><h3>Fale com o vendedor</h3><p>Abra os detalhes, favorite e demonstre interesse no carro ideal.</p></div>
    </div>
  </section>`;
  ligarSimulador(); ligarFavoritos(app);
}

function telaBuscar(params){
  const u=usuarioAtual();
  const orcParam=params.get('orcamento');
  if(orcParam && u){
    orcamento=Math.min(500000,Math.max(10000,+orcParam||10000));
    orcamentoAplicado=orcamento;
  }else{
    orcamentoAplicado=null;
  }
  const marcaParam=params.get('marca')||'';
  app.innerHTML=`
  <h1>Encontrar meu carro</h1>
  ${u?htmlSimulador():`<section class="simulador"><h2>Simulação de orçamento</h2>
    <p>A simulação fica disponível após o login. Entre, cadastre-se ou use a demonstração para arrastar o seletor e filtrar pelo seu orçamento.</p>
    <p><a class="btn btn-roxo btn-grande" href="#/conta">Entrar / Cadastrar</a></p></section>`}
  <form class="filtros" id="filtros" aria-label="Filtros de busca">
    <div class="campo"><label for="f-marca">Marca</label>
      <select id="f-marca"><option value="">Todas</option>${MARCAS.map(m=>`<option ${m===marcaParam?'selected':''}>${esc(m)}</option>`).join('')}</select></div>
    <div class="campo"><label for="f-ano">Ano mínimo</label>
      <select id="f-ano"><option value="">Qualquer</option>${[2015,2018,2020,2021,2022].map(a=>`<option>${a}</option>`).join('')}</select></div>
    <div class="campo"><label for="f-preco">Preço máximo (R$)</label>
      <input type="number" id="f-preco" min="0" step="1000" placeholder="Ex.: 80000"></div>
    <div class="campo"><label for="f-km">Quilometragem máxima</label>
      <input type="number" id="f-km" min="0" step="1000" placeholder="Ex.: 80000"></div>
    <div class="campo"><label for="f-cambio">Câmbio</label>
      <select id="f-cambio"><option value="">Todos</option><option>Manual</option><option>Automático</option></select></div>
    <div class="campo"><label for="f-ordem">Ordenar por</label>
      <select id="f-ordem">
        <option value="preco-asc">Menor preço</option><option value="preco-desc">Maior preço</option>
        <option value="ano-desc">Ano mais recente</option><option value="km-asc">Menor quilometragem</option>
      </select></div>
  </form>
  <div id="orcamento-aplicado"></div>
  <p class="sub" id="resultado-info" aria-live="polite"></p>
  <div class="grade" id="resultados"></div>`;
  ligarSimulador();
  const aplicar=()=>{
    let lista=CARROS.filter(c=>{
      if($('#f-marca').value && c.marca!==$('#f-marca').value) return false;
      if($('#f-ano').value && c.ano<+$('#f-ano').value) return false;
      if($('#f-preco').value && c.preco>+$('#f-preco').value) return false;
      if($('#f-km').value && c.km>+$('#f-km').value) return false;
      if($('#f-cambio').value && c.cambio!==$('#f-cambio').value) return false;
      if(orcamentoAplicado!=null && c.preco>orcamentoAplicado) return false;
      return true;
    });
    const ordem=$('#f-ordem').value;
    const chip=$('#orcamento-aplicado');
    if(chip){
      chip.innerHTML = orcamentoAplicado!=null
        ? `<p class="orcamento-aplicado">Orçamento aplicado: <strong>até ${brl(orcamentoAplicado)}</strong> <button class="btn btn-fantasma" type="button" id="limpar-orcamento">Limpar orçamento</button></p>`
        : '';
      const limpar=$('#limpar-orcamento');
      if(limpar) limpar.addEventListener('click',()=>{
        orcamentoAplicado=null;
        if(location.hash.includes('orcamento=')) location.hash='#/buscar';
        aplicar();
      });
    }
    lista.sort((a,b)=> ordem==='preco-asc'?a.preco-b.preco : ordem==='preco-desc'?b.preco-a.preco : ordem==='ano-desc'?b.ano-a.ano : a.km-b.km);
    $('#resultado-info').textContent = lista.length
      ? lista.length+(lista.length===1?' carro encontrado':' carros encontrados')+' (demonstração).'
      : 'Nenhum carro encontrado com esses filtros. Tente ampliar o orçamento ou limpar os filtros.';
    $('#resultados').innerHTML=lista.map(c=>cardCarro(c,orcamentoAplicado)).join('');
    ligarFavoritos($('#resultados'));
  };
  $('#filtros').addEventListener('input',aplicar);
  $('#filtros').addEventListener('submit',e=>e.preventDefault());
  const aplicarOrcamento=()=>{ orcamentoAplicado=orcamento; aplicar(); };
  const slider=$('#slider-orcamento');
  if(slider) slider.addEventListener('input',aplicarOrcamento);
  app.querySelectorAll('[data-atalho],#orc-menos,#orc-mais').forEach(b=>b.addEventListener('click',aplicarOrcamento));
  const orcNumero=$('#orc-numero');
  if(orcNumero) orcNumero.addEventListener('change',aplicarOrcamento);
  aplicar();
}

function telaDetalhe(id){
  const c=CARROS.find(x=>x.id===id);
  if(!c){ app.innerHTML='<h1>Carro não encontrado</h1><p><a class="btn" href="#/buscar">Voltar para a busca</a></p>'; return; }
  const u=usuarioAtual(); registrarRecente(id);
  const fav=favoritos().includes(id);
  app.innerHTML=`
  <p><a href="#/buscar">← Voltar para a busca</a></p>
  <div class="detalhe">
    <div><img src="${c.img}" alt="${esc(c.marca)} ${esc(c.modelo)} ${c.ano} (foto do modelo)"></div>
    <div>
      <span class="selo">Veículo de demonstração</span>
      <h1>${esc(c.marca)} ${esc(c.modelo)}</h1>
      <p class="preco">${brl(c.preco)}</p>
      <p>${esc(c.desc)}</p>
      <div class="specs">
        <div><span>Ano</span>${c.ano}</div><div><span>Versão</span>${esc(c.versao)}</div>
        <div><span>Quilometragem</span>${kmFmt(c.km)}</div><div><span>Câmbio</span>${esc(c.cambio)}</div>
        <div><span>Combustível</span>${esc(c.combustivel)}</div><div><span>Marca</span>${esc(c.marca)}</div>
      </div>
      <h2>Itens e equipamentos</h2>
      <ul>${c.itens.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>
      <div class="acoes">
        <button class="btn" type="button" data-fav="${c.id}" aria-pressed="${fav}">${fav?'❤ Favoritado':'♡ Adicionar aos favoritos'}</button>
        <button class="btn" type="button" id="btn-compartilhar">Compartilhar veículo</button>
        <button class="btn btn-roxo" type="button" id="btn-interesse">Tenho interesse</button>
        <button class="btn" type="button" id="btn-vendedor">Falar com vendedor</button>
      </div>
    </div>
  </div>
  <section class="secao simulador" aria-labelledby="fin-titulo">
    <h2 id="fin-titulo">Simulação de financiamento</h2>
    ${u?`
    <p class="sub">Estimativa de demonstração, sem valor contratual. Taxa ilustrativa de 1,49% ao mês.</p>
    <div class="filtros" style="margin-top:0">
      <div class="campo"><label for="fin-entrada">Entrada (R$)</label>
        <input type="number" id="fin-entrada" min="0" step="1000" value="${Math.round(c.preco*0.3/1000)*1000}"></div>
      <div class="campo"><label for="fin-meses">Parcelas (meses)</label>
        <select id="fin-meses">${[12,24,36,48,60].map(m=>`<option ${m===48?'selected':''}>${m}</option>`).join('')}</select></div>
    </div>
    <p class="valor-orcamento" id="fin-resultado" aria-live="polite"></p>
    <p class="nota" id="fin-detalhe" style="text-align:center"></p>`
    :`<p>A simulação de financiamento fica disponível após o login.</p>
      <p><a class="btn btn-roxo" href="#/conta">Entrar / Cadastrar</a></p>`}
  </section>`;
  ligarFavoritos(app);
  $('#btn-compartilhar').addEventListener('click',async()=>{
    const dados={title:'BUY CAR — '+c.marca+' '+c.modelo,text:c.marca+' '+c.modelo+' '+c.ano+' por '+brl(c.preco)+' no BUY CAR (demonstração)',url:location.href};
    try{
      if(navigator.share) await navigator.share(dados);
      else { await navigator.clipboard.writeText(dados.text+' '+dados.url); toast('Link copiado para compartilhar.'); }
    }catch(e){ /* usuário cancelou */ }
  });
  const exigeLogin=acao=>{
    if(!u){ toast('Entre ou use a demonstração para continuar.'); location.hash='#/conta'; return; }
    modal(acao,`<p>Este é um veículo de <strong>demonstração</strong>, então ainda não há um vendedor real para contatar.</p>
      <p>Quando o estoque real for conectado, esta ação falará direto com o vendedor do ${esc(c.marca)} ${esc(c.modelo)}.</p>`);
  };
  $('#btn-interesse').addEventListener('click',()=>exigeLogin('Tenho interesse'));
  $('#btn-vendedor').addEventListener('click',()=>exigeLogin('Falar com vendedor'));
  if(u){
    const calc=()=>{
      const entrada=Math.min(c.preco,Math.max(0,+$('#fin-entrada').value||0));
      const meses=+$('#fin-meses').value, taxa=0.0149, principal=c.preco-entrada;
      const parcela=principal>0 ? principal*taxa/(1-Math.pow(1+taxa,-meses)) : 0;
      $('#fin-resultado').textContent=brl(Math.round(parcela))+'/mês';
      $('#fin-detalhe').textContent=`Entrada de ${brl(entrada)} + ${meses} parcelas estimadas de ${brl(Math.round(parcela))}. Total estimado: ${brl(Math.round(entrada+parcela*meses))}.`;
    };
    $('#fin-entrada').addEventListener('input',calc);
    $('#fin-meses').addEventListener('change',calc);
    calc();
  }
}

function telaFavoritos(){
  const u=usuarioAtual();
  if(!u){
    app.innerHTML=`<h1>Favoritos</h1><p>Entre ou use a demonstração para ver seus carros favoritos.</p>
    <p><a class="btn btn-roxo" href="#/conta">Entrar / Cadastrar</a></p>`;
    return;
  }
  const lista=CARROS.filter(c=>favoritos().includes(c.id));
  app.innerHTML=`<h1>Meus favoritos</h1>
  ${lista.length?`<div class="grade">${lista.map(c=>cardCarro(c)).join('')}</div>`
    :'<p>Você ainda não favoritou nenhum carro. <a href="#/buscar">Ver carros disponíveis</a></p>'}`;
  ligarFavoritos(app);
}

/* ---------- CPF ---------- */
function cpfValido(cpf){
  const d=String(cpf).replace(/\D/g,'');
  if(d.length!==11 || /^(\d)\1{10}$/.test(d)) return false;
  for(const t of [9,10]){
    let soma=0;
    for(let i=0;i<t;i++) soma+=+d[i]*(t+1-i);
    let resto=(soma*10)%11; if(resto===10) resto=0;
    if(resto!==+d[t]) return false;
  }
  return true;
}
function mascaraCpf(v){
  const d=v.replace(/\D/g,'').slice(0,11);
  return d.replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2');
}
const cpfMascarado = cpf => '***.'+cpf.slice(3,6)+'.***-**';
async function hashSenha(senha,salt){
  const dados=new TextEncoder().encode(salt+':'+senha);
  const buf=await crypto.subtle.digest('SHA-256',dados);
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

/* ---------- campo de senha com olhinho ---------- */
const OLHO_SVG='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const OLHO_FECHADO_SVG='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.6 10.6 0 0 1 12 19c-7 0-11-7-11-7a17.6 17.6 0 0 1 4.06-4.94M9.9 4.24A9.5 9.5 0 0 1 12 5c7 0 11 7 11 7a17.7 17.7 0 0 1-2.16 3.19M14.12 14.12A3 3 0 1 1 9.88 9.88"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
function campoSenha(id,rotulo,autocomplete,extra=''){
  return `<div class="campo"><label for="${id}">${rotulo}</label>
    <div class="senha-wrap">
      <input type="password" id="${id}" autocomplete="${autocomplete}" ${extra} required>
      <button class="olho" type="button" data-olho="${id}" aria-label="Mostrar senha" aria-pressed="false">${OLHO_SVG}</button>
    </div></div>`;
}
function ligarOlhinhos(raiz){
  raiz.querySelectorAll('[data-olho]').forEach(b=>b.addEventListener('click',()=>{
    const campo=document.getElementById(b.dataset.olho);
    if(!campo) return;
    const mostrar=campo.type==='password';
    campo.type=mostrar?'text':'password';
    b.innerHTML=mostrar?OLHO_FECHADO_SVG:OLHO_SVG;
    b.setAttribute('aria-label',mostrar?'Ocultar senha':'Mostrar senha');
    b.setAttribute('aria-pressed',String(mostrar));
    campo.focus();
  }));
}

/* ---------- conta: entrar, cadastrar, painel ---------- */
function telaConta(){
  const u=usuarioAtual();
  if(u) return telaPainel(u);
  app.innerHTML=`
  <div class="form-caixa">
    <h1>Entrar no BUY CAR</h1>
    <p class="nota">Versão de demonstração: as contas ficam salvas apenas neste aparelho. Não use uma senha real.</p>
    <form id="form-login">
      <div class="campo"><label for="login-email">E-mail</label>
        <input type="email" id="login-email" autocomplete="email" required></div>
      ${campoSenha('login-senha','Senha','current-password')}
      <p class="erro" id="login-erro" role="alert"></p>
      <button class="btn btn-roxo btn-grande" type="submit" style="width:100%">Entrar</button>
    </form>
    <p style="text-align:center;margin-top:1rem">
      <button class="btn btn-grande" type="button" id="btn-demo" style="width:100%">Entrar como demonstração</button>
    </p>
    <p style="text-align:center">
      <button class="btn btn-fantasma" type="button" id="btn-instagram">Continuar com Instagram</button>
    </p>
    <p class="nota" style="text-align:center">
      Ainda não tem conta? <a href="#/cadastrar">Cadastre-se</a><br>
      <a href="#/recuperar">Esqueci minha senha</a>
    </p>
  </div>`;
  ligarOlhinhos(app);
  $('#btn-demo').addEventListener('click',()=>{
    sessao={tipo:'demo'}; store.set('sessao',sessao);
    toast('Você entrou na demonstração.'); location.hash='#/'; render();
  });
  $('#btn-instagram').addEventListener('click',()=>{
    modal('Continuar com Instagram',
      '<p>A entrada com Instagram será configurada depois, pelo mecanismo oficial da Meta (OAuth), com as permissões mínimas necessárias.</p><p>Por enquanto, use o cadastro ou a demonstração — nenhum login é simulado aqui.</p>');
  });
  $('#form-login').addEventListener('submit',async e=>{
    e.preventDefault();
    const email=$('#login-email').value.trim().toLowerCase();
    const usuario=store.get('usuarios',[]).find(x=>x.email===email);
    if(!usuario || await hashSenha($('#login-senha').value,usuario.salt)!==usuario.senhaHash){
      $('#login-erro').textContent='E-mail ou senha incorretos neste aparelho.';
      return;
    }
    sessao={tipo:'conta',email}; store.set('sessao',sessao);
    toast('Bem-vindo de volta, '+usuario.nome.split(' ')[0]+'!');
    location.hash='#/'; render();
  });
}

function telaCadastrar(){
  if(usuarioAtual()){ location.hash='#/conta'; return; }
  app.innerHTML=`
  <div class="form-caixa">
    <h1>Criar conta</h1>
    <p class="nota">Cadastro de teste, salvo apenas neste aparelho. Não use uma senha real.</p>
    <form id="form-cadastro" novalidate>
      <div class="campo"><label for="cad-nome">Nome completo</label>
        <input type="text" id="cad-nome" autocomplete="name" required></div>
      <div class="campo"><label for="cad-cpf">CPF</label>
        <input type="text" id="cad-cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" required></div>
      <div class="campo"><label for="cad-nasc">Data de nascimento</label>
        <input type="date" id="cad-nasc" autocomplete="bday" required></div>
      <div class="campo"><label for="cad-email">E-mail</label>
        <input type="email" id="cad-email" autocomplete="email" required></div>
      ${campoSenha('cad-senha','Senha','new-password','minlength="6"')}
      ${campoSenha('cad-senha2','Confirmar senha','new-password')}
      <div class="campo"><label class="check">
        <input type="checkbox" id="cad-consentimento" required>
        <span>Autorizo o uso dos meus dados para conferência cadastral do CPF, conforme a LGPD, quando a verificação oficial for ativada.</span>
      </label></div>
      <p class="erro" id="cad-erro" role="alert"></p>
      <button class="btn btn-roxo btn-grande" type="submit" style="width:100%">Cadastrar</button>
    </form>
    <p class="nota" style="text-align:center">Já tem conta? <a href="#/conta">Entrar</a></p>
  </div>`;
  ligarOlhinhos(app);
  $('#cad-cpf').addEventListener('input',e=>{ e.target.value=mascaraCpf(e.target.value); });
  $('#form-cadastro').addEventListener('submit',async e=>{
    e.preventDefault();
    const erro=$('#cad-erro'); erro.textContent='';
    const nome=$('#cad-nome').value.trim();
    const cpf=$('#cad-cpf').value.replace(/\D/g,'');
    const nasc=$('#cad-nasc').value;
    const email=$('#cad-email').value.trim().toLowerCase();
    const senha=$('#cad-senha').value;
    if(nome.split(/\s+/).length<2) return erro.textContent='Informe seu nome completo.';
    if(!cpfValido(cpf)) return erro.textContent='CPF inválido. Confira os números digitados.';
    if(!nasc) return erro.textContent='Informe sua data de nascimento.';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro.textContent='E-mail inválido.';
    if(senha.length<6) return erro.textContent='A senha precisa ter pelo menos 6 caracteres.';
    if(senha!==$('#cad-senha2').value) return erro.textContent='As senhas não conferem.';
    if(!$('#cad-consentimento').checked) return erro.textContent='É preciso autorizar a conferência cadastral para continuar.';
    const usuarios=store.get('usuarios',[]);
    if(usuarios.some(x=>x.email===email)) return erro.textContent='Este e-mail já está cadastrado neste aparelho.';
    if(usuarios.some(x=>x.cpf===cpf)) return erro.textContent='Este CPF já está cadastrado neste aparelho.';
    const salt=[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,'0')).join('');
    usuarios.push({nome,cpf,nascimento:nasc,email,salt,senhaHash:await hashSenha(senha,salt),
      cpfStatus:'valido_calculo',emailVerificado:false,criadoEm:new Date().toISOString()});
    store.set('usuarios',usuarios);
    sessao={tipo:'conta',email}; store.set('sessao',sessao);
    toast('Conta criada neste aparelho. Bem-vindo, '+nome.split(' ')[0]+'!');
    location.hash='#/conta'; render();
  });
}

function telaPainel(u){
  const recentes=store.get('recentes:'+u.email,[]).map(id=>CARROS.find(c=>c.id===id)).filter(Boolean);
  const favs=CARROS.filter(c=>favoritos().includes(c.id));
  app.innerHTML=`
  <h1>Minha conta</h1>
  <div class="painel-grid">
    <section class="painel-card">
      <h2>${esc(u.nome)}</h2>
      <p class="meta">${esc(u.email)}</p>
      ${u.demo?'<span class="selo">Demonstração (sem selos)</span>':`
      <p>CPF ${cpfMascarado(u.cpf)}<br><span class="selo">CPF válido pelo cálculo</span></p>
      <p class="nota">Ainda não conferido em base oficial — essa etapa entra com o provedor oficial de verificação.</p>
      <p>E-mail<br><span class="selo">Verificação pendente</span></p>
      <p class="nota">O código de verificação será enviado quando o serviço de e-mail for configurado.</p>`}
      <div class="acoes">
        <button class="btn" type="button" id="btn-instagram-painel">Conectar Instagram</button>
        <button class="btn btn-fantasma" type="button" id="btn-sair">Sair</button>
      </div>
    </section>
    <section class="painel-card">
      <h2>Favoritos</h2>
      ${favs.length?favs.map(c=>`<p><a href="#/carro/${c.id}">${esc(c.marca)} ${esc(c.modelo)}</a> — ${brl(c.preco)}</p>`).join(''):'<p class="nota">Nenhum favorito ainda.</p>'}
      <p><a class="btn" href="#/favoritos">Ver favoritos</a></p>
    </section>
    <section class="painel-card">
      <h2>Vistos recentemente</h2>
      ${recentes.length?recentes.map(c=>`<p><a href="#/carro/${c.id}">${esc(c.marca)} ${esc(c.modelo)}</a> — ${brl(c.preco)}</p>`).join(''):'<p class="nota">Nenhum carro visto ainda.</p>'}
    </section>
  </div>
  <p class="nota" style="margin-top:1.4rem">Nesta versão de demonstração, sua conta e seus dados ficam salvos apenas neste aparelho.</p>`;
  $('#btn-sair').addEventListener('click',()=>{
    sessao=null; store.set('sessao',null); toast('Você saiu da conta.'); location.hash='#/'; render();
  });
  $('#btn-instagram-painel').addEventListener('click',()=>{
    modal('Instagram','<p>A conexão com o Instagram será configurada depois, pelo mecanismo oficial da Meta (OAuth). Nenhuma conexão é simulada nesta versão.</p>');
  });
}

/* ---------- páginas institucionais ---------- */
const PAGINAS={
  sobre:['Sobre nós','<p>O BUY CAR é um marketplace automotivo inteligente feito para o Brasil: você define quanto pretende investir e encontra os carros que cabem no seu orçamento.</p><p>Esta é a versão pública de demonstração, com veículos ilustrativos, enquanto o estoque real é conectado.</p>'],
  contato:['Contato','<p>Em breve, os canais oficiais de contato do BUY CAR estarão aqui.</p><p>Nesta versão de demonstração, nenhum dado é enviado para fora do seu aparelho.</p>'],
  privacidade:['Política de privacidade','<p>Nesta versão de demonstração, os dados de cadastro (nome, CPF, nascimento e e-mail) ficam salvos apenas no seu aparelho, no armazenamento local do navegador. A senha é guardada somente como resumo criptográfico (hash), nunca em texto puro.</p><p>Nenhum dado é enviado a servidores nesta versão. Quando os serviços oficiais forem ativados, esta política será atualizada conforme a LGPD, com finalidade, retenção e direitos do titular.</p>'],
  termos:['Termos de uso','<p>Esta é uma versão de demonstração do BUY CAR. Os veículos, preços e estimativas de financiamento exibidos são ilustrativos e não constituem oferta de venda nem proposta de crédito.</p><p>A simulação de orçamento indica quanto você pretende investir; não é leilão, lance ou negociação de preço.</p>'],
  recuperar:['Recuperar senha','<p>A recuperação de senha está <strong>desativada</strong> nesta versão de demonstração, porque ainda não há um serviço de e-mail configurado para enviar o código com segurança.</p><p>Se esqueceu a senha desta conta de teste, crie uma nova conta neste aparelho ou entre como demonstração.</p><p><a class="btn btn-roxo" href="#/conta">Voltar para entrar</a></p>']
};
function telaPagina(chave){
  const [titulo,corpo]=PAGINAS[chave];
  app.innerHTML=`<article style="max-width:720px"><h1>${titulo}</h1>${corpo}</article>`;
}

/* ---------- instalação (PWA) ---------- */
let promptInstalacao=null;
const jaInstalado=()=>window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone===true;
function atualizarBotoesInstalar(){
  const mostrar=!jaInstalado();
  ['btn-instalar-topo','btn-instalar-rodape'].forEach(id=>{ const b=document.getElementById(id); if(b) b.hidden=!mostrar; });
  const banner=$('#install-banner');
  if(banner) banner.hidden = !mostrar || store.get('install-dispensado',false);
}
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault(); promptInstalacao=e; atualizarBotoesInstalar();
});
window.addEventListener('appinstalled',()=>{ promptInstalacao=null; atualizarBotoesInstalar(); toast('BUY CAR instalado. Bom proveito!'); });
async function instalar(){
  if(promptInstalacao){
    promptInstalacao.prompt();
    const escolha=await promptInstalacao.userChoice;
    if(escolha.outcome==='accepted') promptInstalacao=null;
    atualizarBotoesInstalar();
    return;
  }
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  modal('Instalar o BUY CAR', ios
    ? '<p>No iPhone, toque em <strong>Compartilhar</strong> no Safari e depois em <strong>Adicionar à Tela de Início</strong>.</p>'
    : '<p>No Android, abra o menu <strong>⋮</strong> do Chrome e toque em <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</p><p>No computador, use o ícone de instalação na barra de endereço do navegador.</p>');
}
['btn-instalar-topo','btn-instalar-rodape','install-banner-btn'].forEach(id=>{
  const b=document.getElementById(id); if(b) b.addEventListener('click',instalar);
});
$('#install-banner-fechar').addEventListener('click',()=>{
  store.set('install-dispensado',true); atualizarBotoesInstalar();
});

/* ---------- roteador ---------- */
function atualizarMenu(){
  const u=usuarioAtual();
  $('#menu-conta').textContent = u ? (u.demo?'Conta (demo)':'Minha conta') : 'Entrar / Cadastrar';
}
function render(){
  atualizarMenu(); atualizarBotoesInstalar();
  const hash=location.hash.replace(/^#/,'')||'/';
  const [caminho,query]=hash.split('?');
  const params=new URLSearchParams(query||'');
  if(caminho==='/'||caminho==='') telaInicio();
  else if(caminho==='/buscar') telaBuscar(params);
  else if(caminho.startsWith('/carro/')) telaDetalhe(caminho.split('/')[2]);
  else if(caminho==='/favoritos') telaFavoritos();
  else if(caminho==='/conta') telaConta();
  else if(caminho==='/cadastrar') telaCadastrar();
  else if(PAGINAS[caminho.slice(1)]) telaPagina(caminho.slice(1));
  else app.innerHTML='<h1>Página não encontrada</h1><p><a class="btn btn-roxo" href="#/">Voltar ao início</a></p>';
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',render);
render();

/* ---------- service worker ---------- */
if('serviceWorker' in navigator){
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('sw.js').catch(()=>{ /* offline indisponível neste navegador */ });
  });
}
