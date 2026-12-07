/**
 * retomar-conversa@v5 (04/12/2026): a v3 (a retomada do cliente quente, 4 h depois) com a ficha do Corretor no fim do sistema.
 *
 * Passo 2 das funções dos agentes: cada agente recebe só a própria ficha, com o texto que o
 * dono aprovou em 04/12 ("Aprovo as 6"), sem os itens "em breve" (`fichas-dos-agentes.ts`).
 * Entrada, saída, exemplos e modelo são os da v3. Voltar à v3 é trocar o import do worker
 * (e o número em `VIGENTES`).
 */
import { comAFicha } from '../../fichas-dos-agentes';
import { retomarConversaV3 } from './v3';

export const retomarConversaV5 = comAFicha(retomarConversaV3, 5, 'corretor');
