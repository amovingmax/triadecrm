'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { ROTULO_DA_TEMPERATURA } from '@/components/conversas/funil-regra';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import {
  chamar,
  chaveDeQuemChamar,
  CHAVE_DOS_DIAS,
  fraseDaRecusa,
  GRUPOS,
  janelaDaPessoa,
  lerQuemChamar,
  livresDoDia,
  marcarNoDia,
  motivoDeChamar,
  naoPodeNoDia,
  porChamar,
  situacaoDoConvite,
  type DiaDeVisita,
  type PessoaParaChamar,
  type TextoPronto,
} from './dias-de-visita';
import { horaTexto } from './pedidos-de-visita';
import { useTextoNaConversa } from './texto-na-conversa';

/**
 * Quem chamar para o dia de visita: os clientes que já olharam os imóveis dele, com o
 * motivo de cada um, em ordem. "Chamar" escreve o convite na caixa da conversa; "Marcar"
 * põe o cliente num horário livre, na agenda de quem atende.
 */
export function QuemChamar({
  dia,
  usuarioId,
  aoResponderPedido,
}: {
  dia: DiaDeVisita;
  usuarioId: string;
  /** Leva aos pedidos de visita; nulo para quem não decide. */
  aoResponderPedido: (() => void) | null;
}) {
  const consultas = useQueryClient();
  const [marcando, setMarcando] = useState<PessoaParaChamar | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const { levar, janela } = useTextoNaConversa(usuarioId);
  const temVaga = livresDoDia(dia) > 0;

  const consulta = useQuery({
    queryKey: chaveDeQuemChamar(dia.id),
    queryFn: () => lerQuemChamar(dia.id),
    refetchOnWindowFocus: true,
  });
  const atualizar = () => {
    void consultas.invalidateQueries({ queryKey: CHAVE_DOS_DIAS });
    void consultas.invalidateQueries({ queryKey: ['agenda'] });
    void consultas.invalidateQueries({ queryKey: ['meu-dia'] });
  };

  const convidar = async (p: PessoaParaChamar) => {
    setOcupada(p.conversaId);
    try {
      const r = await chamar(dia.id, p.conversaId);
      if (!r.ok) {
        toast.error('Não deu para chamar', { description: fraseDaRecusa(r.motivo) });
        return;
      }
      atualizar();
      levar(p.conversaId, p.cliente, r);
    } catch (e) {
      toast.error('Não deu para chamar', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setOcupada(null);
    }
  };

  const naoPode = async (p: PessoaParaChamar, desfazer: boolean) => {
    setOcupada(p.conversaId);
    try {
      const r = await naoPodeNoDia(dia.id, p.conversaId, desfazer);
      if (!r.ok) toast.error('Não deu para marcar', { description: fraseDaRecusa(r.motivo) });
      else atualizar();
    } catch (e) {
      toast.error('Não deu para marcar', {
        description: e instanceof Error ? e.message : 'Tente de novo.',
      });
    } finally {
      setOcupada(null);
    }
  };

  const pessoas = consulta.data ?? [];
  const faltam = porChamar(pessoas);
  const comPedido = pessoas.filter((p) => p.pedidoPendente).length;

  return (
    <section
      aria-labelledby="titulo-quem-chamar"
      className="min-w-0 px-5 pt-6 pb-8 max-lg:mt-2 max-lg:border-t lg:px-10 lg:pt-8 lg:pb-10"
    >
      <h2
        id="titulo-quem-chamar"
        className="font-heading text-[30px] leading-[1.15] font-semibold tracking-[-0.015em] lg:text-[38px]"
      >
        Quem chamar
      </h2>
      <p className="pt-1.5 text-base leading-normal text-muted-foreground">
        {consulta.isPending
          ? 'Procurando quem já olhou estes imóveis…'
          : pessoas.length === 0
            ? 'Ninguém para chamar agora.'
            : faltam === 0
              ? comPedido > 0
                ? 'Falta só responder a quem pediu visita.'
                : 'Os interessados já foram chamados.'
              : `${faltam} ${faltam === 1 ? 'interessado' : 'interessados'} por chamar. Você lê e envia cada convite.`}
      </p>

      {consulta.isPending ? (
        <div className="flex flex-col gap-3 pt-4" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : consulta.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 pt-3 text-sm">
          <span>{consulta.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => void consulta.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        GRUPOS.map(({ grupo, titulo, explica }) => {
          const doGrupo = pessoas.filter((p) => p.grupo === grupo);
          if (doGrupo.length === 0) return null;
          return (
            <GrupoDePessoas
              key={grupo}
              titulo={titulo}
              explica={explica}
              pessoas={doGrupo}
              recolhido={grupo === 4 && pessoas.length > doGrupo.length}
              desenhar={(p) => (
                <LinhaDaPessoa
                  key={p.conversaId}
                  pessoa={p}
                  temVaga={temVaga}
                  ocupada={ocupada === p.conversaId}
                  aoChamar={() => void convidar(p)}
                  aoMarcar={() => setMarcando(p)}
                  aoResponderPedido={aoResponderPedido}
                  aoNaoPoder={(desfazer) => void naoPode(p, desfazer)}
                />
              )}
            />
          );
        })
      )}

      {marcando === null ? null : (
        <JanelaDeMarcar
          dia={dia}
          pessoa={marcando}
          aoFechar={() => setMarcando(null)}
          aoMarcar={atualizar}
          aoConfirmar={(pronto) => {
            setMarcando(null);
            levar(marcando.conversaId, marcando.cliente, pronto);
          }}
        />
      )}
      {janela}
    </section>
  );
}

function GrupoDePessoas({
  titulo,
  explica,
  pessoas,
  recolhido,
  desenhar,
}: {
  titulo: string;
  explica: string;
  pessoas: readonly PessoaParaChamar[];
  recolhido: boolean;
  desenhar: (p: PessoaParaChamar) => React.ReactNode;
}) {
  const [aberto, setAberto] = useState(!recolhido);
  return (
    <div className="pt-8">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-heading text-[22px] leading-tight font-semibold tracking-[-0.01em]">
          {titulo}
        </h3>
        {recolhido ? (
          <Button
            size="sm"
            variant="ghost"
            className="toque max-md:h-11"
            aria-expanded={aberto}
            onClick={() => setAberto((v) => !v)}
          >
            {aberto ? 'Esconder' : `Mostrar ${pessoas.length}`}
          </Button>
        ) : null}
      </div>
      <p className="pt-0.5 pb-3 text-[15px] text-muted-foreground">{explica}</p>
      {aberto ? <ul>{pessoas.map(desenhar)}</ul> : null}
    </div>
  );
}

function LinhaDaPessoa({
  pessoa: p,
  temVaga,
  ocupada,
  aoChamar,
  aoMarcar,
  aoResponderPedido,
  aoNaoPoder,
}: {
  pessoa: PessoaParaChamar;
  temVaga: boolean;
  ocupada: boolean;
  aoChamar: () => void;
  aoMarcar: () => void;
  aoResponderPedido: (() => void) | null;
  aoNaoPoder: (desfazer: boolean) => void;
}) {
  const janela = janelaDaPessoa(p.janelaAte, new Date());
  const situacao = situacaoDoConvite(p);
  const fora = p.situacao === 'nao_pode';
  const botao = 'toque h-11 px-4 text-[15px] lg:h-10';
  return (
    <li
      className={cn(
        'flex flex-col gap-3 border-t py-4 xl:flex-row xl:items-center xl:justify-between xl:gap-8',
        fora && 'text-muted-foreground',
      )}
    >
      <div className="min-w-0 text-[15px] leading-normal">
        <Link
          href={p.caminho}
          className="rounded-sm text-base font-semibold break-words underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {p.cliente}
        </Link>
        {p.pedidoPendente || situacao !== null ? (
          <span
            className={cn(
              'block',
              // O laranja só no que espera a equipe: quem respondeu e quem pediu visita.
              p.pedidoPendente || (p.respondeu && !fora)
                ? 'font-semibold text-menta-texto'
                : 'text-muted-foreground',
            )}
          >
            {p.pedidoPendente
              ? `Pediu visita e espera ${aoResponderPedido ? 'a sua resposta' : 'a resposta de um admin'}`
              : situacao}
          </span>
        ) : null}
        <p className="line-clamp-2">{motivoDeChamar(p)}</p>
        <p className="text-sm text-muted-foreground">
          {ROTULO_DA_TEMPERATURA[p.temperatura]} · {janela.texto}
        </p>
      </div>

      {p.pedidoPendente ? (
        aoResponderPedido ? (
          <Button
            variant="outline"
            className={cn(botao, 'self-start font-semibold xl:self-center')}
            onClick={aoResponderPedido}
          >
            Responder
          </Button>
        ) : null
      ) : fora ? (
        <Button
          variant="ghost"
          className={cn(botao, 'self-start max-xl:-ml-4')}
          disabled={ocupada}
          onClick={() => aoNaoPoder(true)}
        >
          Voltar para a lista
        </Button>
      ) : (
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            variant="outline"
            className={cn(botao, 'font-semibold')}
            disabled={ocupada || !temVaga}
            onClick={aoChamar}
          >
            {ocupada ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {p.situacao === null ? 'Chamar' : 'Chamar de novo'}
          </Button>
          <Button
            variant="outline"
            className={botao}
            disabled={ocupada || !temVaga}
            onClick={aoMarcar}
          >
            Marcar
          </Button>
          <Button
            variant="ghost"
            className={cn(botao, 'px-3 text-muted-foreground')}
            disabled={ocupada}
            onClick={() => aoNaoPoder(false)}
          >
            Não pode
          </Button>
        </div>
      )}
    </li>
  );
}

/** Escolher o horário; depois de marcado, a confirmação pronta para a conversa. */
function JanelaDeMarcar({
  dia,
  pessoa,
  aoFechar,
  aoMarcar,
  aoConfirmar,
}: {
  dia: DiaDeVisita;
  pessoa: PessoaParaChamar;
  aoFechar: () => void;
  aoMarcar: () => void;
  aoConfirmar: (pronto: TextoPronto) => void;
}) {
  const [hora, setHora] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pronto, setPronto] = useState<TextoPronto | null>(null);
  const livres = dia.horarios.filter((h) => h.livres > 0);

  const marcar = async () => {
    if (hora === null) return;
    setGravando(true);
    setErro(null);
    try {
      const r = await marcarNoDia(dia.id, pessoa.conversaId, hora);
      aoMarcar();
      if (r.ok) setPronto(r);
      else {
        setErro(fraseDaRecusa(r.motivo));
        setHora(null);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Tente de novo.');
    } finally {
      setGravando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(a) => !a && !gravando && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        {pronto !== null ? (
          <>
            <DialogHeader>
              <DialogTitle>Visita de {pessoa.cliente} marcada</DialogTitle>
              <DialogDescription>
                Está na agenda de {dia.responsavel ?? 'quem atende'}. O cliente ainda não foi
                avisado.
              </DialogDescription>
            </DialogHeader>
            <p className="rounded-xl bg-muted px-3 py-2.5 text-sm">{pronto.texto}</p>
            <DialogFooter>
              <Button variant="outline" className="h-11 md:h-9" onClick={aoFechar}>
                Depois
              </Button>
              <Button className="h-11 md:h-9" onClick={() => aoConfirmar(pronto)}>
                Escrever a confirmação
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Marcar a visita de {pessoa.cliente}</DialogTitle>
              <DialogDescription>
                {`${dia.data.charAt(0).toUpperCase()}${dia.data.slice(1)}, com ${dia.responsavel ?? 'quem atende o dia'}. Nada é enviado ao cliente.`}
              </DialogDescription>
            </DialogHeader>
            {livres.length === 0 ? (
              <p className="text-sm text-muted-foreground">{fraseDaRecusa('sem_vaga')}</p>
            ) : (
              <div role="group" aria-label="Horários livres" className="flex flex-wrap gap-2">
                {livres.map((h) => (
                  <Chip key={h.hora} ativo={hora === h.hora} onClick={() => setHora(h.hora)}>
                    <span className="numerico">{horaTexto(h.hora)}</span>
                  </Chip>
                ))}
              </div>
            )}
            {erro !== null ? (
              <p role="alert" className="text-sm text-destructive-texto">
                {erro}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                variant="outline"
                className="h-11 md:h-9"
                disabled={gravando}
                onClick={aoFechar}
              >
                Voltar
              </Button>
              <Button
                className="h-11 md:h-9"
                disabled={hora === null || gravando}
                onClick={() => void marcar()}
              >
                {gravando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Marcar
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
