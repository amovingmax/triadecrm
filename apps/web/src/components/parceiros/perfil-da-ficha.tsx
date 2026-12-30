'use client';

import { useRouter } from 'next/navigation';
import { ChevronDown, Home } from 'lucide-react';

import {
  ProvedorDoPerfil,
  SeloDoPerfil,
  usePerfilDaConversa,
  type AlvoDoPerfil,
} from '@/components/conversas/perfil-da-conversa';
import {
  ehTipoDeParceria,
  REGRA_DA_IA_NOS_PARCEIROS,
  rotuloDaParceria,
  TIPOS_DE_PARCERIA,
} from '@/components/conversas/perfil-regra';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/** 44px de alvo no celular, como as outras listas de escolha. */
const ITEM = 'min-h-11 md:min-h-8';

/**
 * O PERFIL NA FICHA (Imova, 30/12/2026): "Isso também deve conseguir ser alterado
 * dentro da própria ficha da pessoa."
 *
 * O selo ao lado do nome diz o perfil e É o botão: abre a lista com Cliente e as
 * três tags, e o toque troca na hora, com "Desfazer" no aviso. É a mesma mudança
 * de Conversas (`parceiro_mudar` e `parceiros_marcar`), pelo mesmo provedor; aqui
 * não há regra nova. Quem só lê vê o selo, sem a setinha.
 */
export function PerfilNaFicha({ alvo, podeMudar }: { alvo: AlvoDoPerfil; podeMudar: boolean }) {
  const router = useRouter();
  if (!podeMudar) return <SeloDoPerfil parceiro={alvo.parceiro} />;
  return (
    // A ficha é lida no servidor: `refresh` traz o selo novo.
    <ProvedorDoPerfil aoMudar={router.refresh}>
      <MenuDoPerfil alvo={alvo} />
    </ProvedorDoPerfil>
  );
}

function MenuDoPerfil({ alvo }: { alvo: AlvoDoPerfil }) {
  const acoes = usePerfilDaConversa();
  if (!acoes) return <SeloDoPerfil parceiro={alvo.parceiro} />;

  const { parceiro } = alvo;
  // Parceiro de antes das tags fica sem nada marcado: é o que falta escolher.
  const atual = parceiro ? (parceiro.tipo ?? '') : 'cliente';
  const nomeDoAtual = parceiro ? `Parceiro, ${rotuloDaParceria(parceiro.tipo)}` : 'Cliente';

  function escolher(valor: string) {
    if (!acoes || valor === atual) return;
    if (ehTipoDeParceria(valor)) acoes.porTag(alvo, valor);
    else acoes.voltarParaClientes(alvo);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* O `after` aumenta a área do toque sem aumentar a linha do nome. */}
        <button
          type="button"
          aria-label={`Perfil: ${nomeDoAtual}. Mudar`}
          className="toque relative inline-flex shrink-0 rounded-full outline-none after:absolute after:-inset-x-1 after:-inset-y-2.5 focus-visible:ring-3 focus-visible:ring-ring/50 md:after:hidden"
        >
          <SeloDoPerfil parceiro={parceiro} className="pr-2">
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </SeloDoPerfil>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={12} className="w-64">
        <DropdownMenuRadioGroup value={atual} onValueChange={escolher}>
          <DropdownMenuRadioItem value="cliente" className={ITEM}>
            Cliente
          </DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Parceiro</DropdownMenuLabel>
          {TIPOS_DE_PARCERIA.map((t) => (
            <DropdownMenuRadioItem key={t.id} value={t.id} className={ITEM}>
              {t.rotulo}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {parceiro ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className={ITEM} onSelect={() => acoes.pedirParceiro(alvo)}>
              <Home aria-hidden="true" />
              {parceiro.imovel ? 'Trocar o imóvel' : 'Escolher o imóvel'}
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-xs leading-snug text-muted-foreground">
          {REGRA_DA_IA_NOS_PARCEIROS}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
