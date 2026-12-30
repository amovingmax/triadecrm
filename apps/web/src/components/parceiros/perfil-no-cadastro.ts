/**
 * O PERFIL NO CADASTRO E NA FICHA (Imova, 30/12/2026): as regras puras.
 *
 * Pedido do usuário: "Quando cadastramos algum prospectado devemos colocar se é
 * um parceiro ou um cliente. Ao cadastrar como parceiros devemos conseguir dizer
 * se são Proprietários, Colaboradores ou Inquilinos. Isso também deve conseguir
 * ser alterado dentro da própria ficha da pessoa."
 *
 * O perfil não é dado novo: é a marca de Parceiro (`public.consultoria`, com a
 * tag) que Conversas e a lista já usam desde 23/11/2026. Sem a marca, a ficha é
 * de Cliente. O que faltava era perguntar na hora de cadastrar e poder trocar na
 * ficha; as telas são `folha-cadastro-rapido.tsx` e `perfil-da-ficha.tsx`.
 *
 * Só onde há Clientes e Parceiros (a Imova). Na KOMUNE o cadastro continua com os
 * quatro campos e os textos de sempre.
 */
import { quickCreateOrganizationInput } from '@komune/schema';
import * as z from 'zod';

import { ehTipoDeParceria, rotuloDaParceria } from '@/components/conversas/perfil-regra';
import type { TipoDeParceria } from '@/components/conversas/tipos';

import type { PerfilDaLista } from './tipos';

/**
 * O que falta escolher, ou `null` quando o perfil está completo. `parceiro` é o
 * meio do caminho: a pessoa disse que é Parceiro e ainda não disse qual tag, e o
 * banco recusa Parceiro sem tag (`parceiro_mudar`).
 */
export function erroDoPerfil(perfil: PerfilDaLista | null | undefined): string | null {
  if (!perfil) return 'Escolha se é Cliente ou Parceiro.';
  if (perfil === 'parceiro') return 'Escolha Proprietário, Colaborador ou Inquilino.';
  return null;
}

/** A tag que vai para o banco; `null` = Cliente (não há marca a pôr). */
export function tagDoPerfil(perfil: PerfilDaLista | null | undefined): TipoDeParceria | null {
  return ehTipoDeParceria(perfil) ? perfil : null;
}

/** "Cliente" ou a tag, para o aviso de depois de salvar. */
export function nomeDoPerfil(perfil: PerfilDaLista | null | undefined): string {
  const tag = tagDoPerfil(perfil);
  return tag ? rotuloDaParceria(tag) : 'Cliente';
}

/**
 * Os campos do cadastro com o perfil junto. O perfil não vai para
 * `quick_create_organization`: é a segunda escrita, depois que a ficha existe.
 * Por isso ele mora aqui, e não no schema compartilhado com o banco.
 */
export function entradaDoCadastro(comPerfil: boolean) {
  return quickCreateOrganizationInput.extend({
    // Nulo, e não `optional()`: num campo opcional que não veio, o zod descarta o
    // aviso da regra, e "nada escolhido" passaria calado, que é justo o caso a pegar.
    perfil: z
      .custom<PerfilDaLista | null>(() => true)
      .superRefine((perfil, ctx) => {
        const erro = comPerfil ? erroDoPerfil(perfil) : null;
        if (erro) ctx.addIssue({ code: 'custom', message: erro });
      }),
  });
}
