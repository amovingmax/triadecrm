/**
 * oportunidade-de-captacao@v2 (04/12/2026): a v1 com a ficha da Oportunidades no fim do sistema.
 *
 * Passo 2 das funções dos agentes: cada agente recebe só a própria ficha, com o texto que o
 * dono aprovou em 04/12 ("Aprovo as 6"), sem os itens "em breve" (`fichas-dos-agentes.ts`).
 * Entrada, saída, exemplos e modelo são os da v1. Voltar à v1 é trocar o import do worker
 * (e o número em `VIGENTES`).
 */
import { comAFicha } from '../../fichas-dos-agentes';
import { oportunidadeDeCaptacaoV1 } from './v1';

export const oportunidadeDeCaptacaoV2 = comAFicha(oportunidadeDeCaptacaoV1, 2, 'oportunidades');
