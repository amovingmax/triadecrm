import type { Metadata } from 'next';

import { requireRole } from '@/lib/auth/session';
import { PAPEIS_DO_CRM, podeMarcarCompromisso, veAgendaDaEquipe } from '@/lib/navegacao';
import { carregarContextoDaAgenda } from '@/components/agenda/dados';
import { ESPELHO_NA_EMPRESA } from '@/components/agenda/espelho-no-google';
import { GOOGLE_NA_EMPRESA, lerResultado } from '@/components/agenda/google-agenda';
import { TelaAgenda } from '@/components/agenda/tela-agenda';
import { hojeEmNatal, type Dia, type Visao } from '@/components/agenda/tipos';
import { DIAS_DE_VISITA_NA_EMPRESA } from '@/components/visitas/dias-de-visita';

export const metadata: Metadata = { title: 'Agenda' };

/**
 * Agenda: reuniões e visitas da semana (PRD §7.5, RF-AGE e RF-ROT).
 *
 * O servidor faz quatro coisas e sai da frente: exige sessão (o proxy já barra antes;
 * aqui é a segunda camada), entrega o contexto que a folha de desfecho precisa
 * (catálogo, motivos de perda, etapas, feriados — o mesmo da tela de registrar
 * contato), resolve da query string o dia, a visão e a pessoa (`?pessoa=`, só para
 * admin e gestor; para os outros papéis o parâmetro é ignorado), e carimba o "hoje"
 * em `America/Fortaleza`.
 *
 * O "hoje" e o "agora" vêm daqui de propósito: ler o relógio durante a renderização
 * do cliente é impuro (a mesma árvore devolveria valores diferentes em dois desenhos)
 * e é o que a regra `react-hooks/purity` proíbe. A busca dos compromissos roda no
 * cliente, com TanStack Query, porque a semana muda o dia inteiro.
 */
export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Admin, gestor e SDR (de 06/10 a 20/10/2026 foi só a gestão). Os papéis antigos ficam fora.
  const [sessao, params] = await Promise.all([requireRole(...PAPEIS_DO_CRM), searchParams]);
  const comEquipe = veAgendaDaEquipe(sessao.papel);
  const contexto = await carregarContextoDaAgenda(comEquipe ? { equipeDe: sessao } : {});

  const agora = new Date();
  const hoje = hojeEmNatal(agora);
  const pedida = typeof params.pessoa === 'string' ? params.pessoa : null;
  const pessoaInicial =
    comEquipe && pedida && contexto.pessoas.some((p) => p.id === pedida) ? pedida : sessao.id;

  return (
    <TelaAgenda
      usuarioId={sessao.id}
      usuarioNome={sessao.nome}
      podeMarcar={podeMarcarCompromisso(sessao.papel)}
      comEquipe={comEquipe}
      ehAdmin={sessao.papel === 'admin'}
      pessoaInicial={pessoaInicial}
      contexto={contexto}
      hoje={hoje}
      agoraIso={agora.toISOString()}
      diaInicial={diaDaUrl(params.dia) ?? hoje}
      visaoInicial={visaoDaUrl(params.visao)}
      diaDeVisitaInicial={idDaUrl(params.dia_de_visita)}
      // Só o admin: é ele quem roda a conferência e liga o espelho. O banco
      // deixa o gestor ler também (`agenda_espelho_estado`).
      mostrarEspelho={ESPELHO_NA_EMPRESA && sessao.papel === 'admin'}
      voltaDoGoogle={GOOGLE_NA_EMPRESA ? lerResultado(params.google) : null}
    />
  );
}

/** `?visao=semana`, `rota` e, na Imova, `visitas`; qualquer outra coisa é o dia. */
function visaoDaUrl(valor: string | string[] | undefined): Visao {
  if (valor === 'visitas') return DIAS_DE_VISITA_NA_EMPRESA ? 'visitas' : 'dia';
  return valor === 'semana' || valor === 'rota' ? valor : 'dia';
}

/** `?dia_de_visita=`: o dia que o "Para decidir" do Meu dia apontou. */
function idDaUrl(valor: string | string[] | undefined): string | null {
  return typeof valor === 'string' && /^[0-9a-f-]{36}$/i.test(valor) ? valor : null;
}

/** `?dia=2026-09-10`, quando é uma data de calendário de verdade. */
function diaDaUrl(valor: string | string[] | undefined): Dia | null {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const instante = new Date(`${valor}T12:00:00Z`);
  return Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== valor
    ? null
    : valor;
}
