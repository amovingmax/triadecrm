'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  RECADO_TELEFONE_INVALIDO,
  toQuickCreateOrganizationArgs,
  type OrgKind,
  type QuickCreateOrganizationResult,
} from '@komune/schema';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type * as z from 'zod';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

import { EscolhaEmPilulas } from '@/components/conversas/perfil-da-conversa';
import {
  avisoDaIaNoParceiro,
  REGRA_DA_IA_NOS_PARCEIROS,
  TIPOS_DE_PARCERIA,
} from '@/components/conversas/perfil-regra';

import { CHAVE_CONSULTORIA, marcarParceirosComTag, recadoDaConsultoria } from './consultoria';
import { dicaDoTelefone, ROTULO_TIPO } from './formatos';
import { entradaDoCadastro, erroDoPerfil, nomeDoPerfil, tagDoPerfil } from './perfil-no-cadastro';
import { useEhCelular } from './usar-eh-celular';
import {
  FILTRO_DE_PERFIL,
  ROTULO_DO_NOVO,
  type Catalogos,
  type OpcaoCategoria,
  type PerfilDaLista,
} from './tipos';

type Entrada = z.input<ReturnType<typeof entradaDoCadastro>>;
type Validada = z.output<ReturnType<typeof entradaDoCadastro>>;

/** Cliente ou Parceiro: a primeira das duas perguntas do perfil. */
const PERFIS: readonly { id: 'cliente' | 'parceiro'; rotulo: string }[] = [
  { id: 'cliente', rotulo: 'Cliente' },
  { id: 'parceiro', rotulo: 'Parceiro' },
];

/**
 * As palavras da folha. Na Imova, "parceiro" virou só uma parte de quem se cadastra
 * (30/12/2026), e "Salvar parceiro" num cadastro de Cliente seria mentira; os erros
 * de nome e de origem vêm do schema compartilhado, com as palavras da KOMUNE.
 */
const TEXTOS = FILTRO_DE_PERFIL
  ? {
      descricao: 'Poucos campos e a pessoa entra no funil, com o primeiro contato marcado.',
      nome: 'Nome',
      dicaDoNome: 'Como a equipe chama essa pessoa.',
      erroDoNome: 'Informe o nome (pelo menos 2 caracteres).',
      dicaDaOrigem: 'Como você chegou nessa pessoa. Indicação entra como prioridade A+.',
      erroDaOrigem: 'Escolha a origem (como você chegou nessa pessoa).',
      jaExiste: 'uma ficha com esse número',
      motivoDaPessoa: 'Esse WhatsApp já é o de uma pessoa ligada a outra ficha.',
      salvar: 'Salvar contato',
    }
  : {
      descricao: 'Quatro campos e o parceiro entra no funil, com o primeiro contato marcado.',
      nome: 'Nome do parceiro',
      dicaDoNome: 'Como o time chama esse parceiro.',
      erroDoNome: null,
      dicaDaOrigem: 'Como você chegou nesse parceiro. Indicação entra como prioridade A+.',
      erroDaOrigem: null,
      jaExiste: 'um parceiro com esse número',
      motivoDaPessoa: 'Esse WhatsApp já é o de uma pessoa ligada a um parceiro.',
      salvar: 'Salvar parceiro',
    };

/**
 * Cadastro rápido (RF-BAS-15): quatro campos e pronto, em menos de 30 segundos
 * no celular, ainda dentro da conversa que acabou de acontecer na rua.
 *
 * Entra pela lateral no desktop e por baixo no celular (a folha vem do lugar de
 * onde o botão foi tocado). Os campos têm 44px de altura no celular.
 *
 * A dedup por telefone é do banco (`quick_create_organization`): quando o número já
 * existe, a resposta traz o id da ficha e a folha vira um atalho para ela, em vez de
 * criar um segundo cartão para a mesma pessoa.
 *
 * O PERFIL (Imova, 30/12/2026): Cliente ou Parceiro e, no Parceiro, Proprietário,
 * Colaborador ou Inquilino. É obrigatório e nada vem marcado, porque decide em que
 * caixa de Conversas a pessoa fica e se a IA responde por ela. A marca é a segunda
 * escrita, depois que a ficha existe (`parceiros_marcar`): se ela falhar, a ficha
 * está salva como Cliente e o aviso diz isso, com o caminho para corrigir.
 */
export function FolhaCadastroRapido({
  aberta,
  aoFechar,
  catalogos,
  podeMarcarPerfil,
  aoCriar,
}: {
  aberta: boolean;
  aoFechar: () => void;
  catalogos: Catalogos;
  /** Quem põe a marca de Parceiro (`podeMarcarConsultoria`): sem isso o banco recusaria. */
  podeMarcarPerfil: boolean;
  /** Avisa a lista para recarregar depois de um cadastro. */
  aoCriar?: () => void;
}) {
  const ehCelular = useEhCelular();

  return (
    <Sheet open={aberta} onOpenChange={(v) => !v && aoFechar()}>
      {/* Elevação do Ocean Breeze: sombra TINGIDA pela base (`sombra-base-forte`),
          nunca preta pura. A ação principal da folha ("Salvar parceiro") é a
          variante `default` do Button, que já é o gradiente de ação. */}
      <SheetContent
        side={ehCelular ? 'bottom' : 'right'}
        className="sombra-base-forte max-h-[92dvh] overflow-y-auto pb-[calc(1rem+var(--area-segura-inferior))] max-md:rounded-t-xl sm:max-w-md md:max-h-none"
      >
        <SheetHeader>
          <SheetTitle>{ROTULO_DO_NOVO}</SheetTitle>
          {/* Não diz mais "o resto da ficha pode ser preenchido depois": a ficha do
              parceiro não tem edição, então a frase prometia uma porta que não existe
              e mandava a pessoa procurar por ela. O que existe de verdade é o número
              de WhatsApp, que a ficha sem telefone aceita depois (procurar-telefone),
              e o que a folha entrega agora — que é o funil já andando. */}
          <SheetDescription>{TEXTOS.descricao}</SheetDescription>
        </SheetHeader>

        <Formulario
          catalogos={catalogos}
          comPerfil={FILTRO_DE_PERFIL && podeMarcarPerfil}
          aoFechar={aoFechar}
          aoCriar={aoCriar}
        />
      </SheetContent>
    </Sheet>
  );
}

/** O que a dedup do banco devolveu: uma ficha que já existe para este WhatsApp. */
type JaExiste = { id: string | null; nome: string | null; motivo: string };

function Formulario({
  catalogos,
  comPerfil,
  aoFechar,
  aoCriar,
}: {
  catalogos: Catalogos;
  /** Pergunta Cliente ou Parceiro. */
  comPerfil: boolean;
  aoFechar: () => void;
  aoCriar?: () => void;
}) {
  const router = useRouter();
  const consultas = useQueryClient();
  const [jaExiste, setJaExiste] = useState<JaExiste | null>(null);
  const [falha, setFalha] = useState<string | null>(null);

  const [entrada] = useState(() => entradaDoCadastro(comPerfil));
  const form = useForm<Entrada, unknown, Validada>({
    resolver: zodResolver(entrada),
    defaultValues: { name: '', phone: '', kind: 'fornecedor', perfil: null },
  });

  // `useWatch` em vez de `form.watch`: devolve valor, não uma função nova a cada
  // renderização, e o compilador do React consegue memoizar o formulário inteiro.
  const categoriaId = useWatch({ control: form.control, name: 'category_id' });
  const categoria = catalogos.categorias.find((c) => c.id === Number(categoriaId));
  const tipo = categoria ? tipoDaCategoria(categoria) : 'fornecedor';
  const telefone = useWatch({ control: form.control, name: 'phone' });

  async function enviar(valores: Validada) {
    setJaExiste(null);
    setFalha(null);

    const supabase = createClient();
    const { data, error } = await supabase.rpc(
      'quick_create_organization',
      toQuickCreateOrganizationArgs({ ...valores, kind: tipo }),
    );

    if (error) {
      setFalha(`Não deu para salvar (${error.message}). Confira a conexão e tente de novo.`);
      return;
    }

    const resultado = data as unknown as QuickCreateOrganizationResult;

    if (resultado.created) {
      const tag = comPerfil ? tagDoPerfil(valores.perfil) : null;
      const marca = tag ? await marcarParceirosComTag([resultado.organization_id], tag) : null;
      if (marca && !marca.ok) {
        // A ficha existe; só a marca não entrou. Dizer "não salvou" faria a pessoa
        // cadastrar de novo e cair no "já existe".
        toast.warning(`${valores.name} foi salvo como Cliente.`, {
          description: `O perfil de Parceiro não entrou: ${recadoDaConsultoria(marca.motivo)} Dá para mudar no alto da ficha.`,
          duration: 12_000,
        });
      } else {
        if (tag) void consultas.invalidateQueries({ queryKey: CHAVE_CONSULTORIA });
        // O rótulo do botão e o aviso de sucesso dizem a mesma coisa.
        toast.success(comPerfil ? 'Contato salvo.' : 'Parceiro salvo.', {
          description: comPerfil
            ? `${valores.name} · ${nomeDoPerfil(valores.perfil)}`
            : valores.name,
        });
      }
      aoCriar?.();
      aoFechar();
      form.reset();
      router.push(`/parceiros/${resultado.organization_id}`);
      return;
    }

    switch (resultado.reason) {
      case 'telefone_ja_cadastrado':
      case 'telefone_de_contato_existente': {
        const nome = resultado.existing_id ? await nomeDaFicha(resultado.existing_id) : null;
        setJaExiste({
          id: resultado.existing_id ?? null,
          nome,
          motivo:
            resultado.reason === 'telefone_de_contato_existente'
              ? TEXTOS.motivoDaPessoa
              : 'Esse WhatsApp já está cadastrado.',
        });
        return;
      }
      case 'telefone_suprimido':
        form.setError('phone', {
          message: 'Esse número pediu para não ser contatado. Não dá para cadastrar.',
        });
        return;
      case 'telefone_invalido':
        form.setError('phone', { message: `WhatsApp inválido. ${RECADO_TELEFONE_INVALIDO}` });
        return;
      case 'nome_obrigatorio':
        form.setError('name', { message: TEXTOS.erroDoNome ?? 'Informe o nome do parceiro.' });
        return;
      case 'categoria_invalida':
        form.setError('category_id', {
          message: 'Essa categoria não está mais ativa. Escolha outra.',
        });
        return;
      case 'origem_invalida':
      case 'origem_desabilitada':
        form.setError('source_id', {
          message: 'Essa origem foi desligada pelo gestor. Escolha outra.',
        });
        return;
      default:
        setFalha('Não deu para salvar. Tente de novo.');
    }
  }

  return (
    <form
      onSubmit={form.handleSubmit(enviar)}
      // A folha em si entra pelo Radix (translate + fade, na direção certa); a
      // entrada curta fica no conteúdo, que é o que a pessoa vai tocar assim que
      // ele assentar (`entrada-folha`, em globals.css).
      className="entrada-folha flex flex-col gap-4 px-4 pb-4"
      noValidate
    >
      <Campo
        rotulo={TEXTOS.nome}
        erro={
          form.formState.errors.name && (TEXTOS.erroDoNome ?? form.formState.errors.name.message)
        }
        dica={TEXTOS.dicaDoNome}
      >
        {(id, invalido) => (
          <Input
            id={id}
            autoFocus
            // Na Imova quem se cadastra é gente: "organization" oferecia a empresa do aparelho.
            autoComplete={FILTRO_DE_PERFIL ? 'off' : 'organization'}
            autoCapitalize="words"
            enterKeyHint="next"
            aria-invalid={invalido}
            className="h-11 md:h-9"
            {...form.register('name')}
          />
        )}
      </Campo>

      {comPerfil ? (
        <Controller
          control={form.control}
          name="perfil"
          render={({ field }) => (
            <CampoDoPerfil
              valor={field.value}
              erro={form.formState.errors.perfil?.message}
              aoMudar={(perfil) =>
                // Depois do primeiro "Salvar", o aviso some assim que a escolha fica completa.
                form.setValue('perfil', perfil, {
                  shouldDirty: true,
                  shouldValidate: form.formState.isSubmitted,
                })
              }
            />
          )}
        />
      ) : null}

      <Campo
        rotulo="Categoria"
        erro={form.formState.errors.category_id?.message}
        dica={
          !categoria
            ? undefined
            : comPerfil
              ? // O funil sai da categoria, e não do perfil: "como proprietário" embaixo
                // de um Inquilino pareceria outra resposta para a pergunta de cima.
                `Entra no funil de ${tipo === 'produtor' ? 'clientes' : 'captação de imóveis'}.`
              : `Entra no funil como ${ROTULO_TIPO[tipo]?.toLowerCase()}.`
        }
      >
        {(id, invalido) => (
          <Controller
            control={form.control}
            name="category_id"
            render={({ field }) => (
              <Select
                value={field.value ? String(field.value) : undefined}
                onValueChange={(v) => field.onChange(Number(v))}
              >
                <SelectTrigger id={id} aria-invalid={invalido} className="h-11 w-full md:h-9">
                  <SelectValue placeholder="Escolha a categoria" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {catalogos.categorias.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        )}
      </Campo>

      <Campo
        rotulo="WhatsApp"
        erro={form.formState.errors.phone?.message}
        dica={dicaDoTelefone(telefone, 'Com DDD. De outro país, comece com + e o código do país.')}
      >
        {(id, invalido) => (
          <Input
            id={id}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="done"
            placeholder="(84) 99999-1234"
            aria-invalid={invalido}
            className="numerico h-11 md:h-9"
            {...form.register('phone')}
          />
        )}
      </Campo>

      <Campo
        rotulo="Origem"
        erro={
          form.formState.errors.source_id &&
          // O erro do banco (origem desligada) vem com o texto dele; o vazio, com o daqui.
          (form.formState.errors.source_id.type === 'custom'
            ? form.formState.errors.source_id.message
            : (TEXTOS.erroDaOrigem ?? form.formState.errors.source_id.message))
        }
        dica={TEXTOS.dicaDaOrigem}
      >
        {(id, invalido) => (
          <Controller
            control={form.control}
            name="source_id"
            render={({ field }) => (
              <Select
                value={field.value ? String(field.value) : undefined}
                onValueChange={(v) => field.onChange(Number(v))}
              >
                <SelectTrigger id={id} aria-invalid={invalido} className="h-11 w-full md:h-9">
                  <SelectValue placeholder="Escolha a origem" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {catalogos.origens.map((o) => (
                    <SelectItem key={o.id} value={String(o.id)}>
                      {o.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        )}
      </Campo>

      {jaExiste ? (
        <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <p className="font-medium">
            Já existe{jaExiste.nome ? `: ${jaExiste.nome}` : ` ${TEXTOS.jaExiste}`}
          </p>
          <p className="mt-0.5 text-muted-foreground">
            {jaExiste.motivo}
            {/* O perfil escolhido aqui não vai para a ficha que já existe. */}
            {comPerfil && jaExiste.id ? ' O perfil dela você muda no alto da ficha.' : null}
          </p>
          {jaExiste.id ? (
            <Link
              href={`/parceiros/${jaExiste.id}`}
              onClick={aoFechar}
              className="mt-2 inline-flex h-9 items-center rounded-lg px-2 font-medium underline underline-offset-4"
            >
              Abrir a ficha
            </Link>
          ) : (
            <p className="mt-1 text-muted-foreground">
              A ficha está fora da sua carteira. Peça ao gestor para transferir.
            </p>
          )}
        </div>
      ) : null}

      {falha ? (
        <p role="alert" className="text-sm text-destructive-texto">
          {falha}
        </p>
      ) : null}

      <div className="mt-1 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button type="button" variant="ghost" onClick={aoFechar} className="toque h-11 md:h-9">
          Cancelar
        </Button>
        <Button type="submit" disabled={form.formState.isSubmitting} className="toque h-11 md:h-9">
          {form.formState.isSubmitting ? 'Salvando...' : TEXTOS.salvar}
        </Button>
      </div>
    </form>
  );
}

/**
 * Cliente ou Parceiro e, no Parceiro, qual dos três. A segunda pergunta só aparece
 * quando cabe, e a linha de baixo diz o que a escolha muda no atendimento.
 */
function CampoDoPerfil({
  valor,
  erro,
  aoMudar,
}: {
  valor: PerfilDaLista | null;
  erro?: string;
  aoMudar: (perfil: PerfilDaLista) => void;
}) {
  const tag = tagDoPerfil(valor);
  const ehParceiro = valor !== null && valor !== 'cliente';

  return (
    <div className="flex flex-col gap-3">
      <EscolhaEmPilulas
        legenda="Perfil"
        opcoes={PERFIS}
        valor={valor === null ? null : ehParceiro ? 'parceiro' : 'cliente'}
        erro={valor === null ? erro : undefined}
        // Tocar em "Parceiro" de novo não apaga a tag já escolhida.
        aoMudar={(p) => (p === 'parceiro' && ehParceiro ? undefined : aoMudar(p))}
      />
      {ehParceiro ? (
        <EscolhaEmPilulas
          legenda="Que tipo de parceiro?"
          opcoes={TIPOS_DE_PARCERIA}
          valor={tag}
          erro={erro && erroDoPerfil(valor) ? erro : undefined}
          aoMudar={aoMudar}
        />
      ) : null}
      {ehParceiro ? (
        <p className="text-xs text-muted-foreground">
          {tag ? avisoDaIaNoParceiro(tag) : REGRA_DA_IA_NOS_PARCEIROS}
        </p>
      ) : null}
    </div>
  );
}

/** Rótulo, controle, dica e erro com a ligação de acessibilidade já feita. */
function Campo({
  rotulo,
  dica,
  erro,
  children,
}: {
  rotulo: string;
  dica?: string;
  erro?: string;
  children: (id: string, invalido: boolean) => React.ReactNode;
}) {
  const id = useId();

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children(id, Boolean(erro))}
      {erro ? (
        <p role="alert" className="text-sm text-destructive-texto">
          {erro}
        </p>
      ) : dica ? (
        <p className="text-xs text-muted-foreground">{dica}</p>
      ) : null}
    </div>
  );
}

/**
 * O tipo da organização sai da categoria, e não de um quinto campo: é ele que decide
 * em qual funil o negócio nasce (produtor e cerimonialista têm funil próprio).
 */
function tipoDaCategoria(categoria: OpcaoCategoria): OrgKind {
  if (categoria.slug === 'cerimonialistas_assessorias') return 'cerimonialista';
  if (categoria.grupo === 'producao') return 'produtor';
  if (categoria.grupo === 'locais') return 'espaco';
  return 'fornecedor';
}

/** Nome da ficha que a dedup apontou, para o aviso dizer de quem se trata. */
async function nomeDaFicha(id: string): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase
    .from('organizations_view')
    .select('name')
    .eq('id', id)
    .maybeSingle();
  return data?.name ?? null;
}
