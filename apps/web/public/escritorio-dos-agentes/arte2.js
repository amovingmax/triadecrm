/* ============================================================
   ARTE, parte 2: móveis, paredes, pisos e a vista do mar.
   Cada móvel: img + deslocamento (ox, oy) a partir do canto
   de cima/esquerda do espaço que ele ocupa no chão.
   ============================================================ */
var MOV = (function (A) {
  'use strict';
  var C = A.C, K = A.K, S = {};
  function def(nome, ox, oy, w, h, fn, sem) { S[nome] = { img: A.movel(w, h, fn, sem), ox: ox - 1, oy: oy - 1, w: w, h: h }; }

  function tampo(t, x, y, w, h, tons) {
    var a = tons || [C.M0, C.M1, C.M2];
    t.rr(x, y, w, h, a[1], 1).r(x + 1, y, w - 2, 1, a[0]);
    for (var i = y + 6; i < y + h - 1; i += 6) t.r(x, i, w, 1, a[2]);
    for (var k = 0; k < w - 10; k += 17) t.r(x + 4 + k, y + 3 + (k % 2) * 6, 6, 1, a[0]);
  }
  function anel(t, x, y, n, cor, dentro) { /* o "O" alvo da Imova */
    t.rr(x, y, n, n, cor, 1).rr(x + 2, y + 2, n - 4, n - 4, dentro, n > 8 ? 1 : 0);
    var m = Math.floor(n / 2); t.r(x + m - (n % 2 ? 0 : 1), y + m - (n % 2 ? 0 : 1), n % 2 ? 1 : 2, n % 2 ? 1 : 2, cor);
  }

  /* ---------- mesas e cadeiras ---------- */
  function corpoMesaCima(t) {
    t.r(1, 38, 3, 6, C.M4).r(44, 38, 3, 6, C.M4);
    tampo(t, 0, 12, 48, 21);
    t.r(0, 32, 48, 2, C.M2).r(1, 34, 46, 5, C.M3).r(1, 38, 46, 1, C.M4);
    t.r(32, 34, 13, 9, C.T2).r(32, 34, 13, 1, C.T1).r(32, 38, 13, 1, C.T3).r(37, 36, 3, 1, C.O1).r(37, 40, 3, 1, C.O1);
    t.rr(15, 22, 17, 6, C.G0, 1).r(16, 24, 15, 1, C.G2).r(16, 26, 15, 1, C.G2).rr(34, 23, 4, 5, C.G1, 1).r(35, 23, 2, 1, C.G3);
  }
  def('mesaCima', 0, -12, 48, 44, function (t) {
    corpoMesaCima(t);
    t.r(21, 14, 6, 4, C.G4).r(18, 18, 12, 2, C.G3);
    t.rr(12, 0, 24, 15, C.G5, 1).r(13, 1, 22, 1, C.G4).r(14, 2, 20, 11, C.T5);
  });
  def('mesaDupla', 0, -12, 48, 44, function (t) {
    corpoMesaCima(t);
    [1, 25].forEach(function (x) { t.r(x + 9, 14, 4, 4, C.G4).r(x + 6, 18, 10, 2, C.G3).rr(x, 0, 22, 15, C.G5, 1).r(x + 1, 1, 20, 1, C.G4).r(x + 2, 2, 18, 11, C.T5); });
  });
  def('mesaBaixo', 0, -8, 48, 40, function (t) {
    t.r(1, 36, 3, 4, C.M4).r(44, 36, 3, 4, C.M4);
    tampo(t, 0, 8, 48, 16);
    t.r(0, 23, 48, 2, C.M2).r(1, 25, 46, 12, C.T2).r(1, 25, 46, 1, C.T1).r(1, 35, 46, 2, C.T3).r(16, 25, 1, 11, C.T3).r(31, 25, 1, 11, C.T3);
    t.r(5, 30, 7, 1, C.T1).r(36, 30, 7, 1, C.T1); anel(t, 21, 28, 6, C.O2, C.T2);
    t.rr(15, 1, 18, 12, C.G1, 1).r(16, 1, 16, 1, C.G0).r(14, 13, 20, 2, C.G3); anel(t, 21, 4, 6, C.O2, C.G1);
  });
  function cadeiraCostas(cor, c2, c3) {
    return function (t) {
      t.rr(1, 0, 12, 11, cor, 2).r(3, 1, 8, 1, c2).r(3, 4, 8, 1, c3).r(3, 7, 8, 1, c3).r(1, 9, 12, 2, c3);
      t.r(6, 11, 2, 3, C.G4).r(3, 14, 8, 2, C.G5).r(2, 15, 2, 2, C.G6).r(10, 15, 2, 2, C.G6);
    };
  }
  function cadeiraFrente(cor, c2, c3) {
    return function (t) {
      t.rr(1, 0, 12, 12, c3, 2).rr(2, 1, 10, 9, cor, 1).r(3, 1, 8, 1, c2);
      t.rr(0, 11, 14, 5, c2, 1).r(0, 14, 14, 2, cor).r(6, 16, 2, 2, C.G4).r(3, 18, 8, 1, C.G5).r(2, 18, 2, 2, C.G6).r(10, 18, 2, 2, C.G6);
    };
  }
  def('cadCostas', 1, 1, 14, 17, cadeiraCostas(C.T2, C.T1, C.T3));
  def('cadFrente', 1, -5, 14, 20, cadeiraFrente(C.T2, C.T1, C.T3));
  def('cadCostasL', 1, 1, 14, 17, cadeiraCostas(C.O2, C.O1, C.O3));
  def('cadFrenteL', 1, -5, 14, 20, cadeiraFrente(C.O2, C.O1, C.O3));
  def('banco', 2, 2, 12, 12, function (t) { t.rr(0, 0, 12, 6, C.O2, 2).r(2, 0, 8, 1, C.O1).r(1, 5, 10, 1, C.O3).r(2, 6, 2, 6, C.M4).r(8, 6, 2, 6, C.M4); });

  /* ---------- sala de dados ---------- */
  def('rack', 0, -24, 16, 40, function (t) {
    t.rr(0, 0, 16, 39, C.G5, 1).r(1, 0, 14, 1, C.G3).r(1, 1, 1, 37, C.G4).r(2, 3, 12, 33, C.G6);
    for (var i = 0; i < 6; i++) t.r(3, 4 + i * 5, 10, 4, '#33454f').r(3, 4 + i * 5, 10, 1, '#4a6170').r(4, 6 + i * 5, 4, 1, C.G6);
    t.r(2, 36, 12, 2, C.G4);
  });
  def('arquivo', 0, -18, 16, 34, function (t) {
    t.rr(0, 0, 16, 33, C.T2, 1).r(1, 0, 14, 2, C.T1);
    for (var i = 0; i < 3; i++) t.r(1, 3 + i * 10, 14, 9, C.T1).r(1, 11 + i * 10, 14, 1, C.T3).r(5, 7 + i * 10, 6, 2, C.G1).r(6, 4 + i * 10, 4, 2, C.C1);
  });
  def('arquivoAberto', 0, -18, 16, 38, function (t) {
    t.rr(0, 0, 16, 33, C.T2, 1).r(1, 0, 14, 2, C.T1);
    t.r(1, 3, 14, 9, C.T5); t.r(2, 5, 12, 7, C.C1).r(3, 4, 3, 3, C.O1).r(7, 3, 3, 4, C.Y1).r(11, 4, 2, 3, C.A1);
    t.rr(0, 12, 16, 10, C.T0, 1).r(0, 20, 16, 2, C.T3).r(5, 16, 6, 2, C.G0);
    t.r(1, 23, 14, 9, C.T1).r(5, 27, 6, 2, C.G1);
  });

  /* ---------- plantas ---------- */
  function vaso(t, x, y, w, cor) { var D = A.escuro(cor, 0.25), L = A.claro(cor, 0.3); t.r(x, y, w, 3, L).r(x, y + 2, w, 1, D).rr(x + 1, y + 3, w - 2, 8, cor, 1).r(x + w - 4, y + 3, 2, 7, D).r(x + 2, y + 5, w - 4, 1, L); }
  function folha(t, x0, y0, cx, cy, x1, y1, a, b) { t.curva(x0, y0 + 1, cx, cy + 1, x1, y1 + 1, b, 2).curva(x0, y0, cx, cy, x1, y1, a, 2); }
  def('coqueiro', -7, -32, 30, 48, function (t) {
    vaso(t, 9, 36, 12, C.C2);
    t.curva(15, 36, 12, 26, 15, 14, C.M4, 3).curva(15, 36, 12, 26, 15, 14, C.M2, 2);
    [20, 24, 28, 32].forEach(function (y) { t.r(13, y, 4, 1, C.M4); });
    folha(t, 15, 13, 4, 9, 1, 22, C.V2, C.V3); folha(t, 15, 13, 26, 9, 28, 22, C.V2, C.V3);
    folha(t, 15, 13, 5, 2, 0, 11, C.V1, C.V2); folha(t, 15, 13, 25, 2, 28, 11, C.V1, C.V2);
    folha(t, 15, 13, 10, 1, 6, 1, C.V0, C.V1); folha(t, 15, 13, 20, 1, 23, 1, C.V0, C.V1);
    folha(t, 15, 13, 13, 18, 8, 24, C.V2, C.V4); folha(t, 15, 13, 18, 18, 22, 24, C.V2, C.V4);
    t.d(13, 15, 1.6, C.M3).d(17, 15.5, 1.6, C.M3).p(13, 14, C.M1).p(17, 15, C.M1);
  });
  def('monstera', -3, -18, 22, 34, function (t) {
    vaso(t, 5, 22, 12, C.O2);
    [[5, 12, 5, C.V3], [17, 12, 5, C.V3], [11, 8, 6, C.V2], [4, 6, 4, C.V2], [18, 5, 4, C.V1], [11, 15, 5, C.V1], [10, 3, 3.4, C.V1]].forEach(function (q) {
      t.l(11, 22, q[0], q[1], C.V4).d(q[0], q[1], q[2], q[3]).l(q[0] - 2, q[1] + 1, q[0] + 2, q[1] - 2, A.escuro(q[3], 0.3)).p(q[0] + 3, q[1] + 1, C.V4).p(q[0] - 3, q[1] - 1, C.V4);
    });
  });
  def('espada', 1, -18, 14, 34, function (t) {
    vaso(t, 1, 22, 12, C.T2);
    [[3, 8], [6, 2], [9, 5], [11, 10]].forEach(function (q, i) { t.r(q[0], q[1], 2, 22 - q[1], i % 2 ? C.V2 : C.V3).r(q[0], q[1], 1, 22 - q[1], C.V1).r(q[0] - 1, q[1] + 4, 1, 16 - q[1], C.Y1); });
  });

  /* ---------- salão ---------- */
  def('maquete', 0, -10, 96, 58, function (t) {
    t.r(3, 46, 5, 11, C.M4).r(88, 46, 5, 11, C.M4);
    t.rr(0, 4, 96, 42, C.M2, 1).r(1, 4, 94, 1, C.M0).r(0, 41, 96, 12, C.M3).r(0, 41, 96, 1, C.M1).r(0, 51, 96, 2, C.M4);
    t.r(3, 7, 90, 32, C.V2);
    for (var x = 0; x < 90; x++) {
      var b = 9 + Math.round(2.5 * Math.sin(x / 9) + 1.5 * Math.sin(x / 4));
      t.r(3 + x, 7, 1, b, x % 7 < 4 ? C.A2 : C.A1).r(3 + x, 7, 1, Math.max(1, b - 6), C.A3).r(3 + x, 7 + b, 1, 1, '#ffffff').r(3 + x, 8 + b, 1, 5, C.S1).r(3 + x, 13 + b, 1, 1, C.S2);
    }
    t.r(3, 26, 90, 3, C.G2).r(3, 26, 90, 1, C.G1); for (var d = 5; d < 92; d += 6) t.r(d, 27, 3, 1, C.C0);
    t.r(46, 20, 3, 19, C.G2);
    [[6, 30, 12, 8], [19, 30, 12, 8], [32, 30, 12, 8], [51, 30, 12, 8], [64, 30, 12, 8], [77, 30, 14, 8]].forEach(function (q, i) {
      t.r(q[0], q[1], q[2], q[3], i % 2 ? C.V1 : '#8acb6b').r(q[0], q[1], q[2], 1, '#f4fbe6').r(q[0], q[1], 1, q[3], '#f4fbe6').r(q[0] + q[2], q[1], 1, q[3], '#f4fbe6');
    });
    [[9, 33, C.R2], [80, 33, C.O2], [66, 21, C.T2], [30, 22, C.O3]].forEach(function (q) { t.r(q[0], q[1], 6, 4, C.C0).r(q[0] - 1, q[1] - 1, 8, 1, q[2]).r(q[0], q[1] - 2, 6, 1, q[2]).r(q[0] + 1, q[1] - 3, 4, 1, q[2]).r(q[0] + 2, q[1] + 2, 2, 2, C.M4); });
    [[14, 24], [40, 23], [56, 22], [78, 23], [88, 24], [22, 23]].forEach(function (q) { t.r(q[0], q[1] - 3, 1, 4, C.M3).r(q[0] - 2, q[1] - 4, 5, 1, C.V3).r(q[0] - 1, q[1] - 5, 3, 1, C.V1).p(q[0] - 2, q[1] - 3, C.V3).p(q[0] + 2, q[1] - 3, C.V3); });
    t.rr(36, 42, 24, 9, C.C1, 1).r(37, 50, 22, 1, C.C3); A.escrever(t, 'PIPA', 40, 44, C.T3);
  });
  def('mesaVoces', 0, -12, 80, 44, function (t) {
    var tons = ['#b9794a', '#93552f', '#7a4425'];
    t.r(2, 40, 4, 4, '#3d2213').r(74, 40, 4, 4, '#3d2213');
    tampo(t, 0, 11, 80, 18, tons);
    t.rr(27, 14, 26, 12, C.T3, 1).r(28, 14, 24, 1, C.T2).rr(34, 16, 12, 8, C.C0, 0).r(36, 18, 8, 1, C.G2).r(36, 20, 6, 1, C.G2);
    t.r(0, 28, 80, 2, '#6b3b20').r(1, 30, 78, 12, '#7a4425').r(1, 30, 78, 1, tons[0]).r(4, 32, 18, 8, '#633519').r(58, 32, 18, 8, '#633519').r(26, 32, 28, 8, '#633519');
    anel(t, 36, 32, 8, C.O2, '#633519');
    t.r(8, 8, 2, 10, C.Y2).r(5, 17, 8, 2, C.Y2).rr(3, 1, 12, 8, C.T2, 2).r(4, 2, 10, 1, C.T0).r(3, 8, 12, 1, C.Y1);
    t.rr(17, 20, 9, 5, C.Y1, 0).r(17, 24, 9, 1, C.Y2).r(19, 22, 5, 1, C.M4);
    t.r(57, 15, 19, 10, C.G5).r(58, 16, 17, 7, C.G3).r(58, 16, 17, 1, C.G1).r(57, 24, 19, 2, C.G6);
  });
  def('cavalete', -3, -22, 22, 38, function (t) {
    t.l(4, 20, 1, 37, C.M3, 2).l(17, 20, 20, 37, C.M3, 2).r(10, 26, 2, 10, C.M4);
    t.rr(1, 1, 20, 24, C.M2, 1).r(3, 3, 16, 20, C.C0).r(6, 0, 10, 2, C.G3);
    t.d(11, 11, 6, C.R1).d(11, 11, 4, C.C0).d(11, 11, 2.2, C.R2).p(11, 11, C.C0).r(5, 19, 12, 1, C.G2).r(5, 21, 8, 1, C.G2);
  });
  def('pedestal', -1, -16, 18, 32, function (t) {
    t.r(6, 15, 6, 13, C.M3).r(6, 15, 2, 13, C.M2).rr(3, 27, 12, 4, C.M4, 1).r(2, 12, 14, 4, C.M2).r(2, 15, 14, 1, C.M4);
    t.rr(0, 3, 18, 10, C.O3, 1).r(1, 3, 8, 8, C.C0).r(9, 3, 8, 8, C.C1).r(8, 3, 2, 8, C.C3).r(2, 5, 5, 1, C.T2).r(2, 7, 6, 1, C.G2).r(2, 9, 4, 1, C.G2).r(11, 5, 5, 1, C.T2).r(11, 7, 4, 1, C.G2).r(11, 9, 5, 1, C.G2).r(13, 10, 2, 5, C.O2);
  });
  def('placa', -5, -20, 26, 36, function (t) {
    t.r(4, 20, 3, 16, C.M3).r(19, 20, 3, 16, C.M3).r(4, 20, 1, 16, C.M1).r(19, 20, 1, 16, C.M1);
    t.rr(0, 0, 26, 21, C.O2, 1).r(1, 0, 24, 1, C.O0).r(1, 19, 24, 2, C.O3);
    t.r(12, 2, 2, 1, C.C0).r(11, 3, 4, 1, C.C0).r(10, 4, 6, 1, C.C0).r(9, 5, 8, 1, C.C0).r(10, 6, 6, 4, C.C0).r(12, 7, 2, 3, C.O3);
    A.escrever(t, 'VENDA', 2, 13, C.C0);
  });
  def('estante', 0, -28, 32, 44, function (t) {
    t.rr(0, 0, 32, 43, C.M3, 1).r(1, 0, 30, 2, C.M1).r(2, 3, 28, 37, C.M4);
    [12, 24, 36].forEach(function (y) { t.r(2, y, 28, 2, C.M2); });
    [C.T2, C.O2, C.T1, C.C1, C.R2, C.T3].forEach(function (c, i) { t.r(3 + i * 3, 5, 2, 7, c).r(3 + i * 3, 7, 2, 1, C.C0); });
    t.r(23, 8, 6, 4, C.C0).r(22, 7, 8, 1, C.R2).r(23, 6, 6, 1, C.R2).r(25, 5, 2, 1, C.R2).r(25, 10, 2, 2, C.M4);
    t.r(4, 18, 6, 6, C.Y2).r(5, 22, 4, 2, C.Y1).r(3, 18, 8, 1, C.Y1); [C.A2, C.O1, C.C1, C.T2].forEach(function (c, i) { t.r(14 + i * 4, 16, 3, 8, c).r(14 + i * 4, 18, 3, 1, C.C0); });
    [C.O3, C.C2, C.T3, C.A3, C.Y2].forEach(function (c, i) { t.r(3 + i * 3, 28, 2, 8, c); }); t.d(24, 33, 3, C.V2).r(22, 34, 5, 2, C.C1);
  });
  def('poltrona', -1, -8, 18, 24, function (t) { t.rr(1, 0, 16, 14, C.O3, 2).rr(2, 1, 14, 10, C.O2, 2).r(4, 2, 10, 1, C.O1).rr(0, 9, 18, 13, C.O2, 2).r(4, 11, 10, 5, C.O1).r(4, 15, 10, 1, C.O3).r(1, 20, 16, 2, C.O3).r(2, 22, 2, 2, C.M4).r(14, 22, 2, 2, C.M4); });
  def('luminaria', 1, -26, 14, 42, function (t) { t.r(6, 10, 2, 28, C.G4).rr(3, 38, 8, 3, C.G5, 1).f([[0, 4, 9], [1, 3, 10], [2, 3, 10], [3, 2, 11], [4, 2, 11], [5, 1, 12], [6, 1, 12], [7, 0, 13], [8, 0, 13], [9, 0, 13]], C.Y1).f([[8, 0, 13], [9, 0, 13]], C.Y2).r(4, 1, 2, 7, C.C0); });

  /* ---------- recepção ---------- */
  def('sofa', 0, -13, 48, 29, function (t) {
    t.rr(1, 0, 46, 16, C.T3, 2).rr(2, 1, 44, 13, C.T2, 2).r(4, 1, 40, 1, C.T1).r(17, 2, 1, 11, C.T3).r(31, 2, 1, 11, C.T3);
    t.r(4, 13, 40, 9, C.T1).r(4, 13, 40, 1, C.T0).r(4, 20, 40, 2, C.T2).r(17, 13, 1, 8, C.T2).r(31, 13, 1, 8, C.T2);
    t.rr(0, 8, 6, 18, C.T2, 1).r(1, 8, 4, 1, C.T0).rr(42, 8, 6, 18, C.T2, 1).r(43, 8, 4, 1, C.T0).r(4, 22, 40, 4, C.T3).r(2, 26, 3, 2, C.M4).r(43, 26, 3, 2, C.M4);
    t.rr(6, 6, 8, 7, C.O2, 1).r(7, 6, 6, 1, C.O1).rr(34, 6, 8, 7, C.C1, 1).r(35, 9, 6, 1, C.O1);
  });
  def('impressora', 0, -14, 16, 30, function (t) {
    t.r(1, 14, 14, 15, C.M2).r(1, 14, 14, 1, C.M0).r(2, 17, 12, 5, C.M1).r(2, 23, 12, 5, C.M1).r(7, 19, 2, 1, C.M4).r(7, 25, 2, 1, C.M4);
    t.rr(0, 3, 16, 12, C.G1, 1).r(1, 3, 14, 2, C.G0).r(2, 10, 12, 2, C.G5).r(11, 6, 3, 2, C.T1).r(3, 0, 10, 4, C.C0).r(3, 3, 10, 1, C.G2).r(0, 13, 16, 2, C.G2);
  });
  def('prancha', 3, -30, 11, 46, function (t) {
    for (var y = 0; y < 45; y++) { var m = Math.round(5 * Math.sin(Math.PI * (y + 3) / 50)); t.r(5 - m, y, m * 2 + 1, 1, y > 17 && y < 24 ? C.O2 : (y > 25 && y < 28 ? C.T2 : C.C0)); }
    t.r(5, 2, 1, 40, C.A2);
  });

  /* ---------- reunião ---------- */
  def('mesaReuniao', 0, -3, 112, 36, function (t) {
    t.r(14, 30, 6, 6, C.M4).r(92, 30, 6, 6, C.M4);
    t.rr(0, 4, 112, 27, C.M3, 5).rr(0, 0, 112, 25, C.M1, 5).r(6, 0, 100, 1, C.M0).r(2, 8, 108, 1, C.M2).r(1, 16, 110, 1, C.M2);
    t.rr(44, 8, 24, 10, C.T3, 1).r(45, 8, 22, 1, C.T2); anel(t, 52, 9, 8, C.O2, C.T3);
    [[14, 4], [46, 2], [78, 4], [14, 16], [78, 16]].forEach(function (q) { t.r(q[0], q[1], 9, 6, C.C0).r(q[0] + 1, q[1] + 2, 6, 1, C.G2).r(q[0] + 1, q[1] + 4, 5, 1, C.G2); });
    t.rr(98, 8, 5, 8, C.A0, 1).r(99, 11, 3, 4, C.A1).rr(30, 10, 4, 5, C.A0, 0).r(30, 12, 4, 3, C.A1);
  });

  /* ---------- copa ---------- */
  def('balcao', 0, -26, 80, 42, function (t) {
    t.r(0, 24, 80, 17, C.T2);
    for (var i = 0; i < 5; i++) t.r(1 + i * 16, 26, 14, 13, C.T1).r(1 + i * 16, 38, 14, 1, C.T3).r(1 + i * 16 + (i % 2 ? 2 : 11), 30, 1, 4, C.O1);
    t.r(0, 39, 80, 2, C.T4).rr(0, 14, 80, 11, C.G0, 1).r(0, 23, 80, 2, C.G2); for (var q = 4; q < 78; q += 11) t.p(q, 17 + (q % 3), C.G2);
    t.rr(3, 1, 17, 19, C.R2, 1).r(4, 1, 15, 2, C.R1).r(5, 5, 13, 4, C.G5).r(6, 6, 3, 2, C.A1).r(6, 11, 11, 7, C.G6).r(10, 11, 3, 2, C.G2).r(4, 18, 15, 2, C.R3);
    t.rr(32, 16, 19, 6, C.G3, 1).r(34, 17, 15, 4, C.G4).r(41, 9, 2, 8, C.G2).r(41, 9, 5, 2, C.G2).r(45, 10, 1, 3, C.G2);
    t.rr(58, 5, 20, 13, C.G4, 1).r(60, 7, 11, 8, C.G6).r(61, 8, 4, 1, C.G3).r(73, 7, 3, 2, C.T0).r(73, 11, 3, 1, C.G1).r(73, 13, 3, 1, C.G1);
    t.r(24, 15, 5, 4, C.O2).r(24, 15, 5, 1, C.O1);
  });
  def('geladeira', 0, -28, 16, 44, function (t) { t.rr(0, 0, 16, 43, C.G0, 1).r(13, 1, 3, 41, C.G1).r(0, 15, 16, 1, C.G3).r(2, 5, 1, 7, C.G3).r(2, 18, 1, 10, C.G3).r(7, 4, 3, 3, C.O2).r(8, 9, 3, 2, C.T1).rr(6, 20, 6, 7, C.Y1, 0).r(7, 22, 4, 1, C.M3).r(7, 24, 3, 1, C.M3).r(1, 42, 14, 1, C.G4); });
  def('geladeiraAberta', -9, -28, 25, 44, function (t) { t.rr(9, 0, 16, 43, C.G1, 1).r(11, 2, 12, 12, '#fff3c4').r(11, 17, 12, 23, '#fff3c4').r(11, 23, 12, 1, C.G2).r(11, 31, 12, 1, C.G2).r(12, 19, 3, 4, C.V2).r(17, 18, 3, 5, C.O2).r(13, 27, 4, 4, C.R2).r(19, 26, 3, 5, C.A2).r(12, 34, 8, 5, C.V1).rr(0, 15, 9, 28, C.G0, 1).r(7, 17, 1, 22, C.G2); });
  def('gelagua', 1, -22, 14, 38, function (t) { t.rr(2, 0, 10, 14, C.A1, 2).r(3, 2, 2, 9, C.A0).r(2, 9, 10, 1, C.A2).r(4, 13, 6, 2, C.A3).rr(0, 15, 14, 22, C.G0, 1).r(11, 16, 3, 20, C.G1).r(3, 19, 2, 3, C.A3).r(8, 19, 2, 3, C.R2).r(2, 24, 10, 4, C.G3).r(1, 36, 12, 1, C.G4); });
  def('mesaRedonda', 0, -2, 32, 32, function (t) {
    t.r(14, 18, 4, 10, C.M4).rr(8, 27, 16, 3, C.M4, 1);
    t.f([[0, 9, 22], [1, 5, 26], [2, 3, 28], [3, 2, 29], [4, 1, 30], [5, 0, 31], [6, 0, 31], [7, 0, 31], [8, 0, 31], [9, 0, 31], [10, 0, 31], [11, 0, 31], [12, 0, 31], [13, 0, 31], [14, 1, 30], [15, 2, 29], [16, 3, 28], [17, 5, 26], [18, 9, 22]], C.C0).f([[17, 5, 26], [18, 9, 22], [16, 3, 28], [19, 10, 21]], C.C3);
    t.f([[9, 10, 21], [10, 11, 20], [11, 13, 18]], C.M2).d(13, 7, 2, C.R2).d(17, 6, 2, C.V1).d(19, 8, 2, C.O2).p(13, 6, C.R1);
  });
  def('redePostes', 0, -18, 80, 50, function (t) {
    [1, 74].forEach(function (x) { t.r(x, 2, 5, 46, C.M3).r(x, 2, 2, 46, C.M1).rr(x - 1, 0, 7, 4, C.M4, 1).rr(x - 1, 46, 7, 3, C.M4, 1); });
  });
  function pano(sag, cheia) {
    return A.movel(70, 44, function (t) {
      for (var x = 0; x < 70; x++) {
        var k = x / 69, q = 4 * k * (1 - k), y = Math.round(3 + sag * q), h = Math.round(3 + (cheia ? 13 : 8) * q);
        var i = Math.floor(x / 5) % 4, cor = i === 0 ? C.T2 : i === 1 ? C.C0 : i === 2 ? C.O2 : C.C0;
        if (x < 6 || x > 63) { t.r(x, y, 1, 2, C.C3); continue; }
        t.r(x, y, 1, h, cor).r(x, y, 1, 1, A.claro(cor, 0.4)).r(x, y + h - 2, 1, 2, A.escuro(cor, 0.22));
        if (x % 4 === 0) t.r(x, y + h, 1, 4, C.C1);
      }
    });
  }
  S.panoVazio = [pano(13, false), pano(14, false)];
  S.panoCheio = [pano(16, true), pano(17, true)];
  def('caminha', -2, 2, 22, 12, function (t) { t.rr(0, 0, 22, 12, C.T3, 3).rr(2, 2, 18, 8, C.C2, 2).r(4, 3, 14, 1, C.C0); });

  /* ---------- tapetes (no chão) ---------- */
  def('tapeteLogo', 0, 0, 112, 80, function (t) {
    t.rr(0, 0, 112, 80, C.T3, 4).rr(2, 2, 108, 76, C.T2, 4).rr(5, 5, 102, 70, C.C2, 3).rr(7, 7, 98, 66, C.T2, 3);
    for (var x = 4; x < 108; x += 5) t.r(x, 0, 2, 1, C.C2).r(x, 79, 2, 1, C.C2);
    t.d(56, 60, 13, C.O2).d(56, 60, 9, C.T2).d(56, 60, 4.2, C.O2);
  }, true);
  def('capacho', 0, 0, 15, 46, function (t) { t.rr(0, 0, 15, 46, C.M4, 1).r(2, 2, 11, 42, C.M3); for (var y = 5; y < 42; y += 5) t.r(3, y, 9, 1, C.M2); anel(t, 3, 18, 9, C.O2, C.M3); }, true);
  def('tapeteRedondo', 0, 0, 64, 48, function (t) {
    function e(rx, ry, cor) { for (var y = -ry; y <= ry; y++) { var m = Math.round(rx * Math.sqrt(1 - y * y / (ry * ry))); t.r(32 - m, 24 + y, m * 2, 1, cor); } }
    e(31, 23, C.C3); e(29, 21, C.C1); e(22, 16, C.O1); e(19, 13, C.C1); e(9, 6, C.T1);
  }, true);

  /* ---------- objetos de parede ---------- */
  def('mapa', 0, 0, 58, 40, function (t) {
    t.rr(0, 0, 58, 40, C.M3, 1).r(1, 0, 56, 1, C.M1).r(3, 3, 52, 34, C.A1);
    for (var i = 0; i < 9; i++) t.r(4 + (i * 17) % 47, 4 + (i * 11) % 32, 3, 1, C.A0);
    var L = [[8, 18, 27], [9, 15, 33], [10, 13, 38], [11, 12, 41], [12, 10, 43], [13, 9, 45], [14, 8, 46], [15, 8, 47], [16, 7, 47], [17, 6, 48], [18, 5, 48], [19, 5, 48], [20, 5, 49], [21, 6, 49], [22, 7, 49], [23, 8, 49], [24, 9, 48], [25, 10, 48], [26, 11, 30], [26, 36, 47], [27, 12, 28], [27, 38, 47], [28, 13, 26], [28, 40, 46], [29, 15, 23], [30, 16, 21]];
    t.f(L.map(function (q) { return [q[0] + 1, q[1], q[2] + 1]; }), '#4c9aa8'); t.f(L, '#f0d89a');
    t.f([[11, 14, 22], [12, 13, 26], [15, 16, 30], [19, 12, 24], [22, 14, 28]], '#dcbf77'); t.f([[14, 36, 44], [17, 38, 46], [20, 40, 47], [23, 42, 47]], '#a8cf7e');
    t.l(24, 12, 44, 18, '#c98f54').l(10, 20, 44, 18, '#c98f54').l(44, 14, 47, 24, '#c98f54');
    A.escrever(t, 'RN', 27, 22, C.M4);
  });
  def('quadroFunil', 0, 0, 68, 40, function (t) {
    t.rr(0, 0, 68, 40, C.G3, 1).r(1, 0, 66, 1, C.G0).r(2, 2, 64, 34, '#fdfefe').r(8, 37, 52, 3, C.G2);
    [['frio', 3], ['morno', 24], ['quente', 45]].forEach(function (q) { t.r(q[1], 3, 20, 6, C[q[0]]).r(q[1], 3, 20, 1, A.claro(C[q[0]], 0.35)); });
    t.r(23, 3, 1, 32, C.G1).r(44, 3, 1, 32, C.G1);
    t.r(12, 5, 2, 2, C.C0).r(33, 5, 2, 2, C.C0).r(54, 5, 2, 2, C.C0);
    t.r(12, 38, 6, 1, C.frio).r(20, 38, 6, 1, C.morno).r(28, 38, 6, 1, C.quente);
  });
  def('cortica', 0, 0, 52, 40, function (t) {
    t.rr(0, 0, 52, 40, C.M3, 1).r(1, 0, 50, 1, C.M1).r(3, 3, 46, 34, '#d6a266');
    for (var i = 0; i < 46; i++) t.p(4 + (i * 13) % 44, 4 + (i * 7) % 32, i % 2 ? '#c48c50' : '#e4b57c');
  });
  def('telao', 0, 0, 90, 38, function (t) { t.rr(0, 0, 90, 38, C.G6, 1).r(1, 0, 88, 1, C.G4).r(3, 3, 84, 31, '#0b2c33').r(42, 35, 6, 2, C.G4); });
  def('tv', 0, 0, 46, 28, function (t) { t.rr(0, 0, 46, 28, C.G6, 1).r(1, 0, 44, 1, C.G4).r(2, 2, 42, 22, '#10262b').r(21, 25, 4, 1, C.O2); });
  def('vitrine', 0, 0, 60, 26, function (t) {
    function foto(x, fn) { t.rr(x, 0, 18, 26, C.C0, 1).r(x + 2, 2, 14, 16, '#9fd9ee'); fn(x + 2); t.r(x + 2, 20, 10, 1, C.T3).r(x + 2, 22, 7, 2, C.O2); }
    foto(0, function (x) { t.r(x, 13, 14, 5, C.V1).r(x + 3, 9, 8, 6, C.C0).f([[8, x + 2, x + 11], [7, x + 3, x + 10], [6, x + 5, x + 8]], C.R2).r(x + 6, 11, 2, 4, C.M3); });
    foto(21, function (x) { t.r(x, 10, 14, 3, C.A2).r(x, 13, 14, 5, C.S1).r(x + 9, 6, 1, 8, C.M3).r(x + 6, 5, 7, 1, C.V2).r(x + 7, 4, 5, 1, C.V1).d(x + 3, 5, 1.5, C.Y1); });
    foto(42, function (x) { t.r(x, 14, 14, 4, C.G2).r(x + 2, 5, 6, 10, C.T1).r(x + 9, 8, 4, 7, C.C2); for (var i = 0; i < 3; i++) t.r(x + 3, 6 + i * 3, 1, 2, C.Y1).r(x + 6, 6 + i * 3, 1, 2, C.Y1); t.r(x + 10, 10, 2, 2, C.A3); });
  });
  def('chaves', 0, 0, 32, 24, function (t) { t.rr(0, 0, 32, 24, C.M2, 1).r(1, 0, 30, 1, C.M0).r(2, 2, 28, 20, C.M3).r(3, 7, 26, 1, C.M4).r(3, 15, 26, 1, C.M4); });
  def('relogio', 0, 0, 13, 13, function (t) { t.d(6, 6, 6, C.T3).d(6, 6, 4.6, C.C0); });
  def('arcond', 0, 0, 30, 10, function (t) { t.rr(0, 0, 30, 10, C.G0, 1).r(1, 7, 28, 1, C.G3).r(3, 8, 24, 1, C.G2).r(25, 3, 2, 1, C.V1); });
  def('logoImova', 0, 0, 74, 18, function (t) {
    var x = A.escrever(t, 'IM', 1, 1, C.C0, 3);
    t.rr(x, 1, 15, 15, C.O2, 2).rr(x + 3, 4, 9, 9, '#8a5a35', 1).r(x + 6, 7, 3, 3, C.O2);
    A.escrever(t, 'VA', x + 18, 1, C.C0, 3);
  });

  /* ---------- itens que andam na mão ---------- */
  function item(w, h, fn) { return A.movel(w, h, fn); }
  var ITEM = {
    pasta: item(9, 7, function (t) { t.r(0, 1, 9, 6, C.O2).r(0, 0, 4, 2, C.O1).r(1, 2, 7, 1, C.O0).r(0, 6, 9, 1, C.O3); }),
    pastaAzul: item(9, 7, function (t) { t.r(0, 1, 9, 6, C.A2).r(0, 0, 4, 2, C.A1).r(1, 2, 7, 1, C.A0).r(0, 6, 9, 1, C.A3); }),
    cafe: item(6, 6, function (t) { t.r(0, 0, 5, 6, C.C0).r(1, 0, 3, 1, C.M4).r(5, 2, 1, 3, C.C2).r(0, 5, 5, 1, C.C3); }),
    foto: item(8, 8, function (t) { t.r(0, 0, 8, 8, C.C0).r(1, 1, 6, 4, C.A1).r(1, 4, 6, 1, C.V1); }),
    chave: item(8, 5, function (t) { t.r(0, 0, 4, 5, C.Y2).r(1, 1, 2, 3, C.M4).r(4, 2, 4, 1, C.Y2).p(6, 3, C.Y2).p(7, 3, C.Y2); }),
    nota: item(7, 7, function (t) { t.r(0, 0, 7, 7, C.Y1).r(1, 2, 5, 1, C.Y2).r(1, 4, 3, 1, C.Y2); }),
    regador: item(10, 7, function (t) { t.r(2, 1, 6, 6, C.T1).r(2, 1, 6, 1, C.T0).r(8, 2, 2, 1, C.T1).r(0, 2, 2, 3, C.T2); }),
    prancheta: item(7, 9, function (t) { t.r(0, 1, 7, 8, C.M2).r(1, 2, 5, 6, C.C0).r(2, 0, 3, 2, C.G3).r(2, 4, 3, 1, C.V2).r(2, 6, 3, 1, C.G2); }),
    agua: item(5, 6, function (t) { t.r(0, 0, 5, 6, C.A0).r(0, 2, 5, 4, C.A1); })
  };

  /* ---------- ícones dos balões (9 x 9) ---------- */
  var ICO = {
    chat: ['.TTTTTTT.', 'TTTTTTTTT', 'TWWTWWTWT'.replace(/W/g, 'w'), 'TTTTTTTTT', 'TTTTTTTTT', '.TTTTTTT.', '..TT.....', '..T......', '.........'],
    grafico: ['.........', '.......O.', '.......O.', '....T..O.', '....T..O.', '.A..T..O.', '.A..T..O.', 'KKKKKKKKK', '.........'],
    pino: ['...RRR...', '..RRRRR..', '..RwwRR..', '..RRRRR..', '...RRR...', '....R....', '....R....', '..KKKKK..', '.........'],
    chave: ['.........', '.YYY.....', 'Y...Y....', 'Y...YYYYY', 'Y...Y.Y.Y', '.YYY..Y..', '.........', '.........', '.........'],
    foto: ['.........', '...KKK...', 'KKKKKKKKK', 'KKKAAAKKK', 'KKAwAAAKK', 'KKAAAAAKK', 'KKKAAAKKK', 'KKKKKKKKK', '.........'],
    termo: ['....KK...', '....KwK..', '....KRK..', '....KRK..', '....KRK..', '...KRRRK.', '...KRRRK.', '....KKK..', '.........'],
    pasta: ['.........', 'OOOO.....', 'OOOOOOOOO', 'OwwwwwwwO', 'OOOOOOOOO', 'OOOOOOOOO', 'OOOOOOOOO', '.........', '.........'],
    check: ['.........', '.......VV', '......VVV', 'V....VVV.', 'VV..VVV..', 'VVVVVV...', '.VVVV....', '..VV.....', '.........'],
    cafe: ['..G..G...', '...G..G..', '.........', 'MMMMMMM..', 'MMMMMMMM.', 'MMMMMMM.M', 'MMMMMMMM.', '.MMMMM...', '.........'],
    alerta: ['...OOO...', '...OOO...', '...OOO...', '...OOO...', '....O....', '.........', '...OOO...', '...OOO...', '.........'],
    erro: ['...RRR...', '...RRR...', '...RRR...', '...RRR...', '....R....', '.........', '...RRR...', '...RRR...', '.........'],
    lupa: ['..KKK....', '.KAAAK...', 'KAwAAAK..', 'KAAAAAK..', '.KAAAK...', '..KKKMM..', '.....MMM.', '......MMM', '.........'],
    alvo: ['..RRRRR..', '.RwwwwwR.', 'RwwRRRwwR', 'RwRwwwRwR', 'RwRwRwRwR', 'RwRwwwRwR', 'RwwRRRwwR', '.RwwwwwR.', '..RRRRR..'],
    casa: ['....R....', '...RRR...', '..RRRRR..', '.RRRRRRR.', '..wwwww..', '..wwMww..', '..wwMww..', '..KKKKK..', '.........'],
    coracao: ['.........', '.RR...RR.', 'RRRR.RRRR', 'RRRRRRRRR', 'RRRRRRRRR', '.RRRRRRR.', '...RRR...', '....R....', '.........'],
    livro: ['.........', 'TTTT.TTTT', 'TwwwTwwwT', 'TwwwTwwwT', 'TwwwTwwwT', 'TwwwTwwwT', 'TTTTTTTTT', '....T....', '.........'],
    z: ['.AAAAA...', '....A....', '...A.....', '..A......', '.AAAAA...', '......AAA', '.......A.', '......AAA', '.........'],
    ferramenta: ['.GG...GG.', 'GG.....GG', 'GGG...GGG', '.GGGGGGG.', '...GGG...', '...GGG...', '...GGG...', '...GGG...', '....G....'],
    gota: ['....A....', '....A....', '...AAA...', '..AAAAA..', '.AAwAAAA.', '.AwAAAAA.', '.AAAAAAA.', '..AAAAA..', '.........'],
    sol: ['....O....', '.O..O..O.', '...OOO...', '..OOOOO..', 'OOOOOOOOO', '..OOOOO..', '...OOO...', '.O..O..O.', '....O....']
  };
  var PAL = { T: C.T2, O: C.O2, A: C.A2, R: C.R2, Y: C.Y2, K: C.G5, V: C.V2, M: C.M3, G: C.G3, w: '#ffffff' };
  var cacheBal = {};
  function balao(icone, tipo) {
    var k = icone + '|' + (tipo || '');
    if (cacheBal[k]) return cacheBal[k];
    var fundo = tipo === 'espera' ? '#fff0da' : tipo === 'erro' ? '#ffe3dd' : '#ffffff';
    var borda = tipo === 'espera' ? C.O3 : tipo === 'erro' ? C.R3 : K;
    var c = A.cv(19, 20), t = A.pincel(c, 1, 1);
    t.rr(0, 0, 17, 14, fundo, 2).r(7, 14, 4, 1, fundo).r(8, 15, 2, 1, fundo);
    if (icone.indexOf('pontos') === 0) {
      var n = +icone.slice(6);
      for (var i = 0; i < 3; i++) t.r(3 + i * 4, i === n ? 5 : 6, 3, 3, i === n ? C.T2 : C.G2);
    } else {
      var m = ICO[icone] || ICO.check;
      for (var y = 0; y < 9; y++) for (var x = 0; x < 9; x++) { var ch = m[y][x]; if (PAL[ch]) t.p(4 + x, 3 + y, ch === 'w' && fundo === '#ffffff' ? '#eaf4f4' : PAL[ch]); }
    }
    A.contorno(c, borda);
    return (cacheBal[k] = c);
  }

  /* ---------- pisos ---------- */
  function ruido(x, y) { var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); }
  var PISO = {
    taco: function (t, tx, ty) {
      var v = (tx + ty) % 2 === 0, cores = ['#dcb683', '#d2a973', '#e4c193', '#d8b07b'];
      for (var i = 0; i < 4; i++) {
        var cor = cores[Math.floor(ruido(tx * 4 + i, ty * 7) * 4)];
        if (v) t.r(i * 4, 0, 4, 16, cor).r(i * 4 + 3, 0, 1, 16, '#bf9563'); else t.r(0, i * 4, 16, 4, cor).r(0, i * 4 + 3, 16, 1, '#bf9563');
      }
      if (v) t.r(0, 15, 16, 1, '#bf9563'); else t.r(15, 0, 1, 16, '#bf9563');
    },
    porcelanato: function (t, tx, ty) {
      t.r(0, 0, 16, 16, (Math.floor(tx / 2) + Math.floor(ty / 2)) % 2 ? '#ece8dc' : '#f3efe5');
      if (tx % 2 === 0) t.r(0, 0, 1, 16, '#d3ccbb'); if (ty % 2 === 0) t.r(0, 0, 16, 1, '#d3ccbb');
      if (ruido(tx, ty) > 0.6) t.l(3, 12, 8, 7, '#e0d9ca').l(8, 7, 12, 6, '#e0d9ca');
    },
    dados: function (t, tx, ty) {
      t.r(0, 0, 16, 16, '#33495a').r(0, 0, 16, 1, '#415b6e').r(0, 0, 1, 16, '#3c5567').r(0, 15, 16, 1, '#22323e').r(15, 0, 1, 16, '#22323e');
      if (ruido(tx + 3, ty) > 0.72) for (var i = 0; i < 9; i++) t.r(4 + (i % 3) * 3, 4 + Math.floor(i / 3) * 3, 1, 1, '#1d2b36');
    },
    carpete: function (t, tx, ty) {
      t.r(0, 0, 16, 16, '#2c716f');
      for (var i = 0; i < 16; i++) t.p(Math.floor(ruido(tx * 16 + i, ty) * 16), Math.floor(ruido(tx, ty * 16 + i) * 16), i % 2 ? '#27645f' : '#37827e');
    },
    ladrilho: function (t) {
      t.r(0, 0, 16, 16, '#f5ecd8');
      t.f([[0, 0, 4], [1, 0, 4], [2, 0, 3], [3, 0, 2], [4, 0, 1]], C.T2).f([[0, 11, 15], [1, 11, 15], [2, 12, 15], [3, 13, 15], [4, 14, 15]], C.T2);
      t.f([[15, 0, 4], [14, 0, 4], [13, 0, 3], [12, 0, 2], [11, 0, 1]], C.T2).f([[15, 11, 15], [14, 11, 15], [13, 12, 15], [12, 13, 15], [11, 14, 15]], C.T2);
      t.f([[5, 7, 8], [6, 6, 9], [7, 5, 10], [8, 5, 10], [9, 6, 9], [10, 7, 8]], C.O1).r(7, 7, 2, 2, '#f5ecd8');
      t.r(0, 0, 16, 1, '#dccfb2').r(0, 0, 1, 16, '#dccfb2');
    },
    grama: function (t, tx, ty) { t.r(0, 0, 16, 16, '#6fb45c'); for (var i = 0; i < 9; i++) { var x = Math.floor(ruido(tx * 9 + i, ty) * 15), y = Math.floor(ruido(tx, ty * 9 + i) * 14); t.r(x, y, 1, 2, i % 2 ? '#8acb6f' : '#559a4c'); } },
    areia: function (t, tx, ty) { t.r(0, 0, 16, 16, '#f0dca6'); for (var i = 0; i < 9; i++) t.p(Math.floor(ruido(tx * 5 + i, ty) * 16), Math.floor(ruido(tx, ty * 5 + i) * 16), i % 2 ? '#dfc587' : '#fbeec4'); }
  };

  /* ---------- paredes ---------- */
  var PAREDE = {
    salao: function (t, w, h) { t.r(0, 0, w, h, '#f3e9d3').r(0, 0, w, 3, '#d9cbaa').r(0, h - 13, w, 13, C.T2).r(0, h - 13, w, 1, C.T0).r(0, h - 3, w, 3, C.T4); for (var x = 0; x < w; x += 16) t.r(x, h - 11, 1, 8, C.T3); },
    dados: function (t, w, h) { t.r(0, 0, w, h, '#24505a').r(0, 0, w, 3, '#173840').r(0, 5, w, 1, '#7ff0ea').r(0, 6, w, 1, '#3aa5a5').r(0, h - 9, w, 9, '#183a43').r(0, h - 3, w, 3, '#0f2830'); for (var x = 8; x < w; x += 32) t.r(x, 8, 1, h - 18, '#1e4650'); },
    recepcao: function (t, w, h) { t.r(0, 0, w, h, '#8a5a35'); for (var x = 0; x < w; x += 5) t.r(x, 0, 3, h, '#a8714a').r(x, 0, 1, h, '#bd8559'); t.r(0, 0, w, 3, '#5d3a20').r(0, h - 3, w, 3, '#4a2d18'); },
    reuniao: function (t, w, h) { t.r(0, 0, w, h, '#e7f0ec').r(0, 0, w, 3, '#c5d6cf').r(0, h - 15, w, 2, C.O2).r(0, h - 13, w, 13, '#d3e2dc').r(0, h - 3, w, 3, '#8fa9a2'); },
    copa: function (t, w, h) { t.r(0, 0, w, h, '#f7fbfa').r(0, 0, w, 3, '#cbdcda'); for (var y = 3; y < h; y += 7) t.r(0, y, w, 1, '#cfe0de'); for (var x = 0; x < w; x += 8) t.r(x, 3, 1, h - 3, '#cfe0de'); for (x = 0; x < w; x += 8) t.r(x + 1, h - 13, 7, 6, (x / 8) % 2 ? C.A1 : C.O0); t.r(0, h - 3, w, 3, '#9fb8b5'); }
  };

  /* ---------- a vista do mar ---------- */
  var HORAS = {
    dia: { ceu: ['#5fb9e6', '#7ccbed', '#9edcf2', '#c8eef6'], mar: ['#2793b8', '#39aac6', '#5cc3d2'], areia: '#f6e1a6', mata: '#4f9e55', fal: '#d98a5a', noite: 0 },
    tarde: { ceu: ['#e5785a', '#f19a63', '#f8bb76', '#fddb9f'], mar: ['#3d6f92', '#5b8aa0', '#e3a878'], areia: '#e8c48c', mata: '#4d7d4c', fal: '#b9653f', noite: 0.28 },
    noite: { ceu: ['#0b1733', '#122346', '#1a315a', '#24426f'], mar: ['#0e2c4b', '#143a5c', '#1d4b70'], areia: '#8c8468', mata: '#1f4a3d', fal: '#5d3f3a', noite: 0.5 }
  };
  function momento(h) { return h >= 5.75 && h < 16.5 ? 'dia' : ((h >= 16.5 && h < 17.8) || (h >= 5 && h < 5.75)) ? 'tarde' : 'noite'; }
  function vista(g, x, y, w, h, qual, t) {
    var P = HORAS[qual], i, hz = y + Math.round(h * 0.56);
    function r(a, b, c, d, cor) { g.fillStyle = cor; g.fillRect(Math.round(a), Math.round(b), Math.round(c), Math.round(d)); }
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    var faixa = (hz - y) / 4;
    for (i = 0; i < 4; i++) r(x, y + i * faixa, w, faixa + 1, P.ceu[i]);
    if (qual === 'noite') { for (i = 0; i < 40; i++) if ((Math.floor(t / 500) + i) % 7) r(i * 19.7 + 10, y + (i * 7) % (hz - y - 4), 1, 1, '#dfe9ff'); r(622, y + 4, 7, 7, '#f3f0d6'); r(621, y + 5, 9, 5, '#f3f0d6'); r(627, y + 4, 3, 4, P.ceu[0]); }
    else { var sx = qual === 'dia' ? 368 : 640, sy = qual === 'dia' ? y + 5 : hz - 7; r(sx + 1, sy, 6, 8, '#fff3b0'); r(sx, sy + 1, 8, 6, '#fff3b0'); }
    for (i = 0; i < 5; i++) { var nx = ((i * 171 + t * 0.004) % 840) - 40, ny = y + 3 + (i * 5) % 9, nc = qual === 'noite' ? '#2c4a78' : '#ffffff'; r(nx, ny + 2, 22, 3, nc); r(nx + 4, ny, 10, 3, nc); r(nx + 12, ny + 1, 7, 2, nc); }
    r(x, hz, w, y + h - hz, P.mar[0]); r(x, hz + 3, w, 99, P.mar[1]); r(x, hz + 8, w, 99, P.mar[2]);
    for (i = 0; i < 70; i++) { var ox = (i * 37 + Math.floor(t / 260) * (i % 3 + 1)) % 780; r(ox, hz + 1 + (i * 5) % 12, 3 + i % 4, 1, i % 2 ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.28)'); }
    /* falésias e coqueiros à direita, dunas à esquerda */
    for (i = 0; i < 60; i++) { var ah = 11 - Math.abs(i - 34) * 0.18 + Math.sin(i / 3); r(640 + i * 1.6, hz - ah, 2, ah + 3, P.fal); r(640 + i * 1.6, hz - ah - 2, 2, 3, P.mata); }
    for (i = 0; i < 70; i++) { var dh = 13 * Math.sin(Math.PI * i / 70); r(34 + i, hz - dh, 1, dh + 2, P.areia); if (i > 34) r(34 + i, hz - dh, 1, dh * 0.5, P.mata); }
    /* jangada */
    var jx = ((t * 0.006) % 860) - 40, jy = hz + 4 + Math.round(Math.sin(t / 500));
    for (i = 0; i < 12; i++) r(jx + 3 + i * 0.55, jy - 2 - i, Math.max(1, 11 - i * 0.9), 1, i % 5 === 4 ? C.O2 : '#fffaf0');
    r(jx, jy - 1, 16, 2, '#6f4526');
    r(x, y + h - 4, w, 4, P.areia);
    g.restore();
  }

  return { S: S, ITEM: ITEM, balao: balao, PISO: PISO, PAREDE: PAREDE, vista: vista, momento: momento, HORAS: HORAS, ruido: ruido };
})(ARTE);
