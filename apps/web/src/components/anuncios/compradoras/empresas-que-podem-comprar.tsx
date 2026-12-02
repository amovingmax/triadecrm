'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, FileUser, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { BotaoLigar } from '@/components/ligacao/voz-botao-ligar';

import {
  type EmpresaQuePodeComprar,
  type RoteiroDaLigacao,
  carregarCompradoras,
  chaveDasCompradoras,
  criarFicha,
  fraseDaCarga,
  fraseDaLigacao,
  marcarNaoServe,
  porqueDoGrupo,
  telefoneBonito,
} from './compradoras-dados';

/**
 * "Empresas que podem comprar", na ficha dos terrenos de R$ 1 milhão ou mais (Prospecção,
 * Etapa 2, Imova, 02/12/2026): o roteiro da ligação que a IA escreveu e as 15 construtoras e
 * incorporadoras da Grande Natal com mais cara de comprar. "Criar ficha" cria a ficha de
 * Comprador; daí o "Ligar" de sempre aparece. A IA não liga para ninguém.
 */
export function EmpresasQuePodemComprar({ anuncioId }: { anuncioId: string }) {
  const consulta = useQuery({
    queryKey: chaveDasCompradoras(anuncioId),
    queryFn: () => carregarCompradoras(anuncioId),
    staleTime: 60_000,
  });
  if (consulta.isPending) return <Skeleton className="h-40 rounded-xl" />;
  // Quem não é da gestão recebe nada; terreno pequeno não é elegível: o bloco não aparece.
  if (consulta.isError || consulta.data === null || !consulta.data.elegivel) return null;
  const d = consulta.data;
  const carga = fraseDaCarga(d.cargaEm);

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`compradoras-${anuncioId}`}>
      <div className="flex flex-col gap-0.5">
        <h3
          id={`compradoras-${anuncioId}`}
          className="flex items-center gap-1.5 text-sm font-medium"
        >
          <Building2 className="size-4 text-muted-foreground" aria-hidden="true" />
          Empresas que podem comprar
        </h3>
        <p className="text-xs text-muted-foreground">
          Construtoras e incorporadoras da Grande Natal, dos dados abertos da Receita Federal
          {carga ? ` (${carga.toLowerCase()})` : ''}. Quem liga é a equipe.
        </p>
      </div>

      <Roteiro roteiro={d.roteiro} />

      {d.empresas.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {carga
            ? 'Nenhuma empresa na lista para este terreno agora.'
            : 'A lista das empresas chega na primeira carga, numa segunda ou quinta de manhã.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {d.empresas.map((e) => (
            <ItemEmpresa key={e.grupo} e={e} anuncioId={anuncioId} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Roteiro({ roteiro }: { roteiro: RoteiroDaLigacao | null }) {
  if (roteiro === null || roteiro.apresentacao === null) {
    return (
      <p className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
        {roteiro?.situacao === 'erro'
          ? 'A Prospecção não conseguiu escrever o roteiro da ligação. Ela tenta de novo na próxima rodada.'
          : 'A Prospecção está escrevendo o roteiro da ligação.'}
      </p>
    );
  }
  return (
    <details className="group rounded-xl bg-muted/60 p-3 text-sm">
      <summary className="toque flex min-h-11 cursor-pointer items-center font-medium md:min-h-8">
        Roteiro da ligação
      </summary>
      <div className="mt-2 flex flex-col gap-2.5">
        <p>{roteiro.apresentacao}</p>
        {roteiro.oQueContar ? <Bloco rotulo="O que contar" texto={roteiro.oQueContar} /> : null}
        {roteiro.perguntas ? <Bloco rotulo="O que perguntar" texto={roteiro.perguntas} /> : null}
        {roteiro.seDisserNao ? (
          <p className="text-muted-foreground">
            <span className="font-semibold text-foreground">Se disser que não:</span>{' '}
            {roteiro.seDisserNao}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function Bloco({ rotulo, texto }: { rotulo: string; texto: string }) {
  const linhas = texto
    .split('\n')
    .map((l) => l.replace(/^[-•\s]+/, '').trim())
    .filter((l) => l !== '');
  return (
    <div>
      <p className="font-semibold">{rotulo}</p>
      <ul className="ml-4 list-disc text-muted-foreground">
        {linhas.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

function ItemEmpresa({ e, anuncioId }: { e: EmpresaQuePodeComprar; anuncioId: string }) {
  const clientes = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const ligacao = fraseDaLigacao(e.ultimaLigacao);

  async function ficha() {
    setEnviando(true);
    const r = await criarFicha(anuncioId, e.grupo);
    setEnviando(false);
    if (!r.ok) toast.error(r.frase);
    else
      toast.success('Ficha criada', { description: 'Agora dá para ligar por aqui ou pela ficha.' });
    void clientes.invalidateQueries({ queryKey: chaveDasCompradoras(anuncioId) });
  }

  async function naoServe() {
    setEnviando(true);
    const frase = await marcarNaoServe(anuncioId, e.grupo);
    setEnviando(false);
    if (frase) toast.error(frase);
    else toast.success('Tirada da lista', { description: 'Não volta para este terreno.' });
    void clientes.invalidateQueries({ queryKey: chaveDasCompradoras(anuncioId) });
  }

  return (
    <li className="flex flex-col gap-1.5 rounded-xl border border-hairline p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="font-medium">{e.nome}</span>
        {e.telefone ? (
          <span className="numerico text-xs text-muted-foreground">
            {telefoneBonito(e.telefone)}
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{porqueDoGrupo(e)}</p>
      {ligacao ? (
        <p
          className={
            e.ultimaLigacao?.acerto
              ? 'inline-flex items-center gap-1 text-xs font-medium'
              : 'text-xs text-muted-foreground'
          }
        >
          {e.ultimaLigacao?.acerto ? <Check className="size-3.5" aria-hidden="true" /> : null}
          {ligacao}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {e.organizationId ? (
          <>
            <BotaoLigar organizationId={e.organizationId} temTelefone className="md:h-8" />
            <Button asChild size="sm" variant="ghost" className="toque h-11 md:h-8">
              <Link href={`/parceiros/${e.organizationId}`}>
                <FileUser aria-hidden="true" />
                Abrir a ficha
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="toque h-11 md:h-8"
              disabled={enviando}
              onClick={() => void ficha()}
            >
              <FileUser aria-hidden="true" />
              {enviando ? 'Criando...' : 'Criar ficha'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="toque h-11 md:h-8"
              disabled={enviando}
              onClick={() => void naoServe()}
            >
              <X aria-hidden="true" />
              Não serve
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
