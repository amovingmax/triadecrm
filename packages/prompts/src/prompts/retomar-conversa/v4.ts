/**
 * retomar-conversa@v4 (04/12/2026): a v2 (a retomada do dia seguinte) com a ficha do Corretor no fim do sistema.
 *
 * Passo 2 das funções dos agentes: cada agente recebe só a própria ficha, com o texto que o
 * dono aprovou em 04/12 ("Aprovo as 6"), sem os itens "em breve" (`fichas-dos-agentes.ts`).
 * Entrada, saída, exemplos e modelo são os da v2. Voltar à v2 é trocar o import do worker
 * (e o número em `VIGENTES`).
 */
import { comAFicha } from '../../fichas-dos-agentes';
import { retomarConversaV2 } from './v2';

export const retomarConversaV4 = comAFicha(retomarConversaV2, 4, 'corretor');
