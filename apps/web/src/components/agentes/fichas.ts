/**
 * A ficha de cada agente (Imova, 04/12/2026): o que faz, o que não faz, para quem vai o
 * resultado e quem passa o trabalho. O texto aprovado pelo dono ("Aprovo as 6") mora em
 * `@komune/prompts` (`fichas-dos-agentes.ts`), a fonte única: a mesma ficha vai às
 * instruções de cada agente (passo 2) e aparece aqui, na aba Agentes.
 *
 * `emBreve`: decidido em 04/12 e ainda não construído; a aba mostra com a marca "em breve".
 */
export {
  FICHAS_DOS_AGENTES as FICHAS,
  type FichaDoAgente as Ficha,
  type ItemDaFichaDoAgente as ItemDaFicha,
} from '@komune/prompts';
