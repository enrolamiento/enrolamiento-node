/** Los comandos de primer nivel, en el orden en que se prefieren ante un empate. */
const COMANDOS = ['doctor', 'webhooks'] as const;
const DISTANCIA_MAXIMA = 2;

/** Distancia de edición (Levenshtein) entre dos textos. */
function distancia(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      actual[j] = Math.min(anterior[j]! + 1, actual[j - 1]! + 1, anterior[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    anterior = actual;
  }
  return anterior[b.length]!;
}

/** El comando conocido más parecido a `escrito`, a distancia de edición de 1 o 2, o `null`. */
export function sugerirComando(escrito: string): string | null {
  let mejor: string | null = null;
  let menor = DISTANCIA_MAXIMA + 1;
  for (const comando of COMANDOS) {
    const d = distancia(escrito, comando);
    if (d > 0 && d < menor) {
      mejor = comando;
      menor = d;
    }
  }
  return mejor;
}
