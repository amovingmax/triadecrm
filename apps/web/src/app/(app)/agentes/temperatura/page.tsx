import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { TelaTemperatura } from '@/components/agentes/tela-temperatura';

export const metadata: Metadata = { title: 'A temperatura do Funil acertou?' };

/**
 * A conferência da temperatura do Funil pela Avaliadora (09/12/2026), só na Imova. Só admin e
 * gestor entram: são eles que aprovam o ajuste da régua, e o banco confere de novo em
 * `public.avaliadora_temperatura` e `public.avaliadora_regua_decidir`. Na KOMUNE a rota não
 * existe (404), como a aba Agentes.
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.iaQueAtende) notFound();
  await requireRole('admin', 'gestor');
  return <TelaTemperatura />;
}
