'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, CircleCheck, CloudUpload, CloudOff, Trash2, X } from 'lucide-react';
import { Controller, useForm, type UseFormReturn, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { DialogoExcluir } from '@/components/exclusao/dialogo-excluir';

import {
  carregarAnuncio,
  carregarCanalPro,
  carregarProximosCodigos,
  CHAVE_DO_CANAL_PRO,
  CHAVE_DOS_ANUNCIOS,
  escolherDestaque,
  excluirAnuncio,
  procurarProprietarios,
  publicarAnuncio,
  salvarAnuncio,
  tirarDoAr,
} from './dados';
import { camposDoTipo, caracteristicasDoTipo, caracteristicasParaSalvar } from './campos-do-tipo';
import {
  CamposDaFicha,
  type LinhaDoPainel,
  linhasDaFicha,
  PainelDoCliente,
} from './ficha-do-cliente';
import { FotosDoAnuncio } from './fotos-do-anuncio';
import { SituacaoNoPortal } from './no-portal';
import {
  type FichaDoAnuncio,
  fichaDoBanco,
  fichaParaSalvar,
  familiaDoTipo,
  NOME_DA_FAMILIA,
  perguntasDaTela,
} from './perguntas-do-cliente';
import { useRascunhoDoAnuncio } from './rascunho-do-anuncio';
import {
  consequenciaForaDoArquivo,
  DESTACADOR_AUTOMATICO,
  travasDoPlano,
} from './regras-do-cartao';
import {
  type Anuncio,
  areaDasMedidas,
  type DadosDoAnuncio,
  type Destaque,
  DESTAQUES,
  formatarCep,
  formatarMetros,
  formatarPreco,
  fraseDaRecusa,
  lerInteiro,
  lerMetros,
  lerValor,
  MOSTRAR_ENDERECO,
  type MostrarEndereco,
  type Negocio,
  NEGOCIOS,
  PERIODOS,
  type PeriodoAluguel,
  SITUACOES,
  type TagDoCodigo,
  tagDoCodigo,
  tagDoTipo,
  tagTrocavel,
  TIPOS_DE_IMOVEL,
  tipoDeImovel,
} from './tipos';

/**
 * Um anúncio: o formulário, as fotos e o que falta para ir ao ar (04/11/2026).
 *
 * O formulário é salvo inteiro (`public.anuncio_salvar`), e o banco devolve o
 * que falta para o portal aceitar — a lista do cartão ao lado é a dele, não uma
 * cópia das regras. Rascunho e fora do ar a equipe toda edita; no ar, só admin
 * e gestor, e o banco recusa salvar o que deixaria o anúncio incompleto no ar.
 *
 * Anúncio novo ainda não tem onde guardar foto: o primeiro salvar cria o
 * rascunho e troca o endereço para o dele, e as fotos abrem.
 */
type Valores = {
  tipo: string;
  negocio: Negocio;
  titulo: string;
  descricao: string;
  preco_venda: string;
  preco_aluguel: string;
  periodo_aluguel: PeriodoAluguel;
  condominio: string;
  iptu: string;
  iptu_periodo: 'anual' | 'mensal';
  area_util: string;
  area_total: string;
  largura_terreno: string;
  comprimento_terreno: string;
  quartos: string;
  suites: string;
  banheiros: string;
  vagas: string;
  caracteristicas: string[];
  cep: string;
  estado: string;
  cidade: string;
  bairro: string;
  endereco: string;
  numero: string;
  complemento: string;
  mostrar_endereco: MostrarEndereco;
  video_youtube: string;
  proprietario: { id: string; nome: string } | null;
  ficha: FichaDoAnuncio;
};

const VAZIO: Valores = {
  tipo: 'apartamento',
  negocio: 'venda',
  titulo: '',
  descricao: '',
  preco_venda: '',
  preco_aluguel: '',
  periodo_aluguel: 'mensal',
  condominio: '',
  iptu: '',
  iptu_periodo: 'anual',
  area_util: '',
  area_total: '',
  largura_terreno: '',
  comprimento_terreno: '',
  quartos: '',
  suites: '',
  banheiros: '',
  vagas: '',
  caracteristicas: [],
  cep: '',
  estado: 'RN',
  cidade: 'Natal',
  bairro: '',
  endereco: '',
  numero: '',
  complemento: '',
  mostrar_endereco: 'rua',
  video_youtube: '',
  proprietario: null,
  ficha: {},
};

const texto = (n: number | null) => (n === null ? '' : String(n));
const ouNulo = (s: string) => (s.trim() === '' ? null : s.trim());

function valoresDe(a: Anuncio): Valores {
  return {
    tipo: a.tipo,
    negocio: a.negocio,
    titulo: a.titulo,
    descricao: a.descricao,
    preco_venda: texto(a.preco_venda),
    preco_aluguel: texto(a.preco_aluguel),
    periodo_aluguel: a.periodo_aluguel,
    condominio: texto(a.condominio),
    iptu: texto(a.iptu),
    iptu_periodo: a.iptu_periodo,
    area_util: texto(a.area_util),
    area_total: texto(a.area_total),
    largura_terreno: formatarMetros(a.largura_terreno ?? null),
    comprimento_terreno: formatarMetros(a.comprimento_terreno ?? null),
    quartos: texto(a.quartos),
    suites: texto(a.suites),
    banheiros: texto(a.banheiros),
    vagas: texto(a.vagas),
    caracteristicas: a.caracteristicas ?? [],
    cep: formatarCep(a.cep),
    estado: a.estado ?? '',
    cidade: a.cidade ?? '',
    bairro: a.bairro ?? '',
    endereco: a.endereco ?? '',
    numero: a.numero ?? '',
    complemento: a.complemento ?? '',
    mostrar_endereco: a.mostrar_endereco,
    video_youtube: a.video_youtube ?? '',
    proprietario: a.proprietario_id
      ? { id: a.proprietario_id, nome: a.proprietario_nome ?? 'Proprietário' }
      : null,
    ficha: fichaDoBanco(a.ficha),
  };
}

function dadosDe(v: Valores): DadosDoAnuncio {
  const c = camposDoTipo(v.tipo);
  return {
    tipo: v.tipo,
    negocio: v.negocio,
    titulo: v.titulo.trim(),
    descricao: v.descricao.trim(),
    preco_venda: lerValor(v.preco_venda),
    preco_aluguel: lerValor(v.preco_aluguel),
    periodo_aluguel: v.periodo_aluguel,
    condominio: lerValor(v.condominio, true),
    iptu: lerValor(v.iptu, true),
    iptu_periodo: v.iptu_periodo,
    // O que o tipo não mostra vai vazio (17/12/2026): um terreno não leva ao portal
    // os quartos que sobraram de quando o anúncio era casa.
    area_util: c.areaUtil ? lerInteiro(v.area_util) || null : null,
    area_total: lerInteiro(v.area_total) || null,
    largura_terreno: c.medidas ? (lerMetros(v.largura_terreno) ?? null) : null,
    comprimento_terreno: c.medidas ? (lerMetros(v.comprimento_terreno) ?? null) : null,
    quartos: c.quartos ? lerInteiro(v.quartos) : null,
    suites: c.suites ? lerInteiro(v.suites) : null,
    banheiros: c.banheiros ? lerInteiro(v.banheiros) : null,
    vagas: c.vagas ? lerInteiro(v.vagas) : null,
    caracteristicas: caracteristicasParaSalvar(v.caracteristicas, v.tipo),
    cep: ouNulo(v.cep.replace(/\D/g, '')),
    estado: ouNulo(v.estado.toUpperCase()),
    cidade: ouNulo(v.cidade),
    bairro: ouNulo(v.bairro),
    endereco: ouNulo(v.endereco),
    numero: ouNulo(v.numero),
    complemento: ouNulo(v.complemento),
    mostrar_endereco: v.mostrar_endereco,
    video_youtube: ouNulo(v.video_youtube),
    proprietario_id: v.proprietario?.id ?? null,
    ficha: fichaParaSalvar(v.ficha, v.tipo, v.negocio),
  };
}

/** "hoje às 15:32" ou "em 28/12 às 09:10", na hora de Natal. */
function quandoFoi(em: number): string {
  const fuso = { timeZone: 'America/Fortaleza' } as const;
  const dia = (d: Date) =>
    d.toLocaleDateString('pt-BR', { ...fuso, day: '2-digit', month: '2-digit' });
  const hora = new Date(em).toLocaleTimeString('pt-BR', {
    ...fuso,
    hour: '2-digit',
    minute: '2-digit',
  });
  const oDia = dia(new Date(em));
  return `${oDia === dia(new Date()) ? 'hoje' : `em ${oDia}`} às ${hora}`;
}

/** O que o formulário confere antes de mandar: só o que o banco recusaria com erro, e não com pendência. */
function conferir(v: Valores): { campo: keyof Valores; mensagem: string } | null {
  const cep = v.cep.replace(/\D/g, '');
  if (cep !== '' && cep.length !== 8) return { campo: 'cep', mensagem: 'O CEP tem 8 números.' };
  if (v.estado.trim() !== '' && !/^[A-Za-z]{2}$/.test(v.estado.trim()))
    return { campo: 'estado', mensagem: 'Use a sigla do estado, como RN.' };
  const medidas = camposDoTipo(v.tipo).medidas;
  if (medidas && lerMetros(v.largura_terreno) === undefined)
    return { campo: 'largura_terreno', mensagem: 'Escreva em metros, como 12 ou 12,5.' };
  if (medidas && lerMetros(v.comprimento_terreno) === undefined)
    return { campo: 'comprimento_terreno', mensagem: 'Escreva em metros, como 30 ou 30,5.' };
  if (v.titulo.length > 100)
    return { campo: 'titulo', mensagem: 'O título vai até 100 caracteres.' };
  if (v.descricao.length > 3000)
    return { campo: 'descricao', mensagem: 'A descrição vai até 3.000 caracteres.' };
  return null;
}

type DadosDoEditor = NonNullable<Awaited<ReturnType<typeof carregarAnuncio>>>;

/** O que o "Novo anúncio" já sabe, depois de conferir se o imóvel existe (18/11/2026). */
export type InicioDoAnuncio = Partial<
  Pick<Valores, 'tipo' | 'cidade' | 'bairro' | 'area_util' | 'area_total'>
>;

export function EditorDeAnuncio({
  id,
  podePublicar,
  inicio,
  usuarioId,
}: {
  id: string | null;
  podePublicar: boolean;
  /** De quem é o texto que fica guardado neste aparelho até o salvar. */
  usuarioId: string;
  inicio?: InicioDoAnuncio;
}) {
  const consulta = useQuery({
    queryKey: [...CHAVE_DOS_ANUNCIOS, 'um', id],
    queryFn: () => carregarAnuncio(id!),
    enabled: id !== null,
  });

  if (id !== null && consulta.isPending) {
    return (
      <div className="flex w-full max-w-5xl flex-col gap-4" aria-busy="true">
        <Skeleton className="h-10 w-64 rounded-lg" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }
  if (id !== null && (consulta.isError || !consulta.data)) {
    return (
      <div className="flex w-full max-w-3xl flex-col gap-3">
        <Voltar />
        <p className="text-sm text-muted-foreground">
          {consulta.isError
            ? 'O anúncio não carregou. Recarregue a página.'
            : 'Não achei este anúncio.'}
        </p>
      </div>
    );
  }
  return (
    <Editor
      id={id}
      podePublicar={podePublicar}
      dados={consulta.data ?? null}
      inicio={inicio}
      usuarioId={usuarioId}
    />
  );
}

/**
 * O editor só nasce com o anúncio na mão, e o formulário já começa com os
 * valores dele. Antes ele começava com os do anúncio novo e trocava logo em
 * seguida: um seletor que muda antes de as opções dele existirem se esvazia
 * sozinho e marca o formulário como mexido (medido em 10/11/2026: o Tipo abria
 * em branco e o salvar era recusado por tipo vazio).
 */
function Editor({
  id,
  podePublicar,
  dados,
  inicio,
  usuarioId,
}: {
  id: string | null;
  podePublicar: boolean;
  usuarioId: string;
  dados: DadosDoEditor | null;
  inicio?: InicioDoAnuncio;
}) {
  const router = useRouter();
  const cliente = useQueryClient();
  const canalPro = useQuery({ queryKey: CHAVE_DO_CANAL_PRO, queryFn: carregarCanalPro });
  // A prévia do código de cada tag, só enquanto a tag ainda pode ser marcada.
  const proximos = useQuery({
    queryKey: [...CHAVE_DOS_ANUNCIOS, 'proximos-codigos'],
    queryFn: carregarProximosCodigos,
    enabled: dados === null || tagTrocavel(dados.anuncio),
  });
  const form = useForm<Valores>({
    defaultValues: dados ? valoresDe(dados.anuncio) : { ...VAZIO, ...inicio },
  });
  const [salvando, setSalvando] = useState(false);
  const [agindo, setAgindo] = useState<null | 'publicar' | 'tirar' | 'destaque' | 'excluir'>(null);
  const [excluir, setExcluir] = useState(false);

  // O formulário segue o banco enquanto a pessoa não mexeu; depois de mexer,
  // só um salvar o realinha (`reset` no fim de `salvar`).
  const { reset, formState } = form;
  useEffect(() => {
    if (dados && !formState.isDirty) reset(valoresDe(dados.anuncio));
  }, [dados, formState.isDirty, reset]);

  const anuncio = dados?.anuncio ?? null;
  const pendencias = dados?.pendencias ?? [];
  const excluido = anuncio?.excluido_em != null;
  const editavel = !excluido && (anuncio?.situacao !== 'no_ar' || podePublicar);

  // O painel "O que o cliente vai perguntar" (17/12/2026): os campos de sempre
  // que o cliente pergunta, e depois as perguntas da ficha deste tipo.
  const visto = useWatch({ control: form.control });
  // O que foi digitado e não foi salvo sobrevive à troca de tela (30/12/2026).
  const guardado = useRascunhoDoAnuncio({
    dono: usuarioId,
    id,
    base: anuncio ? anuncio.updated_at : JSON.stringify(inicio ?? {}),
    vazio: VAZIO,
    form,
    vistos: visto,
  });
  const tipoVisto = tipoDeImovel(visto.tipo ?? 'apartamento');
  const camposVistos = camposDoTipo(tipoVisto.id);
  const familiaVista = familiaDoTipo(tipoVisto.id);
  const linhaDoCampo = (curta: string, campo: keyof Valores): LinhaDoPainel => ({
    curta,
    feita: String(visto[campo] ?? '').trim() !== '',
    ir: () => form.setFocus(campo),
  });
  const linhasDoPainel: LinhaDoPainel[] = [
    visto.negocio === 'aluguel'
      ? linhaDoCampo('Valor do aluguel', 'preco_aluguel')
      : linhaDoCampo('Preço', 'preco_venda'),
    linhaDoCampo('Condomínio', 'condominio'),
    linhaDoCampo('IPTU', 'iptu'),
    linhaDoCampo('Tamanho', tipoVisto.area === 'total' ? 'area_total' : 'area_util'),
    ...(familiaVista === 'terreno' ? [linhaDoCampo('Medidas', 'largura_terreno')] : []),
    ...(camposVistos.quartos && familiaVista !== 'comercial'
      ? [linhaDoCampo('Quartos e suítes', 'quartos')]
      : []),
    ...(camposVistos.vagas ? [linhaDoCampo('Vagas', 'vagas')] : []),
    linhaDoCampo('Bairro', 'bairro'),
    ...linhasDaFicha(
      perguntasDaTela(tipoVisto.id, visto.negocio ?? 'venda'),
      (visto.ficha ?? {}) as FichaDoAnuncio,
    ),
  ];

  // O plano do Canal Pro (migração 20261104180000): quem recusa é o banco; a
  // tela só avisa antes do clique. No ar, este anúncio já está na conta; fora
  // do ar, também está quando o relatório o traz ativo (20261111203000).
  const plano = canalPro.data?.plano ?? null;
  const noAr = anuncio?.situacao === 'no_ar';
  const ocupaVaga = dados?.ocupaVagaPeloRelatorio ?? false;
  const { semVaga, semDestaque, destaqueBarrado } = travasDoPlano(plano, {
    situacao: anuncio?.situacao ?? 'rascunho',
    destaque: anuncio?.destaque ?? 'padrao',
    ocupaVagaPeloRelatorio: ocupaVaga,
    destaqueNoRelatorio: dados?.destaqueNoRelatorio ?? false,
  });

  function atualizar() {
    void cliente.invalidateQueries({ queryKey: CHAVE_DOS_ANUNCIOS });
  }

  async function salvar(v: Valores): Promise<boolean> {
    const erro = conferir(v);
    if (erro) {
      form.setError(erro.campo, { message: erro.mensagem });
      form.setFocus(erro.campo);
      return false;
    }
    setSalvando(true);
    const r = await salvarAnuncio(id, dadosDe(v));
    setSalvando(false);
    if (!r.ok) {
      toast.error('Não deu para salvar.', {
        description:
          r.pendencias && r.pendencias.length
            ? `${fraseDaRecusa(r.motivo)} Falta: ${r.pendencias.join(', ')}.`
            : fraseDaRecusa(r.motivo),
        duration: 10_000,
      });
      return false;
    }
    guardado.esquecer();
    reset(v);
    atualizar();
    if (id === null) {
      toast.success(`Rascunho ${r.codigo} criado. Agora ponha as fotos.`);
      router.replace(`/anuncios/${r.id}`);
    } else if (anuncio && r.codigo !== anuncio.codigo) {
      toast.success(`Salvo. O código agora é ${r.codigo}.`);
    } else {
      toast.success(r.pendencias.length ? 'Salvo. Ainda falta o que está na lista.' : 'Salvo.');
    }
    return true;
  }

  async function publicar() {
    if (!anuncio) return;
    if (formState.isDirty) {
      const ok = await salvar(form.getValues());
      if (!ok) return;
    }
    setAgindo('publicar');
    const r = await publicarAnuncio(anuncio.id);
    setAgindo(null);
    atualizar();
    if (!r.ok) {
      toast.error('Ainda não dá para pôr no ar.', {
        description: r.pendencias?.length
          ? `Falta: ${r.pendencias.join(', ')}.`
          : fraseDaRecusa(r.motivo),
      });
      return;
    }
    toast.success('No ar. Entra no portal na próxima leitura do Grupo OLX (a cada 12 horas).');
  }

  async function tirar() {
    if (!anuncio) return;
    setAgindo('tirar');
    const r = await tirarDoAr(anuncio.id);
    setAgindo(null);
    atualizar();
    if (!r.ok) toast.error('Não deu para tirar do ar.', { description: fraseDaRecusa(r.motivo) });
    else toast.success('Fora do ar. Sai do portal na próxima leitura do Grupo OLX.');
  }

  async function trocarDestaque(destaque: Destaque) {
    if (!anuncio) return;
    setAgindo('destaque');
    const r = await escolherDestaque(anuncio.id, destaque);
    setAgindo(null);
    atualizar();
    if (!r.ok) toast.error('O destaque não mudou.', { description: fraseDaRecusa(r.motivo) });
  }

  async function confirmarExclusao(motivo: string) {
    if (!anuncio) return;
    setAgindo('excluir');
    const r = await excluirAnuncio(anuncio.id, motivo);
    setAgindo(null);
    if (!r.ok) {
      toast.error('Não deu para excluir.', { description: fraseDaRecusa(r.motivo) });
      return;
    }
    setExcluir(false);
    atualizar();
    toast.success(`${anuncio.codigo} excluído. Ele está em Anúncios → Excluídos.`);
    router.push('/anuncios');
  }

  return (
    <div className="flex w-full max-w-5xl flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Voltar />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="min-w-0 font-heading text-[28px] leading-tight font-normal tracking-[-0.02em] break-words">
            {anuncio ? anuncio.titulo.trim() || 'Anúncio sem título' : 'Novo anúncio'}
          </h1>
          {anuncio ? (
            <>
              <Badge variant={anuncio.situacao === 'no_ar' ? 'default' : 'outline'}>
                {excluido ? 'Excluído' : SITUACOES[anuncio.situacao]}
              </Badge>
              <span className="text-sm text-muted-foreground numerico">{anuncio.codigo}</span>
            </>
          ) : null}
        </div>
      </header>

      {guardado.aviso && editavel ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl bg-morno-fundo px-4 py-3 text-sm text-morno-texto sm:flex-row sm:items-center sm:justify-between"
        >
          <p>
            {guardado.aviso.tipo === 'recuperado'
              ? `Voltou o que você tinha preenchido ${quandoFoi(guardado.aviso.em)}. Ainda não foi salvo.`
              : anuncio
                ? `Você tinha mudanças não salvas de ${quandoFoi(guardado.aviso.em)}, mas o anúncio mudou depois disso.`
                : `Você tinha outro anúncio começado ${quandoFoi(guardado.aviso.em)}, que não foi salvo.`}
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            {guardado.aviso.tipo === 'mudou' ? (
              <Button
                type="button"
                variant="outline"
                className="toque h-11 bg-card text-foreground md:h-9"
                onClick={guardado.usar}
              >
                {anuncio ? 'Usar as minhas' : 'Continuar aquele'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              className="toque h-11 text-morno-texto md:h-9"
              onClick={guardado.descartar}
            >
              {guardado.aviso.tipo === 'recuperado' && !anuncio ? 'Começar do zero' : 'Descartar'}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form
          onSubmit={form.handleSubmit((v) => void salvar(v))}
          className="order-2 flex min-w-0 flex-col gap-5 lg:order-1"
        >
          <fieldset disabled={!editavel || salvando} className="flex min-w-0 flex-col gap-5">
            <Formulario
              form={form}
              codigo={{
                atual: anuncio?.codigo ?? null,
                trocavel: anuncio ? tagTrocavel(anuncio) : true,
                foiAoAr: anuncio?.publicado_em != null,
                proximos: proximos.data,
              }}
            />
          </fieldset>

          <Secao titulo="Fotos">
            {anuncio ? (
              <FotosDoAnuncio
                anuncioId={anuncio.id}
                fotos={dados?.fotos ?? []}
                editavel={editavel}
                aoMudar={atualizar}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                As fotos entram depois do primeiro salvar: é ele que cria o rascunho.
              </p>
            )}
          </Secao>

          {/* O rodapé do Salvar gruda ACIMA da barra inferior no celular (16/11/2026):
              com `bottom-0` ele grudava atrás dela (a barra é fixa, z-30), e quem
              preenchia o anúncio no local do imóvel não via o botão até o fim da
              página. Mesma medida da barra de lote da Revisão; no computador não há
              barra, e ele volta ao `bottom-0`. Fica de ponta a ponta (-mx-4) com o
              traço em cima, para não parecer um campo a mais do formulário. */}
          {editavel ? (
            <div className="sticky bottom-[calc(var(--altura-barra-inferior)+var(--area-segura-inferior))] z-20 -mx-4 flex gap-2 border-t border-hairline bg-background/95 px-4 py-3 backdrop-blur md:bottom-0 md:z-10 md:-mx-1 md:border-t-0 md:bg-background/90 md:px-1">
              <Button
                type="submit"
                disabled={salvando}
                className="toque h-11 flex-1 md:h-9 md:flex-none"
              >
                {salvando ? 'Salvando...' : anuncio ? 'Salvar' : 'Salvar e pôr as fotos'}
              </Button>
              {formState.isDirty && anuncio ? (
                <Button
                  type="button"
                  variant="outline"
                  className="toque h-11 md:h-9"
                  onClick={() => reset(valoresDe(anuncio))}
                >
                  Desfazer
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>

        <aside className="order-1 flex flex-col gap-4 lg:order-2">
          <div className="sombra-base flex flex-col gap-3 rounded-xl bg-card p-5 lg:sticky lg:top-4">
            {!anuncio ? (
              <p className="text-sm text-muted-foreground">
                Preencha o que souber e salve. O rascunho fica guardado, e daqui o CRM diz o que
                falta para o portal aceitar.
              </p>
            ) : excluido ? (
              <p className="text-sm text-muted-foreground">
                Este anúncio foi excluído e saiu do arquivo do Canal Pro. Para voltar, restaure em
                Anúncios → Excluídos.
              </p>
            ) : (
              <>
                {pendencias.length && noAr ? (
                  // No ar com pendência: o arquivo o pula, e o portal o tira na
                  // leitura seguinte (11/11/2026). Antes disso era calado.
                  <div className="flex flex-col gap-1.5">
                    <p className="text-sm font-medium text-destructive-texto">
                      No ar no CRM, mas fora do arquivo. Falta:
                    </p>
                    <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted-foreground">
                      {pendencias.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">
                      O arquivo do Canal Pro só leva anúncio sem pendência.{' '}
                      {consequenciaForaDoArquivo(canalPro.data?.ultimaLeitura?.em ?? null)} Complete
                      o que falta, ou tire do ar.
                    </p>
                  </div>
                ) : pendencias.length ? (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-sm font-medium">Para ir ao ar, falta:</p>
                    <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted-foreground">
                      {pendencias.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                ) : anuncio.situacao === 'no_ar' ? (
                  <SituacaoNoPortal
                    mudouEm={anuncio.updated_at}
                    ultimaLeitura={canalPro.data?.ultimaLeitura ?? null}
                  />
                ) : (
                  <p className="flex items-center gap-1.5 text-sm">
                    <CircleCheck className="size-4" aria-hidden="true" />
                    Pronto para ir ao ar.
                  </p>
                )}
                {formState.isDirty ? (
                  <p className="text-xs text-muted-foreground">Há mudanças ainda não salvas.</p>
                ) : null}
                {anuncio.codigo_no_canal_pro === anuncio.codigo ? (
                  <p className="text-xs text-muted-foreground">
                    Trazido do Canal Pro com o mesmo código. O relatório não traz fotos, descrição
                    nem CEP: complete aqui. Quando o Canal Pro passar a ler o arquivo do CRM, é este
                    que vale no portal.
                  </p>
                ) : anuncio.codigo_no_canal_pro ? (
                  <p className="text-xs text-muted-foreground">
                    Trazido do anúncio{' '}
                    <span className="numerico">{anuncio.codigo_no_canal_pro}</span> do Canal Pro,
                    com outro código. O relatório não traz fotos, descrição nem CEP: complete aqui.
                    Para ir ao ar, o original precisa sair do ar antes (em Anúncios, &ldquo;Como
                    tirar do ar&rdquo;), senão o Grupo OLX recusa por duplicidade.
                  </p>
                ) : null}

                {podePublicar ? (
                  <div className="flex flex-col gap-3 border-t border-hairline pt-3">
                    {anuncio.situacao === 'no_ar' ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="toque h-11 md:h-9"
                        disabled={agindo !== null}
                        onClick={() => void tirar()}
                      >
                        <CloudOff aria-hidden="true" />
                        {agindo === 'tirar' ? 'Tirando...' : 'Tirar do ar'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        className="toque h-11 md:h-9"
                        disabled={
                          agindo !== null ||
                          salvando ||
                          semVaga ||
                          destaqueBarrado ||
                          (pendencias.length > 0 && !formState.isDirty)
                        }
                        onClick={() => void publicar()}
                      >
                        <CloudUpload aria-hidden="true" />
                        {agindo === 'publicar'
                          ? 'Pondo no ar...'
                          : formState.isDirty
                            ? 'Salvar e pôr no ar'
                            : 'Pôr no ar'}
                      </Button>
                    )}
                    {!noAr && plano?.anuncios != null ? (
                      <p className="text-xs text-muted-foreground">
                        {semVaga
                          ? `Plano cheio: ${plano.anunciosEmUso} de ${plano.anuncios} anúncios no ar. Para pôr este, tire outro do ar (no CRM ou um dos que estão no Canal Pro por fora dele).`
                          : destaqueBarrado
                            ? `Os destaques do plano estão em uso (${plano.destaquesEmUso} de ${plano.destaques}). Ponha este como Padrão para ir ao ar.`
                            : ocupaVaga
                              ? `Vagas do plano em uso: ${plano.anunciosEmUso} de ${plano.anuncios}, contando este, que já está no portal pelo sistema atual: pôr no ar pelo CRM não gasta vaga nova.`
                              : `Vagas do plano em uso: ${plano.anunciosEmUso} de ${plano.anuncios}.`}
                      </p>
                    ) : null}
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="destaque-do-anuncio">Destaque no portal</Label>
                      <Select
                        value={anuncio.destaque}
                        onValueChange={(d) => void trocarDestaque(d as Destaque)}
                        disabled={agindo !== null}
                      >
                        <SelectTrigger id="destaque-do-anuncio" className="h-11 w-full md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DESTAQUES.filter((d) => !d.zapMais || d.id === anuncio.destaque).map(
                            (d) => (
                              <SelectItem
                                key={d.id}
                                value={d.id}
                                disabled={
                                  semDestaque && d.id !== 'padrao' && d.id !== anuncio.destaque
                                }
                              >
                                {d.rotulo}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        {DESTAQUES.find((d) => d.id === anuncio.destaque)?.dica}{' '}
                        {plano?.destaques != null
                          ? `Destaques do plano em uso: ${plano.destaquesEmUso} de ${plano.destaques}. ${DESTACADOR_AUTOMATICO}`
                          : 'O destaque gasta a cota do plano do Canal Pro.'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="toque h-11 w-fit md:h-9"
                      disabled={agindo !== null}
                      onClick={() => setExcluir(true)}
                    >
                      <Trash2 aria-hidden="true" />
                      Excluir anúncio
                    </Button>
                  </div>
                ) : (
                  <p className="border-t border-hairline pt-3 text-xs text-muted-foreground">
                    {anuncio.situacao === 'no_ar'
                      ? 'Este anúncio está no ar: só admin e gestor mexem nele.'
                      : 'Quem põe no ar e escolhe o destaque é a gestão. Quando estiver pronto, avise um gestor.'}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="hidden lg:block">
            <PainelDoCliente linhas={linhasDoPainel} />
          </div>
        </aside>
      </div>

      <DialogoExcluir
        aberto={excluir}
        aoFechar={() => setExcluir(false)}
        titulo={`Excluir ${anuncio?.codigo ?? 'o anúncio'}`}
        descricao={
          <>
            <p>
              O anúncio sai da lista e do arquivo do Canal Pro; se estiver no ar, sai do portal na
              próxima leitura do Grupo OLX.
            </p>
            <p>
              Nada é apagado: ele fica em Anúncios → Excluídos e volta, fora do ar, pelo Restaurar.
            </p>
          </>
        }
        rotuloConfirmar="Excluir"
        motivo="obrigatorio"
        exemploDeMotivo="Imóvel vendido"
        ocupado={agindo === 'excluir'}
        aoConfirmar={(m) => void confirmarExclusao(m)}
      />
    </div>
  );
}

function Voltar() {
  return (
    <Link
      href="/anuncios"
      className="toque inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-0"
    >
      <ChevronLeft className="size-4" aria-hidden="true" />
      Anúncios
    </Link>
  );
}

function Secao({
  titulo,
  dica,
  children,
}: {
  titulo: string;
  dica?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="sombra-base flex min-w-0 flex-col gap-4 rounded-xl bg-card p-5 md:p-6">
      <div>
        <h2 className="text-base font-medium">{titulo}</h2>
        {dica ? <p className="text-sm text-muted-foreground">{dica}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Campo({
  id,
  rotulo,
  dica,
  erro,
  className,
  children,
}: {
  id: string;
  rotulo: string;
  dica?: React.ReactNode;
  erro?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {erro ? (
        <p className="text-xs text-destructive-texto" role="alert">
          {erro}
        </p>
      ) : dica ? (
        <p className="text-xs text-muted-foreground">{dica}</p>
      ) : null}
    </div>
  );
}

const ENTRADA = 'h-11 md:h-9';

/**
 * O código do anúncio (10/11/2026): a tag sai sozinha do tipo (terreno → TE,
 * sala → SA, residencial → IM, comercial → CO) e o número é o próximo livre.
 * Quem dá o código é o banco, ao salvar; aqui é prévia. Com o código fixo (já
 * foi ao ar, ou veio de fora), só mostra o código e o porquê.
 */
function CampoDoCodigo({
  id,
  tipo,
  codigo,
}: {
  id: string;
  tipo: string;
  codigo: CodigoDoFormulario;
}) {
  if (codigo.atual !== null && !codigo.trocavel) {
    return (
      <Campo
        id={id}
        rotulo="Código"
        dica={
          codigo.foiAoAr
            ? 'Não muda depois de ir ao ar: é ele que liga o anúncio ao portal.'
            : 'Veio de fora com o código de lá, que não muda: é ele que liga o anúncio ao que já está no portal.'
        }
      >
        <Input id={id} value={codigo.atual} readOnly className={cn(ENTRADA, 'numerico bg-muted')} />
      </Campo>
    );
  }

  const tag = tagDoTipo(tipo);
  // O tipo pede a tag que o código já tem: fica o código dele.
  const fica = codigo.atual !== null && tagDoCodigo(codigo.atual) === tag;
  const vaiSair = fica ? codigo.atual : codigo.proximos?.[tag];
  const dica =
    codigo.atual === null
      ? `Sai sozinho do tipo: ${tag} e o próximo número livre.`
      : fica
        ? 'Segue o tipo enquanto for rascunho e nunca tiver ido ao ar.'
        : `O tipo pede ${tag}: ao salvar, o código passa de ${codigo.atual} para ${vaiSair ?? `${tag} e o próximo número livre`}.`;

  return (
    <Campo id={id} rotulo="Código" dica={dica}>
      <Input
        id={id}
        value={vaiSair ?? `${tag}…`}
        readOnly
        aria-live="polite"
        className={cn(ENTRADA, 'numerico bg-muted')}
      />
    </Campo>
  );
}

const CAIXA_DE_TEXTO =
  'w-full rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm';

/** Os campos, em blocos na ordem em que a pessoa pensa o anúncio. */
type CodigoDoFormulario = {
  /** O código do anúncio aberto; null no anúncio novo. */
  atual: string | null;
  /** Se o código ainda segue o tipo (`tagTrocavel`); no anúncio novo, sempre. */
  trocavel: boolean;
  foiAoAr: boolean;
  /** A prévia do próximo código de cada tag. */
  proximos: Partial<Record<TagDoCodigo, string>> | undefined;
};

function Formulario({
  form,
  codigo,
}: {
  form: UseFormReturn<Valores>;
  codigo: CodigoDoFormulario;
}) {
  const id = useId();
  const { register, control, watch, formState, setValue, getValues } = form;
  const tipo = tipoDeImovel(watch('tipo'));
  const campos = camposDoTipo(tipo.id);
  const negocio = watch('negocio');
  const titulo = watch('titulo');
  const descricao = watch('descricao');
  const erros = formState.errors;
  const precoVenda = formatarPreco(lerValor(watch('preco_venda')));
  const precoAluguel = formatarPreco(lerValor(watch('preco_aluguel')));
  const largura = lerMetros(watch('largura_terreno')) ?? null;
  const comprimento = lerMetros(watch('comprimento_terreno')) ?? null;
  const areaPelasMedidas = areaDasMedidas(largura, comprimento);
  const areaTotal = lerInteiro(watch('area_total'));
  const ficha = watch('ficha');
  const familia = familiaDoTipo(tipo.id);
  const mudarFicha = (chave: string, valor: string | string[]) =>
    setValue('ficha', { ...getValues('ficha'), [chave]: valor }, { shouldDirty: true });
  const blocoDaFicha = (bloco: 'valores' | 'endereco' | 'imovel' | 'situacao' | 'aluguel') => (
    <CamposDaFicha
      bloco={bloco}
      tipo={tipo.id}
      negocio={negocio}
      ficha={ficha}
      aoMudar={mudarFicha}
    />
  );
  const totalDoInquilino =
    (lerValor(watch('preco_aluguel')) ?? 0) +
    (lerValor(watch('condominio'), true) ?? 0) +
    (watch('iptu_periodo') === 'mensal'
      ? (lerValor(watch('iptu'), true) ?? 0)
      : (lerValor(watch('iptu'), true) ?? 0) / 12);

  // O CEP preenche rua, bairro, cidade e estado pelo ViaCEP (serviço público dos
  // Correios, só com o CEP), sem apagar o que a pessoa já escreveu.
  async function completarPeloCep() {
    const cep = getValues('cep').replace(/\D/g, '');
    if (cep.length !== 8) return;
    try {
      const resposta = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const r = (await resposta.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (r.erro) return;
      const preencher = (campo: 'endereco' | 'bairro' | 'cidade' | 'estado', valor?: string) => {
        if (valor && getValues(campo).trim() === '') setValue(campo, valor, { shouldDirty: true });
      };
      if (r.localidade && r.localidade !== getValues('cidade'))
        setValue('cidade', r.localidade, { shouldDirty: true });
      if (r.uf && r.uf !== getValues('estado')) setValue('estado', r.uf, { shouldDirty: true });
      preencher('endereco', r.logradouro);
      preencher('bairro', r.bairro);
    } catch {
      // Sem internet ou sem o serviço: a pessoa preenche à mão.
    }
  }

  return (
    <>
      <Secao titulo="O imóvel">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id={`${id}-tipo`} rotulo="Tipo">
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={`${id}-tipo`} className="h-11 w-full md:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(['Residencial', 'Comercial'] as const).map((grupo) => (
                      <SelectGroup key={grupo}>
                        <SelectLabel>{grupo}</SelectLabel>
                        {TIPOS_DE_IMOVEL.filter((t) => t.grupo === grupo).map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.rotulo}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id={`${id}-negocio`} rotulo="Para">
            <Controller
              control={control}
              name="negocio"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={`${id}-negocio`} className="h-11 w-full md:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NEGOCIOS.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <CampoDoCodigo id={`${id}-codigo`} tipo={tipo.id} codigo={codigo} />
        </div>
        <Proprietario form={form} />
      </Secao>

      <Secao titulo="Valores" dica="Em reais, sem centavos: é como o portal aceita.">
        <div className="grid gap-4 sm:grid-cols-2">
          {negocio !== 'aluguel' ? (
            <Campo id={`${id}-venda`} rotulo="Preço de venda" dica={precoVenda ?? undefined}>
              <Input
                id={`${id}-venda`}
                inputMode="numeric"
                placeholder="450000"
                className={ENTRADA}
                {...register('preco_venda')}
              />
            </Campo>
          ) : null}
          {negocio !== 'venda' ? (
            <div className="flex min-w-0 gap-2">
              <Campo
                id={`${id}-aluguel`}
                rotulo="Aluguel"
                dica={precoAluguel ?? undefined}
                className="flex-1"
              >
                <Input
                  id={`${id}-aluguel`}
                  inputMode="numeric"
                  placeholder="3200"
                  className={ENTRADA}
                  {...register('preco_aluguel')}
                />
              </Campo>
              <Campo id={`${id}-periodo`} rotulo="Cobrado" className="w-36">
                <Controller
                  control={control}
                  name="periodo_aluguel"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id={`${id}-periodo`} className="h-11 w-full md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PERIODOS.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.rotulo}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Campo>
            </div>
          ) : null}
          <Campo
            id={`${id}-cond`}
            rotulo="Condomínio por mês"
            dica="0 se for isento; vazio se não houver."
          >
            <Input
              id={`${id}-cond`}
              inputMode="numeric"
              className={ENTRADA}
              {...register('condominio')}
            />
          </Campo>
          <div className="flex min-w-0 gap-2">
            <Campo id={`${id}-iptu`} rotulo="IPTU" className="flex-1">
              <Input
                id={`${id}-iptu`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('iptu')}
              />
            </Campo>
            <Campo id={`${id}-iptu-p`} rotulo="Por" className="w-28">
              <Controller
                control={control}
                name="iptu_periodo"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id={`${id}-iptu-p`} className="h-11 w-full md:h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="anual">Ano</SelectItem>
                      <SelectItem value="mensal">Mês</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          </div>
        </div>
        {blocoDaFicha('valores')}
      </Secao>

      <Secao titulo="Tamanho">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {campos.areaUtil ? (
            <Campo
              id={`${id}-util`}
              rotulo={campos.medidas ? 'Área construída (m²)' : 'Área útil (m²)'}
              dica={tipo.area === 'util' ? 'O portal pede.' : 'Opcional neste tipo.'}
            >
              <Input
                id={`${id}-util`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('area_util')}
              />
            </Campo>
          ) : null}
          <Campo
            id={`${id}-total`}
            rotulo={campos.medidas ? 'Área do terreno (m²)' : 'Área total (m²)'}
            dica={tipo.area === 'total' ? 'O portal pede.' : 'Opcional.'}
          >
            <Input
              id={`${id}-total`}
              inputMode="numeric"
              className={ENTRADA}
              {...register('area_total')}
            />
          </Campo>
          {campos.quartos ? (
            <Campo
              id={`${id}-quartos`}
              rotulo="Quartos"
              dica={tipo.pedeQuartos ? 'O portal pede.' : undefined}
            >
              <Input
                id={`${id}-quartos`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('quartos')}
              />
            </Campo>
          ) : null}
          {campos.suites ? (
            <Campo id={`${id}-suites`} rotulo="Suítes">
              <Input
                id={`${id}-suites`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('suites')}
              />
            </Campo>
          ) : null}
          {campos.banheiros ? (
            <Campo
              id={`${id}-banheiros`}
              rotulo="Banheiros"
              dica={tipo.pedeBanheiros ? 'O portal pede.' : undefined}
            >
              <Input
                id={`${id}-banheiros`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('banheiros')}
              />
            </Campo>
          ) : null}
          {campos.vagas ? (
            <Campo id={`${id}-vagas`} rotulo={tipo.id === 'garagem' ? 'Vagas na garagem' : 'Vagas'}>
              <Input
                id={`${id}-vagas`}
                inputMode="numeric"
                className={ENTRADA}
                {...register('vagas')}
              />
            </Campo>
          ) : null}
        </div>
        {/* As medidas do terreno (16/11/2026): ficam no CRM, não vão ao portal. Só nos
            tipos que ficam sobre um lote (17/12/2026). */}
        {campos.medidas ? (
          <div role="group" aria-labelledby={`${id}-terreno`} className="flex flex-col gap-3">
            <p id={`${id}-terreno`} className="text-sm font-medium">
              Medidas do terreno
            </p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Campo
                id={`${id}-largura`}
                rotulo="Largura (m)"
                erro={erros.largura_terreno?.message}
                dica="A frente. Opcional."
              >
                <Input
                  id={`${id}-largura`}
                  inputMode="decimal"
                  placeholder="Ex.: 12,5"
                  className={ENTRADA}
                  {...register('largura_terreno')}
                />
              </Campo>
              <Campo
                id={`${id}-comprimento`}
                rotulo="Comprimento (m)"
                erro={erros.comprimento_terreno?.message}
                dica="Da frente ao fundo. Opcional."
              >
                <Input
                  id={`${id}-comprimento`}
                  inputMode="decimal"
                  placeholder="Ex.: 30"
                  className={ENTRADA}
                  {...register('comprimento_terreno')}
                />
              </Campo>
              {areaPelasMedidas !== null && largura !== null && comprimento !== null ? (
                <div className="col-span-2 flex min-w-0 flex-col items-start gap-1.5 sm:col-span-1 sm:pt-6">
                  <p className="text-sm">
                    {formatarMetros(largura)} × {formatarMetros(comprimento)} m ={' '}
                    <span className="font-medium">{areaPelasMedidas} m²</span>
                  </p>
                  {areaTotal === areaPelasMedidas ? (
                    <p className="text-xs text-muted-foreground">Já é a área do terreno.</p>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="toque h-10 px-3.5 md:h-7 md:px-2.5"
                      onClick={() =>
                        setValue('area_total', String(areaPelasMedidas), { shouldDirty: true })
                      }
                    >
                      {areaTotal === null
                        ? 'Usar na área do terreno'
                        : 'Trocar a área do terreno por esta'}
                    </Button>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </Secao>

      {/* No celular a grade também tem 6 colunas (16/11/2026): Cidade e Estado, e
          Número e Complemento, dividem a linha, como no papel. Antes era uma coluna
          só, e o bloco tinha oito campos empilhados para rolar no local do imóvel.
          Do `sm` para cima, as medidas de sempre. */}
      <Secao titulo="Endereço" dica="O portal pede CEP, estado, cidade e bairro.">
        <div className="grid grid-cols-6 gap-4">
          <Campo
            id={`${id}-cep`}
            rotulo="CEP"
            erro={erros.cep?.message}
            dica="Preenche a rua e o bairro."
            className="col-span-6 sm:col-span-2"
          >
            <Input
              id={`${id}-cep`}
              inputMode="numeric"
              placeholder="59090-000"
              className={ENTRADA}
              {...register('cep', { onBlur: () => void completarPeloCep() })}
            />
          </Campo>
          <Campo id={`${id}-cidade`} rotulo="Cidade" className="col-span-4 sm:col-span-3">
            <Input id={`${id}-cidade`} className={ENTRADA} {...register('cidade')} />
          </Campo>
          <Campo
            id={`${id}-uf`}
            rotulo="Estado"
            erro={erros.estado?.message}
            className="col-span-2 sm:col-span-1"
          >
            <Input
              id={`${id}-uf`}
              maxLength={2}
              autoCapitalize="characters"
              className={ENTRADA}
              {...register('estado')}
            />
          </Campo>
          <Campo id={`${id}-bairro`} rotulo="Bairro" className="col-span-6 sm:col-span-3">
            <Input id={`${id}-bairro`} className={ENTRADA} {...register('bairro')} />
          </Campo>
          <Campo id={`${id}-rua`} rotulo="Rua" className="col-span-6 sm:col-span-3">
            <Input id={`${id}-rua`} className={ENTRADA} {...register('endereco')} />
          </Campo>
          <Campo id={`${id}-numero`} rotulo="Número" className="col-span-2">
            <Input id={`${id}-numero`} className={ENTRADA} {...register('numero')} />
          </Campo>
          <Campo
            id={`${id}-compl`}
            rotulo="Complemento"
            dica="Não aparece no portal."
            className="col-span-4"
          >
            <Input
              id={`${id}-compl`}
              placeholder="Apto 1201, bloco B"
              className={ENTRADA}
              {...register('complemento')}
            />
          </Campo>
          <Campo id={`${id}-mostrar`} rotulo="O portal mostra" className="col-span-6">
            <Controller
              control={control}
              name="mostrar_endereco"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={`${id}-mostrar`} className="h-11 w-full md:h-9 sm:w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MOSTRAR_ENDERECO.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
        </div>
        {blocoDaFicha('endereco')}
      </Secao>

      <Secao
        titulo={`O que o cliente pergunta sobre ${NOME_DA_FAMILIA[familia]}`}
        dica="O que o cliente quer saber antes de visitar. Muda com o tipo e fica no CRM."
      >
        {blocoDaFicha('imovel')}
      </Secao>

      <Secao
        titulo="Documentação e situação"
        dica="Fica no CRM, não vai ao portal: o corretor responde na conversa."
      >
        {blocoDaFicha('situacao')}
      </Secao>

      {negocio !== 'venda' ? (
        <Secao titulo="Para quem aluga">
          {blocoDaFicha('aluguel')}
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">Total por mês para o inquilino</p>
            <p className="text-lg numerico">
              {totalDoInquilino > 0
                ? formatarPreco(Math.round(totalDoInquilino))
                : 'Preencha aluguel, condomínio e IPTU'}
            </p>
            <p className="text-xs text-muted-foreground">
              Aluguel + condomínio + IPTU (o anual dividido por 12).
            </p>
          </div>
        </Secao>
      ) : null}

      <Secao titulo="O texto do anúncio">
        <Campo
          id={`${id}-titulo`}
          rotulo="Título"
          erro={erros.titulo?.message}
          dica={<Contador valor={titulo.trim().length} minimo={10} maximo={100} />}
        >
          <Input
            id={`${id}-titulo`}
            maxLength={100}
            placeholder="Apartamento de 3 quartos com vista para o mar em Ponta Negra"
            className={ENTRADA}
            {...register('titulo')}
          />
        </Campo>
        <Campo
          id={`${id}-desc`}
          rotulo="Descrição"
          erro={erros.descricao?.message}
          dica={<Contador valor={descricao.trim().length} minimo={50} maximo={3000} />}
        >
          <textarea
            id={`${id}-desc`}
            rows={8}
            maxLength={3000}
            className={CAIXA_DE_TEXTO}
            {...register('descricao')}
          />
        </Campo>
        <Campo
          id={`${id}-video`}
          rotulo="Vídeo"
          dica="Só link do YouTube: é o único que o portal aceita."
        >
          <Input
            id={`${id}-video`}
            inputMode="url"
            autoCapitalize="none"
            placeholder="https://www.youtube.com/watch?v=..."
            className={ENTRADA}
            {...register('video_youtube')}
          />
        </Campo>
      </Secao>

      <Secao titulo="Características" dica="O que o portal usa nos filtros de busca.">
        <Controller
          control={control}
          name="caracteristicas"
          render={({ field }) => (
            <div className="flex flex-col gap-4">
              {caracteristicasDoTipo(tipo.id).map((grupo) => (
                <fieldset key={grupo.grupo} className="flex flex-col gap-2">
                  <legend className="mb-2 text-sm text-muted-foreground">{grupo.grupo}</legend>
                  <div className="flex flex-wrap gap-2">
                    {grupo.itens.map((item) => {
                      const marcada = field.value.includes(item.valor);
                      return (
                        <button
                          key={item.valor}
                          type="button"
                          aria-pressed={marcada}
                          onClick={() =>
                            field.onChange(
                              marcada
                                ? field.value.filter((v) => v !== item.valor)
                                : [...field.value, item.valor],
                            )
                          }
                          className={cn(
                            'toque h-11 rounded-full border px-3.5 text-sm transition-colors md:h-8',
                            'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50',
                            marcada
                              ? 'border-transparent bg-foreground text-background'
                              : 'border-hairline text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {item.rotulo}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          )}
        />
      </Secao>
    </>
  );
}

function Contador({ valor, minimo, maximo }: { valor: number; minimo: number; maximo: number }) {
  return (
    <span className={cn('numerico', valor > 0 && valor < minimo ? 'text-foreground' : undefined)}>
      {valor} de {minimo} a {maximo.toLocaleString('pt-BR')} caracteres
      {valor > 0 && valor < minimo ? `: faltam ${minimo - valor}` : ''}
    </span>
  );
}

/** O proprietário do imóvel, da base de Prospectados. Opcional: liga o anúncio à ficha. */
function Proprietario({ form }: { form: UseFormReturn<Valores> }) {
  const id = useId();
  const [busca, setBusca] = useState('');
  const atual = form.watch('proprietario');
  const resultados = useQuery({
    queryKey: ['anuncios', 'proprietarios', busca.trim()],
    queryFn: () => procurarProprietarios(busca),
    enabled: busca.trim().length >= 2,
  });

  if (atual) {
    return (
      <div className="flex flex-col gap-1.5">
        <Label>Proprietário</Label>
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={`/parceiros/${atual.id}`}
            className="min-w-0 text-sm break-words underline underline-offset-4"
          >
            {atual.nome}
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Tirar o proprietário"
            className="toque size-11 shrink-0 md:size-8"
            onClick={() => form.setValue('proprietario', null, { shouldDirty: true })}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-busca`}>Proprietário</Label>
      <Input
        id={`${id}-busca`}
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Procure pelo nome (opcional)"
        className={cn(ENTRADA, 'sm:max-w-sm')}
        autoComplete="off"
      />
      {busca.trim().length >= 2 ? (
        <ul className="flex flex-col gap-1 sm:max-w-sm">
          {resultados.isPending ? (
            <li className="text-xs text-muted-foreground">Procurando...</li>
          ) : (resultados.data ?? []).length === 0 ? (
            <li className="text-xs text-muted-foreground">Nenhum proprietário com esse nome.</li>
          ) : (
            resultados.data!.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="toque min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted md:min-h-0"
                  onClick={() => {
                    form.setValue('proprietario', p, { shouldDirty: true });
                    setBusca('');
                  }}
                >
                  {p.nome}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
