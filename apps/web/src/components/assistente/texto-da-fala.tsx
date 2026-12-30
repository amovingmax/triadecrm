import { blocosDe, type Trecho } from './texto';

/** A fala do Assistente desenhada: parágrafos, listas, tabelas e negrito. */
export function TextoDaFala({ children }: { children: string }) {
  return (
    <div className="space-y-2.5">
      {blocosDe(children).map((b, n) => {
        if (b.tipo === 'titulo') {
          return (
            <h4 key={n} className="pt-1 font-semibold first:pt-0">
              <Trechos de={b.trechos} />
            </h4>
          );
        }
        if (b.tipo === 'lista') {
          const itens = b.itens.map((item, m) => (
            <li key={m} className="pl-1 whitespace-pre-wrap marker:text-muted-foreground">
              <Trechos de={item} />
            </li>
          ));
          return b.numerada ? (
            <ol key={n} start={b.comeca} className="list-decimal space-y-1.5 pl-5">
              {itens}
            </ol>
          ) : (
            <ul key={n} className="list-disc space-y-1.5 pl-5">
              {itens}
            </ul>
          );
        }
        if (b.tipo === 'tabela') {
          return (
            <div
              key={n}
              role="region"
              aria-label="Tabela"
              tabIndex={0}
              className="-mx-1 overflow-x-auto px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <table className="w-full border-collapse text-left text-sm [overflow-wrap:normal]">
                <thead>
                  <tr className="border-b border-input">
                    {b.cabeca.map((c, m) => (
                      <th key={m} scope="col" className="py-1.5 pr-4 font-semibold last:pr-0">
                        <Trechos de={c} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.linhas.map((l, m) => (
                    <tr key={m} className="border-b border-border last:border-0">
                      {l.map((c, k) => (
                        <td key={k} className="py-1.5 pr-4 align-top tabular-nums last:pr-0">
                          <Trechos de={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={n} className="whitespace-pre-wrap">
            <Trechos de={b.trechos} />
          </p>
        );
      })}
    </div>
  );
}

function Trechos({ de }: { de: readonly Trecho[] }) {
  return de.map((t, n) => (t.forte ? <strong key={n}>{t.texto}</strong> : t.texto));
}
