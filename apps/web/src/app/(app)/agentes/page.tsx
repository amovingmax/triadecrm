import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DOS_AGENTES } from '@/lib/navegacao';
import { TelaAgentes } from '@/components/agentes/tela-agentes';

export const metadata: Metadata = { title: 'Agentes' };

/**
 * A aba Agentes, só na Imova: cada processo passo a passo, com o que cada agente de IA fez
 * (versão 3, 14/12/2026). Admin e gestor entram; o banco confere de novo em cada leitura
 * (`agentes_painel`, `agentes_processos`...; outro papel recebe nulo). Na KOMUNE a rota não
 * existe (404). O `Suspense` é do endereço: a tela guarda nele o processo aberto e o filtro.
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.iaQueAtende) notFound();
  await requireRole(...PAPEIS_DOS_AGENTES);
  return (
    <Suspense>
      <TelaAgentes />
    </Suspense>
  );
}
