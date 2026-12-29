'use client';

import { useEffect, useState } from 'react';

import { EMPRESA } from '@/lib/empresa';

import { useAvisosRecebidos } from '../avisos-recebidos';
import { useFalhasDoCalendly } from '../falhas-do-calendly';
import { useEmVoltaDeHoje, usePedidosAguardando, usePedidosDeVisita } from './dados';
import type { ComumDoFoco } from './moldura';
import { filaDe, fraseDaFila } from './regra';

/** O relógio da tela, de minuto em minuto: a visita das 14h30 vira "falta dizer como foi". */
export function useAgora(inicialIso: string): number {
  const [agora, setAgora] = useState(() => Date.parse(inicialIso));
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return agora;
}

/** O que espera alguém, igual nas quatro abas: a lista abre na aba Dia. */
export function usePendencias(comum: ComumDoFoco, agora: number) {
  const { usuarioId, pessoa, soLeitura, ehAdmin } = comum;
  const daPropriaPessoa = pessoa === usuarioId;
  const emVolta = useEmVoltaDeHoje({
    pessoaId: pessoa,
    comAEquipe: comum.comAEquipe,
    hoje: comum.hoje,
    contexto: comum.contexto,
    ligado: !soLeitura,
  });
  // O pedido é de quem decide, e não da agenda aberta: aparece em qualquer uma.
  const pedidos = usePedidosDeVisita(ehAdmin).data ?? [];
  const esperando = usePedidosAguardando(ehAdmin).data ?? [];
  const avisos = useAvisosRecebidos(usuarioId, daPropriaPessoa).data ?? [];
  const falhas = useFalhasDoCalendly(usuarioId, EMPRESA.modulos.calendly).data ?? [];

  // A semana aberta entra junto: ela pode estar fora da faixa em volta de hoje.
  const fila = soLeitura ? [] : filaDe([...(emVolta.data ?? []), ...comum.itens], agora);
  return {
    fila,
    pedidos,
    esperando,
    frase: fraseDaFila(
      fila.length + (daPropriaPessoa ? avisos.length : 0) + falhas.length,
      pedidos.length,
      esperando.length,
    ),
  };
}
