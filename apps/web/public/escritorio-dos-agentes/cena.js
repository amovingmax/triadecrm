/* ============================================================
   CENA: desenha tudo, cuida da câmera e dos cliques. (O Decorar do protótipo fica desligado na aba do CRM.)
   ============================================================ */
var CENA = (function (A, MOV, M, SIM) {
  'use strict';
  var T = 16, C = A.C, LW = M.W * T, LH = M.H * T, TIPOS = M.TIPOS, E = SIM.E;
  var caixa, tela, ctx, dpr = 1, larg = 0, alt = 0, base = 1, nivel = 0, z = 1;
  var cam = { x: LW / 2, y: LH / 2 }, buf = A.cv(LW, LH), g = buf.getContext('2d'), fundo = A.cv(LW, LH), versao = -1, sobe = null;
  var tempo = 0, ultimo = 0, visivel = true, hover = null, sel = null, mouse = null, arrasto = null, seguir = false;
  var X = { pausado: false, aoClicar: function () {}, aoHover: function () {}, aoSelecionar: function () {}, aoEditar: function () {}, hora: null };
  var ED = { on: false, modo: 'mover', novo: null, piso: 'taco', sel: null, pega: null, hist: [], pintando: false };
  g.imageSmoothingEnabled = false;

  /* ---------------- fundo fixo: pisos, paredes e tapetes ---------------- */
  function img(o, nome, px, py) { var s = MOV.S[nome]; o.drawImage(s.img, Math.round(px + s.ox), Math.round(py + s.oy)); }
  function desenharFundo() {
    var f = fundo.getContext('2d'), peq = A.cv(T, T), pt = A.pincel(peq), x, y;
    f.imageSmoothingEnabled = false;
    f.fillStyle = '#0b1a19'; f.fillRect(0, 0, LW, LH);
    for (y = 0; y < M.H; y++) for (x = 0; x < M.W; x++) if (M.piso[y][x]) { MOV.PISO[M.piso[y][x]](pt, x, y); f.drawImage(peq, x * T, y * T); }
    M.FACES.forEach(function (q) {
      var w = q[2] * T, h = q[3] * T, c = A.cv(w, h);
      MOV.PAREDE[q[4]](A.pincel(c), w, h);
      f.drawImage(c, q[0] * T, q[1] * T);
      f.fillStyle = A.K; f.fillRect(q[0] * T, (q[1] + q[3]) * T - 1, w, 1);
      f.fillStyle = 'rgba(10,24,30,.20)'; f.fillRect(q[0] * T, (q[1] + q[3]) * T, w, 4);
      f.fillStyle = 'rgba(10,24,30,.10)'; f.fillRect(q[0] * T, (q[1] + q[3]) * T + 4, w, 3);
    });
    /* topo das paredes */
    var cap = {};
    function poe(x0, y0, w, h, tipo) { for (var b = y0; b < y0 + h; b++) for (var a = x0; a < x0 + w; a++) if (!M.piso[b][a]) cap[a + ',' + b] = tipo || 1; }
    poe(0, 0, 48, 1); poe(0, 26, 48, 1); poe(0, 0, 1, 27); poe(47, 0, 1, 27); poe(14, 0, 1, 27); poe(34, 14, 1, 13); poe(34, 0, 1, 14, 2); poe(0, 12, 15, 1); poe(34, 13, 14, 1);
    Object.keys(cap).forEach(function (k) {
      var q = k.split(','), a = +q[0], b = +q[1], px = a * T, py = b * T, v = cap[k] === 2 && b > 0 && b < 13;
      f.fillStyle = v ? '#8fd0d2' : '#1d4f4c'; f.fillRect(px, py, T, T);
      if (v) { f.fillStyle = '#c4eef0'; f.fillRect(px + 4, py, 2, T); f.fillStyle = '#6bb5b9'; f.fillRect(px + 10, py, 1, T); if (b % 3 === 0) { f.fillStyle = '#1f6a65'; f.fillRect(px, py, T, 2); } }
      [[0, -1, 0, 0, T, 1, 0, 1], [0, 1, 0, T - 1, T, 1, 0, -1], [-1, 0, 0, 0, 1, T, 1, 0], [1, 0, T - 1, 0, 1, T, -1, 0]].forEach(function (n) {
        if (cap[(a + n[0]) + ',' + (b + n[1])]) return;
        f.fillStyle = v ? '#1f6a65' : '#34807a'; f.fillRect(px + n[2] + n[6] * 1, py + n[3] + n[7] * 1, n[4], n[5]);
        f.fillStyle = A.K; f.fillRect(px + n[2], py + n[3], n[4], n[5]);
      });
    });
    /* ponta da parede em cima de cada porta, e soleira */
    M.VAOS.forEach(function (v) {
      var px = v[0] * T, py = v[1] * T;
      f.fillStyle = v[0] === 34 && v[1] < 13 ? '#b7dfe0' : '#e6dabd'; f.fillRect(px, py, T, 9);
      f.fillStyle = C.T2; f.fillRect(px, py + 6, T, 3); f.fillStyle = A.K; f.fillRect(px, py + 9, T, 1);
      f.fillStyle = 'rgba(10,24,30,.18)'; f.fillRect(px, py + 10, T, 4);
      f.fillStyle = 'rgba(20,40,45,.16)'; f.fillRect(px, py + 10, 1, v[2] * T - 10); f.fillRect(px + T - 1, py + 10, 1, v[2] * T - 10);
    });
    img(f, 'capacho', 17, 21 * T + 1);
    M.layout.obj.forEach(function (o) { if (TIPOS[o.tipo].chao && !(ED.pega && ED.pega.o.id === o.id)) img(f, TIPOS[o.tipo].img, o.x * T, o.y * T); });
    versao = M.versao;
  }
  function moldura(w, h) {
    return A.movel(w, h, function (t) {
      t.r(0, 0, w, 3, C.C0).r(0, h - 3, w, 3, C.C0).r(0, 0, 3, h, C.C0).r(w - 3, 0, 3, h, C.C0).r(0, h - 1, w, 1, C.C3);
      for (var i = 1; i < Math.round(w / 34); i++) t.r(Math.round(i * w / Math.round(w / 34)) - 1, 3, 2, h - 6, C.C0);
      t.r(3, Math.round(h * 0.36), w - 6, 1, C.C1);
    }, true);
  }
  var MOLD = M.JANELAS.map(function (j) { return moldura(j.w, j.h); });

  /* ---------------- o que aparece nas telas e quadros ---------------- */
  function R(x, y, w, h, cor) { g.fillStyle = cor; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function monitor(x, y, w, h, quem, ligado) {
    if (!ligado) { R(x, y, w, h, '#10282b'); R(x + 2, y + 1, 3, 1, '#28484b'); R(x + 2, y + 2, 1, 2, '#28484b'); return; }
    var t = tempo, i;
    R(x, y, w, h, '#0d3a3c');
    if (quem === 'cientista') { for (i = 0; i < Math.floor(w / 3); i++) { var a = 2 + Math.round((h - 4) * (0.5 + 0.5 * Math.sin(i * 1.3 + t * 1.6))); R(x + 1 + i * 3, y + h - a, 2, a, i % 3 === 2 ? C.O2 : C.T0); } }
    else if (quem === 'corretor') { for (i = 0; i < 3; i++) R(i % 2 ? x + w - 10 : x + 1, y + 1 + i * 4, 9, 2, i % 2 ? C.V1 : C.C0); }
    else if (quem === 'funil') { R(x + 1, y + 1, w - 2, 2, C.frio); R(x + 3, y + 4, w - 6, 2, C.morno); R(x + 6, y + 7, w - 12, 2, C.quente); R(x + 1 + (t * 6) % (w - 3), y + 1, 2, 2, '#fff'); }
    else if (quem === 'oportunidades') { R(x, y, w, h, '#7cc8d6'); R(x + 3, y + 2, w - 6, h - 4, '#e9d493'); R(x + 5 + Math.floor(t) % 8, y + 3 + Math.floor(t * 1.7) % 4, 2, 3, C.R2); }
    else { for (i = 0; i < 4; i++) R(x + 2, y + 1 + i * 3, 4 + ((i * 5 + Math.floor(t * 3)) % (w - 8)), 1, i % 2 ? C.O1 : C.T0); }
    if (Math.floor(t * 2) % 2) R(x + w - 3, y + h - 2, 1, 1, '#fff');
  }
  var ENFEITE = {
    cientista: function (x, y) { R(x + 1, y + 4, 5, 4, C.O2); R(x + 2, y - 1, 3, 5, C.V2); R(x, y + 1, 2, 2, C.V2); R(x + 5, y, 2, 2, C.V2); R(x + 3, y - 2, 1, 1, C.R1); },
    oportunidades: function (x, y) { R(x, y + 2, 8, 6, C.S1); R(x + 2, y + 3, 4, 3, C.V1); R(x + 5, y + 4, 1, 2, C.R2); },
    funil: function (x, y) { R(x + 2, y - 2, 3, 8, C.C0); R(x + 3, y, 1, 6, C.quente); R(x + 1, y + 5, 5, 4, C.quente); R(x + 2, y + 6, 1, 1, C.R1); },
    prospeccao: function (x, y) { R(x, y, 7, 7, C.R2); R(x + 1, y + 1, 5, 5, C.C0); R(x + 2, y + 2, 3, 3, C.R2); },
    avaliadora: function (x, y) { R(x + 1, y, 6, 4, C.Y2); R(x + 2, y, 2, 3, C.Y1); R(x + 3, y + 4, 2, 2, C.Y2); R(x + 1, y + 6, 6, 2, C.M4); },
    corretor: function (x, y) { R(x, y - 1, 5, 9, C.G5); R(x + 1, y, 3, 6, Math.floor(tempo * 2) % 2 ? C.V1 : C.V2); }
  };
  function vidaParede(o) {
    var x = o.x, y = o.y, i, t = tempo;
    if (o.id === 'telao') {
      var v = [784, 1020, 1000, 800, 943, 709, 277];
      R(x + 5, y + 5, 26, 2, C.T0); R(x + 34, y + 5, 12, 2, '#2f6f76');
      for (i = 0; i < 7; i++) { var a = Math.round(v[i] / 1020 * 20), q = Math.round(Math.sin(t * 1.4 + i)); R(x + 7 + i * 7, y + 31 - a - (q > 0 ? 1 : 0), 5, a + (q > 0 ? 1 : 0), i === 0 ? C.O2 : C.T1); }
      for (i = 0; i < 26; i++) R(x + 59 + i, y + 24 - i * 0.35 - 3 * Math.sin(i / 3 + t), 1, 1, C.Y1);
      R(x + 58, y + 30, 28, 1, '#2f6f76');
    } else if (o.id === 'mapa') {
      [[49, 24], [47, 15], [48, 19]].forEach(function (p, n) {
        if (n >= SIM.pinosVisiveis()) return;
        var b = SIM.pend.achados > 0 && Math.floor(t * 2 + n) % 3 === 0 ? -1 : 0;
        R(x + p[0] - 1, y + p[1] - 5 + b, 3, 3, C.R2); R(x + p[0] - 1, y + p[1] - 5 + b, 1, 1, '#fff'); R(x + p[0], y + p[1] - 2 + b, 1, 2, A.K);
      });
    } else if (o.id === 'quadroFunil') {
      /* os clientes de verdade, pela temperatura do Funil (cada lado cabe 30 quadradinhos) */
      var tp = SIM.temp || { quentes: 0, mornos: 0, frios: 0 }, nq = Math.min(30, tp.quentes), nm = Math.min(30 - nq, tp.mornos);
      for (i = 0; i < Math.min(30, tp.frios); i++) R(x + 4 + (i % 5) * 4, y + 11 + Math.floor(i / 5) * 4, 3, 3, C.frio);
      for (i = 0; i < nq + nm; i++) R(x + 25 + (i % 5) * 4, y + 11 + Math.floor(i / 5) * 4, 3, 3, i < nq ? C.quente : C.morno);
      var k = (SIM.t - (E('quadroFunil').cartao || -99)) / 4;
      if (k < 1) { var cx = k < 0.5 ? 14 + k * 2 * 20 : 34 - (k - 0.5) * 2 * 20, cy = 27 - Math.sin(Math.min(1, k * 2) * Math.PI) * 5; R(x + cx - 1, y + cy - 1, 7, 5, A.K); R(x + cx, y + cy, 5, 3, C.Y1); }
    } else if (o.id === 'cortica') {
      var usa = E('cortica').usoAte > SIM.t;
      [[6, 6, C.Y1, 5], [27, 5, C.A1, 3], [8, 21, C.O0, 2], [29, 20, C.V0, 0]].forEach(function (n) {
        R(x + n[0], y + n[1], 15, 13, n[2]); R(x + n[0], y + n[1] + 12, 15, 1, 'rgba(0,0,0,.2)'); R(x + n[0] + 7, y + n[1] - 1, 2, 2, C.R2); R(x + n[0] + 2, y + n[1] + 3, 10, 1, 'rgba(0,0,0,.35)'); R(x + n[0] + 2, y + n[1] + 5, 7, 1, 'rgba(0,0,0,.25)');
        for (var j = 0; j < 5; j++) R(x + n[0] + 2 + j * 2.4, y + n[1] + 9, 2, 2, j < n[3] ? C.T3 : 'rgba(0,0,0,.14)');
      });
      if (usa && Math.floor(t * 4) % 2) R(x + 22, y + 14, 8, 8, '#fff6c9');
    } else if (o.id === 'relogio') {
      var d = X.agora(), am = d.m / 60 * 6.283, ah = (d.h % 12 + d.m / 60) / 12 * 6.283;
      R(x + 6, y + 6, 1, 1, A.K);
      for (i = 1; i < 5; i++) R(x + 6 + Math.sin(am) * i, y + 6 - Math.cos(am) * i, 1, 1, A.K);
      for (i = 1; i < 4; i++) R(x + 6 + Math.sin(ah) * i, y + 6 - Math.cos(ah) * i, 1, 1, C.O2);
    } else if (o.id === 'tv') {
      if (!E('tv').ligada) { R(x + 4, y + 4, 8, 1, '#294247'); return; }
      R(x + 2, y + 2, 42, 22, '#103f43'); R(x + 5, y + 5, 18, 2, C.T0);
      for (i = 0; i < 6; i++) { var b2 = 3 + (i * 7 + Math.floor(t * 2)) % 10; R(x + 6 + i * 6, y + 21 - b2, 4, b2, i % 2 ? C.O2 : C.T1); }
    } else if (o.id === 'chaves') {
      var falta = E('chaves').usoAte > SIM.t;
      for (i = 0; i < 8; i++) { var kx = x + 5 + (i % 4) * 6, ky = y + (i < 4 ? 5 : 13); R(kx, ky, 2, 1, C.G1); if (!(falta && i === 2)) { R(kx - 1, ky + 1, 3, 2, i % 3 ? C.Y2 : C.G2); R(kx, ky + 3, 1, 3, i % 3 ? C.Y2 : C.G2); } }
    } else if (o.id === 'arcond') { for (i = 0; i < 3; i++) if (Math.floor(t * 2 + i) % 3) R(x + 7 + i * 7, y + 11 + Math.floor(t * 3 + i) % 3, 4, 1, 'rgba(200,240,245,.5)'); }
  }

  /* ---------------- móveis (entram numa lista para ordenar por profundidade) ---------------- */
  function pecas(o, l) {
    var t = TIPOS[o.tipo], px = o.x * T, py = o.y * T, st = E(o.id), agora = SIM.t, b = (o.y + t.h) * T - 2;
    function add(prof, fn) { l.push({ b: prof, f: fn }); }
    if (t.chao) return;
    if (t.estacao) {
      var as = M.ponto(o, t.assento), dono = o.dono && SIM.ag[o.dono], on = !!(dono && dono.assento && dono.assento.x === as.x && dono.assento.y === as.y);
      if (t.assento.dir === 'cima') {
        add((o.y + 2) * T - 1, function () {
          img(g, t.mesa, px, py);
          if (t.mesa === 'mesaDupla') { monitor(px + 3, py - 10, 18, 11, o.dono, on); monitor(px + 27, py - 10, 18, 11, 'lista', on); } else monitor(px + 14, py - 10, 20, 11, o.dono, on);
          sobreMesa(px, py + 5, 39, 8);
        });
        add((o.y + 3) * T - 1, function () { img(g, 'cadCostas', as.x * T, as.y * T); });
      } else {
        add(as.y * T + 2, function () { img(g, 'cadFrente', as.x * T, as.y * T); });
        add((o.y + 3) * T - 1, function () {
          img(g, t.mesa, px, py + T);
          if (on) { R(px + 16, py + T - 7, 16, 1, C.A0); R(px + 31, py + T + 1, 1, 1, Math.floor(tempo * 2) % 2 ? C.V1 : C.V3); }
          sobreMesa(px, py + T - 1, 38, 4);
        });
        if (t.cliente) { var cl = M.ponto(o, t.cliente); add((cl.y + 1) * T - 1, function () { img(g, 'cadCostasL', cl.x * T, cl.y * T); }); }
      }
      return;
    }
    function add2() {}
    if (t.cadeira) {
      if (t.cadeira[0] === 'cima') add((o.y + 1) * T - 1, function () { img(g, 'cadCostas' + t.cadeira[1], px, py); });
      else add(o.y * T + 2, function () { img(g, 'cadFrente' + t.cadeira[1], px, py); });
      return;
    }
    if (t.lugares) b = o.y * T + 4;
    add(b, function () {
      var nome = t.img, i, uso = st.usoAte > agora;
      if (o.tipo === 'arquivo' && uso) nome = 'arquivoAberto';
      if (o.tipo === 'geladeira' && uso) nome = 'geladeiraAberta';
      img(g, nome, px, py);
      if (o.tipo === 'rack') {
        var r = M.doTipo('rack').indexOf(o), n = r === 0 ? 5 : 4, ini = r === 0 ? 0 : 1 + r * 4;
        for (i = 0; i < n; i++) {
          var f = ini + i, ruim = f >= 13 - SIM.fontesRuins || (r === 1 && i < SIM.falhas);
          R(px + 11, py - 18 + i * 5, 2, 2, ruim ? (Math.floor(tempo * 3) % 2 ? C.R2 : '#5e1f1a') : ((Math.floor(tempo * 4 + f * 1.7) % 5) ? C.V1 : C.V3));
          R(px + 8, py - 18 + i * 5, 2, 1, uso && Math.floor(tempo * 9 + i) % 2 ? C.A1 : '#2a5d66');
        }
        if (uso) { for (i = 0; i < 3; i++) R(px + 3 + (Math.floor(tempo * 11 + i * 5) % 11), py - 14 + (Math.floor(tempo * 7 + i * 9) % 20), 1, 1, C.Y1); }
      } else if (o.tipo === 'balcao') {
        R(px + 16, py - 17, 1, 1, st.cafeAte > agora ? (Math.floor(tempo * 4) % 2 ? C.V1 : C.V3) : C.R3);
        if (st.cafeAte > agora) { R(px + 10, py - 13, 1, 4, C.M4); R(px + 9, py - 10, 4, 3, C.C0); for (i = 0; i < 3; i++) { var s = (tempo * 1.2 + i / 3) % 1; R(px + 10 + Math.sin(s * 6 + i) * 2, py - 26 - s * 10, 2, 2, 'rgba(255,255,255,' + (0.8 - s * 0.8).toFixed(2) + ')'); } }
      } else if (o.tipo === 'gelagua') { if (uso) for (i = 0; i < 3; i++) R(px + 5 + i * 2, py - 12 - ((tempo * 9 + i * 4) % 9), 1, 1, '#fff'); }
      else if (o.tipo === 'impressora') { if (st.imprimeAte > agora) { var h = Math.min(7, Math.round((2.8 - (st.imprimeAte - agora)) * 3.2)); R(px + 4, py - 3, 8, h, C.C0); R(px + 5, py - 3 + Math.max(0, h - 5), 6, Math.min(h, 4), C.A1); R(px + 12, py - 8, 1, 1, Math.floor(tempo * 6) % 2 ? C.V1 : C.V3); } }
      else if (o.tipo === 'mesaVoces') {
        var tot = SIM.pend.achados + SIM.pend.licoes;
        for (i = 0; i < tot; i++) { var cor = i < SIM.pend.licoes ? C.Y1 : C.O2; R(px + 59, py + 7 - i * 3, 15, 3, cor); R(px + 59, py + 9 - i * 3, 15, 1, A.escuro(cor, 0.3)); }
      } else if (o.tipo === 'pedestal') {
        if (uso) R(px + 9 + Math.sin(tempo * 6) * 5, py - 14, 1, 8, C.C0);
        if (st.brilhoAte > agora || SIM.licoesNoCaderno) { for (i = 0; i < (st.brilhoAte > agora ? 7 : 2); i++) { var q = (tempo * 0.8 + i / 7) % 1; R(px + 1 + (i * 5) % 15, py - 14 - q * 12, 1, 1, q < 0.7 ? C.Y1 : C.O1); } }
      } else if (o.tipo === 'maquete') {
        [[22, 30], [54, 30], [67, 30], [82, 30]].forEach(function (p, n) { var w = Math.floor(tempo * 3 + n) % 2; R(px + p[0] + 4, py - 12 + p[1], 1, 7, C.M4); R(px + p[0] + 5, py - 12 + p[1], 4, 3 + (w ? 0 : -1), C.O2); });
        for (i = 0; i < 6; i++) R(px + 6 + ((i * 17 + tempo * 5) % 84), py - 1 + (i % 2) * 3, 4, 1, 'rgba(255,255,255,.6)');
        if (uso) R(px + 8 + (Math.floor(tempo * 2) % 5) * 15, py + 20, 12, 1, '#fff');
      } else if (o.tipo === 'rede') {
        var quem = st.quem && SIM.seres.filter(function (s) { return s.id === st.quem; })[0], fr = Math.floor(tempo * 1.1) % 2;
        if (quem) { g.drawImage(A.rosto(quem.look, 'fechados'), px + 11, py - 15 + fr); g.drawImage(MOV.S.panoCheio[fr], px + 4, py - 15); if (sel === quem.id) cantos(px + 4, py - 18, 72, 40); }
        else g.drawImage(MOV.S.panoVazio[Math.floor(tempo * 0.5) % 2], px + 4, py - 15);
      }
      if (t.planta && st.regadaAte > agora) for (i = 0; i < 5; i++) R(px + 2 + i * 3, py - 14 + ((tempo * 26 + i * 7) % 20), 1, 2, i % 2 ? C.A1 : C.A2);
      add2();
    });
    function sobreMesa(mx, my, cx, py2) {
      var e = E(o.id);
      if (o.dono && ENFEITE[o.dono]) ENFEITE[o.dono](mx + 3, my + 4);
      if (!o.dono) { R(mx + 3, my + 3, 21, 9, A.K); R(mx + 4, my + 4, 19, 7, C.C1); A.escrever({ r: function (a, b2, w, h, c2) { R(a, b2, w, h, c2); } }, 'VAGA', mx + 5, my + 5, C.O3); }
      if (e.pasta && MOV.ITEM[e.pasta]) g.drawImage(MOV.ITEM[e.pasta], mx + 4, my + 12);
      if (e.canecaAte > agora) { g.drawImage(MOV.ITEM.cafe, mx + cx, my + py2); var s2 = (tempo * 0.8) % 1; if (e.canecaAte - agora > 45) R(mx + cx + 3 + Math.sin(tempo * 4), my + py2 - 2 - s2 * 5, 1, 1, 'rgba(255,255,255,' + (0.8 - s2 * 0.7).toFixed(2) + ')'); }
    }
  }

  /* ---------------- gente ---------------- */
  function desloc(s) {
    if (!s.assento) return 0;
    if (s.assento.tipo === 'sofa') return -3;
    if (s.assento.tipo === 'banco') return -5;
    return s.assento.dir === 'baixo' ? 5 : -3;
  }
  var brilhos = new WeakMap();
  function sprite(s) {
    var anda = s.pose === 'andar' || s.pose === 'levar', f = Math.floor(s.ft) % (anda ? 4 : 2);
    if (s.pose === 'levar' && !(s.rota && s.rota.length)) f = 1;
    return A.boneco(s.look, s.dir, s.pose, f, s.pisca < 0 ? 'fechados' : 'abertos');
  }
  function pessoa(s, l) {
    if (s.deitado) return;
    var fx = Math.round(s.px), fy = Math.round(s.py + desloc(s));
    if (s.cao) {
      l.push({ b: fy - 1, f: function () {
        var p = s.pose === 'andar' ? 'andar' : s.pose === 'sentar' || s.pose === 'dormir' ? s.pose : 'andar', im = A.cachorro(p, s.pose === 'parado' ? 0 : Math.floor(s.ft * (p === 'andar' ? 1 : 0.8)) % 2, s.dir === 'esq');
        R(fx - 8, fy - 2, 16, 2, 'rgba(0,0,0,.16)'); g.drawImage(im, fx - 12, fy - 16);
      } });
      return;
    }
    l.push({ b: s.assento ? (s.assento.dir === 'baixo' && s.assento.tipo === 'cadeira' ? s.y * T + 8 : s.y * T + 11) : fy, f: function () {
      var im = sprite(s), x = fx - 11, y = fy - 29, it = s.item && MOV.ITEM[s.item];
      g.globalAlpha = s.alfa;
      if (!s.assento) { R(fx - 6, fy - 2, 12, 2, 'rgba(0,0,0,.2)'); R(fx - 5, fy, 10, 1, 'rgba(0,0,0,.13)'); }
      if (it && s.dir === 'cima' && s.pose !== 'alcancar') g.drawImage(it, fx + 2, fy - 16);
      if (sel === s.id) { var br = brilhos.get(im); if (!br) { br = A.realce(im, '#ffffff'); brilhos.set(im, br); } g.drawImage(br, x - 1, y - 1); }
      g.drawImage(im, x, y);
      if (it) {
        if (s.pose === 'alcancar') g.drawImage(it, fx + 2, fy - 27);
        else if (s.dir === 'baixo') g.drawImage(it, fx - Math.floor(it.width / 2), fy - 14);
        else if (s.dir === 'dir') g.drawImage(it, fx + 3, fy - 15);
        else if (s.dir === 'esq') g.drawImage(it, fx - 3 - it.width, fy - 15);
      }
      g.globalAlpha = 1;
    } });
  }
  function cabeca(s) { /* onde fica o alto da cabeça */
    if (s.deitado) { var r = M.obj(s.deitado); return r ? { x: r.x * T + 22, y: r.y * T - 14 } : null; }
    return { x: Math.round(s.px), y: Math.round(s.py + desloc(s)) - (s.cao ? 15 : 28) };
  }
  function cantos(x, y, w, h, cor) {
    var c = cor || C.O1;
    [[x, y, 5, 1], [x, y, 1, 5], [x + w - 5, y, 5, 1], [x + w - 1, y, 1, 5], [x, y + h - 1, 5, 1], [x, y + h - 5, 1, 5], [x + w - 5, y + h - 1, 5, 1], [x + w - 1, y + h - 5, 1, 5]].forEach(function (q) { R(q[0], q[1], q[2], q[3], c); });
  }
  function caixaObj(o) {
    if (o.parede) return { x: o.x - 2, y: o.y - 2, w: o.w + 4, h: o.h + 4 };
    var t = TIPOS[o.tipo];
    return { x: o.x * T - 1, y: o.y * T - t.alto - 1, w: t.w * T + 2, h: t.h * T + t.alto + 2 };
  }

  /* ---------------- luz ---------------- */
  var halo = {};
  function luz(x, y, raio, cor, forca) {
    var k = raio + cor;
    if (!halo[k]) { var c = A.cv(raio * 2 + 2, raio * 2 + 2), t = A.pincel(c); [1, 0.72, 0.44].forEach(function (q) { t.g.globalAlpha = 0.34; t.d(raio, raio, raio * q, cor); }); halo[k] = c; }
    g.globalAlpha = forca; g.drawImage(halo[k], Math.round(x - raio), Math.round(y - raio)); g.globalAlpha = 1;
  }
  function iluminar(qual) {
    var n = MOV.HORAS[qual].noite, i;
    if (qual !== 'noite') M.JANELAS.forEach(function (j) { for (i = 0; i < 46; i++) R(j.x + 4 + i * 0.5, 66 + i, j.w - 8, 1, qual === 'dia' ? 'rgba(255,250,215,' + (0.24 - i * 0.005).toFixed(3) + ')' : 'rgba(255,180,90,' + (0.26 - i * 0.0055).toFixed(3) + ')'); });
    if (!n) return;
    g.globalCompositeOperation = 'multiply'; g.fillStyle = A.mistura('#ffffff', qual === 'noite' ? '#34488a' : '#e59a6a', n); g.fillRect(0, 0, LW, LH);
    g.globalCompositeOperation = 'screen';
    M.layout.obj.forEach(function (o) {
      var t = TIPOS[o.tipo];
      if (o.tipo === 'luminaria') luz(o.x * T + 8, o.y * T - 18, 44, '#8a6420', n);
      if (o.tipo === 'mesaVoces') luz(o.x * T + 10, o.y * T - 6, 36, '#8a6420', n);
      if (o.tipo === 'rack') luz(o.x * T + 8, o.y * T - 6, 22, '#14606a', n);
      var as = t.estacao && o.dono && SIM.ag[o.dono].assento, pa = as && M.ponto(o, t.assento);
      if (as && as.x === pa.x && as.y === pa.y) luz(o.x * T + 24, o.y * T + (t.assento.dir === 'cima' ? 2 : 14), 30, '#1d6a72', n);
    });
    luz(125, 36, 56, '#14606a', n); if (E('tv').ligada) luz(707, 40, 44, '#1d6a72', n); luz(125, 224, 46, '#7a4a16', n);
    g.globalCompositeOperation = 'source-over';
  }

  /* ---------------- um quadro ---------------- */
  function desenhar() {
    var d = X.agora(), qual = X.hora || MOV.momento(d.h + d.m / 60), l = [];
    if (versao !== M.versao) desenharFundo();
    g.drawImage(fundo, 0, 0);
    M.JANELAS.forEach(function (j, i) { MOV.vista(g, j.x, j.y, j.w, j.h, qual, tempo * 1000 + 24000); g.drawImage(MOLD[i], j.x - 1, j.y - 1); R(j.x - 2, j.y + j.h, j.w + 4, 3, C.C2); R(j.x - 2, j.y + j.h + 3, j.w + 4, 1, A.K); });
    M.PAREDE.forEach(function (o) { var s = MOV.S[o.img]; g.drawImage(s.img, o.x - 1, o.y - 1); vidaParede(o); });
    /* porta de vidro da rua */
    var ab = SIM.portaAte > SIM.t ? 1 : 0; X._p = (X._p || 0) + (ab - (X._p || 0)) * 0.18;
    var fo = Math.round(20 * (1 - X._p));
    if (fo > 1) [[0, fo], [1, fo]].forEach(function (q) { var y0 = q[0] ? 24 * T - q[1] : 21 * T + 10; var hh = q[0] ? q[1] : q[1] - 2; R(5, y0, 6, hh, A.K); R(6, y0 + 1, 4, hh - 2, C.A1); R(7, y0 + 2, 1, Math.max(1, hh - 5), C.A0); });
    M.layout.obj.forEach(function (o) { if (!(ED.pega && ED.pega.o.id === o.id)) pecas(o, l); });
    SIM.seres.forEach(function (s) { pessoa(s, l); });
    l.sort(function (a, b) { return a.b - b.b; });
    l.forEach(function (p) { p.f(); });
    iluminar(qual);
    /* balões */
    if (!ED.on) {
      var mv = M.doTipo('mesaVoces')[0];
      if (mv && SIM.pend.achados + SIM.pend.licoes > 0) g.drawImage(MOV.balao('pasta', 'espera'), mv.x * T + 57, mv.y * T - 24 - (SIM.pend.achados + SIM.pend.licoes) * 3 + Math.round(Math.sin(tempo * 3)));
      SIM.seres.forEach(function (s) {
        if (!s.balao || !s.balao.i) return;
        var c = cabeca(s); if (!c) return;
        var ic = s.balao.i === 'pontos' ? 'pontos' + Math.floor(tempo * 3) % 3 : s.balao.i;
        g.drawImage(MOV.balao(ic, s.balao.tipo), c.x - 9, c.y - 21 - (s.cao || s.cliente ? -2 : 11) + Math.round(Math.sin(tempo * 3 + c.x)));
      });
      if (hover && hover.o) { var b = caixaObj(hover.o); cantos(b.x, b.y, b.w, b.h); }
      if (hover && hover.s) { var h = cabeca(hover.s); if (h && !hover.s.deitado) cantos(h.x - 12, h.y - 2, 24, hover.s.cao ? 18 : 33, '#ffffff'); }
      if (sel && hover && hover.o && TIPOS[hover.o.tipo] && TIPOS[hover.o.tipo].estacao && hover.o.dono !== sel) { var q = M.ponto(hover.o, TIPOS[hover.o.tipo].assento); R(q.x * T, q.y * T, T, T, 'rgba(243,129,33,.45)'); cantos(q.x * T, q.y * T, T, T, '#ffffff'); }
    } else desenharEdicao();
  }
  function desenharEdicao() {
    var x, y;
    for (y = 0; y < M.H; y++) for (x = 0; x < M.W; x++) if (M.emSala(x, y)) { R(x * T, y * T, T, 1, 'rgba(255,255,255,.16)'); R(x * T, y * T, 1, T, 'rgba(255,255,255,.16)'); }
    if (ED.modo === 'piso' && mouse) { var p = paraMundo(mouse.x, mouse.y), tx = Math.floor(p.x / T), ty = Math.floor(p.y / T); if (M.emSala(tx, ty)) cantos(tx * T, ty * T, T, T, '#ffffff'); }
    var f = fantasma();
    if (f) {
      var t = TIPOS[f.tipo], ok = M.cabe(f, M.layout.obj), l = [];
      for (y = 0; y < t.h; y++) for (x = 0; x < t.w; x++) R((Math.floor(f.x) + x) * T + 1, (Math.floor(f.y) + y) * T + 1, T - 2, T - 2, ok ? 'rgba(90,210,120,.45)' : 'rgba(230,70,60,.5)');
      g.globalAlpha = 0.85;
      if (t.chao) img(g, t.img, f.x * T, f.y * T); else { pecas(f, l); l.sort(function (a, b) { return a.b - b.b; }); l.forEach(function (q) { q.f(); }); }
      g.globalAlpha = 1;
    } else if (ED.sel) { var o = M.obj(ED.sel); if (o) { var b = caixaObj(o); cantos(b.x, b.y, b.w, b.h, '#ffffff'); } }
    else if (hover && hover.o && !hover.o.parede) { var c = caixaObj(hover.o); cantos(c.x, c.y, c.w, c.h); }
  }
  function fantasma() {
    if (ED.pega) return { id: ED.pega.o.id, tipo: ED.pega.o.tipo, dono: ED.pega.o.dono, x: ED.pega.x, y: ED.pega.y };
    if (ED.modo === 'novo' && ED.novo && mouse) { var t = TIPOS[ED.novo], p = paraMundo(mouse.x, mouse.y); return { id: 'fantasma', tipo: ED.novo, x: grudar(p.x / T - t.w / 2, t), y: grudar(p.y / T - t.h / 2 + t.alto / 32, t) }; }
    return null;
  }
  function grudar(v, t) { return t.meio ? Math.round(v * 2) / 2 : Math.round(v); }

  /* ---------------- câmera ---------------- */
  function medir() {
    dpr = Math.min(3, window.devicePixelRatio || 1);
    var w = caixa.clientWidth;
    if (!w) return;
    larg = w; base = Math.max(1, w / LW);
    var zd = base * dpr, zi = Math.floor(zd + 0.02);
    if (zi >= 1 && (zd - zi) / zd < 0.09 && w / LW >= 1) base = zi / dpr;
    alt = Math.round(LH * base);
    tela.style.height = alt + 'px';
    tela.width = Math.round(larg * dpr); tela.height = Math.round(alt * dpr);
    aplicarZoom();
  }
  var FATOR = [1, 1.5, 2, 3];
  function aplicarZoom() {
    z = base * FATOR[nivel];
    if (nivel > 0) z = Math.max(1, Math.round(z * dpr)) / dpr;
    tela.style.touchAction = ED.on || alt < LH * z - 2 ? 'none' : 'pan-y';
    prender();
  }
  function prender() {
    var vw = larg / z / 2, vh = alt / z / 2;
    cam.x = vw * 2 >= LW ? LW / 2 : Math.max(vw, Math.min(LW - vw, cam.x));
    cam.y = vh * 2 >= LH ? LH / 2 : Math.max(vh, Math.min(LH - vh, cam.y));
  }
  function paraMundo(x, y) { return { x: cam.x + (x - larg / 2) / z, y: cam.y + (y - alt / 2) / z }; }
  function mostrar() {
    var zd = z * dpr, ox = Math.round(tela.width / 2 - cam.x * zd), oy = Math.round(tela.height / 2 - cam.y * zd), zi = Math.round(zd);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b1a19'; ctx.fillRect(0, 0, tela.width, tela.height);
    if (Math.abs(zd - zi) < 0.01) { ctx.imageSmoothingEnabled = false; ctx.drawImage(buf, ox, oy, LW * zi, LH * zi); }
    else {
      var k = Math.ceil(zd);
      if (!sobe || sobe.width !== LW * k) sobe = A.cv(LW * k, LH * k);
      var sg = sobe.getContext('2d'); sg.imageSmoothingEnabled = false; sg.drawImage(buf, 0, 0, LW * k, LH * k);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(sobe, ox, oy, LW * zd, LH * zd);
    }
    if (ED.on) return;
    /* nomes */
    var tam = Math.max(15, Math.min(22, 10.5 * z)) * dpr;
    ctx.font = tam + 'px "VT323", "IBM Plex Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var postos = [];
    SIM.seres.forEach(function (s) {
      var nome = SIM.NOME[s.id]; if (!nome) return;
      var c = cabeca(s); if (!c) return;
      var x = ox + c.x * zd, y = oy + (c.y - 4) * zd, w = ctx.measureText(nome).width + tam * 0.6, h = tam * 0.95;
      for (var n = 0; n < 4; n++) {
        var bate = postos.some(function (q) { return Math.abs(q.x - x) < (q.w + w) / 2 + dpr && Math.abs(q.y - y) < h; });
        if (!bate) break;
        y -= h + dpr;
      }
      postos.push({ x: x, y: y, w: w });
      ctx.fillStyle = sel === s.id ? '#f38121' : 'rgba(11,26,25,.80)';
      ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
      ctx.fillStyle = s.status === 'problema' ? '#ff9d8c' : s.status === 'esperando' ? '#ffc07a' : s.status === 'parado' ? '#b8c9c6' : '#9be8dd';
      if (sel === s.id) ctx.fillStyle = '#1a0d02';
      ctx.fillText(nome, Math.round(x), Math.round(y + dpr * 0.5));
    });
  }

  /* ---------------- toque e clique ---------------- */
  function acha(px, py) {
    var i, s, c, lista = SIM.seres.slice().sort(function (a, b) { return b.py - a.py; });
    for (i = 0; i < lista.length; i++) {
      s = lista[i]; c = cabeca(s); if (!c) continue;
      if (s.deitado ? (px > c.x - 14 && px < c.x + 50 && py > c.y && py < c.y + 34) : (px > c.x - 9 && px < c.x + 9 && py > c.y - 1 && py < c.y + (s.cao ? 16 : 29))) return { s: s };
    }
    var o = achaObj(px, py);
    if (o) return { o: o };
    for (i = 0; i < M.PAREDE.length; i++) { o = M.PAREDE[i]; if (o.id !== 'relogio' && o.id !== 'arcond' && px >= o.x && px < o.x + o.w && py >= o.y && py < o.y + o.h) return { o: o }; }
    return null;
  }
  function achaObj(px, py) {
    var l = M.layout.obj.slice().sort(function (a, b) {
      var ta = TIPOS[a.tipo], tb = TIPOS[b.tipo];
      if (!!ta.chao !== !!tb.chao) return ta.chao ? 1 : -1;
      return (b.y + tb.h) - (a.y + ta.h);
    });
    for (var i = 0; i < l.length; i++) {
      var o = l[i], t = TIPOS[o.tipo];
      if (t.chao && !ED.on) continue;
      if (px >= o.x * T && px < (o.x + t.w) * T && py >= o.y * T - t.alto && py < (o.y + t.h) * T) return o;
    }
    return null;
  }
  function pos(e) { var r = tela.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function guardar() { ED.hist.push(JSON.stringify(M.layout)); if (ED.hist.length > 40) ED.hist.shift(); }
  function firmar(lista, erro) {
    var falta = M.semSaida(lista);
    if (falta) { X.aoEditar('Assim ninguém consegue chegar em: ' + falta + '. Deixei como estava.'); return false; }
    guardar(); M.layout.obj = lista; M.refazer(); M.salvar(); X.aoEditar(erro || '');
    return true;
  }
  function pintar(p) {
    var tx = Math.floor(p.x / T), ty = Math.floor(p.y / T);
    if (!M.emSala(tx, ty) || M.piso[ty][tx] === ED.piso) return;
    M.layout.piso[tx + ',' + ty] = ED.piso; M.refazer();
  }
  function ligarEventos() {
    tela.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      var m = pos(e), p = paraMundo(m.x, m.y);
      mouse = m;
      if (ED.on) {
        e.preventDefault();
        try { tela.setPointerCapture(e.pointerId); } catch (er) { /* segue sem captura */ }
        if (ED.modo === 'piso') { guardar(); ED.pintando = true; pintar(p); return; }
        if (ED.modo === 'novo' && ED.novo) return;
        var o = achaObj(p.x, p.y);
        ED.sel = o ? o.id : null;
        if (o) { ED.pega = { o: o, dx: p.x / T - o.x, dy: p.y / T - o.y, x: o.x, y: o.y, mexeu: false }; M.versao++; }
        else arrasto = { x: m.x, y: m.y, cx: cam.x, cy: cam.y, mexeu: false };
        X.aoEditar('');
        return;
      }
      arrasto = { x: m.x, y: m.y, cx: cam.x, cy: cam.y, mexeu: false, toque: e.pointerType === 'touch' };
      if (e.pointerType === 'mouse') try { tela.setPointerCapture(e.pointerId); } catch (er) { /* segue sem captura */ }
    });
    tela.addEventListener('pointermove', function (e) {
      var m = pos(e), p = paraMundo(m.x, m.y);
      mouse = m;
      if (ED.pintando) { pintar(p); return; }
      if (ED.pega) {
        var t = TIPOS[ED.pega.o.tipo], nx = grudar(p.x / T - ED.pega.dx, t), ny = grudar(p.y / T - ED.pega.dy, t);
        if (nx !== ED.pega.x || ny !== ED.pega.y) { ED.pega.x = nx; ED.pega.y = ny; ED.pega.mexeu = true; }
        return;
      }
      if (arrasto) {
        if (Math.abs(m.x - arrasto.x) + Math.abs(m.y - arrasto.y) > 6) { arrasto.mexeu = true; seguir = false; }
        if (arrasto.mexeu) { cam.x = arrasto.cx - (m.x - arrasto.x) / z; cam.y = arrasto.cy - (m.y - arrasto.y) / z; prender(); }
        return;
      }
      if (e.pointerType === 'touch') return;
      hover = ED.on ? { o: achaObj(p.x, p.y) } : acha(p.x, p.y);
      if (hover && !hover.o && !hover.s) hover = null;
      tela.style.cursor = ED.on ? (ED.modo === 'mover' ? (hover ? 'grab' : 'default') : 'crosshair') : (hover ? 'pointer' : (alt < LH * z - 2 || larg < LW * z - 2 ? 'grab' : 'default'));
      X.aoHover(ED.on ? null : hover, m);
    });
    function solta(e) {
      var m = pos(e), p = paraMundo(m.x, m.y);
      if (ED.pintando) { ED.pintando = false; M.salvar(); return; }
      if (ED.pega) {
        var q = ED.pega, novo = { id: q.o.id, tipo: q.o.tipo, dono: q.o.dono, x: q.x, y: q.y };
        ED.pega = null; M.versao++;
        if (q.mexeu && (q.x !== q.o.x || q.y !== q.o.y)) {
          if (!M.cabe(novo, M.layout.obj)) X.aoEditar('Não cabe aí. O móvel voltou para o lugar.');
          else firmar(M.layout.obj.map(function (o) { return o.id === novo.id ? novo : o; }));
        }
        X.aoEditar(null);
        return;
      }
      var clique = !arrasto || !arrasto.mexeu;
      arrasto = null;
      if (!clique || e.type === 'pointercancel') return;
      if (ED.on) {
        if (ED.modo === 'novo' && ED.novo) {
          var f = fantasma();
          if (f && M.cabe(f, M.layout.obj)) { f.id = 'n' + (++M.layout.n) + '_' + Math.floor(Math.random() * 1e5); f.dono = ''; firmar(M.layout.obj.concat([f])); }
          else X.aoEditar('Não cabe aí. Escolha um espaço livre dentro de uma sala.');
        }
        return;
      }
      var h = acha(p.x, p.y);
      if (h && h.s && h.s.cao) { SIM.fala(h.s, 'coracao', 2.4); h.s.espera = SIM.t + 5; return; }
      if (h && h.s && SIM.NOME[h.s.id]) { selecionar(h.s.id === sel ? null : h.s.id); return; }
      if (h && h.s) { SIM.fala(h.s, 'casa', 2); return; }
      if (h && h.o) {
        var t = TIPOS[h.o.tipo];
        if (t && t.estacao) {
          if (h.o.dono) { selecionar(h.o.dono); return; }
        }
        X.aoClicar('objeto', h.o);
        return;
      }
      selecionar(null);
    }
    tela.addEventListener('pointerup', solta);
    tela.addEventListener('pointercancel', solta);
    tela.addEventListener('pointerleave', function () { if (!ED.pega) { hover = null; if (!ED.on || ED.modo !== 'novo') mouse = null; X.aoHover(null); } });
    window.addEventListener('resize', medir);
    if ('ResizeObserver' in window) new ResizeObserver(function () { if (caixa.clientWidth !== larg) medir(); }).observe(caixa);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (l) { visivel = l[l.length - 1].isIntersecting; }).observe(tela);
  }
  function selecionar(id) { sel = id; seguir = !!id; X.aoSelecionar(id); }

  function quadro(agora) {
    requestAnimationFrame(quadro);
    var dt = Math.min(0.05, (agora - ultimo) / 1000 || 0);
    ultimo = agora;
    if (!visivel || !larg) return;
    if (!X.pausado && !ED.on) { tempo += dt; SIM.tick(dt); }
    if (seguir && sel && SIM.ag[sel]) { var c = cabeca(SIM.ag[sel]); if (c) { cam.x += (c.x - cam.x) * 0.08; cam.y += (c.y + 12 - cam.y) * 0.08; prender(); } }
    desenhar(); mostrar();
  }

  X.agora = function () {
    try {
      if (!X._fmt) X._fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit', hour12: false });
      if (!X._h || Date.now() - X._ht > 15000) { var p = X._fmt.format(new Date()).split(':'); X._h = { h: +p[0] % 24, m: +p[1] }; X._ht = Date.now(); }
      return X._h;
    } catch (e) { return { h: 10, m: 8 }; }
  };
  X.iniciar = function (elCaixa, elTela) {
    caixa = elCaixa; tela = elTela; ctx = tela.getContext('2d');
    ligarEventos(); medir();
    if (larg < LW * z - 2) { cam.x = 150; cam.y = LH / 2; prender(); }
    desenhar(); mostrar();
    requestAnimationFrame(quadro);
  };
  X.selecionar = selecionar;
  /* põe o centro da câmera num ponto do mundo (usado no celular, onde o escritório não cabe inteiro) */
  X.olhar = function (x, y) { cam.x = x; cam.y = y; prender(); };
  X.cabe = function () { return larg >= LW * z - 2 && alt >= LH * z - 2; };
  X.zoom = function (d) { nivel = Math.max(0, Math.min(FATOR.length - 1, nivel + d)); if (sel) seguir = true; aplicarZoom(); return nivel; };
  X.editar = function (on) { ED.on = on; ED.sel = null; ED.pega = null; ED.modo = 'mover'; ED.novo = null; hover = null; if (on) selecionar(null); else SIM.reassentar(); aplicarZoom(); };
  X.modo = function (modo, valor) { ED.modo = modo; ED.sel = null; if (modo === 'novo') ED.novo = valor; if (modo === 'piso') ED.piso = valor || ED.piso; };
  X.desfazer = function () { if (!ED.hist.length) return false; M.layout = JSON.parse(ED.hist.pop()); ED.sel = null; M.refazer(); M.salvar(); return true; };
  X.original = function () { guardar(); M.layout = M.padrao(); ED.sel = null; M.refazer(); M.salvar(); };
  X.apagar = function () {
    var o = ED.sel && M.obj(ED.sel);
    if (!o || o.dono || !TIPOS[o.tipo].sai) return false;
    if (firmar(M.layout.obj.filter(function (q) { return q.id !== o.id; }))) ED.sel = null;
    return true;
  };
  X.selEdicao = function () { var o = ED.sel && M.obj(ED.sel); return o ? { nome: TIPOS[o.tipo].nome, sai: !!TIPOS[o.tipo].sai && !o.dono } : null; };
  X.podeDesfazer = function () { return ED.hist.length > 0; };
  return X;
})(ARTE, MOV, MUNDO, SIM);
