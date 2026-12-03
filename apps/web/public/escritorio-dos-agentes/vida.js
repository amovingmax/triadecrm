/* ============================================================
   VIDA: o que cada boneco faz, a partir do trabalho de verdade.
   A aba Agentes do CRM manda, pela ponte, o estado de cada agente
   (o mesmo do cartão): trabalhando, parado ou com problema.
     - trabalhando: senta na própria mesa e trabalha;
     - parado: vai para a copa (café, água, geladeira, banco, rede);
     - com problema: fica na mesa com o sinal vermelho.
   Não há sorteio de tarefa nem cliente inventado: o único cliente
   que aparece é o da mesa do Corretor, enquanto ele está trabalhando.
   ============================================================ */
var SIM = (function (M, ARTE) {
  'use strict';
  var T = 16, VEL = 46, TIPOS = M.TIPOS;
  var IDS = ['corretor', 'funil', 'cientista', 'oportunidades', 'prospeccao', 'avaliadora'];
  var NOME = { corretor: 'Corretor', funil: 'Funil', cientista: 'Cientista', oportunidades: 'Oportunidades', prospeccao: 'Prospecção', avaliadora: 'Avaliadora' };
  /* o ícone do balão enquanto cada um trabalha na mesa */
  var ICONES = {
    corretor: ['chat', 'casa', 'foto'], funil: ['termo', 'chat'], cientista: ['grafico', 'lupa'],
    oportunidades: ['pino', 'lupa'], prospeccao: ['alvo', 'lupa'], avaliadora: ['check', 'lupa']
  };
  var S = {
    t: 0, seres: [], ag: {}, cao: null, res: {}, est: {}, falhas: 0, fontesRuins: 0, reuniao: null,
    cadeira: null, nCliente: 0, mudou: true, pend: { achados: 0, licoes: 0 }, licoesNoCaderno: 0,
    temp: { quentes: 0, mornos: 0, frios: 0 }, estado: {}, iniciado: false,
    NOME: NOME, IDS: IDS
  };
  function E(id) { return S.est[id] || (S.est[id] = {}); }
  function sorte(l) { return l[Math.floor(Math.random() * l.length)]; }
  function entre(a, b) { return a + Math.random() * (b - a); }

  function Ser(id, look, x, y, dir) {
    var s = { id: id, look: look, x: x, y: y, px: x * T + 8, py: y * T + 14, dir: dir || 'baixo', pose: 'parado', f: 0, ft: Math.random() * 4, item: null, balao: null, fila: [], passo: null, rota: null, assento: null, deitado: null, status: 'parado', texto: '', ultima: '', alfa: 1, pisca: entre(1, 5) };
    S.seres.push(s);
    return s;
  }
  function fala(s, icone, dur, tipo) { s.balao = { i: icone, ate: S.t + (dur || 2), tipo: tipo || '' }; }
  function diz(s, status, texto) { if (s.status !== status || s.texto !== texto) { s.status = status; s.texto = texto; S.mudou = true; } }
  function soltar(s) { Object.keys(S.res).forEach(function (k) { if (S.res[k] === s.id) delete S.res[k]; }); }
  function levantar(s) {
    s.assento = null;
    if (s.deitado) { if (E(s.deitado).quem === s.id) E(s.deitado).quem = null; s.deitado = null; }
  }
  function vago(x, y, s) { var r = S.res[x + ',' + y]; return !r || r === s.id; }

  /* ---------------- passos ---------------- */
  function faz(fn) { return { ini: function (s) { fn(s); }, upd: function () { return true; } }; }
  function status(st, tx) { return faz(function (s) { diz(s, st, tx); }); }
  function ir(p) {
    return {
      ini: function (s) {
        var q = typeof p === 'function' ? p(s) : p;
        this.q = q;
        if (!q) return false;
        if (s.x === q.x && s.y === q.y && Math.abs(s.px - (s.x * T + 8)) < 1) { soltar(s); S.res[q.x + ',' + q.y] = s.id; s.rota = []; if (!s.assento && !s.deitado) s.pose = 'parado'; return true; }
        var r = M.caminho(s.x, s.y, q.x, q.y);
        if (!r) return false;
        levantar(s); soltar(s); S.res[q.x + ',' + q.y] = s.id;
        if (Math.abs(s.px - (s.x * T + 8)) > 1 || Math.abs(s.py - (s.y * T + 14)) > 1) r.unshift([s.x, s.y]);
        s.rota = r;
        return true;
      },
      upd: function (s, dt) {
        var anda = VEL * (s.vel || 1) * dt;
        while (anda > 0 && s.rota && s.rota.length) {
          var a = s.rota[0], ax = a[0] * T + 8, ay = a[1] * T + 14, dx = ax - s.px, dy = ay - s.py, d = Math.abs(dx) + Math.abs(dy);
          if (Math.abs(dx) > 0.5) s.dir = dx > 0 ? 'dir' : 'esq'; else if (Math.abs(dy) > 0.5) s.dir = dy > 0 ? 'baixo' : 'cima';
          if (d <= anda) { s.px = ax; s.py = ay; s.x = a[0]; s.y = a[1]; s.rota.shift(); anda -= d; }
          else if (Math.abs(dx) > 0.5) { s.px += (dx > 0 ? 1 : -1) * Math.min(anda, Math.abs(dx)); anda = 0; }
          else { s.py += (dy > 0 ? 1 : -1) * anda; anda = 0; }
          s.pose = s.item ? 'levar' : 'andar';
        }
        if (!s.rota || !s.rota.length) { if (!s.assento && !s.deitado) s.pose = 'parado'; if (this.q && this.q.dir && !s.assento) s.dir = this.q.dir; return true; }
        return false;
      }
    };
  }
  function sentar(p, alto) {
    return faz(function (s) { var q = typeof p === 'function' ? p(s) : p; s.assento = { x: q.x, y: q.y, dir: q.dir, tipo: alto || 'cadeira' }; s.dir = q.dir; s.pose = 'sentado'; });
  }
  function fazer(dur, o) {
    o = o || {};
    return {
      ini: function (s) {
        this.r = dur;
        if (o.item !== undefined) s.item = o.item;
        if (o.dir) s.dir = o.dir;
        if (o.pose) s.pose = o.pose; else s.pose = s.assento ? 'sentado' : 'parado';
        if (o.balao) fala(s, o.balao, dur, o.tipo);
        if (o.ini) o.ini(s);
      },
      upd: function (s, dt) { this.r -= dt; if (o.upd) o.upd(s, dt); return this.r <= 0; },
      fim: function (s) { if (o.fim) o.fim(s); if (!s.assento && !s.deitado) s.pose = 'parado'; }
    };
  }
  function interromper(s) {
    s.fila = []; s.passo = null; s.rota = null; s.item = null; s.balao = null; s.vel = 1;
    if (!s.assento && !s.deitado) s.pose = 'parado';
    soltar(s);
  }

  /* ---------------- a mesa ---------------- */
  function assentoDe(id) { var e = M.estacaoDe(id); return M.ponto(e, TIPOS[e.tipo].assento); }
  function sentado(s) { var a = assentoDe(s.id); return !!(s.assento && s.assento.x === a.x && s.assento.y === a.y); }
  function naMesa(s, st, texto) {
    var a = assentoDe(s.id), l = [status(st, texto)];
    if (!sentado(s)) l.push(ir(a), sentar(a));
    if (st === 'problema') return l.concat([fazer(entre(5, 8), { pose: 'sentado', balao: 'erro', tipo: 'erro' })]);
    return l.concat([fazer(entre(6, 10), { pose: 'digitar', balao: sorte(ICONES[s.id]) }), fazer(entre(1.5, 3), { pose: 'sentado' })]);
  }

  /* ---------------- a copa ---------------- */
  var COPA = M.SALAS.filter(function (r) { return r.id === 'copa'; })[0];
  function naCopa(x, y) { return x >= COPA.x && x < COPA.x + COPA.w && y >= COPA.y && y < COPA.y + COPA.h; }
  function pontoLivre(o, s) {
    if (!o) return null;
    var l = M.pontosDe(o).filter(function (p) { return M.livre(p.x, p.y) && vago(p.x, p.y, s) && M.caminho(s.x, s.y, p.x, p.y); });
    return l.length ? sorte(l) : null;
  }
  function noObjeto(s, o, texto, icone, dur, op) {
    op = op || {};
    var p = pontoLivre(o, s);
    if (!p) return null;
    return [status('parado', texto), ir(p),
      fazer(dur, { pose: op.pose, balao: icone, ini: function (q) { E(o.id).usoAte = S.t + dur; if (op.ini) op.ini(q); }, fim: function (q) { if (op.fim) op.fim(q); } })];
  }
  function lugares(tipo) {
    var l = [];
    M.doTipo(tipo).forEach(function (o) { TIPOS[tipo].lugares.forEach(function (p) { var q = M.ponto(o, p); if (tipo === 'banco') q.dir = dirBanco(o); q.id = o.id; l.push(q); }); });
    return l;
  }
  function dirBanco(o) { var m = M.doTipo('mesaRedonda')[0]; return m && m.x + 1 < o.x + 0.5 ? 'esq' : 'dir'; }
  /* o que dá para fazer na copa; cada um devolve a fila de passos, ou nada se não houver lugar */
  var NA_COPA = {
    cafe: function (s, tx) {
      var b = M.doTipo('balcao')[0];
      return noObjeto(s, b, tx, 'cafe', 4, { ini: function () { E(b.id).cafeAte = S.t + 3.4; }, fim: function (q) { q.item = 'cafe'; } });
    },
    agua: function (s, tx) { return noObjeto(s, M.doTipo('gelagua')[0], tx, 'gota', 3.4, { ini: function (q) { q.item = 'agua'; }, fim: function (q) { q.item = null; } }); },
    geladeira: function (s, tx) { return noObjeto(s, M.doTipo('geladeira')[0], tx, 'coracao', 3.4); },
    banco: function (s, tx) {
      var l = lugares('banco').filter(function (p) { return naCopa(p.x, p.y) && vago(p.x, p.y, s) && M.caminho(s.x, s.y, p.x, p.y); });
      if (!l.length) return null;
      var p = sorte(l);
      return [status('parado', tx), ir(p), sentar(p, 'banco'), fazer(entre(8, 14), { pose: 'sentado', balao: 'cafe' })];
    },
    rede: function (s, tx) {
      var r = M.doTipo('rede')[0], p = pontoLivre(r, s);
      if (!p || E(r.id).quem) return null;
      return [status('parado', tx), ir(p), faz(function (q) { if (!E(r.id).quem) { E(r.id).quem = q.id; q.deitado = r.id; } }), fazer(entre(14, 22), { balao: 'z' }), faz(function (q) { levantar(q); q.pose = 'parado'; })];
    }
  };
  /* sem lugar livre nos móveis: fica de pé num canto livre da copa */
  function emPe(s, tx) {
    var l = [];
    for (var y = COPA.y; y < COPA.y + COPA.h; y++) for (var x = COPA.x; x < COPA.x + COPA.w; x++) if (M.livre(x, y) && vago(x, y, s)) l.push({ x: x, y: y });
    for (var i = 0; i < 8 && l.length; i++) {
      var p = sorte(l);
      if (M.caminho(s.x, s.y, p.x, p.y)) return [status('parado', tx), ir(p), fazer(entre(6, 10), { balao: Math.random() < 0.5 ? 'cafe' : undefined })];
    }
    return [status('parado', tx), fazer(4)];
  }
  function naCopaFila(s, tx) {
    var l = Object.keys(NA_COPA).filter(function (k) { return k !== s.ultima; });
    for (var i = 0; i < 6 && l.length; i++) {
      var k = sorte(l), r = NA_COPA[k](s, tx);
      if (r) { s.ultima = k; return r; }
      l.splice(l.indexOf(k), 1);
    }
    s.ultima = '';
    return emPe(s, tx);
  }

  /* ---------------- o cliente da mesa do Corretor ---------------- */
  function clientes() { return S.seres.filter(function (s) { return s.cliente; }); }
  function lugarCliente() {
    var e = M.estacaoDe('corretor'), t = TIPOS[e.tipo];
    return t.cliente ? { p: M.ponto(e, t.cliente), senta: true } : { p: M.ponto(e, t.visita), senta: false };
  }
  function chegarCliente() {
    if (clientes().some(function (c) { return c.estado !== 'saindo'; })) return;
    var c = Ser('cli' + (++S.nCliente), ARTE.visitante(), 0, 22, 'dir'), d = lugarCliente();
    c.cliente = true; c.estado = 'indo'; c.alfa = 0; c.texto = 'Conversando com o Corretor';
    S.portaAte = S.t + 2.4; S.cadeira = c.id;
    c.fila = [ir(d.p)].concat(d.senta ? [sentar(d.p)] : [], [faz(function (q) { q.estado = 'cadeira'; fala(q, 'casa', 2.6); })]);
  }
  function sairCliente(c) {
    if (S.cadeira === c.id) S.cadeira = null;
    c.estado = 'saindo'; c.texto = 'Já foi atendido'; c.passo = null;
    c.fila = [fazer(1.4, { balao: 'check' }), ir({ x: 1, y: 22 }), faz(function () { S.portaAte = S.t + 2.2; }), ir({ x: 0, y: 22 }), faz(function (q) { q.sumir = true; })];
  }
  function vidaDoCliente(c) { return c.estado === 'cadeira' ? [fazer(entre(4, 7), { pose: c.assento ? 'sentado' : 'parado' }), faz(function (q) { if (Math.random() < 0.4) fala(q, 'pontos', 2.2); })] : []; }

  /* ---------------- o cérebro: só obedece ao estado real ---------------- */
  var ESTADO_DO_BONECO = { trabalhando: 'trabalhando', com_problema: 'problema', parado: 'parado' };
  function cerebro(s) {
    var e = S.estado[s.id] || { estado: 'parado', frase: '' }, st = ESTADO_DO_BONECO[e.estado] || 'parado';
    if (st === 'parado') return naCopaFila(s, e.frase);
    return naMesa(s, st, e.frase);
  }

  /* o painel mudou: quem trocou de estado larga o que fazia e vai para o lugar certo */
  function definir(d) {
    (d.agentes || []).forEach(function (a) {
      if (IDS.indexOf(a.agente) < 0) return;
      var antes = S.estado[a.agente], s = S.ag[a.agente];
      S.estado[a.agente] = { estado: a.estado, frase: a.frase || '', esperando: a.esperando || 0 };
      if (!s) return;
      if (!antes || antes.estado !== a.estado) { levantarSeMudou(s, a.estado); interromper(s); }
      else diz(s, s.status, a.frase || '');
    });
    var c = S.estado.corretor;
    var cli = clientes().filter(function (q) { return q.estado !== 'saindo'; })[0];
    if (S.iniciado) {
      if (c && c.estado === 'trabalhando' && !cli) chegarCliente();
      if ((!c || c.estado !== 'trabalhando') && cli) sairCliente(cli);
    }
    var t = d.temperaturas || {};
    S.temp = { quentes: +t.quentes || 0, mornos: +t.mornos || 0, frios: +t.frios || 0 };
    S.pend = { achados: Math.min(3, +d.melhores || 0), licoes: Math.min(3, +d.licoes || 0) };
    S.fontesRuins = Math.min(3, +d.fontesRuins || 0);
    S.mudou = true;
  }
  /* quem vai para a copa levanta da cadeira; quem volta para a mesa sai da rede */
  function levantarSeMudou(s, novo) { if (novo === 'parado' || s.deitado) levantar(s); }

  /* ---------------- o Caramelo ---------------- */
  function vidaDoCao(c) {
    if (c.espera && S.t < c.espera) return [fazer(2, { pose: 'sentar' })];
    var cama = M.doTipo('caminha')[0], k = Math.random();
    if (cama && k < 0.3) return [ir({ x: Math.floor(cama.x), y: Math.floor(cama.y) }), fazer(entre(14, 24), { pose: 'dormir', balao: Math.random() < 0.5 ? 'z' : undefined })];
    for (var i = 0; i < 20; i++) {
      var x = Math.floor(entre(2, 33)), y = Math.floor(entre(5, 25));
      if (M.livre(x, y) && M.piso[y][x] && x !== 14 && M.caminho(c.x, c.y, x, y)) return [ir({ x: x, y: y }), fazer(entre(4, 9), { pose: 'sentar' })];
    }
    return [fazer(3, { pose: 'sentar' })];
  }

  /* ---------------- relógio ---------------- */
  function mover(s, dt) {
    var n = 0;
    s.pisca -= dt; if (s.pisca < -0.14) s.pisca = entre(2, 6);
    if (s.balao && S.t > s.balao.ate) s.balao = null;
    if (s.cliente && s.estado !== 'saindo' && s.alfa < 1) s.alfa = Math.min(1, s.alfa + dt * 3);
    while (n++ < 12) {
      if (!s.passo) {
        if (!s.fila.length) {
          if (s.cao) s.fila = vidaDoCao(s); else if (s.cliente) s.fila = vidaDoCliente(s); else if (NOME[s.id]) s.fila = cerebro(s) || [];
          if (!s.fila.length) break;
        }
        s.passo = s.fila.shift();
        var ok = s.passo.ini ? s.passo.ini(s) : true;
        if (ok === false) { s.passo = null; s.fila = []; s.item = null; s.vel = 1; s.fila = [fazer(1)]; continue; }
      }
      var p = s.passo, fim = p.upd ? p.upd(s, dt) : true;
      if (!fim) break;
      if (s.passo === p) s.passo = null;
      if (p.fim) p.fim(s);
      dt = 0;
    }
    var vel = s.pose === 'andar' || s.pose === 'levar' ? 8 * (s.vel || 1) : s.pose === 'digitar' ? 7 : s.pose === 'alcancar' ? 2.6 : s.pose === 'comemorar' ? 6 : 1.3;
    s.ft += (s._dt || 0) * vel;
  }
  function tick(dt) {
    S.t += dt;
    S.seres.forEach(function (s) { s._dt = dt; mover(s, dt); });
    S.seres = S.seres.filter(function (s) { if (s.sumir) soltar(s); return !s.sumir; });
  }
  /* a cena chama ao sair do Decorar; aqui o Decorar não existe, mas a função fica para ela */
  function reassentar() {}

  /* ---------------- começar: cada um já no lugar do estado de agora ---------------- */
  function pontoNaCopa(usados) {
    for (var y = COPA.y + 2; y < COPA.y + COPA.h; y++) for (var x = COPA.x + 1; x < COPA.x + COPA.w; x++) {
      if (M.livre(x, y) && usados.indexOf(x + ',' + y) < 0 && M.caminho(1, 22, x, y)) return { x: x, y: y, dir: 'baixo' };
    }
    return null;
  }
  function iniciar() {
    var usados = [];
    IDS.forEach(function (id) {
      var e = S.estado[id] || { estado: 'parado', frase: '' }, a = assentoDe(id), p = a, naMesaAgora = e.estado !== 'parado';
      if (!naMesaAgora) { p = pontoNaCopa(usados) || a; usados.push(p.x + ',' + p.y); }
      var s = Ser(id, ARTE.LOOK[id], p.x, p.y, p.dir || 'baixo');
      S.ag[id] = s;
      if (naMesaAgora && p === a) { s.assento = { x: a.x, y: a.y, dir: a.dir, tipo: 'cadeira' }; s.dir = a.dir; s.pose = 'sentado'; S.res[a.x + ',' + a.y] = id; }
      diz(s, ESTADO_DO_BONECO[e.estado] || 'parado', e.frase);
    });
    if (S.estado.corretor && S.estado.corretor.estado === 'trabalhando') {
      var d = lugarCliente(), c = Ser('cli0', ARTE.visitante(), d.p.x, d.p.y, 'cima');
      c.cliente = true; c.estado = 'cadeira'; c.texto = 'Conversando com o Corretor'; S.cadeira = c.id;
      if (d.senta) { c.assento = { x: d.p.x, y: d.p.y, dir: 'cima', tipo: 'cadeira' }; c.pose = 'sentado'; }
    }
    S.cao = Ser('caramelo', null, 5, 23, 'dir'); S.cao.cao = true; S.cao.vel = 0.75; S.cao.fila = [fazer(9, { pose: 'sentar' })];
    S.iniciado = true;
    for (var i = 0; i < 8; i++) tick(0.1);
  }

  S.pinosVisiveis = function () { return S.pend.achados; };
  S.E = E; S.fala = fala; S.tick = tick; S.iniciar = iniciar; S.definir = definir; S.reassentar = reassentar; S.clientes = clientes; S.assentoDe = assentoDe;
  return S;
})(MUNDO, ARTE);
