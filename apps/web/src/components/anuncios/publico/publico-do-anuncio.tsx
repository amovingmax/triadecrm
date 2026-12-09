'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, MessageCircle, Users, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

import {
  type QuemCombina,
  carregarLoteDoAnuncio,
  carregarPublico,
  chaveDoLoteDoAnuncio,
  chaveDoPublico,
  fraseDaSituacao,
  fraseDoContato,
  fraseDosCodigos,
  linkDaConversa,
  marcarNaoCombina,
  rotuloDaFinalidade,
  rotuloDoPagamento,
} from './publico-dados';

/**
 * O público do anúncio, na ficha (Prospecção, Imova, 02/12/2026): quem compra, por quê, o que
 * pergunta e onde achar, escrito pela IA quando o Diretor passa (20261203150000); e "Quem na base combina" — clientes
 * que falaram de outro imóvel e cuja busca bate com este. Em rascunho, a lista diz "se
 * publicar, já tem quem queira". Ninguém é chamado daqui: "Abrir a conversa" leva à conversa.
 */
export function PublicoDoAnuncio({
  anuncioId,
  rascunho,
}: {
  anuncioId: string;
  rascunho: boolean;
}) {
  const consulta = useQuery({
    queryKey: chaveDoPublico(anuncioId),
    queryFn: () => carregarPublico(anuncioId),
    staleTime: 60_000,
  });
  // O lote que a Prospecção deixou pronto na aba Lotes (09/12/2026).
  const lote = useQuery({
    queryKey: chaveDoLoteDoAnuncio(anuncioId),
    queryFn: () => carregarLoteDoAnuncio(anuncioId),
    staleTime: 60_000,
    enabled: !rascunho,
  });

  if (consulta.isPending) return <Skeleton className="h-40 rounded-xl" />;
  // Quem não é da gestão recebe nada do banco: o bloco não aparece.
  if (consulta.isError || consulta.data === null) return null;
  const p = consulta.data;

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`publico-${anuncioId}`}>
      <div className="flex flex-col gap-0.5">
        <h3 id={`publico-${anuncioId}`} className="flex items-center gap-1.5 text-sm font-medium">
          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
          Público
        </h3>
        <p className="text-xs text-muted-foreground">{fraseDaSituacao(p)}</p>
      </div>

      {p.quemCompra ? (
        <div className="flex flex-col gap-2.5 rounded-xl bg-muted/60 p-3 text-sm">
          <p className="font-medium">{p.quemCompra}</p>
          {p.finalidades.length > 0 || p.pagamentos.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Para que e como paga">
              {p.finalidades.map((f) => (
                <li key={`f-${f}`} className="rounded-full bg-card px-2 py-0.5 text-xs font-medium">
                  {rotuloDaFinalidade(f)}
                </li>
              ))}
              {p.pagamentos.map((x) => (
                <li
                  key={`p-${x}`}
                  className="rounded-full border border-hairline px-2 py-0.5 text-xs text-muted-foreground"
                >
                  {rotuloDoPagamento(x)}
                </li>
              ))}
            </ul>
          ) : null}
          {p.porQue ? <Linha rotulo="Por quê">{p.porQue}</Linha> : null}
          {p.perguntas ? <Linha rotulo="O que costuma perguntar">{p.perguntas}</Linha> : null}
          {p.ondeAchar ? <Linha rotulo="Onde achar">{p.ondeAchar}</Linha> : null}
        </div>
      ) : null}

      {p.quemCompra ? (
        <div className="flex flex-col gap-2">
          <h4 className="text-xs font-semibold">
            {rascunho ? 'Se publicar, já tem quem queira' : 'Quem na base combina'}
            {p.combina.length > 0 ? (
              <span className="numerico font-normal text-muted-foreground">
                {' '}
                · {p.combina.length}
              </span>
            ) : null}
          </h4>
          {p.combina.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Ninguém da base combina com este anúncio agora.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Clientes que falaram de outro imóvel e procuram algo assim. Ninguém é chamado
                sozinho: quem decide e escreve é a equipe.
              </p>
              <ul className="flex flex-col gap-2">
                {p.combina.map((q) => (
                  <ItemQuemCombina key={q.id} q={q} anuncioId={anuncioId} />
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {/* O lote nasce com a primeira indicação, mesmo antes de o público ficar pronto. */}
      {lote.data ? (
        <Button asChild size="sm" variant="outline" className="toque h-11 self-start md:h-9">
          <Link href={`/ligar?lote=${lote.data}`}>
            <Layers aria-hidden="true" />
            Ver o lote pronto na aba Lotes
          </Link>
        </Button>
      ) : null}
    </section>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground">
      <span className="font-semibold text-foreground">{rotulo}:</span> {children}
    </p>
  );
}

function ItemQuemCombina({ q, anuncioId }: { q: QuemCombina; anuncioId: string }) {
  const clientes = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const contato = fraseDoContato(q);
  const codigos = fraseDosCodigos(q.codigos);

  async function tirar() {
    setEnviando(true);
    const r = await marcarNaoCombina(q.id);
    setEnviando(false);
    if (!r.ok) {
      toast.error(r.frase ?? 'Não deu certo. Tente de novo.');
    } else {
      toast.success('Tirado da lista', { description: 'Ele não volta para este anúncio.' });
    }
    void clientes.invalidateQueries({ queryKey: chaveDoPublico(anuncioId) });
  }

  return (
    <li className="flex flex-col gap-1.5 rounded-xl border border-hairline p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-medium">{q.nome}</span>
        {q.temperatura ? (
          <span className="text-xs text-muted-foreground">Funil: {q.temperatura}</span>
        ) : null}
        {codigos ? <span className="text-xs text-muted-foreground">{codigos}</span> : null}
      </div>
      <p>{q.porque}</p>
      {contato ? (
        <p className={q.respondeuEm ? 'text-xs font-medium' : 'text-xs text-muted-foreground'}>
          {contato}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Button asChild size="sm" variant="outline" className="toque h-11 md:h-8">
          <Link href={linkDaConversa(q.conversaId)}>
            <MessageCircle aria-hidden="true" />
            Abrir a conversa
          </Link>
        </Button>
        {!contato ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="toque h-11 md:h-8"
            disabled={enviando}
            onClick={() => void tirar()}
          >
            <X aria-hidden="true" />
            {enviando ? 'Tirando...' : 'Não combina'}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
