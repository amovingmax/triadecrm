/* ============================================================
   PONTE: a conversa entre o escritório e a aba Agentes do CRM.
   Esta página não lê nada do banco e não guarda dado nenhum: quem
   lê é a aba (com o login de quem abriu), que manda para cá só o
   estado de cada agente. Daqui volta só o clique no boneco e a altura.
   Só aceita mensagem da própria janela de cima e da mesma origem.
   ============================================================ */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var parado = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var comecou = false, esperando = {};

  function avisar(m) {
    if (window.parent === window) return;
    m.fonte = 'imova-escritorio';
    window.parent.postMessage(m, window.location.origin);
  }

  MUNDO.carregar();

  window.addEventListener('message', function (e) {
    if (e.origin !== window.location.origin || e.source !== window.parent) return;
    var d = e.data;
    if (!d || d.fonte !== 'imova-agentes' || d.tipo !== 'painel' || !d.dados || !Array.isArray(d.dados.agentes)) return;
    esperando = {};
    d.dados.agentes.forEach(function (a) { esperando[a.agente] = +a.esperando || 0; });
    SIM.definir(d.dados);
    if (!comecou) {
      comecou = true;
      SIM.iniciar();
      $('carregando').hidden = true;
      $('tela').hidden = false;
      CENA.iniciar($('caixa'), $('tela'));
      zoom(0);
      centrar();
      if (parado) pausar(true);
      altura();
    }
  });

  /* no celular o escritório não cabe: a câmera começa onde está a maioria dos agentes */
  function centrar() {
    if (CENA.cabe()) { $('dica').hidden = true; return; }
    var l = SIM.IDS.map(function (id) { return SIM.ag[id]; });
    var x = l.reduce(function (a, s) { return a + s.px; }, 0) / l.length, y = l.reduce(function (a, s) { return a + s.py; }, 0) / l.length;
    CENA.olhar(x, y);
    $('dica').hidden = false;
  }

  /* o rótulo de quem está debaixo do mouse */
  CENA.aoHover = function (h, m) {
    var r = $('rotulo');
    if (!h || !m) { r.hidden = true; return; }
    var nome, texto = '';
    if (h.s) {
      if (h.s.cao) { nome = 'Caramelo'; texto = 'O cachorro do escritório.'; }
      else if (SIM.NOME[h.s.id]) {
        nome = SIM.NOME[h.s.id];
        texto = h.s.texto + (esperando[h.s.id] ? '. ' + esperando[h.s.id] + (esperando[h.s.id] === 1 ? ' coisa esperando vocês' : ' coisas esperando vocês') : '') + '. Toque para ver o cartão.';
      } else { nome = 'Cliente'; texto = h.s.texto || ''; }
    } else {
      var t = MUNDO.TIPOS[h.o.tipo];
      if (t && t.estacao) { nome = h.o.dono ? 'Mesa: ' + SIM.NOME[h.o.dono] : 'Mesa vaga'; texto = h.o.dono ? 'Toque para ver o cartão.' : 'Lugar para o próximo agente.'; }
      else nome = h.o.nome || (t && t.nome) || '';
    }
    r.innerHTML = '<b></b><span></span>'; r.firstChild.textContent = nome; r.lastChild.textContent = texto;
    r.hidden = false;
    var w = $('caixa').clientWidth, hh = $('caixa').clientHeight;
    r.style.left = Math.max(4, Math.min(w - r.offsetWidth - 4, m.x + 16)) + 'px';
    r.style.top = Math.max(4, Math.min(hh - r.offsetHeight - 4, m.y + 18)) + 'px';
  };
  /* tocar no agente (ou na mesa dele) leva ao cartão, na aba */
  CENA.aoSelecionar = function (id) { if (id && SIM.NOME[id]) avisar({ tipo: 'agente', agente: id }); };
  CENA.aoClicar = function () {};
  CENA.aoEditar = function () {};

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') CENA.selecionar(null); });

  /* ---------- botões ---------- */
  function pausar(p) { CENA.pausado = p; $('b-pausa').setAttribute('aria-pressed', p ? 'true' : 'false'); $('b-pausa').textContent = p ? 'Continuar' : 'Pausar'; }
  $('b-pausa').addEventListener('click', function () { pausar(!CENA.pausado); });
  function zoom(d) { var n = CENA.zoom(d); $('b-menos').disabled = n === 0; $('b-mais').disabled = n === 3; }
  $('b-mais').addEventListener('click', function () { zoom(1); });
  $('b-menos').addEventListener('click', function () { zoom(-1); });

  /* a aba ajusta a altura do quadro ao tamanho do escritório */
  var ultimaAltura = 0;
  function altura() {
    var h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h && h !== ultimaAltura) { ultimaAltura = h; avisar({ tipo: 'altura', px: h }); }
  }
  if ('ResizeObserver' in window) new ResizeObserver(altura).observe(document.body);
  window.addEventListener('resize', altura);

  setInterval(function () {
    if (!comecou) return;
    var h = CENA.agora(), q = MOV.momento(h.h + h.m / 60);
    $('salaAgora').textContent = 'Natal, ' + ('0' + h.h).slice(-2) + 'h' + ('0' + h.m).slice(-2) + (q === 'noite' ? ', noite lá fora' : q === 'tarde' ? ', sol baixo lá fora' : ', dia lá fora');
  }, 1000);

  avisar({ tipo: 'pronto' });
  altura();
})();
