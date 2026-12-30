'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

/**
 * O ANÚNCIO QUE AINDA NÃO FOI SALVO NÃO SE PERDE (30/12/2026).
 *
 * O cadastro do imóvel é feito em pé, no local, pelo celular: a pessoa preenche metade, atende
 * uma ligação, toca em Conversas, e o formulário voltava vazio, sem aviso nenhum. Agora o que
 * foi digitado fica guardado neste aparelho, como o texto da caixa de resposta
 * (`conversas/texto-digitado.ts`), e volta quando a tela reabre. Salvar ou desfazer apaga.
 *
 * Nada disto vai ao banco: enquanto a pessoa não toca em Salvar, o anúncio não mudou. A chave é
 * por pessoa, porque o aparelho pode ser usado por mais de uma.
 */
const CHAVE = 'komune.anuncios.rascunho.v1';

/** Formulário esquecido há mais tempo que isto some sozinho. */
export const VALIDADE_MS = 14 * 24 * 60 * 60 * 1000;

const ESPERA_DA_GRAVACAO_MS = 400;

export interface RascunhoDoAnuncio<T> {
  readonly valores: T;
  /** De onde a pessoa partiu: a versão do anúncio, ou o que o "Novo anúncio" já sabia. */
  readonly base: string;
  readonly em: number;
}

/**
 * O que está guardado, lido com desconfiança: texto estragado, vencido ou de um formulário com
 * outros campos vira "nada guardado".
 */
export function lerRascunho<T extends object>(
  json: string | null,
  vazio: T,
  agora: number,
): RascunhoDoAnuncio<T> | null {
  if (json === null) return null;
  try {
    const lido = JSON.parse(json) as { valores?: unknown; base?: unknown; em?: unknown } | null;
    if (lido === null || typeof lido !== 'object') return null;
    const { valores, base, em } = lido;
    if (typeof base !== 'string' || typeof em !== 'number') return null;
    if (agora - em > VALIDADE_MS || em > agora + 60_000) return null;
    if (valores === null || typeof valores !== 'object' || Array.isArray(valores)) return null;
    const guardados = valores as Record<string, unknown>;
    // Só os campos que o formulário tem hoje, e do mesmo tipo de antes; o resto fica no padrão.
    const limpos = Object.fromEntries(
      Object.entries(vazio).map(([campo, padrao]) => {
        const v = guardados[campo];
        const serve =
          v !== undefined &&
          (padrao === null ||
            (v !== null &&
              typeof v === typeof padrao &&
              Array.isArray(v) === Array.isArray(padrao)));
        return [campo, serve ? v : padrao];
      }),
    ) as T;
    return { valores: limpos, base, em };
  } catch {
    return null;
  }
}

/** O que a tela diz sobre o que estava guardado. */
export type AvisoDoRascunho = 'recuperado' | 'mudou';

export function useRascunhoDoAnuncio<T extends FieldValues>({
  dono,
  id,
  base,
  vazio,
  form,
  vistos,
}: {
  dono: string;
  id: string | null;
  base: string;
  vazio: T;
  form: UseFormReturn<T>;
  /** Os valores de agora (`useWatch`): cada mudança regrava. */
  vistos: unknown;
}): {
  aviso: { tipo: AvisoDoRascunho; em: number } | null;
  usar: () => void;
  descartar: () => void;
  esquecer: () => void;
} {
  const chave = `${CHAVE}:${dono}:${id ?? 'novo'}`;
  const { reset, getValues, formState } = form;
  const mexido = formState.isDirty;
  const [achado, setAchado] = useState<{
    tipo: AvisoDoRascunho;
    rascunho: RascunhoDoAnuncio<T>;
  } | null>(null);
  const relogio = useRef(0);
  const aGravar = useRef<(() => void) | null>(null);
  const jaMexeu = useRef(false);

  const apagar = useCallback(() => {
    window.clearTimeout(relogio.current);
    aGravar.current = null;
    try {
      window.localStorage.removeItem(chave);
    } catch {
      // Sem armazenamento não há o que apagar.
    }
  }, [chave]);

  // Na abertura: a base é a mesma, o texto volta sozinho; mudou, a pessoa escolhe.
  const primeiraBase = useRef(base);
  useEffect(() => {
    let guardado: string | null = null;
    try {
      guardado = window.localStorage.getItem(chave);
    } catch {
      return;
    }
    const rascunho = lerRascunho(guardado, vazio, Date.now());
    if (!rascunho) return;
    const tipo = rascunho.base === primeiraBase.current ? 'recuperado' : 'mudou';
    if (tipo === 'recuperado') reset(rascunho.valores, { keepDefaultValues: true });
    setAchado({ tipo, rascunho });
  }, [chave, vazio, reset]);

  useEffect(() => {
    if (!mexido) {
      // Salvou ou desfez. Antes da primeira mexida não apaga: ainda está sendo lido.
      if (jaMexeu.current) apagar();
      jaMexeu.current = false;
      return;
    }
    jaMexeu.current = true;
    const gravar = () => {
      aGravar.current = null;
      try {
        window.localStorage.setItem(
          chave,
          JSON.stringify({ valores: getValues(), base, em: Date.now() }),
        );
      } catch {
        // Sem armazenamento o texto vale só enquanto a tela está aberta.
      }
    };
    aGravar.current = gravar;
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(gravar, ESPERA_DA_GRAVACAO_MS);
  }, [mexido, vistos, base, chave, getValues, apagar]);

  // Trocar de tela ou de aplicativo antes do relógio grava na hora.
  useEffect(() => {
    const agora = () => aGravar.current?.();
    const aoEsconder = () => {
      if (document.visibilityState === 'hidden') agora();
    };
    window.addEventListener('pagehide', agora);
    document.addEventListener('visibilitychange', aoEsconder);
    return () => {
      window.removeEventListener('pagehide', agora);
      document.removeEventListener('visibilitychange', aoEsconder);
      window.clearTimeout(relogio.current);
      agora();
    };
  }, []);

  const usar = useCallback(() => {
    if (!achado) return;
    reset(achado.rascunho.valores, { keepDefaultValues: true });
    setAchado(null);
  }, [achado, reset]);

  const descartar = useCallback(() => {
    if (achado?.tipo === 'recuperado') reset();
    apagar();
    setAchado(null);
  }, [achado, apagar, reset]);

  const esquecer = useCallback(() => {
    jaMexeu.current = false;
    apagar();
    setAchado(null);
  }, [apagar]);

  return {
    aviso: achado ? { tipo: achado.tipo, em: achado.rascunho.em } : null,
    usar,
    descartar,
    esquecer,
  };
}
