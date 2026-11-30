'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { FolhaMover, type AlvoDeMovimento } from '@/components/funis/acoes/folha-mover';
import { carregarParaMover } from '@/components/funis/mudar-etapa-dados';
import type { EtapaQuadro } from '@/components/funis/tipos';

import {
  chaveDaSugestao,
  confirmarSugestao,
  recusarSugestao,
  useSugestaoDeEtapa,
} from './funil-dados';
import { avisoDaRecusa, motivoDaMudanca, type SugestaoDeEtapa } from './funil-regra';

/** O que a sugestão precisa saber da ficha aberta. */
export type FichaDaSugestao = {
  organizacaoId: string;
  nome: string;
  podeEscrever: boolean;
  /** Depois de mudar a etapa: a tela recarrega o que mostra. */
  aoMudar: () => void;
};

/**
 * A etapa que o Funil sugere, com o motivo (Imova, 30/11/2026). O Funil não muda
 * etapa: só muda se alguém da equipe confirmar aqui (ou pelos caminhos de sempre).
 *
 * "Mudar etapa" pergunta ao banco, que confere tudo de novo. O que pede um dado (o
 * motivo da perda, a data da visita que só foi combinada na conversa) abre a folha
 * de mover do Funis, com a etapa e o motivo já preenchidos.
 */
export function EtapaSugerida({
  conversaId,
  ficha,
}: {
  conversaId: string;
  ficha: FichaDaSugestao;
}) {
  const sugestao = useSugestaoDeEtapa(conversaId);
  const clientes = useQueryClient();
  const [enviando, setEnviando] = useState<'mudar' | 'recusar' | null>(null);
  const [alvo, setAlvo] = useState<AlvoDeMovimento | null>(null);
  const [etapas, setEtapas] = useState<EtapaQuadro[]>([]);

  const recarregar = () =>
    void clientes.invalidateQueries({ queryKey: chaveDaSugestao(conversaId) });
  /** Some na hora: quem confirma que acabou é o banco, na próxima leitura. */
  const tirarDaTela = () => {
    clientes.setQueryData(chaveDaSugestao(conversaId), null);
    recarregar();
  };

  async function abrirFolha(s: SugestaoDeEtapa) {
    const r = await carregarParaMover(ficha.organizacaoId, ficha.nome);
    if (!r.ok) {
      toast.error('Não deu para abrir as etapas. Tente de novo.');
      return;
    }
    if (r.cartao.deal_id !== s.negocioId || r.etapaAtualId !== s.deId) {
      toast.error('A etapa deste cliente já mudou.');
      recarregar();
      return;
    }
    setEtapas(r.etapas);
    setAlvo({
      cartao: r.cartao,
      etapaAtualId: s.deId,
      etapaDestinoId: s.paraId,
      motivo: motivoDaMudanca(s),
    });
  }

  async function mudar(s: SugestaoDeEtapa) {
    setEnviando('mudar');
    try {
      const r = await confirmarSugestao(s.id);
      if (r.ok) {
        toast.success(`Etapa mudada para ${s.para}.`, { description: ficha.nome });
        tirarDaTela();
        ficha.aoMudar();
        return;
      }
      const aviso = avisoDaRecusa(r.motivo);
      if (aviso === null) {
        await abrirFolha(s);
        return;
      }
      toast.error(aviso);
      recarregar();
    } catch {
      toast.error('Não deu para salvar. Tente de novo.');
    } finally {
      setEnviando(null);
    }
  }

  async function recusar(s: SugestaoDeEtapa) {
    setEnviando('recusar');
    try {
      const r = await recusarSugestao(s.id);
      if (r.ok) {
        toast.success('Certo, a etapa continua a mesma.');
        tirarDaTela();
        return;
      }
      toast.error(avisoDaRecusa(r.motivo) ?? 'Não deu para salvar. Tente de novo.');
      recarregar();
    } catch {
      toast.error('Não deu para salvar. Tente de novo.');
    } finally {
      setEnviando(null);
    }
  }

  return (
    <>
      {sugestao ? (
        <BlocoDaSugestao
          sugestao={sugestao}
          podeEscrever={ficha.podeEscrever}
          enviando={enviando}
          aoMudar={() => void mudar(sugestao)}
          aoRecusar={() => void recusar(sugestao)}
        />
      ) : null}
      {/* Fora do bloco: a sugestão some da tela com a folha ainda aberta. */}
      <FolhaMover
        alvo={alvo}
        etapas={etapas}
        aoFechar={() => setAlvo(null)}
        aoMover={() => {
          tirarDaTela();
          ficha.aoMudar();
        }}
        aoDesencontro={() => {
          setAlvo(null);
          recarregar();
          ficha.aoMudar();
        }}
      />
    </>
  );
}

/** Só o desenho, para caber em teste. */
export function BlocoDaSugestao({
  sugestao,
  podeEscrever,
  enviando,
  aoMudar,
  aoRecusar,
}: {
  sugestao: SugestaoDeEtapa;
  podeEscrever: boolean;
  enviando: 'mudar' | 'recusar' | null;
  aoMudar: () => void;
  aoRecusar: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Etapa sugerida pelo Funil"
      className="flex flex-col gap-2 border-t border-hairline px-3 py-2.5 text-xs"
    >
      <div className="flex flex-col gap-1">
        <p className="text-[11px] text-muted-foreground">Etapa sugerida</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug">
          <span className="text-muted-foreground">{sugestao.de}</span>
          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">para</span>
          <span className="font-semibold">{sugestao.para}</span>
        </p>
        <p className="leading-relaxed text-muted-foreground">{sugestao.texto}</p>
      </div>
      {podeEscrever ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={aoMudar}
            disabled={enviando !== null}
            className="toque h-8 px-3 text-xs"
          >
            {enviando === 'mudar' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Mudar etapa
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={aoRecusar}
            disabled={enviando !== null}
            className="toque h-8 px-3 text-xs text-muted-foreground"
          >
            {enviando === 'recusar' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Agora não
          </Button>
        </div>
      ) : null}
    </div>
  );
}
