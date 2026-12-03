'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { type Agente, type Painel } from './agentes-dados';
import {
  DA_ABA,
  ENDERECO_DO_ESCRITORIO,
  dadosDoEscritorio,
  lerDoEscritorio,
} from './escritorio-dados';

/**
 * O escritório animado em cima dos cartões (Etapa 2). Mora num quadro (`iframe`) da mesma
 * origem: o desenho em pixel art fica isolado da tela do CRM e some inteiro quando a aba fecha.
 * A aba manda o estado a cada leitura do painel (ou seja, logo depois de cada tarefa começar ou
 * terminar, pelo eco do diário, e a cada minuto); o escritório devolve o clique no boneco.
 */
export function Escritorio({
  painel,
  endereco = ENDERECO_DO_ESCRITORIO,
  aoEscolher,
}: {
  painel: Painel;
  endereco?: string;
  aoEscolher: (agente: Agente) => void;
}) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(480);
  const ultimo = useRef(painel);
  const escolher = useRef(aoEscolher);
  useEffect(() => {
    ultimo.current = painel;
    escolher.current = aoEscolher;
  });

  const mandar = useCallback((p: Painel) => {
    const alvo = quadro.current?.contentWindow;
    if (!alvo) return;
    alvo.postMessage(
      { fonte: DA_ABA, tipo: 'painel', dados: dadosDoEscritorio(p) },
      window.location.origin,
    );
  }, []);

  useEffect(() => {
    function ouvir(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== quadro.current?.contentWindow) return;
      const m = lerDoEscritorio(e.data);
      if (!m) return;
      if (m.tipo === 'pronto') mandar(ultimo.current);
      else if (m.tipo === 'altura') setAltura(m.px);
      else escolher.current(m.agente);
    }
    window.addEventListener('message', ouvir);
    return () => window.removeEventListener('message', ouvir);
  }, [mandar]);

  useEffect(() => {
    mandar(painel);
  }, [painel, mandar]);

  return (
    <iframe
      ref={quadro}
      src={endereco}
      title="Escritório dos agentes, animado: quem trabalha fica na mesa, quem está parado vai para a copa e quem está com problema fica com um sinal vermelho"
      onLoad={() => mandar(ultimo.current)}
      className="sombra-base block w-full overflow-hidden rounded-xl border-0 bg-[#0f2624]"
      style={{ height: altura }}
    />
  );
}
