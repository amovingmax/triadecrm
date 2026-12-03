/* ============================================================
   MUNDO: salas, móveis, por onde dá para andar e caminhos.
   ============================================================ */
var MUNDO = (function () {
  'use strict';
  var W = 48, H = 27, T = 16;

  var SALAS = [
    { id: 'dados', nome: 'Sala de dados', x: 1, y: 4, w: 13, h: 8, piso: 'dados' },
    { id: 'recepcao', nome: 'Recepção', x: 1, y: 15, w: 13, h: 11, piso: 'porcelanato' },
    { id: 'salao', nome: 'Salão', x: 15, y: 4, w: 19, h: 22, piso: 'taco' },
    { id: 'reuniao', nome: 'Sala de reunião', x: 35, y: 4, w: 12, h: 9, piso: 'carpete' },
    { id: 'copa', nome: 'Copa', x: 35, y: 16, w: 12, h: 10, piso: 'ladrilho' }
  ];
  /* vãos de porta: [coluna, primeira linha, linhas, piso] */
  var VAOS = [[14, 8, 3, 'taco'], [14, 19, 3, 'taco'], [34, 8, 3, 'taco'], [34, 19, 3, 'taco'], [0, 21, 3, 'porcelanato']];
  /* faces de parede: x, y (px), largura, altura, estilo */
  var FACES = [
    [1, 1, 13, 3, 'dados'], [15, 1, 19, 3, 'salao'], [35, 1, 12, 3, 'reuniao'],
    [1, 13, 13, 2, 'recepcao'], [35, 14, 12, 2, 'copa']
  ];
  var JANELAS = [{ x: 322, y: 20, w: 64, h: 36 }, { x: 570, y: 20, w: 100, h: 36 }];

  /* ---------- tipos de móvel ---------- */
  var mesaCima = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [1, 2]];
  var mesaBaixo = [[1, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]];
  function cheio(w, h) { var l = []; for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) l.push([x, y]); return l; }
  function frente(w) { var l = []; for (var x = 0; x < w; x++) l.push({ x: x, y: 1, dir: 'cima' }); return l; }
  var TIPOS = {
    estacaoCima: { nome: 'Mesa de trabalho', w: 3, h: 3, bloq: mesaCima, assento: { x: 1, y: 2, dir: 'cima' }, visita: { x: 2, y: 2, dir: 'esq' }, mesa: 'mesaCima', alto: 12, estacao: true, novo: true, sai: true },
    estacaoDupla: { nome: 'Mesa com dois monitores', w: 3, h: 3, bloq: mesaCima, assento: { x: 1, y: 2, dir: 'cima' }, visita: { x: 2, y: 2, dir: 'esq' }, mesa: 'mesaDupla', alto: 12, estacao: true },
    estacaoBaixo: { nome: 'Mesa de trabalho', w: 3, h: 3, bloq: mesaBaixo, assento: { x: 1, y: 0, dir: 'baixo' }, visita: { x: 2, y: 0, dir: 'esq' }, mesa: 'mesaBaixo', alto: 8, estacao: true, novo: true, sai: true },
    estacaoAtende: { nome: 'Mesa de atendimento', w: 3, h: 4, bloq: mesaBaixo.concat([[1, 3]]), assento: { x: 1, y: 0, dir: 'baixo' }, visita: { x: 2, y: 0, dir: 'esq' }, cliente: { x: 1, y: 3, dir: 'cima' }, mesa: 'mesaBaixo', alto: 8, estacao: true },
    rack: { nome: 'Servidor da coleta', w: 1, h: 1, bloq: cheio(1, 1), img: 'rack', alto: 24, pontos: frente(1) },
    arquivo: { nome: 'Arquivo de anúncios', w: 1, h: 1, bloq: cheio(1, 1), img: 'arquivo', alto: 18, pontos: frente(1) },
    sofa: { nome: 'Sofá de espera', w: 3, h: 1, bloq: cheio(3, 1), img: 'sofa', alto: 13, lugares: [{ x: 0, y: 0, dir: 'baixo' }, { x: 1, y: 0, dir: 'baixo' }, { x: 2, y: 0, dir: 'baixo' }], novo: true, sai: true },
    impressora: { nome: 'Impressora de fotos', w: 1, h: 1, bloq: cheio(1, 1), img: 'impressora', alto: 14, pontos: frente(1) },
    maquete: { nome: 'Maquete de Pipa', w: 6, h: 3, bloq: cheio(6, 3), img: 'maquete', alto: 10, pontos: [{ x: 1, y: 3, dir: 'cima' }, { x: 3, y: 3, dir: 'cima' }, { x: 5, y: 3, dir: 'cima' }, { x: -1, y: 1, dir: 'dir' }, { x: 6, y: 1, dir: 'esq' }] },
    mesaVoces: { nome: 'Mesa de vocês', w: 5, h: 2, bloq: cheio(5, 2), img: 'mesaVoces', alto: 12, pontos: [{ x: 1, y: 2, dir: 'cima' }, { x: 2, y: 2, dir: 'cima' }, { x: 3, y: 2, dir: 'cima' }, { x: 4, y: 2, dir: 'cima' }] },
    cadeiraVoces: { nome: 'Cadeira de vocês', w: 1, h: 1, bloq: cheio(1, 1), cadeira: ['baixo', 'L'], alto: 6, novo: true, sai: true },
    cavalete: { nome: 'Cavalete do público', w: 1, h: 1, bloq: cheio(1, 1), img: 'cavalete', alto: 22, pontos: frente(1) },
    pedestal: { nome: 'Caderno da equipe', w: 1, h: 1, bloq: cheio(1, 1), img: 'pedestal', alto: 16, pontos: frente(1) },
    mesaReuniao: { nome: 'Mesa de reunião', w: 7, h: 2, bloq: cheio(7, 2), img: 'mesaReuniao', alto: 3 },
    cadReuniaoB: { nome: 'Cadeira da reunião', w: 1, h: 1, bloq: cheio(1, 1), cadeira: ['baixo', ''], alto: 6, reuniao: true, lugares: [{ x: 0, y: 0, dir: 'baixo' }] },
    cadReuniaoC: { nome: 'Cadeira da reunião', w: 1, h: 1, bloq: cheio(1, 1), cadeira: ['cima', ''], alto: 0, reuniao: true, lugares: [{ x: 0, y: 0, dir: 'cima' }] },
    balcao: { nome: 'Cafeteira', w: 5, h: 1, bloq: cheio(5, 1), img: 'balcao', alto: 26, pontos: [{ x: 0, y: 1, dir: 'cima' }] },
    geladeira: { nome: 'Geladeira', w: 1, h: 1, bloq: cheio(1, 1), img: 'geladeira', alto: 28, pontos: frente(1) },
    gelagua: { nome: 'Gelágua', w: 1, h: 1, bloq: cheio(1, 1), img: 'gelagua', alto: 22, pontos: frente(1) },
    mesaRedonda: { nome: 'Mesa da copa', w: 2, h: 2, bloq: cheio(2, 2), img: 'mesaRedonda', alto: 2, novo: true, sai: true },
    banco: { nome: 'Banquinho', w: 1, h: 1, bloq: cheio(1, 1), img: 'banco', alto: 0, lugares: [{ x: 0, y: 0, dir: 'dir' }], novo: true, sai: true },
    rede: { nome: 'Rede', w: 5, h: 2, bloq: cheio(5, 2), img: 'redePostes', alto: 18, pontos: [{ x: 2, y: 2, dir: 'cima' }] },
    poltrona: { nome: 'Poltrona', w: 1, h: 1, bloq: cheio(1, 1), img: 'poltrona', alto: 8, lugares: [{ x: 0, y: 0, dir: 'baixo' }], novo: true, sai: true },
    estante: { nome: 'Estante', w: 2, h: 1, bloq: cheio(2, 1), img: 'estante', alto: 28, novo: true, sai: true },
    luminaria: { nome: 'Luminária', w: 1, h: 1, bloq: cheio(1, 1), img: 'luminaria', alto: 26, novo: true, sai: true, luz: [7, 10, 34] },
    coqueiro: { nome: 'Coqueiro', w: 1, h: 1, bloq: cheio(1, 1), img: 'coqueiro', alto: 32, planta: true, novo: true, sai: true },
    monstera: { nome: 'Costela-de-adão', w: 1, h: 1, bloq: cheio(1, 1), img: 'monstera', alto: 18, planta: true, novo: true, sai: true },
    espada: { nome: 'Espada-de-são-jorge', w: 1, h: 1, bloq: cheio(1, 1), img: 'espada', alto: 18, planta: true, novo: true, sai: true },
    placa: { nome: 'Placa de venda', w: 1, h: 1, bloq: cheio(1, 1), img: 'placa', alto: 20, novo: true, sai: true },
    prancha: { nome: 'Prancha de surfe', w: 1, h: 1, bloq: cheio(1, 1), img: 'prancha', alto: 30, novo: true, sai: true },
    caminha: { nome: 'Caminha do Caramelo', w: 1, h: 1, bloq: [], img: 'caminha', alto: 0, chao: true },
    tapeteLogo: { nome: 'Tapete da Imova', w: 7, h: 5, bloq: [], img: 'tapeteLogo', alto: 0, chao: true, meio: true, novo: true, sai: true },
    tapeteRedondo: { nome: 'Tapete redondo', w: 4, h: 3, bloq: [], img: 'tapeteRedondo', alto: 0, chao: true, meio: true, novo: true, sai: true }
  };

  function padrao() {
    var l = [
      ['tapeteLogo', 21, 18.5], ['tapeteRedondo', 5.5, 19], ['tapeteRedondo', 29.5, 21.5], ['caminha', 16, 24],
      ['rack', 1, 4], ['rack', 2, 4], ['rack', 3, 4], ['estacaoDupla', 6, 6, 'cientista'], ['arquivo', 11, 4], ['arquivo', 12, 4], ['arquivo', 13, 4], ['espada', 1, 11], ['monstera', 13, 11],
      ['sofa', 1, 16], ['estacaoAtende', 6, 17, 'corretor'], ['impressora', 12, 16], ['placa', 3, 25], ['coqueiro', 12, 25], ['monstera', 1, 19],
      ['estacaoCima', 17, 6, 'oportunidades'], ['estacaoCima', 29, 6, 'funil'], ['maquete', 21, 9], ['estacaoBaixo', 17, 12, 'prospeccao'], ['estacaoBaixo', 29, 12, 'avaliadora'],
      ['cavalete', 22, 14], ['estacaoCima', 17, 18, ''], ['cadeiraVoces', 23, 18], ['cadeiraVoces', 25, 18], ['mesaVoces', 22, 19], ['pedestal', 29, 18],
      ['poltrona', 30, 22], ['poltrona', 32, 22], ['luminaria', 33, 21], ['espada', 20, 4], ['espada', 24, 4], ['coqueiro', 15, 16], ['coqueiro', 33, 17], ['coqueiro', 20, 25], ['monstera', 33, 25],
      ['mesaReuniao', 37, 7], ['cadReuniaoB', 38, 6], ['cadReuniaoB', 40, 6], ['cadReuniaoB', 42, 6], ['cadReuniaoC', 38, 9], ['cadReuniaoC', 40, 9], ['cadReuniaoC', 42, 9], ['coqueiro', 46, 4], ['monstera', 46, 12], ['espada', 35, 4],
      ['balcao', 36, 16], ['geladeira', 42, 16], ['gelagua', 44, 16], ['prancha', 46, 16], ['mesaRedonda', 37, 20], ['banco', 36, 21], ['banco', 39, 21], ['rede', 41, 21], ['coqueiro', 35, 25]
    ];
    return { obj: l.map(function (o, i) { return { id: 'm' + i, tipo: o[0], x: o[1], y: o[2], dono: o[3] }; }), piso: {}, n: l.length };
  }

  /* objetos presos na parede: não mudam de lugar */
  var PAREDE = [
    { id: 'telao', nome: 'Telão do mercado', img: 'telao', x: 80, y: 18, w: 90, h: 38, pontos: [{ x: 5, y: 5, dir: 'cima' }, { x: 10, y: 5, dir: 'cima' }] },
    { id: 'mapa', nome: 'Mapa do Rio Grande do Norte', img: 'mapa', x: 250, y: 18, w: 58, h: 40, pontos: [{ x: 17, y: 4, dir: 'cima' }, { x: 18, y: 4, dir: 'cima' }] },
    { id: 'relogio', nome: 'Relógio', img: 'relogio', x: 390, y: 22, w: 13, h: 13, pontos: [] },
    { id: 'quadroFunil', nome: 'Quadro do funil', img: 'quadroFunil', x: 408, y: 18, w: 68, h: 40, pontos: [{ x: 26, y: 4, dir: 'cima' }, { x: 28, y: 4, dir: 'cima' }] },
    { id: 'cortica', nome: 'Quadro de palpites', img: 'cortica', x: 486, y: 18, w: 52, h: 40, pontos: [{ x: 31, y: 4, dir: 'cima' }, { x: 32, y: 4, dir: 'cima' }] },
    { id: 'tv', nome: 'TV da reunião', img: 'tv', x: 684, y: 24, w: 46, h: 28, pontos: [] },
    { id: 'vitrine', nome: 'Vitrine de anúncios', img: 'vitrine', x: 19, y: 210, w: 60, h: 26, pontos: [] },
    { id: 'logo', nome: 'Imova', img: 'logoImova', x: 88, y: 215, w: 74, h: 18, pontos: [] },
    { id: 'chaves', nome: 'Quadro de chaves', img: 'chaves', x: 172, y: 211, w: 32, h: 24, pontos: [{ x: 11, y: 15, dir: 'cima' }] },
    { id: 'arcond', nome: 'Ar-condicionado', img: 'arcond', x: 190, y: 22, w: 30, h: 10, pontos: [] }
  ];
  PAREDE.forEach(function (o) { o.parede = true; });

  var M = { W: W, H: H, T: T, SALAS: SALAS, VAOS: VAOS, FACES: FACES, JANELAS: JANELAS, TIPOS: TIPOS, PAREDE: PAREDE, layout: null, piso: [], bloq: [], versao: 0 };

  function montarPiso() {
    var p = [], x, y;
    for (y = 0; y < H; y++) { p.push([]); for (x = 0; x < W; x++) p[y].push(null); }
    SALAS.forEach(function (s) { for (var a = s.y; a < s.y + s.h; a++) for (var b = s.x; b < s.x + s.w; b++) p[a][b] = s.piso; });
    VAOS.forEach(function (v) { for (var a = 0; a < v[2]; a++) p[v[1] + a][v[0]] = v[3]; });
    Object.keys(M.layout.piso).forEach(function (k) { var q = k.split(','); if (p[+q[1]] && p[+q[1]][+q[0]]) p[+q[1]][+q[0]] = M.layout.piso[k]; });
    return p;
  }
  M.emSala = function (x, y) { return SALAS.some(function (s) { return x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h; }); };
  function calcBloq(lista) {
    var b = [], x, y;
    for (y = 0; y < H; y++) { b.push([]); for (x = 0; x < W; x++) b[y].push(M.piso[y][x] ? 0 : 1); }
    lista.forEach(function (o) { TIPOS[o.tipo].bloq.forEach(function (q) { var yy = Math.floor(o.y) + q[1], xx = Math.floor(o.x) + q[0]; if (b[yy]) b[yy][xx] = 1; }); });
    return b;
  }
  M.refazer = function () { M.piso = montarPiso(); M.bloq = calcBloq(M.layout.obj); M.versao++; };
  M.livre = function (x, y) { return y >= 0 && y < H && x >= 0 && x < W && !M.bloq[y][x]; };

  /* caminho mais curto; o começo e o fim podem ser uma cadeira */
  var VIZ = [[0, 1, 'baixo'], [1, 0, 'dir'], [0, -1, 'cima'], [-1, 0, 'esq']];
  M.caminho = function (x0, y0, x1, y1, bloq) {
    bloq = bloq || M.bloq;
    if (x0 === x1 && y0 === y1) return [];
    var dist = {}, fila = [[x1, y1]], i = 0, alvo = y0 * W + x0;
    dist[y1 * W + x1] = 0;
    while (i < fila.length && dist[alvo] === undefined) {
      var c = fila[i++], d = dist[c[1] * W + c[0]];
      for (var k = 0; k < 4; k++) {
        var nx = c[0] + VIZ[k][0], ny = c[1] + VIZ[k][1], n = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || dist[n] !== undefined) continue;
        if (bloq[ny][nx] && n !== alvo) continue;
        dist[n] = d + 1; fila.push([nx, ny]);
      }
    }
    if (dist[alvo] === undefined) return null;
    var r = [], x = x0, y = y0, ant = -1;
    while (x !== x1 || y !== y1) {
      var melhor = -1, dd = dist[y * W + x];
      if (ant >= 0) { var ax = x + VIZ[ant][0], ay = y + VIZ[ant][1]; if (dist[ay * W + ax] === dd - 1) melhor = ant; }
      for (k = 0; k < 4 && melhor < 0; k++) if (dist[(y + VIZ[k][1]) * W + x + VIZ[k][0]] === dd - 1) melhor = k;
      if (melhor < 0) return null;
      x += VIZ[melhor][0]; y += VIZ[melhor][1]; ant = melhor; r.push([x, y]);
    }
    return r;
  };

  M.obj = function (id) { return M.layout.obj.filter(function (o) { return o.id === id; })[0]; };
  M.doTipo = function (tipo) { return M.layout.obj.filter(function (o) { return o.tipo === tipo; }); };
  M.estacoes = function () { return M.layout.obj.filter(function (o) { return TIPOS[o.tipo].estacao; }); };
  M.estacaoDe = function (ag) { return M.estacoes().filter(function (o) { return o.dono === ag; })[0]; };
  M.ponto = function (o, p) { return { x: (o.parede ? 0 : Math.floor(o.x)) + p.x, y: (o.parede ? 0 : Math.floor(o.y)) + p.y, dir: p.dir }; };
  M.pontosDe = function (o) { var l = o.parede ? o.pontos : (TIPOS[o.tipo].pontos || []); return l.map(function (p) { return M.ponto(o, p); }); };
  M.parede = function (id) { return PAREDE.filter(function (o) { return o.id === id; })[0]; };

  /* o móvel cabe ali? (sala inteira, sem bater em outro móvel) */
  M.cabe = function (o, lista) {
    var t = TIPOS[o.tipo], ox = Math.floor(o.x), oy = Math.floor(o.y), x, y;
    for (y = 0; y < t.h; y++) for (x = 0; x < t.w; x++) if (!M.emSala(ox + x, oy + y)) return false;
    if (t.chao) return true;
    var usado = {};
    lista.forEach(function (q) { if (q.id !== o.id) TIPOS[q.tipo].bloq.forEach(function (b) { usado[(Math.floor(q.x) + b[0]) + ',' + (Math.floor(q.y) + b[1])] = 1; }); });
    return t.bloq.every(function (b) { return !usado[(ox + b[0]) + ',' + (oy + b[1])]; });
  };
  /* todo lugar importante continua alcançável a partir da porta? */
  M.semSaida = function (lista) {
    var b = calcBloq(lista), falta = null;
    function checa(o, p, nome) { if (!falta && !M.caminho(1, 22, p.x, p.y, b)) falta = nome; }
    if (b[22][1]) return 'a porta de entrada';
    lista.forEach(function (o) {
      var t = TIPOS[o.tipo];
      if (t.assento) checa(o, M.ponto(o, t.assento), t.nome);
      if (t.cliente) checa(o, M.ponto(o, t.cliente), 'a cadeira do cliente');
      if (t.reuniao) checa(o, M.ponto(o, t.lugares[0]), t.nome);
      if (t.pontos && t.pontos.length && !falta) {
        var ok = t.pontos.some(function (p) { var q = M.ponto(o, p); return q.x >= 0 && q.y >= 0 && q.x < W && q.y < H && !b[q.y][q.x] && M.caminho(1, 22, q.x, q.y, b); });
        if (!ok) falta = t.nome;
      }
    });
    PAREDE.forEach(function (o) {
      if (o.pontos.length && !falta && !o.pontos.some(function (p) { return !b[p.y][p.x] && M.caminho(1, 22, p.x, p.y, b); })) falta = o.nome;
    });
    return falta;
  };

  /* Na aba do CRM o escritório é sempre o padrão: não há Decorar, nada fica guardado no navegador. */
  M.salvar = function () {};
  M.carregar = function () { M.layout = padrao(); M.refazer(); };
  M.padrao = padrao;
  return M;
})();
