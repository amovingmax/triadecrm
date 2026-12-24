import { toast } from 'sonner';

import type { PessoaDoAnuncioDaMeta } from '@/components/relatorios/dados-vende';
import { contar } from '@/components/relatorios/formatos-vende';

import { numerosParaCopiar, quantosNumeros, telefoneDaPessoa } from './formatos';

const NAO_COPIOU = 'Não deu para copiar. Confira se o navegador deixa o CRM usar a área de transferência.';

/** Copia e avisa: o texto que foi, ou por que não foi. */
export function copiarEAvisar(texto: string, aviso: string): Promise<void> {
  return copiarTexto(texto).then(
    () => void toast.success(aviso),
    () => void toast.error(NAO_COPIOU),
  );
}

/** Os números de um anúncio, um por linha, para outra campanha. */
export function copiarNumeros(pessoas: readonly PessoaDoAnuncioDaMeta[]): Promise<void> {
  const numeros = quantosNumeros(pessoas);
  return copiarEAvisar(
    numerosParaCopiar(pessoas),
    numeros === 1
      ? `Número copiado: ${telefoneDaPessoa(pessoas.find((p) => p.telefone)?.telefone)}`
      : `${contar(numeros, 'número copiado', 'números copiados')}, um por linha. É só colar na outra campanha.`,
  );
}

/**
 * Copia para a área de transferência. Sem a API do navegador (página fora de https, ou
 * permissão negada), tenta o jeito antigo, por um campo escondido.
 */
function copiarTexto(texto: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(texto).catch(() => copiarPeloCampo(texto));
  }
  return copiarPeloCampo(texto);
}

function copiarPeloCampo(texto: string): Promise<void> {
  const campo = document.createElement('textarea');
  campo.value = texto;
  campo.setAttribute('readonly', '');
  campo.style.position = 'fixed';
  campo.style.opacity = '0';
  document.body.appendChild(campo);
  campo.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  campo.remove();
  return ok ? Promise.resolve() : Promise.reject(new Error('não copiou'));
}
