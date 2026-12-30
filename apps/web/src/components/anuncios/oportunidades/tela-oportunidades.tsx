'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Check,
  Copy,
  ExternalLink,
  Search,
  Star,
  UserRoundCheck,
  UserRoundSearch,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TextoQueRecolhe } from '@/components/ui/texto-que-recolhe';
import { SeletorDeAba } from '@/components/ui/abas';

import { SecoesDosAnuncios } from '../secoes';
import {
  type AbaDasOportunidades,
  type AcaoDaOportunidade,
  CHAVE_DAS_OPORTUNIDADES,
  MOTIVOS_DE_NAO_DEU,
  MOTIVOS_DE_NAO_SERVE,
  type Oportunidade,
  acharODono,
  asDoDono,
  asMelhores,
  carregarOportunidades,
  comparado,
  decidirOportunidade,
  fraseDaImobiliaria,
  fraseDaRecusa,
  fraseDoMesmoTamanho,
  fraseDosIguais,
  larguraDaBarra,
  mensagemParaODono,
  pedeMenos,
  ondeEstaODono,
  ondeFica,
  quemFoiAtras,
  reais,
  separarDoDono,
  tituloDoCartao,
} from './oportunidades-dados';

/**
 * Anúncios → Oportunidades (Imova, 01/12/2026): os terrenos de outros anúncios que pedem por
 * m² bem menos que os parecidos, que a IA olhou e não viu erro. A equipe decide: "Vamos atrás"
 * vira tarefa no Meu dia de quem clicou; "Não serve" pede o motivo. Depois, "Captado" ou "Não
 * deu". Ninguém fala com o dono por aqui: o link abre o anúncio, e quem procura é a equipe.
 *
 * "Achei o dono" (10/12/2026): depois do "Vamos atrás", o nome e o WhatsApp do dono viram ficha
 * de Proprietário e cartão no funil de Captação. Daí em diante quem fecha a oportunidade é o funil:
 * "Imóvel captado" cria o rascunho do anúncio; perder o negócio vira "Não deu".
 *
 * Duas abas (01/12/2026, pedido do dono): "Todas" e "As melhores", só as boas de fato pela conta
 * do mesmo tamanho (a regra é do banco). `?aba=melhores` abre a segunda: é o toque no aviso do
 * celular quando há alguma entre as melhores.
 *
 * "Direto com o dono" (23/12/2026): os terrenos que o próprio dono anuncia, sem imobiliária, baratos
 * ou não. O cartão traz a primeira mensagem pronta para copiar e avisa quando algum anúncio de
 * imobiliária se parece com o terreno. Na mesma aba, à parte, "Parecem ser do dono": o anunciante só
 * tem aquele anúncio no portal. É suspeita, então o cartão pede para conferir e não traz mensagem.
 */

const TEXTO_DA_ABA: Readonly<
  Record<AbaDasOportunidades, { descricao: string; titulo: string; vazio: string }>
> = {
  todas: {
    descricao:
      'Terrenos anunciados por outros que pedem por m² bem menos que os parecidos da mesma região, e os que são ou parecem ser anunciados pelo próprio dono. A IA já tirou os baratos que parecem erro do anúncio. Vale procurar o dono, ou a imobiliária para uma parceria?',
    titulo: 'Para olhar',
    vazio:
      'Nenhuma oportunidade para olhar agora. A coleta do mercado roda segunda e quinta de manhã, e as novas aparecem aqui assim que ela acaba.',
  },
  dono: {
    descricao:
      'Terrenos do Rio Grande do Norte anunciados pelo próprio dono, ou que parecem ser, sem imobiliária. O agente procura segunda e quinta de manhã e tira da lista os que já aparecem com uma.',
    titulo: 'Direto com o dono',
    vazio:
      'Nenhum terreno anunciado pelo próprio dono agora. O agente procura no Rio Grande do Norte segunda e quinta de manhã e avisa no celular quando achar.',
  },
  melhores: {
    descricao:
      'Só as que continuam baratas comparadas com terrenos de tamanho quase igual: pedem pelo menos 35% menos que eles, e no máximo um outro desse tamanho pede tão pouco. Quando vários pedem o mesmo, é o preço do lugar.',
    titulo: 'As melhores para olhar',
    vazio: 'Nenhuma entre as melhores agora. As outras continuam em Todas.',
  },
};

export function TelaOportunidades({ abaInicial = 'todas' }: { abaInicial?: AbaDasOportunidades }) {
  const consulta = useQuery({
    queryKey: CHAVE_DAS_OPORTUNIDADES,
    queryFn: carregarOportunidades,
    staleTime: 30_000,
  });
  const [aba, setAba] = useState<AbaDasOportunidades>(abaInicial);
  // Já na tela, o toque num aviso troca só a URL: a aba segue.
  const [abaDaUrl, setAbaDaUrl] = useState(abaInicial);
  if (abaInicial !== abaDaUrl) {
    setAbaDaUrl(abaInicial);
    setAba(abaInicial);
  }
  function trocarAba(nova: AbaDasOportunidades) {
    setAba(nova);
    // O link copiado e o voltar do navegador levam à mesma aba, sem ir ao servidor.
    window.history.replaceState(
      null,
      '',
      nova === 'todas' ? '/anuncios/oportunidades' : `/anuncios/oportunidades?aba=${nova}`,
    );
  }
  const todas = consulta.data?.abertas ?? [];
  const melhores = asMelhores(todas);
  const doDono = asDoDono(todas);
  const naDasMelhores = aba === 'melhores';
  const { confirmados, provaveis } = separarDoDono(todas);
  const abertas = { todas, dono: confirmados, melhores }[aba];
  const soProvaveis = aba === 'dono' && confirmados.length === 0 && provaveis.length > 0;
  const emAndamento = (consulta.data?.emAndamento ?? []).filter(
    (o) => aba === 'todas' || (aba === 'dono' ? o.doDono : o.melhor),
  );
  const textos = TEXTO_DA_ABA[aba];

  return (
    <div className="flex w-full max-w-6xl flex-col gap-5">
      <header className="flex flex-col gap-4">
        <SecoesDosAnuncios ativa="oportunidades" />
        <div className="min-w-0">
          <h1 className="font-heading text-[32px] leading-tight font-normal tracking-[-0.02em]">
            Oportunidades de captação
          </h1>
          <TextoQueRecolhe>{textos.descricao}</TextoQueRecolhe>
        </div>
        {consulta.isSuccess ? (
          <SeletorDeAba<AbaDasOportunidades>
            rotulo="Que oportunidades mostrar"
            ativo={aba}
            aoTrocar={trocarAba}
            itens={[
              { id: 'todas', rotulo: 'Todas', contagem: todas.length },
              { id: 'dono', rotulo: 'Direto com o dono', contagem: doDono.length },
              { id: 'melhores', rotulo: 'As melhores', contagem: melhores.length },
            ]}
          />
        ) : null}
      </header>

      {consulta.isPending ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : consulta.isError ? (
        <p role="alert" className="text-sm text-destructive-texto">
          Não deu para carregar as oportunidades. Recarregue a página.
        </p>
      ) : (
        <>
          {/* Sem nenhum confirmado, o grupo dos que parecem fala sozinho: não se abre com um vazio. */}
          {soProvaveis ? null : (
            <section aria-labelledby="para-olhar" className="flex flex-col gap-3">
              <h2 id="para-olhar" className="text-sm font-semibold">
                {textos.titulo}{' '}
                <span className="numerico text-muted-foreground">· {abertas.length}</span>
              </h2>
              {abertas.length === 0 ? (
                <p className="sombra-base rounded-xl bg-card p-5 text-sm text-muted-foreground">
                  {textos.vazio}
                </p>
              ) : (
                <ul className="grid gap-3 lg:grid-cols-2">
                  {abertas.map((o) => (
                    <CartaoDaOportunidade key={o.id} o={o} naDasMelhores={naDasMelhores} />
                  ))}
                </ul>
              )}
            </section>
          )}

          {aba === 'dono' && provaveis.length > 0 ? (
            <section aria-labelledby="parecem-do-dono" className="flex flex-col gap-3">
              <div>
                <h2 id="parecem-do-dono" className="text-sm font-semibold">
                  Parecem ser do dono{' '}
                  <span className="numerico text-muted-foreground">· {provaveis.length}</span>
                </h2>
                <p className="max-w-2xl text-sm text-muted-foreground">
                  O portal não confirma que é o dono: pode ser um corretor com um anúncio só.
                </p>
              </div>
              <ul className="grid gap-3 lg:grid-cols-2">
                {provaveis.map((o) => (
                  <CartaoDaOportunidade key={o.id} o={o} naDasMelhores={naDasMelhores} />
                ))}
              </ul>
            </section>
          ) : null}

          {emAndamento.length > 0 ? (
            <section aria-labelledby="em-andamento" className="flex flex-col gap-3">
              <h2 id="em-andamento" className="text-sm font-semibold">
                Em andamento{' '}
                <span className="numerico text-muted-foreground">· {emAndamento.length}</span>
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {emAndamento.map((o) => (
                  <CartaoDaOportunidade key={o.id} o={o} naDasMelhores={naDasMelhores} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function CartaoDaOportunidade({ o, naDasMelhores }: { o: Oportunidade; naDasMelhores: boolean }) {
  const id = useId();
  const clientes = useQueryClient();
  const router = useRouter();
  const [escolhendo, setEscolhendo] = useState<'nao_serve' | 'nao_deu' | 'dono' | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [nomeDoDono, setNomeDoDono] = useState('');
  const [whatsappDoDono, setWhatsappDoDono] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const andamento = o.situacao === 'vamos_atras';
  const comDono = andamento && o.dono !== null;
  const motivos = escolhendo === 'nao_deu' ? MOTIVOS_DE_NAO_DEU : MOTIVOS_DE_NAO_SERVE;

  async function copiarMensagem() {
    try {
      await navigator.clipboard.writeText(mensagemParaODono(o));
      toast.success('Mensagem copiada', { description: 'Abra o anúncio e mande por lá.' });
    } catch {
      toast.error('Não deu para copiar. Selecione o texto e copie.');
    }
  }

  async function decidir(acao: AcaoDaOportunidade, comMotivo: string | null = null) {
    setEnviando(true);
    setErro(null);
    const r = await decidirOportunidade(o.id, acao, comMotivo, nota);
    setEnviando(false);
    if (!r.ok) {
      setErro(fraseDaRecusa(r.motivo, r.por));
      if (
        r.motivo === 'ja_decidida' ||
        r.motivo === 'nao_existe' ||
        r.motivo === 'nao_esta_em_andamento' ||
        r.motivo === 'segue_no_funil'
      ) {
        setEscolhendo(null);
        void clientes.invalidateQueries({ queryKey: CHAVE_DAS_OPORTUNIDADES });
      }
      return;
    }
    const frases: Record<AcaoDaOportunidade, [string, string]> = {
      vamos_atras: [
        'Está no seu Meu dia',
        o.donoProvavel
          ? 'A tarefa de conferir se é do dono ficou com você.'
          : o.doDono
            ? 'A tarefa de falar com o dono ficou com você.'
            : 'A tarefa de procurar o dono ficou com você.',
      ],
      nao_serve: ['Tirada da lista', 'Ela não volta, mesmo que o anúncio continue no ar.'],
      captado: ['Captado!', 'A tarefa foi concluída.'],
      nao_deu: ['Anotado', 'A tarefa foi concluída.'],
    };
    const [titulo, descricao] = frases[acao];
    toast.success(titulo, { description: descricao });
    setEscolhendo(null);
    void clientes.invalidateQueries({ queryKey: CHAVE_DAS_OPORTUNIDADES });
  }

  async function informarDono() {
    setEnviando(true);
    setErro(null);
    const r = await acharODono(o.id, nomeDoDono, whatsappDoDono, nota);
    if (!r.ok) {
      setErro(fraseDaRecusa(r.motivo));
      if (
        r.motivo === 'ja_tem_dono' ||
        r.motivo === 'nao_existe' ||
        r.motivo === 'nao_esta_em_andamento'
      ) {
        await clientes.invalidateQueries({ queryKey: CHAVE_DAS_OPORTUNIDADES });
        setEscolhendo(null);
      }
      setEnviando(false);
      return;
    }
    const link = r.link;
    toast.success('O dono está no funil de Captação', {
      description: r.fichaNova
        ? 'A ficha de Proprietário foi criada e o cartão está em Contatado.'
        : 'Esse número já tinha ficha: ela foi usada, com o nome que já estava nela.',
      action: link ? { label: 'Abrir a ficha', onClick: () => router.push(link) } : undefined,
    });
    // Espera a lista voltar antes de fechar, para os botões antigos não piscarem.
    await clientes.invalidateQueries({ queryKey: CHAVE_DAS_OPORTUNIDADES });
    setEscolhendo(null);
    setNomeDoDono('');
    setWhatsappDoDono('');
    setNota('');
    setEnviando(false);
  }

  return (
    <li className="sombra-base flex flex-col gap-3 rounded-xl bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{tituloDoCartao(o)}</p>
          <p className="text-sm text-muted-foreground">{ondeFica(o)}</p>
          {o.donoProvavel ? (
            <p className="mt-1 mr-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
              <UserRoundSearch className="size-3" aria-hidden />
              Parece ser do dono
            </p>
          ) : o.doDono ? (
            <p className="mt-1 mr-1 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              <UserRoundCheck className="size-3" aria-hidden />
              Direto com o dono
            </p>
          ) : null}
          {o.melhor && !naDasMelhores ? (
            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-menta px-2 py-0.5 text-xs font-semibold text-menta-tinta">
              <Star className="size-3" aria-hidden />
              Entre as melhores
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="numerico text-lg leading-tight font-semibold">{reais(o.preco)}</p>
          <p className="numerico text-xs text-muted-foreground">{reais(o.m2)}/m²</p>
        </div>
      </div>

      {/* A conta: o m² deste anúncio contra a mediana dos parecidos. O terreno do dono pode não ter. */}
      {o.mediana !== null && o.razao !== null ? (
        <div className="flex flex-col gap-1.5" aria-label="Comparação com os parecidos">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span>
              Os <span className="numerico">{o.parecidos}</span> parecidos pedem{' '}
              <span className="numerico font-medium">{reais(o.mediana)}/m²</span>
            </span>
            {/* Só o mais barato que a região ganha destaque: "47% a mais" não é boa notícia. */}
            <span
              className={cn(
                'numerico rounded-full px-2 py-0.5 font-semibold',
                pedeMenos(o) ? 'bg-menta text-menta-tinta' : 'bg-muted text-foreground',
              )}
            >
              {comparado(o)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${larguraDaBarra(o)}%` }}
            />
          </div>
          {naDasMelhores && o.perto ? (
            <p className="text-xs">
              <span className="font-semibold">Do mesmo tamanho:</span> {fraseDoMesmoTamanho(o)}{' '}
              <span className="text-muted-foreground">{fraseDosIguais(o)}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {o.porque ? (
        <p className="text-sm">
          <span className="font-semibold">Por que olhar:</span> {o.porque}
        </p>
      ) : null}
      {o.conferir ? (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">Antes de procurar:</span> {o.conferir}
        </p>
      ) : null}

      {o.naImobiliaria ? (
        <p className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
          {fraseDaImobiliaria(o.naImobiliaria)}{' '}
          {o.naImobiliaria.url ? (
            <a
              href={o.naImobiliaria.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              Ver o mais parecido
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          ) : null}
        </p>
      ) : null}
      {o.doDono && !o.donoProvavel && !comDono ? (
        <div className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-sm">
          <p className="text-xs font-semibold">Mensagem pronta para o dono</p>
          <p>{mensagemParaODono(o)}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="toque h-11 self-start md:h-9"
            onClick={() => void copiarMensagem()}
          >
            <Copy aria-hidden />
            Copiar a mensagem
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {o.conferido ? (
          <span className="inline-flex items-center gap-1 text-foreground">
            <BadgeCheck className="size-3.5 text-primary" aria-hidden />
            Conferido pelo Cientista
          </span>
        ) : null}
        {o.fonte ? <span>{o.fonte}</span> : null}
        {o.titulo ? <span className="min-w-0 truncate">&ldquo;{o.titulo}&rdquo;</span> : null}
      </div>

      {andamento && quemFoiAtras(o) ? (
        <p className="text-xs font-medium">{quemFoiAtras(o)}</p>
      ) : null}

      {comDono && o.dono ? (
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/50 p-3 text-sm">
          <p>
            <span className="font-semibold">Dono:</span> {o.dono.nome}
            <span className="text-muted-foreground"> · {ondeEstaODono(o.dono)}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Quando o cartão chegar a &ldquo;Imóvel captado&rdquo;, esta oportunidade fecha sozinha e
            o rascunho do anúncio fica pronto em Anúncios.
          </p>
          {o.dono.link ? (
            <Link
              href={o.dono.link}
              className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline md:min-h-8"
            >
              Abrir a ficha do dono
            </Link>
          ) : null}
        </div>
      ) : null}

      {escolhendo === 'dono' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!enviando && nomeDoDono.trim() !== '' && whatsappDoDono.trim() !== '') {
              void informarDono();
            }
          }}
        >
          <fieldset className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold">Quem é o dono?</legend>
            <label htmlFor={`${id}-nome`} className="text-xs text-muted-foreground">
              Nome
            </label>
            <input
              id={`${id}-nome`}
              autoFocus
              value={nomeDoDono}
              maxLength={120}
              autoComplete="off"
              onChange={(e) => setNomeDoDono(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
            />
            <label htmlFor={`${id}-whatsapp`} className="mt-1 text-xs text-muted-foreground">
              WhatsApp (com DDD)
            </label>
            <input
              id={`${id}-whatsapp`}
              value={whatsappDoDono}
              inputMode="tel"
              autoComplete="off"
              placeholder="84 99999-9999"
              maxLength={30}
              onChange={(e) => setWhatsappDoDono(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
            />
            <label htmlFor={`${id}-nota-dono`} className="mt-1 text-xs text-muted-foreground">
              Como achou ou o que ele disse? (opcional)
            </label>
            <input
              id={`${id}-nota-dono`}
              value={nota}
              maxLength={300}
              onChange={(e) => setNota(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Vira ficha de Proprietário e cartão em Contatado no funil de Captação. Se o número já
              tiver ficha, ela é usada.
            </p>
            <div className="mt-2 flex gap-1.5">
              <Button
                type="submit"
                size="sm"
                className="toque h-11 md:h-9"
                disabled={enviando || nomeDoDono.trim() === '' || whatsappDoDono.trim() === ''}
              >
                {enviando ? 'Salvando...' : 'Confirmar'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => {
                  setEscolhendo(null);
                  setNota('');
                  setErro(null);
                }}
              >
                Voltar
              </Button>
            </div>
          </fieldset>
        </form>
      ) : null}

      {escolhendo === 'nao_serve' || escolhendo === 'nao_deu' ? (
        <fieldset className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-semibold">
            {escolhendo === 'nao_deu' ? 'Por que não deu?' : 'Por que não serve?'}
          </legend>
          {motivos.map((m) => (
            <label key={m.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="radio"
                name={`${id}-motivo`}
                className="size-4 accent-[var(--primary)]"
                checked={motivo === m.id}
                onChange={() => setMotivo(m.id)}
              />
              {m.rotulo}
            </label>
          ))}
          <label htmlFor={`${id}-nota`} className="mt-1 text-xs text-muted-foreground">
            Quer anotar algo? (opcional)
          </label>
          <input
            id={`${id}-nota`}
            value={nota}
            maxLength={300}
            onChange={(e) => setNota(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:text-sm"
          />
          <div className="mt-2 flex gap-1.5">
            <Button
              type="button"
              size="sm"
              className="toque h-11 md:h-9"
              disabled={enviando || (escolhendo === 'nao_serve' && motivo === null)}
              onClick={() => void decidir(escolhendo, motivo)}
            >
              {enviando ? 'Salvando...' : 'Confirmar'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="toque h-11 md:h-9"
              disabled={enviando}
              onClick={() => {
                setEscolhendo(null);
                setMotivo(null);
                setNota('');
                setErro(null);
              }}
            >
              Voltar
            </Button>
          </div>
        </fieldset>
      ) : null}

      {erro ? (
        <p role="alert" className="text-xs font-medium text-destructive-texto">
          {erro}
        </p>
      ) : null}

      {!escolhendo ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {comDono ? null : andamento ? (
            <>
              <Button
                type="button"
                size="sm"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => {
                  setErro(null);
                  setEscolhendo('dono');
                }}
              >
                <UserRoundCheck aria-hidden />
                Achei o dono
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => void decidir('captado')}
              >
                <Check aria-hidden />
                Captado
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => setEscolhendo('nao_deu')}
              >
                Não deu
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => void decidir('vamos_atras')}
              >
                <Search aria-hidden />
                {enviando ? 'Salvando...' : 'Vamos atrás'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="toque h-11 md:h-9"
                disabled={enviando}
                onClick={() => setEscolhendo('nao_serve')}
              >
                <X aria-hidden />
                Não serve
              </Button>
            </>
          )}
          {o.url ? (
            <a
              href={o.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'ml-auto inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary hover:underline md:min-h-9',
              )}
            >
              <ExternalLink className="size-3.5" aria-hidden />
              Ver o anúncio
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
