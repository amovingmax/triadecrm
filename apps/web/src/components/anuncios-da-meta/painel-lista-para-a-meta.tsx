'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { mensagemDoErro } from '@/components/relatorios/dados';
import { baixarListaParaAMeta, carregarPreviaDaListaParaAMeta } from '@/components/relatorios/dados-vende';
import { contar } from '@/components/relatorios/formatos-vende';

import {
  avisoDoTamanho,
  csvParaAMeta,
  nomeDoArquivoParaAMeta,
  type QuaisParaAMeta,
} from './lista-para-a-meta';

/**
 * "Lista para a Meta" (17/12/2026): baixa os melhores leads, ou todos os clientes, no
 * formato da lista de clientes do Gerenciador de Anúncios. Com ela a Meta mostra o
 * anúncio para essas pessoas e cria o público semelhante (gente com o mesmo perfil).
 * Nada sai do CRM sozinho: quem sobe o arquivo é a pessoa.
 */
export function PainelListaParaAMeta({ aoFechar }: { aoFechar: () => void }) {
  const [quais, setQuais] = useState<QuaisParaAMeta>('melhores');
  const previa = useQuery({ queryKey: ['anuncios-da-meta', 'lista-para-a-meta'], queryFn: carregarPreviaDaListaParaAMeta });
  const n = previa.data?.[quais] ?? 0;
  const aviso = previa.data ? avisoDoTamanho(n) : null;

  const baixar = useMutation({
    mutationFn: () => baixarListaParaAMeta(quais),
    onSuccess: (r) => {
      const arquivo = new Blob([csvParaAMeta(r.pessoas)], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(arquivo);
      link.download = nomeDoArquivoParaAMeta(quais);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      toast.success(`${contar(r.pessoas.length, 'pessoa', 'pessoas')} no arquivo. Agora é subir no Gerenciador de Anúncios.`);
    },
    onError: (erro) => toast.error(mensagemDoErro(erro)),
  });

  const opcoes: { valor: QuaisParaAMeta; titulo: string; texto: string }[] = [
    {
      valor: 'melhores',
      titulo: 'Os melhores',
      texto: 'Quentes, e quem está de Visita marcada a Negócio fechado.',
    },
    {
      valor: 'todos',
      titulo: 'Todos os clientes',
      texto: 'Todo cliente do Funil e quem chamou por um anúncio da Imova.',
    },
  ];

  return (
    <section
      aria-labelledby="lista-para-a-meta-titulo"
      className="flex flex-col gap-4 rounded-[18px] border border-border bg-card px-4 py-5 md:px-[22px]"
    >
      <div className="flex flex-col gap-1">
        <h2 id="lista-para-a-meta-titulo" className="font-heading text-[21px] leading-[1.2] font-bold">
          Lista para a Meta
        </h2>
        <p className="max-w-[75ch] text-[15px] leading-relaxed text-muted-foreground">
          Baixe os leads num arquivo e suba no Gerenciador de Anúncios. A Meta passa a mostrar o anúncio para essas
          pessoas e, a partir delas, cria um público semelhante: gente nova com o mesmo perfil.
        </p>
      </div>

      <fieldset className="grid gap-2.5 sm:grid-cols-2">
        <legend className="sr-only">Quem vai na lista</legend>
        {opcoes.map((o) => {
          const escolhida = quais === o.valor;
          const quantos = previa.data?.[o.valor];
          return (
            <label
              key={o.valor}
              className={cn(
                'flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                escolhida ? 'border-primary bg-primary/5' : 'border-border',
              )}
            >
              <input
                type="radio"
                name="lista-para-a-meta"
                value={o.valor}
                checked={escolhida}
                onChange={() => setQuais(o.valor)}
                className="mt-1 size-4 accent-[var(--primary)]"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold">
                  {o.titulo}
                  {quantos !== undefined ? (
                    <span className="numerico font-normal text-muted-foreground"> · {contar(quantos, 'pessoa', 'pessoas')}</span>
                  ) : null}
                </span>
                <span className="text-sm text-muted-foreground">{o.texto}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      {previa.isError ? (
        <p className="text-[15px] text-destructive">{mensagemDoErro(previa.error)}</p>
      ) : aviso ? (
        <p className="rounded-xl bg-[var(--komune-100)] px-3.5 py-3 text-[15px] text-[var(--komune-700)]">{aviso}</p>
      ) : null}

      <div className="flex flex-wrap gap-2.5">
        <Button
          className="h-11 px-[18px] text-[15px] font-semibold"
          disabled={!previa.data || n === 0 || baixar.isPending}
          onClick={() => baixar.mutate()}
        >
          <Download aria-hidden="true" className="size-4" />
          {baixar.isPending ? 'Preparando…' : `Baixar o arquivo (${n})`}
        </Button>
        <Button variant="outline" className="h-11 px-[18px] text-[15px] font-semibold" onClick={aoFechar}>
          Fechar
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-[15px] font-bold">Na Meta</h3>
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-[15px] leading-relaxed text-muted-foreground">
          <li>
            No Gerenciador de Anúncios: <b className="text-foreground">Públicos → Criar público → Público personalizado → Lista de clientes</b>.
            Suba o arquivo; as colunas (telefone, nome, sobrenome, país) já vêm com o nome que a Meta reconhece.
          </li>
          <li>
            Depois: <b className="text-foreground">Criar público → Público semelhante</b>, com esta lista de origem, local Brasil e
            tamanho 1% (os mais parecidos).
          </li>
          <li>No conjunto de anúncios, em Público, escolha o público semelhante.</li>
        </ol>
        <p className="text-[13px] text-muted-foreground">
          Quem pediu para não ser contatado, ficha excluída e conversa bloqueada não entram. Cada arquivo baixado fica
          registrado em nome de quem baixou.
        </p>
      </div>
    </section>
  );
}
