'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import { carregarPessoas } from '@/components/admin/dados';
import { CHAVE_DO_MERCADO, carregarMercado } from '@/components/admin/mercado-dados';
import { coletaLigada } from '@/components/admin/mercado-regras';
import { BlocoDasVantagens } from '@/components/admin/painel-mercado-vantagens';

/**
 * As vantagens para aprovar (09/12/2026, passo 5 das funções dos agentes), só na Imova.
 *
 * Decisão 10 da entrevista de 04/12: as vantagens continuam precisando da aprovação do
 * dono, com AVISO no celular quando houver nova e uma lista para aprovar rápido. O aviso
 * "Vantagem para aprovar" (`app.vantagens_avisar`) abre aqui.
 *
 * É o mesmo bloco de Ajustes → Inteligência de mercado, no modo curto: só os imóveis com
 * vantagem esperando, e as mesmas funções do banco para aprovar e reprovar
 * (`mercado_argumentos_aprovar_imovel`, `mercado_argumento_decidir`, que conferem admin
 * e gestor). O resto (as aprovadas, o que a IA recebe hoje, a coleta) continua em Ajustes.
 */
export function TelaVantagens() {
  const mercado = useQuery({
    queryKey: CHAVE_DO_MERCADO,
    queryFn: carregarMercado,
    staleTime: 30_000,
  });
  // O nome de quem aprovou sai do diretório do time, como em Ajustes.
  const pessoas = useQuery({ queryKey: ['admin', 'pessoas'], queryFn: carregarPessoas });
  const nomes = new Map((pessoas.data?.pessoas ?? []).map((p) => [p.id, p.nome]));
  const nomeDe = (id: string) => nomes.get(id) ?? null;

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Link
          href="/anuncios"
          className="toque inline-flex h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:h-8"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Anúncios
        </Link>
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Vantagens para aprovar
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            O Cientista compara cada imóvel nosso com os parecidos do mercado e propõe o que a IA
            pode contar aos clientes. Ela só usa depois que alguém da gestão aprova.
          </p>
        </div>
      </header>

      {mercado.isPending ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : mercado.isError ? (
        <p role="alert" className="text-sm text-destructive-texto">
          Não deu para carregar as vantagens. Recarregue a página.
        </p>
      ) : (
        <BlocoDasVantagens
          dados={mercado.data}
          ligada={coletaLigada(mercado.data.chave)}
          nomeDe={nomeDe}
          modo="para_aprovar"
        />
      )}

      <Link
        href="/admin?aba=mercado"
        className="toque inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground md:min-h-8"
      >
        As aprovadas, o que a IA recebe hoje e a coleta ficam em Ajustes → Inteligência de mercado
        <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
      </Link>
    </div>
  );
}
