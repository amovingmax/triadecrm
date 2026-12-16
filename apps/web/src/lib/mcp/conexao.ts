/**
 * O Claude entra pelo login (16/12/2026): as regras sem tela da autorização.
 *
 * A tela `/oauth/consent` mostra ao admin ou gestor o aplicativo que pede para
 * entrar (pelo servidor OAuth 2.1 do Supabase Auth), para onde ele volta e o
 * que pode fazer no CRM. Quem decide de verdade é o banco
 * (`public.mcp_conexao_autorizar`, migração 20261216120000); aqui só o que a
 * tela precisa saber antes de perguntar.
 */

export type PermissaoDaConexao = { id: string; nome: string; descricao: string };

export type OpcoesDaConexao = {
  empresa: string;
  nome: string | null;
  papel: string | null;
  pode_conectar: boolean;
  escopos: PermissaoDaConexao[];
};

/** Mandar WhatsApp é a única permissão que chega a cliente: começa desmarcada. */
export const PERMISSAO_DE_ENVIO = 'mensagens:enviar';

export function permissoesIniciais(escopos: PermissaoDaConexao[]): string[] {
  return escopos.map((e) => e.id).filter((id) => id !== PERMISSAO_DE_ENVIO);
}

/**
 * Os endereços para onde o Claude volta depois do login: claude.ai (web, app
 * do computador e do celular) e o próprio computador (Claude Code, que espera
 * a volta numa porta local).
 */
const HOSTS_DO_CLAUDE = ['claude.ai', 'claude.com'];
const HOSTS_LOCAIS = ['localhost', '127.0.0.1', '[::1]'];

export type Volta = { host: string; doClaude: boolean; local: boolean };

/** Para onde a pessoa volta depois de permitir, e se é mesmo o Claude. */
export function voltaDoAplicativo(redirectUri: string): Volta {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return { host: redirectUri.slice(0, 80), doClaude: false, local: false };
  }
  const host = url.hostname.toLowerCase();
  const local = HOSTS_LOCAIS.includes(host);
  const doClaude =
    (url.protocol === 'https:' &&
      HOSTS_DO_CLAUDE.some((h) => host === h || host.endsWith(`.${h}`))) ||
    local;
  return { host: local ? 'este computador (Claude Code)' : host, doClaude, local };
}

/** As recusas do banco em frase de gente. */
export function fraseDaRecusaDaConexao(motivo: string | undefined): string {
  switch (motivo) {
    case 'so_admin_e_gestor':
      return 'Só admin e gestor conectam o Claude ao CRM.';
    case 'escopos_invalidos':
      return 'Marque pelo menos uma permissão (e só as que aparecem aqui).';
    case 'cliente_invalido':
      return 'O pedido do aplicativo veio com um identificador estranho. Volte ao Claude e conecte de novo.';
    default:
      return 'O CRM não aceitou agora. Tente de novo em instantes.';
  }
}
