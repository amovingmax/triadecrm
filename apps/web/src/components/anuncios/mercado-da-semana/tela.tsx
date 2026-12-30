'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CircleAlert, ExternalLink, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TextoQueRecolhe } from '@/components/ui/texto-que-recolhe';

import {
  CHAVE_DO_MERCADO_DA_SEMANA,
  type ItemDaAmostra,
  jaAbriu,
  marcarAberto,
  type Resposta,
  RESPOSTAS_DE_OUTRO,
  RESPOSTAS_DO_ANUNCIO,
  RESPOSTAS_QUE_SUSPENDEM,
  carregarAmostra,
  falta,
  fraseDaSituacao,
  fraseDepoisDeResponder,
  lerNumero,
  numerosDoItem,
  reais,
  responder,
  rotuloDaResposta,
  tituloDoItem,
} from './dados';

/**
 * Conferir o mercado da semana (Imova, 10/12/2026, opção 1 escolhida pelo dono).
 *
 * Toda segunda o sistema sorteia anúncios do mercado para a equipe conferir se o CRM
 * guardou o preço, a área e o lugar certos (`mercado_conferencias`). Sem nenhuma
 * conferência em duas semanas, as vantagens aprovadas voltam para aprovação a cada coleta
 * (`app.mercado_amostra_em_dia`). Até aqui não havia tela: 60 itens sorteados, nenhum
 * conferido. Os que sustentam vantagens (estrato B) vêm primeiro.
 *
 * Consertos da revisão (10/12): cada resposta pede confirmação (não muda depois), o
 * valor é lido como a pessoa fala ("850 mil") e mostrado antes de enviar, a tela conta
 * quando a resposta tirou vantagens da IA, o prazo segue a próxima coleta e o SDR (que
 * não entra em Vantagens) volta para Anúncios.
 */
export function TelaMercadoDaSemana({ podeVerVantagens }: { podeVerVantagens: boolean }) {
  const consulta = useQuery({
    queryKey: CHAVE_DO_MERCADO_DA_SEMANA,
    queryFn: carregarAmostra,
    staleTime: 30_000,
  });
  const a = consulta.data;
  const pendentes = a?.itens.filter((i) => !i.resposta) ?? [];
  const feitos = a?.itens.filter((i) => i.resposta) ?? [];

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Link
          href={podeVerVantagens ? '/anuncios/vantagens' : '/anuncios'}
          className="toque inline-flex h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:h-8"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {podeVerVantagens ? 'Vantagens dos anúncios' : 'Anúncios'}
        </Link>
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Conferir o mercado da semana
          </h1>
          <TextoQueRecolhe>
            As vantagens que a IA conta aos clientes vêm de anúncios de outros sites. Para ter
            certeza de que o CRM leu certo, abra um anúncio, compare com o que está aqui e diga se
            confere. Basta 1 por semana.
          </TextoQueRecolhe>
        </div>
      </header>

      {consulta.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : consulta.isError ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Não deu para carregar a amostra: {consulta.error.message}
        </p>
      ) : !a ? (
        <p className="rounded-xl border border-border p-4 text-sm">
          Só admin, gestor e SDR conferem o mercado.
        </p>
      ) : (
        <>
          <p
            className={cn(
              'flex gap-2 rounded-2xl px-4 py-3 text-sm',
              !falta(a) || a.itens.length === 0 ? 'bg-muted/60' : 'border-2 border-menta bg-card',
            )}
          >
            {!falta(a) ? (
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <span>{fraseDaSituacao(a)}</span>
          </p>

          {a.itens.length === 0 ? null : (
            <section aria-labelledby="pendentes" className="flex flex-col gap-3">
              <h2 id="pendentes" className="text-sm font-semibold">
                Para conferir{' '}
                <span className="numerico font-normal text-muted-foreground">
                  · {pendentes.length}
                </span>
              </h2>
              {pendentes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tudo conferido nesta semana.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {pendentes.map((i) => (
                    <CartaoDoItem key={i.id} i={i} />
                  ))}
                </ul>
              )}
            </section>
          )}

          {feitos.length > 0 ? (
            <section aria-labelledby="feitos" className="flex flex-col gap-2">
              <h2 id="feitos" className="text-sm font-semibold">
                Já conferidos{' '}
                <span className="numerico font-normal text-muted-foreground">
                  · {feitos.length}
                </span>
              </h2>
              <ul className="flex flex-col gap-2">
                {feitos.map((i) => (
                  <li
                    key={i.id}
                    className="grid grid-cols-[minmax(0,1fr)] gap-1 rounded-xl border border-border bg-card p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="font-medium">{tituloDoItem(i)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {i.fonte}
                        {i.conferido_por ? ` · por ${i.conferido_por}` : ''}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                        i.resposta === 'confere' ||
                          i.resposta === 'saiu_do_ar' ||
                          i.resposta === 'nao_consegui'
                          ? 'bg-muted'
                          : 'bg-destructive/10 text-destructive-texto',
                      )}
                    >
                      {i.resposta === 'nao_consegui'
                        ? 'Não consegui abrir (não conta)'
                        : i.resposta
                          ? rotuloDaResposta(i.resposta)
                          : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

const semAvisos = () => () => {};

type Escolha = { resposta: Resposta; rotulo: string; pede?: 'preco' | 'area' | 'codigo' };

function CartaoDoItem({ i }: { i: ItemDaAmostra }) {
  const qc = useQueryClient();
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [valor, setValor] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Abriu nesta visita, ou já tinha aberto antes nesta aba (voltou da outra aba, recarregou).
  const [abriuAgora, setAbriuAgora] = useState(false);
  const abriuAntes = useSyncExternalStore(
    semAvisos,
    () => jaAbriu(i.id),
    () => false,
  );
  const abriu = abriuAgora || abriuAntes;
  function abrir() {
    marcarAberto(i.id);
    setAbriuAgora(true);
  }
  const numeros = numerosDoItem(i);
  const opcoes: readonly Escolha[] =
    i.tipo === 'anuncio' ? RESPOSTAS_DO_ANUNCIO : RESPOSTAS_DE_OUTRO;

  // O que vai junto com a resposta, e como a tela entendeu o que foi digitado.
  const lido = escolha?.pede === 'preco' || escolha?.pede === 'area' ? lerNumero(valor) : null;
  const codigo = escolha?.pede === 'codigo' ? valor.trim().toUpperCase() : '';
  const entendido =
    escolha?.pede === 'preco' && lido
      ? reais(lido)
      : escolha?.pede === 'area' && lido
        ? `${lido.toLocaleString('pt-BR')} m²`
        : null;
  const pronto = !escolha?.pede || (escolha.pede === 'codigo' ? codigo !== '' : lido !== null);
  const derrubaVantagem =
    i.estrato === 'B' && escolha && RESPOSTAS_QUE_SUSPENDEM.has(escolha.resposta);

  function trocar() {
    setEscolha(null);
    setValor('');
  }

  async function confirmar() {
    if (!escolha || !pronto || enviando) return;
    const extra =
      escolha.pede === 'codigo'
        ? { codigo }
        : escolha.pede && lido !== null
          ? { [escolha.pede]: lido }
          : undefined;
    setEnviando(true);
    const r = await responder(i.id, escolha.resposta, extra);
    setEnviando(false);
    if (!r.ok) {
      toast.error(r.frase);
      if (/já conferiu|não está mais/.test(r.frase))
        void qc.invalidateQueries({ queryKey: CHAVE_DO_MERCADO_DA_SEMANA });
      return;
    }
    const frase = fraseDepoisDeResponder(escolha.resposta, r.vantagensSuspensas);
    if (r.vantagensSuspensas > 0) toast.warning(frase, { duration: 12_000 });
    else toast.success(frase);
    trocar();
    void qc.invalidateQueries({ queryKey: CHAVE_DO_MERCADO_DA_SEMANA });
    void qc.invalidateQueries({ queryKey: ['meu-dia'] });
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          {i.estrato === 'B' ? (
            <span className="mb-1 inline-flex rounded-full bg-menta-fundo px-2 py-0.5 text-xs font-medium text-menta-texto">
              Usado nas vantagens
            </span>
          ) : null}
          <p className="font-semibold">{tituloDoItem(i)}</p>
          <p className="text-xs text-muted-foreground">{i.fonte}</p>
        </div>
        <Button asChild size="sm" variant="outline" className="toque h-11 md:h-8">
          <a
            href={i.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={abrir}
            onAuxClick={abrir}
            aria-label={`${i.tipo === 'anuncio' ? 'Abrir o anúncio' : 'Abrir a página'} ${tituloDoItem(i)} (abre em outra aba)`}
          >
            <ExternalLink aria-hidden="true" />
            {i.tipo === 'anuncio' ? 'Abrir o anúncio' : 'Abrir a página'}
          </a>
        </Button>
      </div>

      {numeros.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-xl bg-muted/60 px-3 py-2">
          <span className="text-xs text-muted-foreground">O que o CRM guardou:</span>
          <dl className="flex flex-wrap gap-x-6 gap-y-1">
            {numeros.map((n) => (
              <div key={n.rotulo} className="flex gap-1.5">
                <dt className="text-muted-foreground">{n.rotulo}</dt>
                <dd className="numerico font-semibold">{n.valor}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {escolha ? (
        // Confirmar antes de gravar: a resposta não muda depois. "Enter" (ou "Ir" no
        // teclado do celular) também confirma.
        <form
          className="flex flex-col gap-2 rounded-xl border border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmar();
          }}
        >
          <p className="font-medium">
            Sua resposta: <span className="font-semibold">{escolha.rotulo}</span>
          </p>
          {escolha.pede ? (
            <div className="flex flex-col gap-1">
              <label className="text-sm" htmlFor={`valor-${i.id}`}>
                {escolha.pede === 'preco'
                  ? 'Qual preço aparece no anúncio? (por exemplo, 850 mil)'
                  : escolha.pede === 'area'
                    ? 'Qual área aparece no anúncio, em m²?'
                    : 'Qual o código do nosso imóvel? (por exemplo, TE0007)'}
              </label>
              <Input
                id={`valor-${i.id}`}
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                inputMode={escolha.pede === 'codigo' ? 'text' : 'decimal'}
                enterKeyHint="send"
                className="h-11 w-full max-w-60 md:h-9"
                autoFocus
              />
              {escolha.pede !== 'codigo' && valor.trim() !== '' ? (
                <span className="text-xs text-muted-foreground" aria-live="polite">
                  {entendido ? (
                    <>
                      Entendi: <b className="numerico text-foreground">{entendido}</b>
                    </>
                  ) : (
                    'Não entendi o número. Digite só o valor, por exemplo 850 mil ou 850.000.'
                  )}
                </span>
              ) : null}
            </div>
          ) : null}
          {derrubaVantagem ? (
            <p className="flex gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive-texto">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Este anúncio é usado nas vantagens: com essa resposta, as vantagens que dependem dele
              saem da IA e voltam para aprovação.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">Depois de confirmar, não dá para mudar.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="lg"
              className="toque h-11 md:h-9"
              disabled={enviando || !pronto}
            >
              <Check aria-hidden="true" />
              Confirmar
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={trocar}
            >
              Trocar a resposta
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {!abriu
              ? i.tipo === 'anuncio'
                ? 'Abra o anúncio primeiro. Depois, diga aqui o que viu.'
                : 'Abra a página primeiro. Depois, diga aqui o que viu.'
              : i.tipo === 'anuncio'
                ? 'Depois de abrir, o anúncio:'
                : 'Depois de abrir, o que está aqui:'}
          </span>
          <div className="flex flex-wrap gap-2">
            {opcoes.map((o) => (
              <Button
                key={o.resposta}
                size="sm"
                variant={o.resposta === 'confere' ? 'default' : 'outline'}
                className="toque h-11 md:h-8"
                disabled={enviando || !abriu}
                onClick={() => setEscolha(o)}
              >
                {o.resposta === 'confere' ? <Check aria-hidden="true" /> : null}
                {o.rotulo}
              </Button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}
