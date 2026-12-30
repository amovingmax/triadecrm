/**
 * O RETORNO COMBINADO (30/12/2026, só na Imova): o dia em que a IA vai chamar o cliente,
 * porque ele pediu para conversar depois. Quem marca, confere e manda é o banco
 * (`app.ia_retornos_rodar`); aqui só se lê o que ele devolve e se escreve a frase.
 */
export type RetornoCombinado = {
  readonly id: string;
  readonly quando: string;
  /** O compromisso, como a leitura do cliente anotou. */
  readonly assunto: string;
  readonly marcadoEm: string;
  /** A saudação que vai sair: "Bom dia!". */
  readonly texto: string | null;
  /** Vai sair como modelo pago (a janela de 24 h já estará fechada). */
  readonly comModelo: boolean;
  readonly podeMudar: boolean;
};

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** O que `public.ia_retorno_da_conversa` devolve; pela metade, é como não haver nenhum. */
export function lerRetorno(valor: unknown): RetornoCombinado | null {
  const v = (valor ?? {}) as Record<string, unknown>;
  const id = texto(v.id);
  const quando = texto(v.quando);
  const assunto = texto(v.assunto);
  const marcadoEm = texto(v.marcado_em);
  if (!id || !quando || !assunto || !marcadoEm || Number.isNaN(Date.parse(quando))) return null;
  return {
    id,
    quando,
    assunto,
    marcadoEm,
    texto: texto(v.texto),
    comModelo: v.com_modelo === true,
    podeMudar: v.pode_mudar === true,
  };
}

const FUSO = 'America/Fortaleza';
const DIA_LOCAL = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO });
const DIA = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' });
const SEMANA = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'long' });
const HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  hour: '2-digit',
  minute: '2-digit',
});

/** "hoje às 15:00", "amanhã às 09:00", "na segunda, 04/01, às 09:00", "no sábado, …". */
export function diaDoRetorno(iso: string, agora: Date): string {
  const d = new Date(iso);
  const as = `às ${HORA.format(d)}`;
  const dia = DIA_LOCAL.format(d);
  if (dia === DIA_LOCAL.format(agora)) return `hoje ${as}`;
  if (dia === DIA_LOCAL.format(new Date(agora.getTime() + 86_400_000))) return `amanhã ${as}`;
  const semana = SEMANA.format(d).replace('-feira', '');
  return `${/^(s[áa]bado|domingo)$/.test(semana) ? 'no' : 'na'} ${semana}, ${DIA.format(d)}, ${as}`;
}

/** A frase da linha e o título do aviso: "A IA chama Gabriela na segunda, 04/01, às 09:00". */
export function fraseDoRetorno(r: RetornoCombinado, nome: string, agora: Date): string {
  return `A IA chama ${nome} ${diaDoRetorno(r.quando, agora)}`;
}

/** O que ela manda e o que acontece depois. */
export function detalheDoRetorno(r: RetornoCombinado): string {
  const manda = r.texto ? `Ela manda “${r.texto}”` : 'Ela manda uma saudação';
  const como = r.comModelo ? ' pelo modelo aprovado' : '';
  return `${manda}${como} e continua o atendimento quando o cliente responder. Combinado: ${r.assunto}`;
}

const RECUSAS: Readonly<Record<string, string>> = {
  sem_permissao: 'Você não tem permissão para mudar este retorno.',
  ja_saiu: 'Tarde demais: a mensagem já saiu ou o retorno já foi cancelado.',
  data_invalida: 'Escolha um dia e uma hora daqui para a frente, em até quatro meses.',
};

/** A frase para a recusa do banco; fora do horário, diz quando dá. */
export function fraseDaRecusaDoRetorno(resposta: unknown, agora: Date): string {
  const r = (resposta ?? {}) as Record<string, unknown>;
  const motivo = texto(r.motivo) ?? '';
  const abre = texto(r.abre_em);
  if (motivo === 'fora_do_horario') {
    return abre
      ? `Nesse horário a mensagem não pode sair. O próximo horário possível é ${diaDoRetorno(abre, agora)}.`
      : 'Nesse horário a mensagem não pode sair. Escolha outro.';
  }
  return RECUSAS[motivo] ?? 'Não consegui gravar agora. Tente de novo.';
}
