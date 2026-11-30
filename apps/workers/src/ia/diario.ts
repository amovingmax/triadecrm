/**
 * O diário dos agentes (Imova, 30/11/2026): quando cada tarefa de IA começou e
 * quando terminou. É daqui que a aba Agentes tira quem está trabalhando AGORA;
 * `ai_runs` só ganha linha quando a chamada ao modelo termina.
 *
 * ## A regra deste arquivo: o diário nunca atrapalha a tarefa
 *
 *   - O começo é anotado EM PARALELO: a tarefa não espera a resposta do banco.
 *   - Nada aqui lança. Banco fora, função que não existe (worker novo, banco
 *     velho) ou resposta torta viram aviso no log, e a tarefa segue igual.
 *   - No fim, espera no máximo `ESPERA_MAXIMA_MS`. Passou disso, a tarefa é
 *     concluída assim mesmo e a anotação continua por trás; se ela se perder, a
 *     leitura mostra a linha como interrompida depois de 10 minutos.
 *   - O erro da tarefa sobe igual, o mesmo objeto: é por ele que a fila decide
 *     entre concluir e tentar de novo.
 *
 * Só vão ids e códigos. Do erro, vai o nome da classe, nunca a mensagem, que
 * pode trazer texto do cliente. Quem diz de qual agente é cada tarefa é o banco
 * (`app.diario_tarefa`).
 */
import type { ContextoDaIa } from './execucao';

export const ESPERA_MAXIMA_MS = 2_000;

/** O que o diário precisa saber do resultado de uma tarefa. */
export interface FimDaTarefa {
  readonly feito: boolean;
  readonly motivo?: string;
  readonly aiRunId?: number;
}

type ContextoDoDiario = Pick<ContextoDaIa, 'cliente' | 'logger' | 'empresa'>;

/** Só o que o banco usa: nada do resto da tarefa sai daqui. */
const CAMPOS_DA_TAREFA = ['conversation_id', 'decisao_id', 'codigo', 'chave'] as const;

function camposDaTarefa(payload: Record<string, unknown>): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const campo of CAMPOS_DA_TAREFA) {
    const valor = payload[campo];
    if (typeof valor === 'string') campos[campo] = valor;
  }
  return campos;
}

async function comecar(
  contexto: ContextoDoDiario,
  proposito: string,
  payload: Record<string, unknown>,
): Promise<number | null> {
  try {
    const { data, error } = await contexto.cliente.rpc('diario_comecar', {
      p_purpose: proposito,
      p_payload: camposDaTarefa(payload),
    });
    if (error) throw new Error(error.message);
    return typeof data === 'number' ? data : null;
  } catch (erro) {
    contexto.logger.warn('o diário não anotou o começo da tarefa (ela segue igual)', {
      proposito,
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return null;
  }
}

async function terminar(
  contexto: ContextoDoDiario,
  proposito: string,
  comeco: Promise<number | null>,
  situacao: 'feito' | 'nada_a_fazer' | 'erro',
  motivo: string | null,
  aiRunId: number | null,
): Promise<void> {
  const id = await comeco;
  if (id === null) return;
  try {
    const { error } = await contexto.cliente.rpc('diario_terminar', {
      p_id: id,
      p_situacao: situacao,
      // "passou_para_pessoa: o cliente quer..." sai daqui só como "passou_para_pessoa".
      p_motivo: motivo === null ? null : (motivo.split(':', 1)[0] ?? null),
      p_ai_run_id: aiRunId,
    });
    if (error) throw new Error(error.message);
  } catch (erro) {
    contexto.logger.warn('o diário não anotou o fim da tarefa (ela segue igual)', {
      proposito,
      diario_id: id,
      erro: erro instanceof Error ? erro.message : String(erro),
    });
  }
}

async function noMaximo(promessa: Promise<void>, ms: number): Promise<void> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<void>((resolva) => {
    relogio = setTimeout(resolva, ms);
  });
  try {
    await Promise.race([promessa, limite]);
  } finally {
    clearTimeout(relogio);
  }
}

/** Roda a tarefa anotando o começo e o fim. O resultado e o erro são os dela, sem mudança. */
export async function comDiario<Resultado extends FimDaTarefa>(
  contexto: ContextoDoDiario,
  proposito: string,
  payload: Record<string, unknown>,
  tarefa: () => Promise<Resultado>,
  esperaMaximaMs: number = ESPERA_MAXIMA_MS,
): Promise<Resultado> {
  if (contexto.empresa !== 'imova') return tarefa();

  const comeco = comecar(contexto, proposito, payload);
  const fim = (
    situacao: 'feito' | 'nada_a_fazer' | 'erro',
    motivo: string | null,
    aiRunId: number | null,
  ): Promise<void> =>
    noMaximo(terminar(contexto, proposito, comeco, situacao, motivo, aiRunId), esperaMaximaMs);

  let resultado: Resultado;
  try {
    resultado = await tarefa();
  } catch (erro) {
    await fim('erro', erro instanceof Error ? erro.name : 'erro', null);
    throw erro;
  }
  await fim(
    resultado.feito ? 'feito' : 'nada_a_fazer',
    resultado.motivo ?? null,
    resultado.aiRunId ?? null,
  );
  return resultado;
}
