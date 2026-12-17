'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, ImageOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { urlDaFoto } from '@/components/anuncios/dados';
import { formatarPreco, precoDoAnuncio, SITUACOES, tipoDeImovel } from '@/components/anuncios/tipos';

import {
  CHAVE_DA_IA,
  CHAVE_DAS_FICHAS,
  ErroDaIa,
  carregarCadernoEmFichas,
  carregarFotosDaFicha,
  ensinarNaFicha,
  escreverNoCaderno,
  moverNota,
  tirarDoCaderno,
} from './dados';
import {
  acharFicha,
  contarInstrucoes,
  idsDaFicha,
  lerNota,
  lugarDaFicha,
  tituloDaFicha,
  validadeDoMercado,
  type AnuncioDaFicha,
  type CadernoEmFichas,
  type Ficha,
  type NotaDoCaderno,
} from './fichas';
import { TETO_DA_NOTA, problemaDaNota } from './notas-sugeridas';
import { fraseDaTrava, problemaDoCaderno } from './trava-do-caderno';

/**
 * O caderno da IA em fichas (Imova, 17/12/2026). A aba lista as fichas (Instruções
 * gerais e uma por imóvel, com a foto do anúncio); cada ficha abre numa página com as
 * fotos, as instruções daquele imóvel e os dados do anúncio ao lado. O texto das notas
 * é o mesmo que a IA lê: a tela só o reparte em itens para ler.
 */

/** Botões que mudam alguma coisa: 44px no celular, 40 no computador. */
const BOTAO = 'toque h-11 md:h-10';
const BOTAO_DA_LINHA = 'toque h-11 px-3.5 md:h-9 md:px-3';
/** 16px no celular: abaixo disso o iOS dá zoom ao tocar. */
const CAIXA_DE_TEXTO =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm';
const SELETOR =
  'h-11 min-w-0 rounded-lg border border-input bg-background px-3 text-base md:h-10 md:text-sm';

const ROTULO_DA_ORIGEM: Readonly<Record<NotaDoCaderno['origem'], string>> = {
  treino: 'do treino',
  correcao: 'correção',
  tela: 'escrita pela equipe',
  resposta: 'aprendida de uma resposta',
  acerto: 'aprendida de um acerto',
};

const DIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function mensagemDoErro(e: unknown): string {
  if (e instanceof ErroDaIa) return e.message;
  return 'O servidor não respondeu. Tente de novo.';
}

const instrucoes = (n: number) => (n === 1 ? '1 instrução' : `${n} instruções`);

function useFichas() {
  return useQuery({ queryKey: CHAVE_DAS_FICHAS, queryFn: carregarCadernoEmFichas });
}

// ---------------------------------------------------------------------------
// A vitrine (a aba "Fichas" da tela da IA)
// ---------------------------------------------------------------------------

export function VitrineDeFichas() {
  const consulta = useFichas();
  if (consulta.isPending) return <p className="text-sm text-muted-foreground">Carregando as fichas…</p>;
  if (consulta.isError) return <p className="text-sm text-destructive-texto">Não deu para carregar as fichas.</p>;
  const { gerais, fichas } = consulta.data;
  const comInstrucao = fichas.filter((f) => contarInstrucoes(f) > 0);
  const semInstrucao = fichas.filter((f) => contarInstrucoes(f) === 0);

  return (
    <section aria-label="Fichas da IA" className="flex flex-col gap-5">
      <p className="max-w-[72ch] text-sm text-muted-foreground">
        Cada imóvel tem a ficha dele, com o que a IA deve saber e fazer naquele imóvel. O que vale
        para todos fica em Instruções gerais. A IA lê tudo a cada resposta, como antes.
      </p>

      <Link
        href="/ia/fichas/gerais"
        className="group flex items-center gap-4 rounded-xl bg-card p-4 sombra-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold tracking-[-0.01em]">Instruções gerais</p>
          <p className="text-sm text-muted-foreground">
            Jeito de falar, limites, agenda, a Imova. Vale para todos os imóveis ·{' '}
            {instrucoes(contarInstrucoes({ notas: gerais, mercado: [] }))}
          </p>
        </div>
        <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>

      <div>
        <h2 className="mb-3 text-[15px] font-semibold">Fichas dos imóveis</h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {comInstrucao.map((f) => (
            <CartaoDaFicha key={f.chave} ficha={f} />
          ))}
        </ul>
      </div>

      {semInstrucao.length > 0 ? (
        <div>
          <h2 className="text-[15px] font-semibold">Imóveis ainda sem instrução</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            A IA fala deles só com os dados do anúncio. Abra a ficha para ensinar alguma coisa.
          </p>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {semInstrucao.map((f) => (
              <CartaoDaFicha key={f.chave} ficha={f} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function linhaDoPreco(f: Ficha): string | null {
  const [a, ...outros] = f.anuncios;
  if (!a) return null;
  if (outros.length === 0) return precoDoAnuncio(a);
  const vendas = f.anuncios.map((x) => x.preco_venda).filter((v): v is number => v !== null);
  return vendas.length > 0 ? `a partir de ${formatarPreco(Math.min(...vendas))}` : null;
}

function CartaoDaFicha({ ficha }: { ficha: Ficha }) {
  const capa = ficha.anuncios.find((a) => a.capa)?.capa ?? null;
  const n = contarInstrucoes(ficha);
  const situacao = ficha.anuncios[0]?.situacao;
  return (
    <li>
      <Link
        href={`/ia/fichas/${ficha.chave}`}
        className="group flex h-full flex-col overflow-hidden rounded-xl bg-card sombra-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
          {capa ? (
            // eslint-disable-next-line @next/next/no-img-element -- foto do balde público, sem otimizador do Next
            <img
              src={urlDaFoto(capa)}
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-muted-foreground">
              <ImageOff className="size-6" aria-hidden="true" />
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1 p-4">
          <p className="line-clamp-2 text-[15px] leading-snug font-semibold">{tituloDaFicha(ficha)}</p>
          <p className="truncate text-[13px] text-muted-foreground">
            {[lugarDaFicha(ficha), linhaDoPreco(ficha)].filter(Boolean).join(' · ') || 'Anúncio fora da lista'}
          </p>
          <p className="mt-auto flex flex-wrap gap-x-2 pt-2 text-[13px] text-muted-foreground">
            <span className={cn(n > 0 && 'font-medium text-foreground')}>
              {n > 0 ? instrucoes(n) : 'Sem instrução'}
            </span>
            {ficha.anuncios.length > 1 ? <span>· {ficha.anuncios.length} anúncios</span> : null}
            {situacao && situacao !== 'no_ar' ? <span>· {SITUACOES[situacao]}</span> : null}
          </p>
        </div>
      </Link>
    </li>
  );
}

// ---------------------------------------------------------------------------
// A página de uma ficha (ou das Instruções gerais)
// ---------------------------------------------------------------------------

export function TelaDaFicha({ chave }: { chave: string }) {
  const consulta = useFichas();
  const [origem, setOrigem] = useState(false);
  const [ensinando, setEnsinando] = useState(false);

  const voltar = (
    <Link
      href="/ia?aba=caderno"
      className="toque -ml-2 inline-flex h-11 w-fit items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground md:h-9"
    >
      <ArrowLeft className="size-4" aria-hidden="true" /> Fichas da IA
    </Link>
  );
  if (consulta.isPending) {
    return (
      <div className="flex flex-col gap-3">
        {voltar}
        <p className="text-sm text-muted-foreground">Carregando a ficha…</p>
      </div>
    );
  }
  if (consulta.isError) {
    return (
      <div className="flex flex-col gap-3">
        {voltar}
        <p className="text-sm text-destructive-texto">Não deu para carregar a ficha.</p>
      </div>
    );
  }

  const caderno = consulta.data;
  const gerais = chave === 'gerais';
  const ficha = gerais ? null : acharFicha(caderno, chave);
  if (!gerais && !ficha) {
    return (
      <div className="flex flex-col gap-3">
        {voltar}
        <p className="text-sm text-muted-foreground">Esta ficha não existe mais.</p>
      </div>
    );
  }

  const titulo = ficha ? tituloDaFicha(ficha) : 'Instruções gerais';
  const subtitulo = ficha
    ? [lugarDaFicha(ficha), linhaDoPreco(ficha)].filter(Boolean).join(' · ')
    : 'Valem para todos os imóveis.';

  return (
    <div className="flex w-full flex-col gap-5">
      {voltar}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {ficha ? 'Ficha do imóvel' : 'Ficha geral'}
          </p>
          <h1 className="font-heading text-[26px] leading-tight font-normal tracking-[-0.02em] md:text-[30px]">
            {titulo}
          </h1>
          {subtitulo ? <p className="mt-0.5 text-sm text-muted-foreground">{subtitulo}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className={BOTAO}
            aria-pressed={origem}
            onClick={() => setOrigem((v) => !v)}
          >
            {origem ? 'Esconder origem' : 'Mostrar origem'}
          </Button>
          <Button type="button" className={BOTAO} aria-expanded={ensinando} onClick={() => setEnsinando((v) => !v)}>
            <Plus aria-hidden="true" /> Ensinar
          </Button>
        </div>
      </header>

      {ensinando ? (
        <CaixaDeEnsinar ficha={ficha} titulo={titulo} aoTerminar={() => setEnsinando(false)} />
      ) : null}

      {ficha ? <Galeria ficha={ficha} /> : null}

      {ficha ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-6">
            <section aria-label="Instruções da IA para este imóvel" className="rounded-xl bg-card p-4 sombra-base md:p-6">
              <h2 className="text-[17px] font-bold tracking-[-0.01em]">Instruções da IA para este imóvel</h2>
              {ficha.notas.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Ainda não há instrução para este imóvel: a IA fala dele só com os dados do anúncio.
                  Toque em Ensinar para escrever a primeira.
                </p>
              ) : (
                <ListaDeNotas
                  notas={ficha.notas}
                  principal={ficha.notas.find((n) => n.papel === 'ficha')?.id ?? null}
                  origem={origem}
                  caderno={caderno}
                />
              )}
            </section>
            {ficha.mercado.length > 0 ? (
              <section aria-label="Mercado" className="rounded-xl bg-card p-4 sombra-base md:p-6">
                <h2 className="text-[17px] font-bold tracking-[-0.01em]">Mercado</h2>
                <p className="text-[13px] text-muted-foreground">
                  Onde o imóvel se sai melhor que os parecidos.
                  {validadeDoMercado(ficha.mercado[0]!.texto)
                    ? ` Vale até ${validadeDoMercado(ficha.mercado[0]!.texto)}.`
                    : ''}
                </p>
                <ListaDeNotas notas={ficha.mercado} principal={null} origem={origem} caderno={caderno} semRotulo />
              </section>
            ) : null}
          </div>
          <aside className="flex flex-col gap-4">
            <DadosDoImovel ficha={ficha} />
            <AnunciosDaFicha ficha={ficha} />
          </aside>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="Assuntos das Instruções gerais" className="hidden lg:block">
            <ol className="sticky top-24 flex flex-col gap-0.5 text-sm">
              {caderno.gerais.map((n) => (
                <li key={n.id}>
                  <a
                    href={`#nota-${n.id}`}
                    className="block rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {lerNota(n).rotulo}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <section aria-label="Instruções gerais" className="max-w-[80ch] rounded-xl bg-card p-4 sombra-base md:p-6">
            <ListaDeNotas notas={caderno.gerais} principal={null} origem={origem} caderno={caderno} />
          </section>
        </div>
      )}
    </div>
  );
}

function Galeria({ ficha }: { ficha: Ficha }) {
  const ids = ficha.anuncios.map((a) => a.id);
  const fotos = useQuery({
    queryKey: [...CHAVE_DAS_FICHAS, 'fotos', ...ids],
    queryFn: () => carregarFotosDaFicha(ids),
    enabled: ids.length > 0,
  });
  const lista = fotos.data ?? [];
  if (lista.length === 0) return null;
  const [capa, ...resto] = lista;
  const pequenas = resto.slice(0, 4);
  return (
    <div
      className={cn(
        'grid h-56 gap-2 overflow-hidden rounded-xl sm:h-72 md:h-80',
        pequenas.length === 0 ? 'grid-cols-1' : 'grid-cols-2 md:grid-cols-4 md:grid-rows-2',
      )}
    >
      {[capa!, ...pequenas].map((caminho, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- foto do balde público, sem otimizador do Next
        <img
          key={caminho}
          src={urlDaFoto(caminho)}
          alt=""
          loading={i === 0 ? 'eager' : 'lazy'}
          className={cn(
            'size-full min-h-0 bg-muted object-cover',
            i === 0 && pequenas.length > 0 && 'md:col-span-2 md:row-span-2',
            i > 1 && 'hidden md:block',
          )}
        />
      ))}
    </div>
  );
}

function DadosDoImovel({ ficha }: { ficha: Ficha }) {
  const a = ficha.anuncios[0];
  if (!a) return null;
  const varios = ficha.anuncios.length > 1;
  const area = (x: AnuncioDaFicha) => {
    const m2 = x.area_total ?? x.area_util;
    return m2 === null ? null : `${m2.toLocaleString('pt-BR')} m²`;
  };
  const linhas: [string, string | null][] = [
    ['Tipo', tipoDeImovel(a.tipo).rotulo],
    ['Negócio', a.negocio === 'aluguel' ? 'Aluguel' : a.negocio === 'venda' ? 'Venda' : 'Venda e aluguel'],
    ['Área', varios ? ficha.anuncios.map(area).filter(Boolean).join(' · ') || null : area(a)],
    ['Preço', varios ? null : precoDoAnuncio(a)],
    ['Quartos', a.quartos ? `${a.quartos}${a.suites ? ` (${a.suites} suíte${a.suites > 1 ? 's' : ''})` : ''}` : null],
    ['Banheiros', a.banheiros ? String(a.banheiros) : null],
    ['Vagas', a.vagas ? String(a.vagas) : null],
    ['Condomínio', a.condominio ? formatarPreco(a.condominio) : null],
    ['IPTU', a.iptu ? formatarPreco(a.iptu) : null],
    ['Endereço', a.endereco],
    ['Lugar', lugarDaFicha(ficha)],
  ];
  return (
    <section aria-label="Dados do imóvel" className="rounded-xl bg-card p-4 sombra-base">
      <h2 className="text-[15px] font-semibold">Dados do imóvel</h2>
      <p className="mb-2 text-xs text-muted-foreground">Do anúncio. A IA também lê estes dados.</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {linhas
          .filter((l): l is [string, string] => !!l[1])
          .map(([rotulo, valor]) => (
            <div key={rotulo} className="contents">
              <dt className="text-muted-foreground">{rotulo}</dt>
              <dd className="numerico text-right">{valor}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

function AnunciosDaFicha({ ficha }: { ficha: Ficha }) {
  return (
    <section aria-label="Anúncios desta ficha" className="rounded-xl bg-card p-4 sombra-base">
      <h2 className="mb-1 text-[15px] font-semibold">
        {ficha.anuncios.length > 1 ? 'Anúncios desta ficha' : 'Anúncio'}
      </h2>
      <ul>
        {ficha.anuncios.map((a) => (
          <li key={a.id} className="border-t border-hairline first:border-t-0">
            <Link
              href={`/anuncios/${a.id}`}
              className="toque flex min-h-11 items-center gap-2 py-2 text-sm hover:underline"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{a.codigo}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {SITUACOES[a.situacao]} · {precoDoAnuncio(a)}
                </span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
        {ficha.anunciosFora.length > 0 ? (
          <li className="border-t border-hairline py-2 text-xs text-muted-foreground first:border-t-0">
            {ficha.anunciosFora.length === 1
              ? 'Um anúncio desta ficha foi excluído.'
              : `${ficha.anunciosFora.length} anúncios desta ficha foram excluídos.`}
          </li>
        ) : null}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Ensinar
// ---------------------------------------------------------------------------

function CaixaDeEnsinar({
  ficha,
  titulo,
  aoTerminar,
}: {
  ficha: Ficha | null;
  titulo: string;
  aoTerminar: () => void;
}) {
  const clientes = useQueryClient();
  const [texto, setTexto] = useState('');
  const id = useId();
  // Na ficha, a nota entra como item (até 300 letras, a trava das respostas guardadas);
  // nas gerais, é uma nota nova, como o "Ensinar" de antes.
  const trava = ficha
    ? texto.trim() === ''
      ? null
      : problemaDaNota(texto)
    : (() => {
        const p = problemaDoCaderno(texto);
        return p ? fraseDaTrava(p) : null;
      })();
  const pronto = ficha ? texto.trim().length >= 10 && trava === null : texto.trim().length >= 3 && trava === null;
  const ensinar = useMutation({
    mutationFn: async () => {
      if (ficha) return ensinarNaFicha(idsDaFicha(ficha), texto.trim());
      await escreverNoCaderno(texto.trim(), null);
      return { nova: true };
    },
    onSuccess: () => {
      void clientes.invalidateQueries({ queryKey: CHAVE_DA_IA });
      toast.success(ficha ? 'Anotado na ficha. A IA segue isso a partir da próxima resposta.' : 'Anotado nas Instruções gerais.');
      setTexto('');
      aoTerminar();
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3 md:p-4">
      <label htmlFor={id} className="text-sm font-medium">
        {ficha ? `Ensinar sobre ${titulo}` : 'Ensinar uma coisa que vale para todos os imóveis'}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={ficha ? TETO_DA_NOTA : 2000}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={
          ficha
            ? 'Ex.: O terreno não tem rede de esgoto; quem construir usa fossa.'
            : 'Ex.: A visita aos imóveis é de segunda a sábado, das 8h às 17h.'
        }
        className={CAIXA_DE_TEXTO}
        aria-invalid={trava !== null}
        aria-describedby={`${id}-dica`}
      />
      <p id={`${id}-dica`} role={trava ? 'alert' : undefined} className={cn('text-xs', trava ? 'font-medium text-destructive-texto' : 'text-muted-foreground')}>
        {trava ??
          (ficha
            ? 'Entra como o próximo item da ficha, com a data de hoje. Sem telefone, e-mail, link nem código do anúncio.'
            : 'Vira uma nota nova nas Instruções gerais. Sem telefone, e-mail nem @.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className={BOTAO} disabled={!pronto || ensinar.isPending} onClick={() => ensinar.mutate()}>
          Anotar
        </Button>
        <Button type="button" variant="ghost" className={BOTAO} onClick={aoTerminar}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// As notas
// ---------------------------------------------------------------------------

function ListaDeNotas({
  notas,
  principal,
  origem,
  caderno,
  semRotulo = false,
}: {
  notas: readonly NotaDoCaderno[];
  principal: number | null;
  origem: boolean;
  caderno: CadernoEmFichas;
  /** Uma seção de um tipo só (Mercado) não repete o rótulo em cada nota. */
  semRotulo?: boolean;
}) {
  const [editando, setEditando] = useState<number | null>(null);
  return (
    <div className="mt-1 flex flex-col">
      {notas.map((n) =>
        editando === n.id ? (
          <EdicaoDaNota key={n.id} nota={n} caderno={caderno} aoTerminar={() => setEditando(null)} />
        ) : (
          <BlocoDaNota
            key={n.id}
            nota={n}
            principal={n.id === principal}
            origem={origem}
            semRotulo={semRotulo && !origem}
            aoEditar={() => setEditando(n.id)}
          />
        ),
      )}
    </div>
  );
}

function BlocoDaNota({
  nota,
  principal,
  origem,
  semRotulo,
  aoEditar,
}: {
  nota: NotaDoCaderno;
  principal: boolean;
  origem: boolean;
  semRotulo: boolean;
  aoEditar: () => void;
}) {
  const lida = lerNota(nota, principal);
  return (
    <article id={`nota-${nota.id}`} className={cn('relative scroll-mt-24 border-t border-hairline py-4 first:border-t-0 first:pt-1', semRotulo && 'pr-12')}>
      <header className={cn('flex items-start gap-2', semRotulo && 'absolute top-2 right-0')}>
        <h3 className={cn('min-w-0 flex-1 pt-2 text-[15px] font-semibold', semRotulo && 'sr-only')}>{lida.rotulo}</h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="toque size-11 shrink-0 text-muted-foreground md:size-9"
          aria-label={`Editar: ${lida.rotulo}`}
          onClick={aoEditar}
        >
          <Pencil aria-hidden="true" />
        </Button>
      </header>
      {origem ? (
        <p className="mb-2 text-xs text-muted-foreground">
          Nota {nota.id} · {ROTULO_DA_ORIGEM[nota.origem]} em{' '}
          <time dateTime={nota.criadoEm} className="numerico">
            {DIA.format(new Date(nota.criadoEm))}
          </time>
          {lida.cabecalho ? <> · &ldquo;{lida.cabecalho}&rdquo;</> : null}
        </p>
      ) : null}
      {lida.abertura ? <p className="text-sm leading-relaxed whitespace-pre-line">{lida.abertura}</p> : null}
      {lida.itens.length > 0 ? (
        <ol className={cn('flex flex-col gap-2', lida.abertura && 'mt-2.5')}>
          {lida.itens.map((item, i) => (
            <li key={`${item.letra}-${i}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-1 text-sm leading-relaxed">
              <span className="text-muted-foreground" aria-hidden="true">
                {item.letra}
              </span>
              <span className="whitespace-pre-line">{item.texto}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}

function EdicaoDaNota({
  nota,
  caderno,
  aoTerminar,
}: {
  nota: NotaDoCaderno;
  caderno: CadernoEmFichas;
  aoTerminar: () => void;
}) {
  const clientes = useQueryClient();
  const [texto, setTexto] = useState(nota.texto);
  const atual = nota.anuncioIds && nota.anuncioIds.length > 0 ? acharFicha(caderno, nota.anuncioIds[0]!)?.chave ?? '' : '';
  const [destino, setDestino] = useState(atual);
  const id = useId();
  const trava = problemaDoCaderno(texto);
  const atualizar = () => void clientes.invalidateQueries({ queryKey: CHAVE_DA_IA });

  const salvar = useMutation({
    mutationFn: async () => {
      if (texto.trim() !== nota.texto.trim()) await escreverNoCaderno(texto.trim(), nota.id);
      if (destino !== atual) {
        const ficha = destino ? acharFicha(caderno, destino) : null;
        await moverNota(nota.id, ficha ? idsDaFicha(ficha) : null);
      }
    },
    onSuccess: () => {
      atualizar();
      toast.success(destino !== atual ? 'Nota movida. O texto que a IA lê não mudou.' : 'Nota atualizada.');
      aoTerminar();
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });
  const tirar = useMutation({
    mutationFn: () => tirarDoCaderno(nota.id),
    onSuccess: () => {
      atualizar();
      toast.success('Tirado. A IA deixa de seguir isso.');
      aoTerminar();
    },
    onError: (e) => toast.error(mensagemDoErro(e)),
  });

  return (
    <div className="flex flex-col gap-2 border-t border-hairline py-4 first:border-t-0">
      <label htmlFor={id} className="text-sm font-medium">
        Texto da nota {nota.id}, como a IA lê
      </label>
      <textarea
        id={id}
        rows={8}
        maxLength={2000}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        className={CAIXA_DE_TEXTO}
        aria-invalid={trava !== null}
      />
      {trava !== null ? (
        <p role="alert" className="text-xs font-medium text-destructive-texto">
          {fraseDaTrava(trava)}
        </p>
      ) : null}
      {/* A nota marcada (ficha, geral, lições) é onde as respostas guardadas entram:
          não muda de lugar (`public.ia_caderno_arquivar` recusa). */}
      {nota.papel === null ? (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Mora em</span>
          <select value={destino} onChange={(e) => setDestino(e.target.value)} className={SELETOR}>
            <option value="">Instruções gerais</option>
            {caderno.fichas.map((f) => (
              <option key={f.chave} value={f.chave}>
                {tituloDaFicha(f)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          className={BOTAO_DA_LINHA}
          disabled={salvar.isPending || texto.trim().length < 3 || trava !== null}
          onClick={() => salvar.mutate()}
        >
          Salvar
        </Button>
        <Button type="button" variant="outline" className={BOTAO_DA_LINHA} onClick={aoTerminar}>
          Cancelar
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={cn(BOTAO_DA_LINHA, 'ml-auto text-destructive-texto')}
          disabled={tirar.isPending}
          onClick={() => tirar.mutate()}
        >
          <Trash2 aria-hidden="true" /> Tirar
        </Button>
      </div>
    </div>
  );
}
