import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { requireRole } from '@/lib/auth/session';
import { EMPRESA } from '@/lib/empresa';
import { PAPEIS_DO_CRM } from '@/lib/navegacao';
import { TelaAnunciosDaMeta } from '@/components/anuncios-da-meta/tela-anuncios-da-meta';

export const metadata: Metadata = { title: 'Anúncios da Meta' };

/**
 * Anúncios da Meta (07/12/2026), só na Imova: cada anúncio patrocinado que trouxe gente pelo
 * WhatsApp, com quem veio por ele (o "pixel" do CRM).
 *
 * Na KOMUNE a rota não existe (404): a função do banco só é criada na Imova. Admin, gestor e
 * SDR entram; o banco confere de novo em `relatorio_imova_anuncios_da_meta`, e marcar se o
 * anúncio é da Imova fica com admin e gestor (`pode_marcar`).
 */
export default async function Pagina() {
  if (!EMPRESA.modulos.relatoriosDaImova) notFound();
  await requireRole(...PAPEIS_DO_CRM);
  return <TelaAnunciosDaMeta />;
}
