import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DOS_AGENTES } from '@/lib/navegacao';
import { TelaAgentes } from '@/components/agentes/tela-agentes';

export const metadata: Metadata = { title: 'Agentes' };

/**
 * A aba Agentes, Etapa 1: o painel (03/12/2026), só na Imova. O que cada agente de IA fez,
 * entregou e deixou esperando a equipe. Admin e gestor entram; o banco confere de novo em
 * `public.agentes_painel` (outro papel recebe nulo). Na KOMUNE a rota não existe (404).
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.iaQueAtende) notFound();
  await requireRole(...PAPEIS_DOS_AGENTES);
  return <TelaAgentes />;
}
