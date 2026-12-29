// Sem rede, sem banco:
//   docker run --rm -v "$PWD/supabase/functions":/w -w /w denoland/deno:alpine-2.1.4 \
//     test --allow-env _compartilhado/google-agenda.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { corpoDoEvento, criarEstado, emailDoIdToken, type ItemAGravar, lerEstado } from './google-agenda.ts';

const PESSOA = '502c97a1-451a-4a1d-972f-9b522224ec67';

Deno.test('o bilhete diz de quem é a volta, e só por 15 minutos', async () => {
  const e = await criarEstado(PESSOA, 'chave', 1000);
  assertEquals(await lerEstado(e, 'chave', 1000), PESSOA);
  assertEquals(await lerEstado(e, 'chave', 1000 + 15 * 60), PESSOA);
  assertEquals(await lerEstado(e, 'chave', 1001 + 15 * 60), null);
});

Deno.test('bilhete mexido, de outra chave ou vazio não vale', async () => {
  const e = await criarEstado(PESSOA, 'chave', 1000);
  const [, vence, assinatura] = e.split('.');
  assertEquals(await lerEstado(`outra-pessoa.${vence}.${assinatura}`, 'chave', 1000), null);
  assertEquals(await lerEstado(`${PESSOA}.9999999999.${assinatura}`, 'chave', 1000), null);
  assertEquals(await lerEstado(`${PESSOA}.${vence}.`, 'chave', 1000), null);
  assertEquals(await lerEstado(e, 'outra', 1000), null);
  assertEquals(await lerEstado(null, 'chave', 1000), null);
});

Deno.test('o e-mail sai do id_token; o que não é token dá nulo', () => {
  const meio = btoa(JSON.stringify({ email: 'Ana.Silva@Gmail.com' })).replace(/=+$/, '');
  assertEquals(emailDoIdToken(`a.${meio}.b`), 'ana.silva@gmail.com');
  assertEquals(emailDoIdToken('nada'), null);
  assertEquals(emailDoIdToken(undefined), null);
});

const item: ItemAGravar = {
  item_id: PESSOA,
  evento_id: PESSOA.replaceAll('-', ''),
  marca: 'm',
  inicio: '2026-12-30T10:00:00-03:00',
  fim: '2026-12-30T10:45:00-03:00',
  da_pessoa: true,
  dia: null,
  ate: null,
  titulo: 'Visita: Maria',
  lugar: null,
  descricao: 'Quem atende: Ana',
};

Deno.test('a visita da própria pessoa ocupa a agenda e avisa uma hora antes; ninguém é convidado', () => {
  const c = corpoDoEvento(item);
  assertEquals(c.start, { dateTime: item.inicio, timeZone: 'America/Fortaleza' });
  assertEquals(c.transparency, 'opaque');
  assertEquals(c.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] });
  assertEquals('attendees' in c, false);
});

Deno.test('a de outra pessoa da equipe aparece sem ocupar nem avisar', () => {
  const c = corpoDoEvento({ ...item, da_pessoa: false });
  assertEquals(c.transparency, 'transparent');
  assertEquals(c.reminders, { useDefault: false, overrides: [] });
});

Deno.test('a visita sem hora é o dia inteiro', () => {
  const c = corpoDoEvento({ ...item, dia: '2026-12-30', ate: '2026-12-31' });
  assertEquals(c.start, { date: '2026-12-30' });
  assertEquals(c.end, { date: '2026-12-31' });
  assertEquals(c.transparency, 'transparent');
});
